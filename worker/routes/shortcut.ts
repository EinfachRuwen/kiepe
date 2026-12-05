/**
 * Kurzbefehl-Schnittstelle (iPhone, iPad, Mac): ein paar einfache Aufrufe, die genau das liefern, was ein Kurzbefehl
 * anzeigen oder vorlesen kann. Jede Antwort hat `message` (ein Satz für Mitteilung oder Siri), Auswahllisten kommen
 * als einfache Textlisten. Die eigentliche Arbeit machen die vorhandenen Routen (über rest()), damit Rechte,
 * Prüfungen, Live-Abgleich und Erweiterungs-Ereignisse genau wie in der App laufen.
 *
 * Die fertigen Kurzbefehle entstehen in scripts/build-shortcuts.mjs, Anleitung: docs/KURZBEFEHLE.md.
 */
import { Hono, type Context } from 'hono';
import { z } from 'zod';
import type { AppEnv, AuthInfo } from '../env';
import { requireScope } from '../auth';
import { getSetting, rateLimit } from '../db';
import { HttpError, baseUrl, now, randomId } from '../util';
import { parseBody } from '../validate';
import { rest } from '../mcp-kit';
import { importAny } from '../social';
import { recordUsage } from '../aiusage';
import { hasAI } from '../ai';
import { createRecipe, ensureCookbooks, library, recipeFor, serializeRecipe } from '../recipebook';
import { adoptImage } from './recipes';
import { listsForUser } from '../lists';
import { quickAdd } from '../quickadd';
import { actorFrom } from '../auth';
import { parseRecipeText } from '../../shared/recipe/textimport';
import { recipeToText } from '../../shared/recipe/export';
import { totalTime, type RecipeData } from '../../shared/recipe/model';
import { matchQuery, score, sortRecipes } from '../../shared/recipe/search';
import { formatMinutes } from '../../shared/recipe/steps';
import { resolveListRef } from '../../shared/quickadd';
import { todayText } from '../../shared/today';
import { SHORTCUT_FILES, SHORTCUT_VERSION, addDays, cardMenu, vcards, type Card, dayOr, detectShare, firstUrl, imageMime, itemLabel, sniffFile, splitChoices, uniqueLabels, weekText, type ShareAs } from '../../shared/shortcut';
import pkg from '../../package.json';

export const shortcutRoutes = new Hono<AppEnv>();

const en = (a: AuthInfo) => a.user.lang === 'en';
const enc = encodeURIComponent;
const euro = (cents: number) => `${(cents / 100).toFixed(2).replace('.', ',')} €`;

/** Liste per Name/ID (wie /api/add), ohne Angabe die Standardliste. */
async function pickList(c: Context<AppEnv>, a: AuthInfo, ref: unknown, writable = true) {
  const lists = await listsForUser(c.env, a.user.id);
  const r = typeof ref === 'string' ? ref : null;
  const l = writable ? resolveListRef(lists, r, a.user.default_list_id)
    : resolveListRef(lists.map((x) => ({ ...x, role: 'editor' })), r, a.user.default_list_id);
  if (!l) throw new HttpError(404, 'list_not_found', en(a) ? `No list “${r ?? ''}” found` : r ? `Keine Liste „${r}“ gefunden` : 'Du hast noch keine Liste.');
  return lists.find((x) => x.id === l.id)!;
}

/** Verbindung prüfen: Name, Listen, Version (für „Update verfügbar“). */
shortcutRoutes.get('/hello', async (c) => {
  const a = requireScope(c, 'read');
  const lists = await listsForUser(c.env, a.user.id);
  const def = resolveListRef(lists, null, a.user.default_list_id);
  const inst = (await getSetting(c.env, 'instance_name')) ?? 'Kiepe';
  return c.json({
    ok: true, name: a.user.name, instance: inst, version: pkg.version, shortcutVersion: SHORTCUT_VERSION, write: a.scopes.includes('write'),
    lists: lists.map((l) => l.name), defaultList: def?.name ?? null,
    message: en(a) ? `Connected to ${inst} as ${a.user.name}.` : `Verbunden mit ${inst} als ${a.user.name}.`,
  });
});

/**
 * Karten-Menüs der Kurzbefehle (ab Version 2): Überschrift, Karten (vCards mit Symbol und Live-Unterzeile) und
 * `keys` (angezeigter Name → fester Schlüssel, nach dem der Kurzbefehl verzweigt). Texte und Reihenfolge kommen von
 * hier, damit sich das Menü ändern lässt, ohne dass alle ihre Kurzbefehle neu laden müssen.
 *   name=main (v=Version des Kurzbefehls, day) · today (day) · recipe (recipe, q) · saved (recipe)
 *   · notify · photo · connection (v)
 */
