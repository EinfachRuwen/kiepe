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
import { SHORTCUT_FILES, SHORTCUT_VERSION, addDays, dayOr, detectShare, firstUrl, imageMime, itemLabel, sniffFile, splitChoices, uniqueLabels, weekText, type ShareAs } from '../../shared/shortcut';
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

/** Listen zur Auswahl (Namen) mit Anzahl offener Artikel. */
shortcutRoutes.get('/lists', async (c) => {
  const a = requireScope(c, 'read');
  const lists = (await listsForUser(c.env, a.user.id)).filter((l) => l.kind !== 'template');
  const def = resolveListRef(lists, null, a.user.default_list_id);
  return c.json({ ok: true, multi: lists.length > 1 ? 'yes' : 'no', names: lists.map((l) => l.name), defaultList: def?.name ?? null, labels: uniqueLabels(lists.map((l) => `${l.name} (${l.openCount ?? 0})`)), message: lists.map((l) => `${l.name}: ${l.openCount ?? 0}`).join('\n') });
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
  const open = (d.items as Array<{ name: string; spec: string; status: string; dueDate: string | null }>).filter((i) => i.status === 'open' && (!i.dueDate || i.dueDate <= today));
  const labels = uniqueLabels(open.map(itemLabel));
  const n = open.length;
  const names = open.slice(0, 8).map((i) => i.name);
  const message = n === 0
    ? (en(a) ? `“${l.name}” is empty.` : `Auf „${l.name}“ steht nichts.`)
    : en(a) ? `${n} item${n === 1 ? '' : 's'} on “${l.name}”: ${names.join(', ')}${n > 8 ? ' …' : ''}.`
      : `${n === 1 ? '1 Artikel' : `${n} Artikel`} auf „${l.name}“: ${names.join(', ')}${n > 8 ? ' …' : ''}.`;
  return c.json({ ok: true, state: n ? 'ok' : 'empty', list: l.name, count: n, labels, text: labels.map((x) => `• ${x}`).join('\n') || '–', message, open: `${baseUrl(c.req.raw, c.env)}/lists/${l.id}` });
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
  const lc = (s: string) => s.toLocaleLowerCase('de');
  const ids: string[] = [];
  const names: string[] = [];
  for (const w of wanted) {
    let idx = labels.indexOf(w);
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

type Hit = { id: string; title: string; minutes: number | null; label: string };
async function recipeHits(c: Context<AppEnv>, a: AuthInfo, q: string, limit = 40): Promise<Hit[]> {
  const lib = await library(c.env, a.user.id, a.user.lang);
  let list = lib.recipes.filter((r) => matchQuery(r, q));
  list = q ? [...list].sort((x, y) => score(y, q) - score(x, q)) : sortRecipes(list, 'recent', a.user.lang);
  const top = list.slice(0, limit);
  const labels = uniqueLabels(top.map((r) => r.title));
  return top.map((r, i) => ({ id: r.id, title: r.title, minutes: totalTime(r) || null, label: labels[i] }));
}

/** Rezepte suchen: Titel zum Auswählen (ohne q die zuletzt geänderten). */
shortcutRoutes.get('/recipes', async (c) => {
  const a = requireScope(c, 'read');
  const q = (c.req.query('q') ?? '').slice(0, 200).trim();
  const hits = await recipeHits(c, a, q);
  return c.json({
    ok: true, state: hits.length ? 'ok' : 'empty', count: hits.length, labels: hits.map((h) => h.label),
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