shortcutRoutes.get('/menu', async (c) => {
  const a = requireScope(c, 'read');
  const E = en(a);
  const lang = E ? 'en' : 'de';
  const q = (k: string) => c.req.query(k) ?? '';
  const name = q('name') || 'main';
  const base = baseUrl(c.req.raw, c.env);
  const version = Number(q('v')) || 0;
  const json = (title: string, cards: Card[], extra: Record<string, unknown> = {}) => c.json({ ok: true, menu: name, ...cardMenu(title, cards), ...extra });

  switch (name) {
    case 'main': {
      const day = dayOr(q('day'));
      const [t, plan, lib] = await Promise.all([
        rest(c, 'GET', '/api/today', undefined, { day }),
        rest(c, 'GET', '/api/mealplan', undefined, { from: day, to: addDays(day, 6) }),
        library(c.env, a.user.id, a.user.lang),
      ]);
      const listName: string = t.list?.name ?? (E ? 'your list' : 'deiner Liste');
      const open = Number(t.list?.open ?? 0);
      const planned = new Set(((plan.entries ?? []) as Array<{ day: string }>).map((e) => e.day)).size;
      const n = lib.recipes.length;
      const tonight = t.tonight ? `${t.tonight.title}${t.tonight.minutes ? ` · ${formatMinutes(t.tonight.minutes, lang)}` : ''}` : (E ? 'Nothing planned yet' : 'Noch nichts geplant');
      const cards: Card[] = [
        ...(version && version < SHORTCUT_VERSION ? [{ key: 'update', name: E ? 'New shortcuts' : 'Neue Kurzbefehle', sub: E ? 'Tap to get the new version' : 'Tippen und neu laden – es gibt Neues', icon: 'update' as const }] : []),
        { key: 'add', name: E ? 'Add to list' : 'Auf die Liste', sub: E ? 'e.g. “2 kg apples, milk and bread”' : 'z. B. „2 kg Äpfel, Milch und Brot“', icon: 'add' },
        { key: 'list', name: E ? 'Shopping list' : 'Einkaufsliste', sub: open ? `${E ? `${open} open` : `${open} offen`} · ${listName}` : (E ? `All done · ${listName}` : `Alles erledigt · ${listName}`), icon: 'list' },
        { key: 'today', name: E ? 'Today' : 'Heute', sub: tonight, icon: 'today' },
        { key: 'plan', name: E ? 'Meal plan' : 'Essensplan', sub: E ? `${planned} of 7 days planned` : `${planned} von 7 Tagen geplant`, icon: 'plan' },
        { key: 'recipes', name: E ? 'Recipes' : 'Rezepte', sub: n ? (E ? `${n} recipes · search and plan` : `${n === 1 ? '1 Rezept' : `${n} Rezepte`} · suchen und planen`) : (E ? 'No recipes yet' : 'Noch keine Rezepte'), icon: 'recipes' },
        { key: 'clipboard', name: E ? 'Recipe from clipboard' : 'Rezept aus der Zwischenablage', sub: E ? 'Copied link or recipe text' : 'Kopierten Link oder Rezepttext übernehmen', icon: 'clipboard' },
        { key: 'receipt', name: E ? 'Photograph receipt' : 'Kassenbon fotografieren', sub: E ? 'File it in Kiepe' : 'Bon in Kiepe ablegen', icon: 'receipt' },
        { key: 'notify', name: E ? 'Shopping news' : 'Einkauf melden', sub: E ? `Tell everyone on “${listName}”` : `Allen auf „${listName}“ Bescheid sagen`, icon: 'notify' },
        { key: 'open', name: E ? 'Open Kiepe' : 'Kiepe öffnen', sub: new URL(base).host, icon: 'open' },
        { key: 'settings', name: E ? 'Connection' : 'Verbindung', sub: E ? `Connected as ${a.user.name}` : `Verbunden als ${a.user.name}`, icon: 'settings' },
      ];
      return json('Kiepe', cards, { update: `${base}/kurzbefehle`, open: `${base}/` });
    }
    case 'today': {
      const day = dayOr(q('day'));
      const t = await rest(c, 'GET', '/api/today', undefined, { day });
      const tonight = t.tonight ? `${E ? 'Tonight' : 'Heute Abend'}: ${t.tonight.title}${t.tonight.minutes ? ` (${formatMinutes(t.tonight.minutes, lang)})` : ''}` : (E ? 'Nothing planned for tonight.' : 'Für heute Abend ist nichts geplant.');
      const listLine = t.list ? (E ? `${t.list.open} open on “${t.list.name}”.` : `${t.list.open} offen auf „${t.list.name}“.`) : '';
      const note = todayText(t.note ?? []).replace(/\s+/g, ' ').trim();
      const title = [tonight, note, listLine].filter(Boolean).join('\n');
      const rid: string | null = t.tonight?.recipeId ?? null;
      const cards: Card[] = rid
        ? [
          { key: 'open', name: E ? 'Open recipe' : 'Rezept öffnen', sub: t.tonight.title, icon: 'show' },
          { key: 'list', name: E ? 'Ingredients to the list' : 'Zutaten auf die Liste', sub: t.list?.name ? `→ ${t.list.name}` : undefined, icon: 'list' },
          { key: 'cooked', name: E ? 'Cooked it' : 'Gekocht', sub: E ? 'Note it for today' : 'Für heute vermerken', icon: 'cooked' },
          { key: 'ok', name: 'Ok', icon: 'ok' },
        ]
        : [
          { key: 'recipes', name: E ? 'Pick a recipe' : 'Rezept aussuchen', sub: E ? 'Search your recipes and plan it' : 'In deinen Rezepten suchen und planen', icon: 'recipes' },
          { key: 'ok', name: 'Ok', icon: 'ok' },
        ];
      return json(title, cards, { id: rid, recipe: t.tonight?.title ?? null, open: rid ? `${base}/recipes/${rid}` : `${base}/` });
    }
    case 'recipe':
    case 'saved': {
      const ref = q('recipe').trim();
      const hits = await recipeHits(c, a, q('q').trim(), 200);
      const hit = hits.find((h) => h.id === ref || h.label === ref) ?? (await recipeHits(c, a, '', 5000)).find((h) => h.id === ref || h.title.toLowerCase() === ref.toLowerCase());
      if (!hit) throw new HttpError(404, 'not_found', E ? `No recipe “${ref}”.` : `Kein Rezept „${ref}“ gefunden.`);
      const lists = await listsForUser(c.env, a.user.id);
      const def = resolveListRef(lists, null, a.user.default_list_id);
      const toList = def ? `→ ${def.name}` : undefined;
      const facts = [hit.minutes ? formatMinutes(hit.minutes, lang) : '', hit.servings ? (E ? `${hit.servings} servings` : `${hit.servings} Portionen`) : ''].filter(Boolean).join(' · ') || undefined;
      const extra = { id: hit.id, recipe: hit.title, open: `${base}/recipes/${hit.id}` };
      if (name === 'saved') {
        return json(E ? `“${hit.title}” is in your recipes.` : `„${hit.title}“ ist in deinen Rezepten.`, [
          { key: 'open', name: E ? 'Open recipe' : 'Rezept öffnen', sub: facts, icon: 'show' },
          { key: 'list', name: E ? 'Ingredients to the list' : 'Zutaten auf die Liste', sub: toList, icon: 'list' },
          { key: 'today', name: E ? 'Cook today' : 'Heute kochen', sub: E ? 'Put it on tonight’s plan' : 'Für heute Abend einplanen', icon: 'today' },
          { key: 'done', name: E ? 'Done' : 'Fertig', icon: 'ok' },
        ], extra);
      }
      return json(hit.title, [
        { key: 'show', name: E ? 'Show' : 'Anzeigen', sub: facts ?? (E ? 'Ingredients and steps' : 'Zutaten und Schritte'), icon: 'show' },
        { key: 'list', name: E ? 'Ingredients to the list' : 'Zutaten auf die Liste', sub: toList, icon: 'list' },
        { key: 'today', name: E ? 'Cook today' : 'Heute kochen', sub: E ? 'Put it on tonight’s plan' : 'Für heute Abend einplanen', icon: 'today' },
        { key: 'tomorrow', name: E ? 'Cook tomorrow' : 'Morgen kochen', sub: E ? 'Put it on tomorrow’s plan' : 'Für morgen Abend einplanen', icon: 'tomorrow' },
        { key: 'cooked', name: E ? 'Cooked today' : 'Heute gekocht', sub: E ? 'Note it' : 'Vermerken', icon: 'cooked' },
        { key: 'share', name: E ? 'Share' : 'Teilen', sub: E ? 'Public link' : 'Öffentlicher Link', icon: 'share' },
        { key: 'open', name: E ? 'Open in Kiepe' : 'In Kiepe öffnen', sub: new URL(base).host, icon: 'open' },
      ], extra);
    }
    case 'notify': {
      const lists = await listsForUser(c.env, a.user.id);
      const l = resolveListRef(lists, null, a.user.default_list_id);
      const ln = l?.name ?? (E ? 'your list' : 'deiner Liste');
      return json(E ? `To everyone on “${ln}”` : `An alle auf „${ln}“`, [
        { key: 'going', name: E ? 'I’m going shopping' : 'Ich gehe einkaufen', sub: E ? 'Others can still add things' : 'Die anderen können noch etwas eintragen', icon: 'going' },
        { key: 'done', name: E ? 'Shopping done' : 'Einkauf erledigt', sub: E ? 'Everything is bought' : 'Alles ist gekauft', icon: 'done' },
        { key: 'add_request', name: E ? 'Anything missing?' : 'Fehlt noch was?', sub: E ? 'Ask the others' : 'Die anderen fragen', icon: 'ask' },
        { key: 'message', name: E ? 'Own message' : 'Eigene Nachricht', sub: E ? 'Write something' : 'Selbst etwas schreiben', icon: 'message' },
      ]);
    }
    case 'photo':
      return json(E ? 'What is on the photo?' : 'Was ist auf dem Foto?', [
        { key: 'receipt', name: E ? 'Receipt' : 'Kassenbon', sub: E ? 'File it' : 'Ablegen', icon: 'receipt' },
        { key: 'recipe', name: E ? 'Recipe' : 'Rezept', sub: E ? 'Let Kiepe type it' : 'Von Kiepe abtippen lassen', icon: 'recipes' },
      ]);
    case 'connection': {
      const inst = (await getSetting(c.env, 'instance_name')) ?? 'Kiepe';
      const old = version && version < SHORTCUT_VERSION;
      return json(E ? `Connected to ${inst} as ${a.user.name}.` : `Verbunden mit ${inst} als ${a.user.name}.`, [
        { key: 'ok', name: E ? 'All good' : 'Passt', sub: `Kiepe ${pkg.version} · ${E ? 'shortcuts' : 'Kurzbefehle'} v${version || '?'}${old ? (E ? ' (update available)' : ' (Update da)') : ''}`, icon: 'ok' },
        { key: 'reconnect', name: old ? (E ? 'Get new shortcuts' : 'Kurzbefehle neu laden') : (E ? 'Reconnect' : 'Neu verbinden'), sub: E ? 'Opens “Shortcuts” in Kiepe' : 'Öffnet „Kurzbefehle“ in Kiepe', icon: old ? 'update' : 'reconnect' },
      ], { open: `${base}/kurzbefehle` });
    }
    default:
      throw new HttpError(404, 'not_found', E ? 'Unknown menu.' : 'Dieses Menü gibt es nicht.');
  }
});

/** Listen zur Auswahl (Namen) mit Anzahl offener Artikel. */
shortcutRoutes.get('/lists', async (c) => {
  const a = requireScope(c, 'read');
  const lists = (await listsForUser(c.env, a.user.id)).filter((l) => l.kind !== 'template');
  const def = resolveListRef(lists, null, a.user.default_list_id);
  const openText = (n: number) => (en(a) ? `${n} open` : `${n} offen`);
  const cards = vcards(lists.map((l) => ({ name: l.name, sub: `${openText(l.openCount ?? 0)}${l.id === def?.id ? (en(a) ? ' · default' : ' · Standard') : ''}`, icon: 'lists' as const })));
  return c.json({ ok: true, multi: lists.length > 1 ? 'yes' : 'no', names: lists.map((l) => l.name), defaultList: def?.name ?? null, labels: uniqueLabels(lists.map((l) => `${l.name} (${l.openCount ?? 0})`)), cards, title: en(a) ? 'Which list?' : 'Welche Liste?', message: lists.map((l) => `${l.name}: ${l.openCount ?? 0}`).join('\n') });
});

/** Artikel per Freitext hinzufügen (wie /api/add), Antwort mit Satz für Siri. */
shortcutRoutes.post('/add', async (c) => {
  const a = requireScope(c, 'write');
  const b = await parseBody(c, z.object({ list: z.string().max(80).optional(), text: z.string().max(4000).optional(), items: z.union([z.string().max(4000), z.array(z.string().max(200)).max(100)]).optional() }));
  const r = await quickAdd(c.env, a.user, actorFrom(c, a), { list: b.list || undefined, text: b.text, items: b.items }, { source: 'shortcut', idempotencyKey: c.req.header('idempotency-key') ?? undefined });
  return c.json({ ok: true, kind: 'items', list: r.list.name, added: r.added.length, message: r.message });
});

/** Offene Artikel einer Liste: Beschriftungen zum Auswählen, Text zum Anzeigen, Satz zum Vorlesen. */
shortcutRoutes.get('/list', async (c) => {
  const a = requireScope(c, 'read');
  const l = await pickList(c, a, c.req.query('list'), false);
  const d = await rest(c, 'GET', `/api/lists/${enc(l.id)}`);
  const today = new Date().toISOString().slice(0, 10);
  const open = (d.items as Array<{ name: string; spec: string; note?: string | null; status: string; dueDate: string | null }>).filter((i) => i.status === 'open' && (!i.dueDate || i.dueDate <= today));
  const labels = uniqueLabels(open.map(itemLabel));
  const names = uniqueLabels(open.map((i) => i.name));
  const cards = vcards(open.map((i, k) => ({ name: names[k], sub: [i.spec, i.note].filter(Boolean).join(' · ') || undefined, icon: 'item' as const })));
  const n = open.length;
  const first = open.slice(0, 8).map((i) => i.name);
  const message = n === 0
    ? (en(a) ? `“${l.name}” is empty.` : `Auf „${l.name}“ steht nichts.`)
    : en(a) ? `${n} item${n === 1 ? '' : 's'} on “${l.name}”: ${first.join(', ')}${n > 8 ? ' …' : ''}.`
      : `${n === 1 ? '1 Artikel' : `${n} Artikel`} auf „${l.name}“: ${first.join(', ')}${n > 8 ? ' …' : ''}.`;
  const title = en(a) ? `${l.name} · ${n} open – what is in your basket?` : `${l.name} · ${n} offen – was ist im Korb?`;
  return c.json({ ok: true, state: n ? 'ok' : 'empty', list: l.name, count: n, labels, names, cards, title, text: labels.map((x) => `• ${x}`).join('\n') || '–', message, open: `${baseUrl(c.req.raw, c.env)}/lists/${l.id}` });
});

/** Abhaken: gewählte Beschriftungen (Zeilen) oder alle. */
shortcutRoutes.post('/check', async (c) => {
  const a = requireScope(c, 'write');
  const b = await parseBody(c, z.object({ list: z.string().max(80).optional(), items: z.union([z.string().max(20000), z.array(z.string().max(400)).max(300)]).optional(), all: z.boolean().optional() }));
  const l = await pickList(c, a, b.list || undefined);
  const path = `/api/lists/${enc(l.id)}/bulk`;
  if (b.all) {
    await rest(c, 'POST', path, { action: 'complete_all' });
    return c.json({ ok: true, message: en(a) ? `Everything on “${l.name}” is checked off.` : `Alles auf „${l.name}“ ist abgehakt.` });
  }
  const wanted = splitChoices(b.items);
  if (!wanted.length) return c.json({ ok: true, message: en(a) ? 'Nothing chosen.' : 'Nichts ausgewählt.' });
  const d = await rest(c, 'GET', `/api/lists/${enc(l.id)}`);
  const open = (d.items as Array<{ id: string; name: string; spec: string; status: string }>).filter((i) => i.status === 'open');
  const labels = uniqueLabels(open.map(itemLabel));
  const cardNames = uniqueLabels(open.map((i) => i.name));
  const lc = (s: string) => s.toLocaleLowerCase('de');
  const ids: string[] = [];
  const names: string[] = [];
  for (const w of wanted) {
    let idx = labels.indexOf(w);
    if (idx < 0) idx = cardNames.indexOf(w);
    if (idx < 0) idx = open.findIndex((i, k) => !ids.includes(i.id) && (lc(i.name) === lc(w) || lc(labels[k]) === lc(w)));
    if (idx >= 0 && !ids.includes(open[idx].id)) { ids.push(open[idx].id); names.push(open[idx].name); }
  }
  if (ids.length) await rest(c, 'POST', path, { action: 'complete_ids', ids });
  const what = names.length > 4 ? (en(a) ? `${names.length} items` : `${names.length} Artikel`) : names.join(', ');
  return c.json({ ok: true, checked: ids.length, message: !ids.length ? (en(a) ? 'Nothing found to check off.' : 'Nichts zum Abhaken gefunden.') : en(a) ? `Checked off: ${what}.` : `Abgehakt: ${what}.` });
});

/** „Ich gehe einkaufen“, „Einkauf erledigt“, „Fehlt noch was?“ oder eigene Nachricht an die anderen Mitglieder. */
shortcutRoutes.post('/notify', async (c) => {
  const a = requireScope(c, 'write');
  const b = await parseBody(c, z.object({ list: z.string().max(80).optional(), type: z.enum(['going', 'done', 'add_request', 'message']), message: z.string().max(200).optional() }));
  const l = await pickList(c, a, b.list || undefined, false);
  if (b.type === 'message' && !b.message?.trim()) throw new HttpError(400, 'empty', en(a) ? 'No message given.' : 'Keine Nachricht angegeben.');
  const r = await rest(c, 'POST', `/api/lists/${enc(l.id)}/notify`, { type: b.type, message: b.message?.trim() || undefined });
  const who = Number(r?.recipients ?? 0);
  const de = { going: 'Ich gehe einkaufen', done: 'Einkauf erledigt', add_request: 'Fehlt noch was?', message: 'Nachricht' }[b.type];
  return c.json({ ok: true, message: who === 0 ? (en(a) ? `Nobody else is on “${l.name}”.` : `Auf „${l.name}“ ist sonst niemand.`) : en(a) ? `Sent to ${who} ${who === 1 ? 'person' : 'people'}.` : `„${de}“ an ${who === 1 ? '1 Person' : `${who} Personen`} gesendet.` });
});

/** Heute: Notiz wie auf dem Startbildschirm, Gericht des Abends. */
shortcutRoutes.get('/today', async (c) => {
  const a = requireScope(c, 'read');
  const day = dayOr(c.req.query('day'));
  const t = await rest(c, 'GET', '/api/today', undefined, { day });
  const note = todayText(t.note ?? []).replace(/\s+/g, ' ').trim();
  const tonight = t.tonight ? `${en(a) ? 'Tonight' : 'Heute Abend'}: ${t.tonight.title}${t.tonight.minutes ? ` (${formatMinutes(t.tonight.minutes, en(a) ? 'en' : 'de')})` : ''}` : (en(a) ? 'Nothing planned for tonight.' : 'Für heute Abend ist nichts geplant.');
  const listLine = t.list ? (en(a) ? `${t.list.open} open on “${t.list.name}”.` : `${t.list.open} offen auf „${t.list.name}“.`) : '';
  const base = baseUrl(c.req.raw, c.env);
  return c.json({ ok: true, message: [tonight.replace(/[.]?$/, '.'), note].filter(Boolean).join(' '), text: [tonight, listLine, ...(t.repurchase?.length ? [`${en(a) ? 'Needed again soon' : 'Bald wieder nötig'}: ${t.repurchase.join(', ')}`] : [])].filter(Boolean).join('\n'), recipe: t.tonight?.title ?? null, open: t.tonight?.recipeId ? `${base}/recipes/${t.tonight.recipeId}` : `${base}/` });
});

/** Essensplan der nächsten 7 Tage als Text. */
shortcutRoutes.get('/week', async (c) => {
  const a = requireScope(c, 'read');
  const from = dayOr(c.req.query('from') ?? c.req.query('day'));
  const to = addDays(from, 6);
  const p = await rest(c, 'GET', '/api/mealplan', undefined, { from, to });
  const entries = (p.entries ?? []) as Array<{ day: string; slot: string; title: string }>;
  const planned = new Set(entries.map((e) => e.day)).size;
  return c.json({ ok: true, count: entries.length, text: weekText(entries, from, 7, en(a) ? 'en' : 'de'), message: en(a) ? `${planned} of 7 days planned.` : `${planned} von 7 Tagen geplant.`, open: `${baseUrl(c.req.raw, c.env)}/plan` });
});

type Hit = { id: string; title: string; minutes: number | null; servings: number | null; label: string };
async function recipeHits(c: Context<AppEnv>, a: AuthInfo, q: string, limit = 40): Promise<Hit[]> {
  const lib = await library(c.env, a.user.id, a.user.lang);
  let list = lib.recipes.filter((r) => matchQuery(r, q));
  list = q ? [...list].sort((x, y) => score(y, q) - score(x, q)) : sortRecipes(list, 'recent', a.user.lang);
  const top = list.slice(0, limit);
  const labels = uniqueLabels(top.map((r) => r.title));
  return top.map((r, i) => ({ id: r.id, title: r.title, minutes: totalTime(r) || null, servings: Number((r as { servings?: number }).servings) || null, label: labels[i] }));
}

/** Rezepte suchen: Titel zum Auswählen (ohne q die zuletzt geänderten). */
shortcutRoutes.get('/recipes', async (c) => {
  const a = requireScope(c, 'read');
  const q = (c.req.query('q') ?? '').slice(0, 200).trim();
  const hits = await recipeHits(c, a, q);
  const lang = en(a) ? 'en' : 'de';
  const cards = vcards(hits.map((h) => ({ name: h.label, sub: [h.minutes ? formatMinutes(h.minutes, lang) : '', h.servings ? (en(a) ? `${h.servings} servings` : `${h.servings} Portionen`) : ''].filter(Boolean).join(' · ') || undefined, icon: 'recipe' as const })));
  return c.json({
    ok: true, state: hits.length ? 'ok' : 'empty', count: hits.length, labels: hits.map((h) => h.label), cards, title: en(a) ? 'Which recipe?' : 'Welches Rezept?',
    message: hits.length ? (en(a) ? `${hits.length} recipes found.` : `${hits.length === 1 ? '1 Rezept' : `${hits.length} Rezepte`} gefunden.`) : (en(a) ? 'No recipe found.' : q ? `Kein Rezept zu „${q}“ gefunden.` : 'Noch keine Rezepte.'),
  });
});

/** Etwas mit einem Rezept tun: anzeigen, auf die Liste, für heute/morgen planen, als gekocht vermerken, teilen. */
shortcutRoutes.post('/recipe', async (c) => {
  const a = requireScope(c, 'read');
  const b = await parseBody(c, z.object({
    recipe: z.string().trim().min(1).max(300), q: z.string().max(200).optional(),
    action: z.enum(['show', 'list', 'today', 'tomorrow', 'cooked', 'share', 'open']).default('show'),
    list: z.string().max(80).optional(), day: z.string().max(10).optional(), servings: z.number().int().min(1).max(999).optional(),
  }));
  const hits = await recipeHits(c, a, (b.q ?? '').trim(), 200);
  const hit = hits.find((h) => h.id === b.recipe || h.label === b.recipe) ?? (await recipeHits(c, a, '', 5000)).find((h) => h.title.toLowerCase() === b.recipe.toLowerCase() || h.id === b.recipe);
  if (!hit) throw new HttpError(404, 'not_found', en(a) ? `No recipe “${b.recipe}”.` : `Kein Rezept „${b.recipe}“ gefunden.`);
  const base = baseUrl(c.req.raw, c.env);
  const open = `${base}/recipes/${hit.id}`;
  const lang = en(a) ? 'en' : 'de';
  if (b.action !== 'show' && b.action !== 'open') requireScope(c, 'write');
  switch (b.action) {
    case 'list': {
      const l = await pickList(c, a, b.list || undefined);
      const r = await rest(c, 'POST', `/api/recipes/${enc(hit.id)}/to-list`, { listId: l.id, servings: b.servings ?? null });
      const n = Number(r.added ?? 0);
      return c.json({ ok: true, open, message: n ? (en(a) ? `${n} ingredients of “${hit.title}” added to “${l.name}”.` : `${n === 1 ? '1 Zutat' : `${n} Zutaten`} von „${hit.title}“ stehen jetzt auf „${l.name}“.`) : (en(a) ? 'Everything was already there.' : 'Alles stand schon auf der Liste.') });
    }
    case 'today':
    case 'tomorrow': {
      const day = b.action === 'today' ? dayOr(b.day) : addDays(dayOr(b.day), 1);
      await rest(c, 'POST', '/api/mealplan', { day, slot: 'dinner', recipeId: hit.id, ...(b.servings ? { servings: b.servings } : {}) });
      return c.json({ ok: true, open, message: en(a) ? `“${hit.title}” is planned for ${b.action}.` : `„${hit.title}“ ist für ${b.action === 'today' ? 'heute' : 'morgen'} geplant.` });
    }
    case 'cooked': {
      await rest(c, 'POST', `/api/recipes/${enc(hit.id)}/cooked`, {});
      return c.json({ ok: true, open, message: en(a) ? `Noted: “${hit.title}” cooked today.` : `Notiert: „${hit.title}“ heute gekocht.` });
    }
    case 'share': {
      const { row } = await recipeFor(c.env, a.user.id, hit.id, 'editor');
      let s = await c.env.DB.prepare('SELECT token FROM recipe_shares WHERE recipe_id = ?').bind(row.id).first<{ token: string }>();
      if (!s) { s = { token: randomId(22) }; await c.env.DB.prepare('INSERT INTO recipe_shares (token, recipe_id, created_by, created_at) VALUES (?, ?, ?, ?)').bind(s.token, row.id, a.user.id, now()).run(); }
      const url = `${base}/r/${s.token}`;
      return c.json({ ok: true, url, open, text: `${hit.title}\n${url}`, message: en(a) ? `Public link to “${hit.title}” is ready.` : `Öffentlicher Link zu „${hit.title}“ ist bereit.` });
    }
    default: {
      const { row } = await recipeFor(c.env, a.user.id, hit.id, 'viewer');
      const text = recipeToText(serializeRecipe(row) as unknown as RecipeData, { lang, servings: b.servings ?? null });
      return c.json({ ok: true, open, title: hit.title, text, message: hit.title });
    }
  }
});

const shareBody = z.object({
  text: z.string().max(200_000).optional(),
  url: z.string().max(4000).optional(),
  /** Datei als Base64 (auch mit data:-Vorspann) */
  file: z.string().max(14_000_000).optional(),
  /** Text des PDFs (Kurzbefehl „Text aus PDF“) */
  pdfText: z.string().max(200_000).optional(),
  as: z.enum(['auto', 'recipe', 'receipt', 'items']).optional(),
  list: z.string().max(80).optional(),
});

const b64 = (s: string) => Uint8Array.from(atob(s.replace(/^data:[^,]+,/, '').replace(/\s+/g, '')), (ch) => ch.charCodeAt(0));
function toB64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/**
 * Teilen-Menü: alles, was geteilt wird, landet am richtigen Ort.
 * Link → Rezept (Webseite oder Social Media), Rezepttext → Rezept, PDF → Bon (oder Rezept), Foto → Bon oder Rezept (KI),
 * sonstiger Text → Artikel auf der Liste.
 */
shortcutRoutes.post('/share', async (c) => {
  const a = requireScope(c, 'write');
  const b = await parseBody(c, shareBody);
  const bytes = b.file ? (() => { try { return b64(b.file!); } catch { throw new HttpError(400, 'bad_file', 'Die Datei ließ sich nicht lesen.'); } })() : null;
  const fileType = bytes?.length ? sniffFile(bytes) : null;
  if (fileType === 'other' && !b.text && !b.url) throw new HttpError(415, 'unsupported', en(a) ? 'Kiepe can take links, text, PDFs and photos.' : 'Kiepe nimmt Links, Text, PDFs und Fotos an.');
  const kind = detectShare({ text: b.text, url: b.url, fileType: fileType === 'other' ? null : fileType, pdfText: b.pdfText, as: (b.as ?? 'auto') as ShareAs });
  const base = baseUrl(c.req.raw, c.env);
  const book = () => ensureCookbooks(c.env, a.user.id, a.user.lang);
  const saved = (id: string, title: string, extra = '') => c.json({ ok: true, kind: 'recipe', id, title, open: `${base}/recipes/${id}`, message: en(a) ? `“${title}” is in your recipes.${extra}` : `„${title}“ ist jetzt in deinen Rezepten.${extra}` }, 201);

  switch (kind) {
    case 'empty':
      throw new HttpError(400, 'empty', en(a) ? 'Nothing was shared.' : 'Es wurde nichts geteilt.');
    case 'items': {
      const r = await quickAdd(c.env, a.user, actorFrom(c, a), { list: b.list || undefined, text: b.text ?? '' }, { source: 'shortcut' });
      return c.json({ ok: true, kind: 'items', list: r.list.name, open: `${base}/lists/${r.list.id}`, message: r.message });
    }
    case 'recipe-url': {
      const url = firstUrl(b.url) ?? firstUrl(b.text)!;
      await rateLimit(c.env, `recipe-import:${a.user.id}`, 60, 3600_000);
      const existing = await c.env.DB.prepare('SELECT r.id, r.title FROM recipes r JOIN cookbook_members m ON m.cookbook_id = r.cookbook_id AND m.user_id = ? WHERE r.source_url = ? LIMIT 1').bind(a.user.id, url).first<{ id: string; title: string }>();
      if (existing) return c.json({ ok: true, kind: 'recipe', id: existing.id, title: existing.title, existing: true, open: `${base}/recipes/${existing.id}`, message: en(a) ? `“${existing.title}” is already in your recipes.` : `„${existing.title}“ ist schon in deinen Rezepten.` });
      const meter = { neurons: 0 };
      let r;
      try { r = await importAny(c.env, url, meter); } finally { await recordUsage(c.env, a.user.id, 'import', meter.neurons, meter.neurons ? 1 : 0); }
      if (!r.ingredients.length && !r.steps.length) throw new HttpError(422, 'no_recipe', en(a) ? 'No recipe found on that page.' : 'Auf der Seite wurde kein Rezept gefunden. Tipp: Rezepttext markieren und teilen.');
      const id = await createRecipe(c.env, a.user.id, await book(), r);
      if (r.images[0]) await adoptImage(c.env, a.user.id, id, r.images[0]).catch(() => undefined);
      return saved(id, r.title);
    }
    case 'recipe-text': {
      const r = parseRecipeText(b.text ?? '');
      if (!r.ingredients.length && !r.steps.length) throw new HttpError(422, 'no_recipe', en(a) ? 'No recipe found in the text.' : 'Im Text wurden weder Zutaten noch Schritte erkannt.');
      const src = firstUrl(b.url);
      if (src && !r.sourceUrl) r.sourceUrl = src;
      return saved(await createRecipe(c.env, a.user.id, await book(), r), r.title || (en(a) ? 'Recipe' : 'Rezept'));
    }
    case 'recipe-pdf': {
      const fromText = parseRecipeText(b.pdfText ?? '');
      if (fromText.ingredients.length || fromText.steps.length) return saved(await createRecipe(c.env, a.user.id, await book(), fromText), fromText.title || 'Rezept');
      if (!hasAI(c.env)) throw new HttpError(501, 'ai_off', 'Dieses PDF hat keinen lesbaren Rezepttext, und Kiepe hat keine KI zum Abtippen.');
      const s = await rest(c, 'POST', '/api/recipes/scan', { pdf: `data:application/pdf;base64,${toB64(bytes!)}` });
      return saved(await createRecipe(c.env, a.user.id, await book(), s.recipe), s.recipe.title || 'Rezept', en(a) ? ' Please check it.' : ' Bitte kurz prüfen.');
    }
    case 'recipe-image': {
      if (!hasAI(c.env)) throw new HttpError(501, 'ai_off', 'Zum Abtippen von Fotos braucht Kiepe Workers AI.');
      const s = await rest(c, 'POST', '/api/recipes/scan', { images: [`data:${imageMime(bytes!)};base64,${toB64(bytes!)}`] });
      if (!s.recipe?.ingredients?.length && !s.recipe?.steps?.length) throw new HttpError(422, 'no_recipe', en(a) ? 'No recipe found in the photo.' : 'Auf dem Foto wurde kein Rezept erkannt.');
      return saved(await createRecipe(c.env, a.user.id, await book(), s.recipe), s.recipe.title || 'Rezept', en(a) ? ' Please check it.' : ' Bitte kurz prüfen.');
    }
    case 'receipt-pdf':
    case 'receipt-image': {
      const isPdf = kind === 'receipt-pdf';
      const dataUrl = `data:${isPdf ? 'application/pdf' : imageMime(bytes!)};base64,${toB64(bytes!)}`;
      const r = await rest(c, 'POST', '/api/receipts', { file: dataUrl, ...(isPdf ? { text: b.pdfText || undefined } : { read: hasAI(c.env) }), source: 'shortcut' });
      const merchant = r.merchant || (en(a) ? 'Receipt' : 'Bon');
      const total = r.totalCents != null ? ` · ${euro(r.totalCents)}` : '';
      const lines = Array.isArray(r.items) ? r.items.length : 0;
      const msg = r.duplicate ? (en(a) ? `${merchant} was already filed.` : `${merchant}: schon abgelegt.`)
        : en(a) ? `${merchant}${total} filed${lines ? ` with ${lines} lines` : ''}.` : `${merchant}${total} abgelegt${lines ? `, ${lines} Positionen erkannt` : ''}.`;
      return c.json({ ok: true, kind: 'receipt', id: r.id ?? null, open: `${base}/bons`, message: msg }, r.duplicate ? 200 : 201);
    }
  }
});

/**
 * Download eines fertigen Kurzbefehls, ohne Anmeldung (die Dateien sind für alle gleich und enthalten nichts
 * Persönliches). Über /api statt direkt /kurzbefehle/…: Den Pfad beantwortet immer der Worker selbst, weder der
 * Service Worker der App noch die SPA-Rückfallseite können eine HTML-Seite unterschieben.
 */
export async function shortcutFile(c: Context<AppEnv>) {
  const name = c.req.param('name') ?? '';
  if (!(SHORTCUT_FILES as readonly string[]).includes(name)) throw new HttpError(404, 'not_found', 'Diesen Kurzbefehl gibt es nicht.');
  const res = await c.env.ASSETS.fetch(new Request(new URL(`/kurzbefehle/${encodeURIComponent(name)}.shortcut`, c.req.url)));
  const body = res.ok ? new Uint8Array(await res.arrayBuffer()) : null;
  // signierte Kurzbefehle beginnen mit „AEA1“; alles andere (z. B. die Startseite als Rückfall) nie ausliefern
  if (!body || body.length < 4 || String.fromCharCode(...body.subarray(0, 4)) !== 'AEA1') throw new HttpError(404, 'not_found', 'Der Kurzbefehl fehlt auf dem Server.');
  return new Response(body, {
    headers: {
      'content-type': 'application/octet-stream',
      'content-disposition': `attachment; filename="${name}.shortcut"; filename*=UTF-8''${encodeURIComponent(name)}.shortcut`,
      'cache-control': 'no-cache',
      'x-content-type-options': 'nosniff',
    },
  });
}
