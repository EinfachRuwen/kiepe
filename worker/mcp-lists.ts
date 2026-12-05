// MCP-Werkzeuge für Listen, Artikel, Katalog, Icons, Statistik, Kassenbon, Preise und Läden.
import type { Context } from 'hono';
import type { AppEnv, AuthInfo } from './env';
import { addItems, createList, deleteItem, listDetail, listsForUser, notifyMembers, setItemStatus } from './lists';
import { loadCatalog } from './catalog';
import { matchReceipt } from './receipt';
import { parseInput } from '../shared/parser';
import { normalize } from '../shared/normalize';
import { HttpError } from './util';
import { ICON_STYLE, createIcon, deleteIcon, listIcons } from './icons';
import { fullStats, purchaseHistory, repurchase } from './insights';
import { bonFileId } from './bons';
import { classifyLine } from '../shared/products';
import { assignProducts, listArticles, loadArticles, mergeArticles, renameArticle, scopesOf, unassignedProducts } from './products';
import { type McpTool, arr, bool, cents, defined, num, obj, rest, str, DAY } from './mcp-kit';

const LIST = str('ID der Liste (aus list_lists)');
const ARTICLE = str('dein bzw. des Nutzers Wort dafür, wie es auf dem Einkaufszettel stünde, z. B. "Wasser" für "Saskia Mineralwasser medium", "Aufschnitt" für "Veg. Spicker Grillgemüse" (optional; vorhandene Wörter: get_articles)');
const PRODUCT = str('verständlicher Produktname, z. B. "Rügenwalder Veganer Spicker Grillgemüse" für "RÜGENW.VEG.SPICK.GRILLG" (optional, sonst der Bon-Text)');
const BON_LINE = obj({ name: str('Text auf dem Bon'), price: num('Zeilenpreis in Euro, Rabatte und Pfandrückgabe negativ'), quantity: num('Anzahl'), product: PRODUCT, article: ARTICLE }, ['name', 'price']);
/** Bon-Zeile aus MCP-Argumenten: Bon-Text bleibt Rohtext, Produkt und eigenes Wort optional. */
const bonLine = (l: any) => defined({
  name: String(l.name ?? '').slice(0, 120) || '?', raw: String(l.name ?? '').slice(0, 120) || undefined, priceCents: cents(l.price) ?? 0,
  quantity: l.quantity ? Math.max(1, Math.round(Number(l.quantity))) : undefined,
  product: l.product ? String(l.product).slice(0, 120) : undefined, article: l.article ? String(l.article).slice(0, 80) : undefined,
});
const enc = encodeURIComponent;

async function findItem(c: Context<AppEnv>, a: AuthInfo, listId: string, ref: string) {
  const d = await listDetail(c.env, a.user.id, listId);
  const n = normalize(ref);
  return d.items.find((i) => i.id === ref) ?? d.items.find((i) => normalize(i.name) === n && i.status === 'open') ?? d.items.find((i) => normalize(i.name) === n);
}
async function needItem(c: Context<AppEnv>, a: AuthInfo, listId: string, ref: string) {
  const it = await findItem(c, a, listId, ref);
  if (!it) throw new HttpError(404, 'not_found', `„${ref}“ steht nicht auf der Liste`);
  return it;
}
const itemOut = (i: any) => i && ({ id: i.id, name: i.name, spec: i.spec, category: i.category, status: i.status, due: i.dueDate, price: i.priceCents != null ? i.priceCents / 100 : null, stock: i.stock, recurDays: i.recurDays });

/** Original eines Bons als Base64 (D1 oder R2). */
async function fileOf(c: Context<AppEnv>, a: AuthInfo, receiptId: string): Promise<{ mime: string; data: string }> {
  const id = await bonFileId(c.env, a.user.id, receiptId);
  const p = await c.env.DB.prepare('SELECT mime, data, r2 FROM photos WHERE id = ?').bind(id).first<{ mime: string; data: string | null; r2: number }>();
  if (!p) throw new HttpError(404, 'not_found', 'Original nicht gefunden');
  if (p.data) return { mime: p.mime, data: p.data };
  const obj = p.r2 && c.env.PHOTOS ? await c.env.PHOTOS.get(`photos/${id}`) : null;
  if (!obj) throw new HttpError(404, 'not_found', 'Original nicht gefunden');
  const bytes = new Uint8Array(await obj.arrayBuffer());
  let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return { mime: p.mime, data: btoa(s) };
}

export const listTools: McpTool[] = [
  // ---------- Listen ----------
  {
    name: 'list_lists', title: 'Listen anzeigen',
    description: 'Alle Einkaufslisten des Kontos mit Anzahl offener Artikel; archived=true zeigt die archivierten. / All shopping lists of the account.',
    inputSchema: obj({ archived: bool('archivierte Listen zeigen') }), scope: 'read',
    run: async (a, args, c) => (await listsForUser(c.env, a.user.id, { archived: !!args.archived })).map((l) => ({ id: l.id, name: l.name, kind: l.kind, openItems: l.openCount, members: l.memberCount, role: l.role })),
  },
  {
    name: 'get_list', title: 'Liste lesen',
    description: 'Eine Liste mit offenen Artikeln (Name, Angabe, Kategorie, Fälligkeit, Preis, Vorrat). Optional auch zuletzt gekaufte Artikel.',
    inputSchema: obj({ list_id: LIST, include_done: bool('auch gekaufte/zuletzt verwendete Artikel') }, ['list_id']), scope: 'read',
    run: async (a, args, c) => {
      const d = await listDetail(c.env, a.user.id, String(args.list_id));
      return { id: d.list.id, name: d.list.name, kind: d.list.kind, members: d.members.map((m) => m.name), items: d.items.filter((i) => args.include_done || i.status === 'open').map(itemOut) };
    },
  },
  {
    name: 'create_list', title: 'Liste anlegen',
    description: 'Neue Liste anlegen: shopping (Einkauf), pantry (Vorrat) oder template (Vorlage).',
    inputSchema: obj({ name: str('Name der Liste'), kind: { type: 'string', enum: ['shopping', 'pantry', 'template'] } }, ['name']), scope: 'write',
    run: async (a, args, c) => ({ id: await createList(c.env, a.user, { name: String(args.name).slice(0, 60), kind: args.kind }) }),
  },
  {
    name: 'update_list', title: 'Liste ändern',
    description: 'Liste umbenennen, archivieren, einem Laden zuordnen (Gänge-Reihenfolge), Budget oder Sortierung setzen. Nur übergebene Felder ändern sich.',
    inputSchema: obj({ list_id: LIST, name: str('neuer Name'), archived: bool('archivieren / zurückholen'), store_id: str('Laden-ID aus list_stores, leer = keiner'), budget: num('Budget in Euro, 0 = keins'), sort_mode: { type: 'string', enum: ['section', 'alpha', 'added', 'manual', 'recipe'] } }, ['list_id']), scope: 'write',
    run: async (_a, args, c) => {
      const d = await rest(c, 'PATCH', `/api/lists/${enc(args.list_id)}`, defined({ name: args.name, archived: args.archived, storeId: args.store_id === undefined ? undefined : args.store_id || null, budgetCents: args.budget === undefined ? undefined : Number(args.budget) > 0 ? cents(args.budget) : null, sortMode: args.sort_mode }));
      return { id: d.list.id, name: d.list.name, archived: d.list.archived };
    },
  },
  {
    name: 'delete_list', title: 'Liste löschen',
    description: 'Liste endgültig löschen (als Besitzer) oder verlassen (als Mitglied). Vorher nachfragen.',
    inputSchema: obj({ list_id: LIST }, ['list_id']), scope: 'write', destructive: true,
    run: async (_a, args, c) => rest(c, 'DELETE', `/api/lists/${enc(args.list_id)}`),
  },
  {
    name: 'apply_template', title: 'Vorlage übernehmen',
    description: 'Artikel einer anderen Liste (z. B. einer Vorlage "Wocheneinkauf") auf diese Liste setzen.',
    inputSchema: obj({ list_id: str('Zielliste'), source_list_id: str('Vorlage bzw. Quellliste'), only_open: bool('nur offene Artikel der Quelle') }, ['list_id', 'source_list_id']), scope: 'write',
    run: async (_a, args, c) => rest(c, 'POST', `/api/lists/${enc(args.list_id)}/apply`, { sourceListId: String(args.source_list_id), onlyOpen: args.only_open }),
  },
  {
    name: 'get_list_activity', title: 'Aktivität einer Liste',
    description: 'Wer hat zuletzt was auf der Liste gemacht (hinzugefügt, abgehakt, beigetreten …), neueste zuerst.',
    inputSchema: obj({ list_id: LIST, limit: num('max. Einträge (Standard 30, höchstens 80)') }, ['list_id']), scope: 'read',
    run: async (_a, args, c) => ({ activity: ((await rest(c, 'GET', `/api/lists/${enc(args.list_id)}/activity`)).activity as any[]).slice(0, Math.min(Number(args.limit) || 30, 80)).map((x) => ({ type: x.type, who: x.userName, item: x.payload?.name ?? x.payload?.items, at: new Date(x.createdAt).toISOString() })) }),
  },
  {
    name: 'get_list_history', title: 'Gekauft auf dieser Liste',
    description: 'Kaufverlauf einer einzelnen Liste (neueste zuerst) mit Preis und wer gekauft hat. Für alle Listen: get_purchase_history.',
    inputSchema: obj({ list_id: LIST, limit: num('max. Einträge (Standard 50, höchstens 300)') }, ['list_id']), scope: 'read',
    run: async (_a, args, c) => ({ purchases: ((await rest(c, 'GET', `/api/lists/${enc(args.list_id)}/history`)).purchases as any[]).slice(0, Math.min(Number(args.limit) || 50, 300)).map((p) => ({ name: p.name, spec: p.spec, price: p.priceCents != null ? p.priceCents / 100 : null, who: p.userName, at: new Date(p.purchasedAt).toISOString() })) }),
  },
  {
    name: 'notify_list', title: 'Mitglieder benachrichtigen',
    description: 'Mitglieder einer Liste benachrichtigen: going (ich gehe einkaufen), done (Einkauf erledigt), add_request (fehlt noch was?), message (eigener Text).',
    inputSchema: obj({ list_id: LIST, type: { type: 'string', enum: ['going', 'done', 'add_request', 'changed', 'message'] }, message: str('Text bei type=message') }, ['list_id', 'type']), scope: 'write',
    run: async (a, args, c) => notifyMembers(c.env, a.user, String(args.list_id), args.type, args.message ? String(args.message).slice(0, 200) : undefined),
  },

  // ---------- Artikel ----------
  {
    name: 'quick_add', title: 'Schnell hinzufügen',
    description: 'Artikel per Freitext hinzufügen, ohne vorher die Liste zu suchen: list per Name oder ID, ohne list die Standardliste. Versteht "2 kg Äpfel, Milch und Brot". Antwortet mit einem vorlesbaren Satz.',
    inputSchema: obj({ text: str('Freitext mit einem oder mehreren Artikeln'), list: str('Name oder ID der Liste (optional)') }, ['text']), scope: 'write',
    run: async (_a, args, c) => rest(c, 'POST', '/api/add', defined({ text: String(args.text), list: args.list ? String(args.list) : undefined })),
  },
  {
    name: 'add_items', title: 'Artikel hinzufügen',
    description: 'Artikel hinzufügen. Versteht Freitext wie "2 kg Äpfel, 3x Milch fettarm und Brot" und erkennt Katalogartikel, Mengen und Angaben automatisch.',
    inputSchema: obj({ list_id: LIST, items: arr('einzelne Einträge, z. B. ["2 kg Äpfel", "Milch fettarm"]'), text: str('alternativ: Freitext mit mehreren Artikeln') }, ['list_id']), scope: 'write',
    run: async (a, args, c) => {
      const { matcher } = await loadCatalog(c.env);
      const input = [...(Array.isArray(args.items) ? args.items.map(String) : []), ...(args.text ? [String(args.text)] : [])].join('\n');
      const parsed = parseInput(input, matcher).slice(0, 100);
      if (!parsed.length) throw new HttpError(400, 'empty', 'Keine Artikel angegeben');
      const added = await addItems(c.env, a.user, String(args.list_id), parsed.map((p) => ({ name: p.name, catalogId: p.item?.id ?? null, icon: p.item?.i ?? p.hint?.i ?? null, category: p.item?.c ?? p.hint?.c ?? null, spec: p.spec })), 'mcp');
      return { added: added.map((i) => ({ id: i.id, name: i.name, spec: i.spec, category: i.category })) };
    },
  },
  {
    name: 'update_item', title: 'Artikel ändern',
    description: 'Einen Artikel ändern: Name, Angabe (Menge/Sorte), Kategorie, Fälligkeit, Preis, Wiederholung, Vorratsstand. quantity_change erhöht/verringert die Stückzahl (z. B. +1). Nur übergebene Felder ändern sich; leere Zeichenkette bzw. null löscht Fälligkeit, Preis oder Wiederholung.',
    inputSchema: obj({
      list_id: LIST, item: str('Artikel-ID oder Name'), name: str('neuer Name'), spec: str('Angabe, z. B. "2 kg" oder "fettarm"'), category: str('Kategorie-ID (Bereich)'),
      due: str('fällig ab JJJJ-MM-TT (vorher ausgeblendet)'), price: num('Preis in Euro'), recur_days: num('alle N Tage wiederkehrend'),
      stock: num('Vorrat: 0 leer, 1 wenig, 2 genug, 3 voll (nur Vorratslisten)'), quantity_change: num('Stückzahl ändern, −20 bis +20'),
    }, ['list_id', 'item']), scope: 'write',
    run: async (a, args, c) => {
      const listId = String(args.list_id);
      const it = await needItem(c, a, listId, String(args.item));
      const nul = (v: unknown) => (v === '' || v === null ? null : v);
      const patch = defined({ name: args.name, spec: args.spec, category: args.category, dueDate: args.due === undefined ? undefined : nul(args.due), priceCents: args.price === undefined ? undefined : cents(nul(args.price)), recurDays: args.recur_days === undefined ? undefined : nul(args.recur_days), stock: args.stock });
      let out: any = it;
      if (Object.keys(patch).length) out = (await rest(c, 'PATCH', `/api/lists/${enc(listId)}/items/${enc(it.id)}`, patch)).item;
      if (Number(args.quantity_change)) out = (await rest(c, 'POST', `/api/lists/${enc(listId)}/items/${enc(it.id)}/quantity`, { delta: Math.trunc(Number(args.quantity_change)) })).item ?? out;
      return { item: itemOut(out) };
    },
  },
  {
    name: 'remove_items', title: 'Artikel löschen',
    description: 'Artikel von der Liste löschen (per ID oder Name).',
    inputSchema: obj({ list_id: LIST, items: arr('Artikel-IDs oder Namen') }, ['list_id', 'items']), scope: 'write', destructive: true,
    run: async (a, args, c) => {
      const removed: string[] = [];
      const missing: string[] = [];
      for (const ref of (args.items ?? []).map(String).slice(0, 100)) {
        const it = await findItem(c, a, String(args.list_id), ref);
        if (!it) { missing.push(ref); continue; }
        await deleteItem(c.env, a.user, String(args.list_id), it.id);
        removed.push(it.name);
      }
      return { removed, missing };
    },
  },
  {
    name: 'complete_item', title: 'Artikel abhaken',
    description: 'Einen Artikel als gekauft abhaken (oder mit reopen=true zurück auf die Liste). Für mehrere: complete_items.',
    inputSchema: obj({ list_id: LIST, item: str('Artikel-ID oder Name'), reopen: bool('zurück auf die Liste') }, ['list_id', 'item']), scope: 'write',
    run: async (a, args, c) => {
      const it = await needItem(c, a, String(args.list_id), String(args.item));
      await setItemStatus(c.env, a.user, String(args.list_id), it.id, args.reopen ? 'open' : 'done');
      return { item: it.name, status: args.reopen ? 'open' : 'done' };
    },
  },
  {
    name: 'complete_items', title: 'Mehrere abhaken',
    description: 'Mehrere Artikel auf einmal abhaken (items) oder alle offenen (all=true); mit reopen=true zurück auf die Liste. clear_done=true räumt stattdessen die erledigten Artikel weg (Einkauf abschließen).',
    inputSchema: obj({ list_id: LIST, items: arr('Artikel-IDs oder Namen'), all: bool('alle offenen abhaken'), reopen: bool('zurück auf die Liste'), clear_done: bool('erledigte entfernen') }, ['list_id']), scope: 'write',
    run: async (a, args, c) => {
      const listId = String(args.list_id);
      const path = `/api/lists/${enc(listId)}/bulk`;
      if (args.clear_done) { await rest(c, 'POST', path, { action: 'clear_recent' }); return { ok: true, action: 'clear_done' }; }
      if (args.all) { await rest(c, 'POST', path, { action: 'complete_all' }); return { ok: true, action: 'complete_all' }; }
      const ids: string[] = []; const missing: string[] = [];
      for (const ref of (Array.isArray(args.items) ? args.items : []).map(String).slice(0, 200)) { const it = await findItem(c, a, listId, ref); if (it) ids.push(it.id); else missing.push(ref); }
      if (ids.length) await rest(c, 'POST', path, { action: args.reopen ? 'reopen_ids' : 'complete_ids', ids });
      return { changed: ids.length, missing };
    },
  },
  {
    name: 'search_catalog', title: 'Katalog durchsuchen',
    description: 'Im Artikelkatalog suchen (tolerant gegenüber Tippfehlern, Synonymen, Plural, Dialekt).',
    inputSchema: obj({ query: str('Suchbegriff'), limit: num('max. Treffer (Standard 10)') }, ['query']), scope: 'read',
    run: async (_a, args, c) => {
      const { matcher } = await loadCatalog(c.env);
      return matcher.search(String(args.query), Math.min(Number(args.limit) || 10, 50)).map((r) => ({ id: r.item.id, de: r.item.de, en: r.item.en, category: r.item.c, score: Math.round(r.score * 100) / 100 }));
    },
  },

  // ---------- Statistik, Preise, Kassenbon ----------
  {
    name: 'get_stats', title: 'Einkaufsstatistik',
    description: 'Statistiken über das Einkaufsverhalten: Gesamtkäufe, Ausgaben, häufigste Artikel, Bereiche, Monate, Wochentage, Läden, Budgets, Artikel pro Einkauf. Grundlage, um eine fertige Einkaufsliste zu bauen. / Shopping statistics.',
    inputSchema: obj({ days: num('Zeitraum in Tagen (Standard 365)') }), scope: 'read',
    run: async (a, args, c) => fullStats(c.env, a.user.id, Math.min(Math.max(Number(args.days) || 365, 7), 3650)),
  },
  {
    name: 'get_purchase_history', title: 'Kaufverlauf',
    description: 'Kaufverlauf aller Listen (neueste zuerst) mit Name, Angabe, Bereich, Preis, Laden und Zeit.',
    inputSchema: obj({ days: num('Zeitraum in Tagen (Standard 90)'), limit: num('max. Einträge (Standard 200, höchstens 2000)') }), scope: 'read',
    run: async (a, args, c) => ({ purchases: await purchaseHistory(c.env, a.user.id, Math.min(Math.max(Number(args.days) || 90, 1), 3650), Number(args.limit) || 200) }),
  },
  {
    name: 'get_repurchase_suggestions', title: 'Bald wieder fällig',
    description: 'Artikel, die voraussichtlich bald wieder gebraucht werden, mit Vertrauen (0 bis 1), Muster (weekly, regular, alternating) und Begründung. Liefert in den ersten Wochen bewusst nichts (learning=true). Offene Artikel sind ausgenommen. Gute Basis für eine fertige Einkaufsliste mit add_items.',
    inputSchema: obj({ limit: num('max. Vorschläge (Standard 8)'), min_confidence: num('Mindest-Vertrauen 0 bis 1 (Standard 0,5)') }), scope: 'read',
    run: async (a, args, c) => repurchase(c.env, a.user.id, { limit: Number(args.limit) || undefined, minConfidence: Number(args.min_confidence) || undefined }),
  },
  {
    name: 'get_prices', title: 'Preise eines Artikels',
    description: 'Zuletzt bezahlter Preis eines Artikels je Laden (aus Kassenbons und Eingaben). Preise in Cent.',
    inputSchema: obj({ name: str('Artikelname') }, ['name']), scope: 'read',
    run: async (_a, args, c) => rest(c, 'GET', '/api/prices', undefined, { name: args.name }),
  },
  {
    name: 'get_price_trends', title: 'Preisentwicklung',
    description: 'Wie sich Preise häufig gekaufter Artikel im Zeitraum entwickelt haben (teurer/billiger). Preise in Cent.',
    inputSchema: obj({ days: num('Zeitraum 7 bis 365 Tage (Standard 90)') }), scope: 'read',
    run: async (_a, args, c) => rest(c, 'GET', '/api/prices/trends', undefined, { days: args.days }),
  },
  {
    name: 'compare_stores', title: 'Wo ist es günstiger?',
    description: 'Artikel mit Preisen aus mindestens zwei Läden, sortiert nach möglicher Ersparnis: günstigster Laden und Preis je Laden. Preise in Cent.',
    inputSchema: obj({ limit: num('max. Artikel (Standard 10)') }), scope: 'read',
    run: async (_a, args, c) => rest(c, 'GET', '/api/prices/compare', undefined, { limit: args.limit }),
  },
  {
    name: 'search_receipts', title: 'Bons suchen',
    description: 'Bon-Ablage durchsuchen (alle Kassenbons und Rechnungen, nicht nur Lebensmittel; hasFile=false: ohne Original, mit attach_receipt_file nachreichen): q sucht in Händler, Positionen und Notiz („Wann habe ich den Föhn gekauft?“), kind filtert (groceries = Lebensmittel, other = Sonstiges, warranty = mit laufender Umtausch-/Garantiefrist), from/to den Zeitraum. Beträge in Cent, neueste zuerst.',
    inputSchema: obj({ q: str('Suchtext (optional)'), kind: { type: 'string', enum: ['groceries', 'other', 'warranty'] }, from: DAY, to: DAY, limit: num('max. Bons (Standard 30)'), offset: num('überspringen (Blättern)') }), scope: 'read',
    run: async (_a, args, c) => rest(c, 'GET', '/api/receipts', undefined, { q: args.q, kind: args.kind, from: args.from, to: args.to, limit: args.limit, offset: args.offset }),
  },
  {
    name: 'list_receipts', title: 'Einkäufe mit Kassenbon',
    description: 'Neueste Bons der Ablage (Datum, Händler, Summe in Cent, Positionen, Fristen). Suchen und filtern: search_receipts.',
    inputSchema: obj({ limit: num('max. Bons (Standard 30)') }), scope: 'read',
    run: async (_a, args, c) => rest(c, 'GET', '/api/receipts', undefined, { limit: args.limit }),
  },
  {
    name: 'get_receipt', title: 'Bon ansehen',
    description: 'Ein Bon mit allen Positionen (ID aus search_receipts). include_image=true liefert das Original-Foto mit (PDF als Datei), z. B. um Positionen nachzulesen.',
    inputSchema: obj({ receipt_id: str('ID des Bons'), include_image: bool('Original mitliefern') }, ['receipt_id']), scope: 'read',
    run: async (a, args, c) => {
      const d: any = await rest(c, 'GET', `/api/receipts/${enc(args.receipt_id)}`);
      if (!args.include_image || !d.hasFile) return d;
      const file = await fileOf(c, a, String(args.receipt_id));
      return { ...d, mcpContent: [file.mime === 'application/pdf'
        ? { type: 'resource', resource: { uri: `kiepe://receipt/${d.id}/file`, mimeType: file.mime, blob: file.data } }
        : { type: 'image', mimeType: file.mime, data: file.data }] };
    },
  },
  {
    name: 'save_receipt', title: 'Bon ablegen',
    description: 'Kassenbon oder Rechnung in der Bon-Ablage speichern, ohne Kiepe-KI: Lies den Bon selbst und gib merchant, date, total und lines an; das Foto/PDF (image_base64) wird als Original abgelegt (ohne R2 höchstens ca. 1,2 MB). kind "groceries" (Supermarkt, Standard) zählt in Preisen, Kaufverlauf und Statistik; "other" (Drogerie-Nonfood, Elektronik, Baumarkt, Kleidung …) nur in der Ablage, mit return_until/warranty_until für Erinnerungen. external_id (z. B. Bon-Nummer aus einer Händler-App) verhindert Doppelte. Auch alte, vergessene Bons einfach mit ihrem Datum ablegen. Mit list_id und Abhaken lieber apply_receipt.',
    inputSchema: obj({
      merchant: str('Händler, z. B. "Kaufland"'), date: DAY, total: num('Endbetrag in Euro'), kind: { type: 'string', enum: ['groceries', 'other'] },
      lines: { type: 'array', description: 'Positionen (optional), alle Zeilen wie auf dem Bon, auch Rabatt (negativ), Pfand und Pfandrückgabe (negativ): Kiepe verrechnet sie selbst', items: BON_LINE },
      image_base64: str('Foto (JPEG/PNG/WebP) oder PDF als Base64 oder data:-URL (optional)'),
      return_until: DAY, warranty_until: DAY, note: str('Notiz, z. B. "Föhn für Lisa"'), external_id: str('eindeutige Bon-ID der Quelle (optional)'),
    }, ['merchant', 'date']), scope: 'write',
    run: async (_a, args, c) => {
      let file: string | undefined;
      if (args.image_base64) {
        const raw = String(args.image_base64);
        file = raw.startsWith('data:') ? raw : `data:${raw.startsWith('JVBER') ? 'application/pdf' : raw.startsWith('iVBOR') ? 'image/png' : raw.startsWith('UklGR') ? 'image/webp' : 'image/jpeg'};base64,${raw}`;
      }
      const lines = (Array.isArray(args.lines) ? args.lines : []).slice(0, 300).map(bonLine);
      return rest(c, 'POST', '/api/receipts', defined({
        merchant: args.merchant ? String(args.merchant).slice(0, 80) : undefined, date: args.date, totalCents: cents(args.total) ?? undefined, kind: args.kind,
        lines, file, returnUntil: args.return_until, warrantyUntil: args.warranty_until, note: args.note ? String(args.note).slice(0, 500) : undefined,
        externalId: args.external_id ? String(args.external_id) : undefined, source: 'mcp',
      }));
    },
  },
  {
    name: 'update_receipt', title: 'Bon bearbeiten',
    description: 'Angaben eines Bons ändern: Händler, Datum, Summe, Art (groceries/other; Wechsel nimmt Preise und Kaufverlauf heraus oder fügt sie hinzu), Umtausch-/Garantiefrist (leerer Text entfernt sie), Notiz.',
    inputSchema: obj({ receipt_id: str('ID des Bons'), merchant: str('Händler'), date: DAY, total: num('Endbetrag in Euro'), kind: { type: 'string', enum: ['groceries', 'other'] }, return_until: str('JJJJ-MM-TT oder leer'), warranty_until: str('JJJJ-MM-TT oder leer'), note: str('Notiz') }, ['receipt_id']), scope: 'write',
    run: async (_a, args, c) => rest(c, 'PATCH', `/api/receipts/${enc(args.receipt_id)}`, defined({
      merchant: args.merchant, date: args.date, totalCents: args.total === undefined ? undefined : cents(args.total) ?? undefined, kind: args.kind, note: args.note,
      returnUntil: args.return_until === undefined ? undefined : (args.return_until || null), warrantyUntil: args.warranty_until === undefined ? undefined : (args.warranty_until || null),
    })),
  },
  {
    name: 'attach_receipt_file', title: 'Original an Bon hängen',
    description: 'Foto oder PDF an einen schon gespeicherten Bon hängen (z. B. Bon ohne Anhang aus search_receipts, oder nachgereichtes Original); ein vorhandenes Original wird ersetzt. Ohne R2 höchstens ca. 1,2 MB.',
    inputSchema: obj({ receipt_id: str('ID des Bons'), image_base64: str('Foto (JPEG/PNG/WebP) oder PDF als Base64 oder data:-URL') }, ['receipt_id', 'image_base64']), scope: 'write',
    run: async (_a, args, c) => {
      const raw = String(args.image_base64);
      const file = raw.startsWith('data:') ? raw : `data:${raw.startsWith('JVBER') ? 'application/pdf' : raw.startsWith('iVBOR') ? 'image/png' : raw.startsWith('UklGR') ? 'image/webp' : 'image/jpeg'};base64,${raw}`;
      return rest(c, 'PUT', `/api/receipts/${enc(args.receipt_id)}/file`, { file });
    },
  },
  {
    name: 'set_receipt_lines', title: 'Bon-Positionen setzen',
    description: 'Alle Positionen eines Bons ersetzen, z. B. nachdem du einen in der App nur abgelegten Bon gelesen hast (get_receipt mit include_image). Bei Lebensmittel-Bons werden Preise und Kaufverlauf neu aufgebaut.',
    inputSchema: obj({ receipt_id: str('ID des Bons'), lines: { type: 'array', items: BON_LINE } }, ['receipt_id', 'lines']), scope: 'write',
    run: async (_a, args, c) => rest(c, 'PUT', `/api/receipts/${enc(args.receipt_id)}/lines`, { lines: (Array.isArray(args.lines) ? args.lines : []).slice(0, 300).map(bonLine) }),
  },
  {
    name: 'get_receipt_summary', title: 'Ausgaben (Haushaltsbuch)',
    description: 'Ausgaben aller Bons der Ablage je Monat (getrennt nach Lebensmittel/Sonstiges) und je Händler, in Cent; dazu die Zahl der Bons mit laufender Frist.',
    inputSchema: obj({ months: num('Monate (Standard 12, höchstens 24)') }), scope: 'read',
    run: async (_a, args, c) => rest(c, 'GET', '/api/receipts/summary', undefined, { months: args.months }),
  },
  {
    name: 'delete_receipt', title: 'Bon löschen',
    description: 'Bon aus der Ablage löschen, samt Original, Preisen und Kaufverlauf (z. B. doppelt oder falsch übernommen). Abgehakte Artikel bleiben abgehakt. Vorher nachfragen.',
    inputSchema: obj({ receipt_id: str('ID des Bons') }, ['receipt_id']), scope: 'write', destructive: true,
    run: async (_a, args, c) => rest(c, 'DELETE', `/api/receipts/${enc(args.receipt_id)}`),
  },
  {
    name: 'scan_receipt', title: 'Kassenbon lesen',
    description: 'Foto eines Kassenbons lesen (Kiepe-KI) und den Positionen der Liste zuordnen. Speichert nichts; Ergebnis prüfen und mit apply_receipt übernehmen. Verbraucht Workers-AI-Kontingent der Kiepe: Kannst du das Bild selbst lesen, lieber direkt apply_receipt nutzen.',
    inputSchema: obj({ list_id: LIST, image_base64: str('JPEG/PNG/WebP als Base64 oder data:-URL, höchstens ca. 3 MB'), store_id: str('Laden (optional)') }, ['list_id', 'image_base64']), scope: 'write',
    run: async (_a, args, c) => {
      const raw = String(args.image_base64);
      const image = raw.startsWith('data:') ? raw : `data:image/jpeg;base64,${raw}`;
      return rest(c, 'POST', `/api/lists/${enc(args.list_id)}/receipt`, defined({ image, storeId: args.store_id }));
    },
  },
  {
    name: 'apply_receipt', title: 'Kassenbon übernehmen',
    description: 'Kassenbon übernehmen, den du selbst gelesen hast (kostet keine Kiepe-KI): Preise speichern und passende Artikel der Liste abhaken. Gib name wie auf dem Bon und price an; item (Artikel der Liste, ID oder Name) ist optional, ohne item ordnet Kiepe selbst zu (wie in der App, versteht Bon-Kürzel wie "H-MILCH 1,5% 1L"). Sichere Zuordnungen werden abgehakt, unsichere nur gemeldet (status "unsicher"): dann nachfragen und mit item erneut senden. preview=true zeigt die Zuordnung, ohne etwas zu speichern. Die Antwort sagt pro Zeile, wohin sie ging. Ein Bon wird ein Einkauf mit Datum (date vom Bon angeben!) und Laden; jede Zeile zählt im Kaufverlauf, in der Statistik und für „bald wieder fällig“. Derselbe Bon zweimal wird erkannt (duplicate=true). Vergessene ältere Bons lassen sich jederzeit nachtragen (date angeben): Ist der Bon älter als 2 Tage, wird nichts auf der Liste abgehakt, er zählt aber mit seinem Datum in Kaufverlauf und Statistik. Die Liste ist für die Preise egal, aber nur Artikel dieser Liste werden abgehakt. Alle Zeilen mitschicken, auch Rabatte (negativ), Pfand und Pfandrückgabe: Kiepe zieht Rabatte vom Produkt darüber ab und zählt Pfand, Rabatte und Tüten nie als Kauf. Den Bon-Text nicht umschreiben; stattdessen pro Zeile article = das Wort, das der Nutzer auf den Zettel schreiben würde („Wasser“, „Aufschnitt“, „Nutella“ auch für die Eigenmarke). preview=true liefert dazu vocabulary, die schon bekannten Wörter: die bevorzugt verwenden.',
    inputSchema: obj({
      list_id: LIST,
      lines: { type: 'array', description: 'Positionen', items: obj({ name: str('Text auf dem Bon'), price: num('Preis in Euro (Gesamtpreis der Zeile, Rabatt/Pfandrückgabe negativ)'), item: str('Artikel der Liste, ID oder Name (optional)'), article: ARTICLE, product: PRODUCT, clean_name: str('veraltet, wie product'), check: bool('abhaken (Standard true)'), quantity: num('Anzahl') }, ['name', 'price']) },
      store_id: str('Laden (optional, sonst der Laden der Liste)'), date: DAY, preview: bool('nur zeigen, nichts speichern'), image_base64: str('Foto des Bons als Base64 oder data:-URL, wird als Original in der Bon-Ablage gespeichert (optional)'),
    }, ['list_id', 'lines']), scope: 'write',
    run: async (a, args, c) => {
      const listId = String(args.list_id);
      const d = await listDetail(c.env, a.user.id, listId);
      const recent = Date.now() - 6 * 3600_000;
      const items = d.items.filter((i) => i.status === 'open' || (i.doneAt ?? 0) > recent);
      const byRef = (ref: string) => { const n = normalize(ref); return items.find((i) => i.id === ref) ?? items.find((i) => normalize(i.name) === n && i.status === 'open') ?? items.find((i) => normalize(i.name) === n); };
      const input = (Array.isArray(args.lines) ? args.lines : []).slice(0, 150).map((l: any) => {
        const text = String(l.name ?? '').slice(0, 120);
        const price = cents(l.price) ?? 0;
        const product = String(l.product ?? l.clean_name ?? '').slice(0, 120);
        return { text, price, ref: l.item ? String(l.item) : '', product, article: l.article ? String(l.article).slice(0, 80) : '', check: l.check !== false, quantity: l.quantity ? Math.round(Number(l.quantity)) : undefined, kind: classifyLine(product || text, price) };
      });
      // Wörter, die die Liste oder der Assistent nennt, zählen auch für die Zuordnung zu Listeneinträgen
      // 1. ausdrücklich angegebene Artikel
      const used = new Set<string>();
      const picked = input.map((l: any) => { if (l.kind !== 'product') return undefined; const it = l.ref ? byRef(l.ref) : l.article ? byRef(l.article) : undefined; if (it && !used.has(it.id)) { used.add(it.id); return it; } return undefined; });
      // 2. Rest wie in der App zuordnen (ohne KI), nur unter den noch freien Artikeln; Rabatt, Pfand, Tüten nie
      const rest_ = input.map((l: any, i: number) => ({ l, i })).filter((x: any) => !picked[x.i] && x.l.kind === 'product');
      const { matcher } = await loadCatalog(c.env);
      const free = items.filter((i) => !used.has(i.id)).map((i) => ({ id: i.id, name: i.name, catalog_id: i.catalogId ?? null, status: i.status }));
      const auto = matchReceipt(rest_.map((x: any) => ({ text: x.l.ref || x.l.article || x.l.product || x.l.text, priceCents: x.l.price })), free, matcher);
      const KIND: Record<string, string> = { discount: 'Rabatt (wird vom Produkt darüber abgezogen)', deposit: 'Pfand', deposit_return: 'Pfandrückgabe', bag: 'Tüte', other: 'kein Produkt' };
      const result: any[] = input.map((l: any, i: number) => ({
        bon: l.text, price: l.price / 100, item: picked[i]?.name ?? null, itemId: picked[i]?.id,
        status: l.kind !== 'product' ? KIND[l.kind] : picked[i] ? 'angegeben' : 'nicht zugeordnet',
        product: l.product || l.text, article: picked[i]?.name ?? (l.article || null), check: l.check && !!picked[i],
      }));
      rest_.forEach((x: any, k: number) => {
        const m = auto[k]; const r = result[x.i];
        if (!m || !m.itemId) return; // Katalog-Treffer ohne Listeneintrag: kein Wort raten, das macht Kiepe streng selbst
        if (m.confidence >= 0.8) { r.item = m.name; r.itemId = m.itemId; r.status = 'erkannt'; r.check = x.l.check; r.article = m.name; }
        else { r.status = 'unsicher'; r.vielleicht = m.name; }
      });
      const out = result.map(({ itemId: _i, ...r }) => r);
      if (args.preview) {
        const arts = await loadArticles(c.env, await scopesOf(c.env, a.user.id));
        return { preview: true, lines: out, vocabulary: [...new Set([...arts.byId.values()].map((x) => x.name))].sort((x, y) => x.localeCompare(y, 'de')).slice(0, 400) };
      }
      const lines = result.map((r: any, i: number) => defined({
        itemId: r.status === 'unsicher' ? undefined : r.itemId, name: (r.status === 'unsicher' ? null : r.item) || input[i].article || input[i].product || input[i].text,
        raw: input[i].text, product: input[i].product || input[i].text, article: input[i].article || undefined,
        priceCents: input[i].price, check: r.status !== 'unsicher' && r.check, quantity: input[i].quantity,
      }));
      if (!lines.length) throw new HttpError(400, 'empty', 'Keine Positionen angegeben');
      const raw = args.image_base64 ? String(args.image_base64) : '';
      const file = raw ? (raw.startsWith('data:') ? raw : `data:${raw.startsWith('iVBOR') ? 'image/png' : 'image/jpeg'};base64,${raw}`) : undefined;
      const res = await rest(c, 'POST', `/api/lists/${enc(listId)}/receipt/apply`, defined({ lines, storeId: args.store_id, date: args.date, file }));
      return { ...res, lines: out };
    },
  },

  // ---------- Meine Artikel (eigene Wörter und ihre Produkte) ----------
  {
    name: 'get_articles', title: 'Meine Artikel',
    description: 'Wortschatz des Nutzers: eigene Wörter (wie auf dem Einkaufszettel, z. B. "Wasser") mit den Produkten vom Kassenbon, die dazugehören (Laden, Käufe, letzter Preis in Cent, Quelle: manual/list/ai/catalog). Bald wieder nötig, Preise und Statistik rechnen mit diesen Wörtern. Vor apply_receipt nützlich, um article passend zu wählen.',
    inputSchema: obj({}), scope: 'read',
    run: async (a, _args, c) => ({ articles: await listArticles(c.env, a.user.id) }),
  },
  {
    name: 'list_unassigned_products', title: 'Produkte ohne Wort',
    description: 'Produkte von Kassenbons, die mehrmals gekauft wurden, aber noch kein eigenes Wort haben (wichtigste zuerst). include_guesses=true zeigt auch automatische Katalog-Zuordnungen (suggestion). Mit assign_products zuordnen; im Zweifel den Nutzer fragen, wie er es aufschreibt.',
    inputSchema: obj({ include_guesses: bool('auch automatische Zuordnungen prüfen'), min_purchases: num('mindestens so oft gekauft (Standard 2)'), limit: num('max. Produkte (Standard 50)') }), scope: 'read',
    run: async (a, args, c) => ({ products: await unassignedProducts(c.env, a.user.id, { includeCatalog: !!args.include_guesses, minPurchases: Number(args.min_purchases) || 2, limit: Number(args.limit) || 50 }) }),
  },
  {
    name: 'assign_products', title: 'Produkte zuordnen',
    description: 'Produkte (IDs aus list_unassigned_products oder get_articles) einem eigenen Wort zuordnen, z. B. "Saskia Mineralwasser medium" und "Saskia still" zu "Wasser". Gilt rückwirkend für Verlauf, Preise und Vorschläge und für alle künftigen Bons. Gibt es das Wort noch nicht, wird es angelegt. Zählt wie eine Entscheidung des Nutzers (wird nie automatisch überschrieben).',
    inputSchema: obj({ product_ids: arr('Produkt-IDs'), word: str('das eigene Wort') }, ['product_ids', 'word']), scope: 'write',
    run: async (a, args, c) => {
      const ids = (Array.isArray(args.product_ids) ? args.product_ids : [args.product_ids]).map(String).filter(Boolean).slice(0, 200);
      if (!ids.length || !String(args.word ?? '').trim()) throw new HttpError(400, 'bad_request', 'product_ids und word angeben');
      return assignProducts(c.env, a.user.id, ids, String(args.word).trim().slice(0, 80));
    },
  },
  {
    name: 'rename_article', title: 'Wort umbenennen',
    description: 'Eigenes Wort umbenennen (ID aus get_articles). Der alte Name bleibt als Schreibvariante erhalten. Gibt es den neuen Namen schon, werden beide zusammengelegt.',
    inputSchema: obj({ article_id: str('ID des Worts'), name: str('neuer Name') }, ['article_id', 'name']), scope: 'write',
    run: async (a, args, c) => renameArticle(c.env, a.user.id, String(args.article_id), String(args.name ?? '').trim().slice(0, 80)),
  },
  {
    name: 'merge_articles', title: 'Wörter zusammenlegen',
    description: 'Mehrere eigene Wörter zu einem zusammenlegen (z. B. "Mineralwasser" in "Wasser"): Produkte wandern mit, die alten Namen bleiben als Schreibvarianten.',
    inputSchema: obj({ from_ids: arr('IDs der Wörter, die aufgehen'), into_id: str('ID des Worts, das bleibt') }, ['from_ids', 'into_id']), scope: 'write',
    run: async (a, args, c) => mergeArticles(c.env, a.user.id, (Array.isArray(args.from_ids) ? args.from_ids : [args.from_ids]).map(String).slice(0, 50), String(args.into_id)),
  },

  // ---------- Läden ----------
  {
    name: 'list_stores', title: 'Läden anzeigen',
    description: 'Eigene Läden mit Reihenfolge der Gänge (Bereiche), nach der Listen im Einkaufsmodus sortiert werden.',
    inputSchema: obj({}), scope: 'read',
    run: async (_a, _args, c) => rest(c, 'GET', '/api/stores'),
  },
  {
    name: 'create_store', title: 'Laden anlegen',
    description: 'Laden anlegen, optional mit Reihenfolge der Gänge als Liste von Kategorie-IDs. Ohne Reihenfolge lernt Kiepe sie beim Einkaufen.',
    inputSchema: obj({ name: str('Name, z. B. "Rewe Hauptstraße"'), section_order: arr('Kategorie-IDs in Laufreihenfolge') }, ['name']), scope: 'write',
    run: async (_a, args, c) => rest(c, 'POST', '/api/stores', { name: String(args.name), sectionOrder: Array.isArray(args.section_order) ? args.section_order.map(String) : [] }),
  },
  {
    name: 'update_store', title: 'Laden ändern',
    description: 'Laden umbenennen, Gänge-Reihenfolge setzen oder das Mitlernen beim Einkaufen ein-/ausschalten. forget_learned=true vergisst die gelernte Reihenfolge.',
    inputSchema: obj({ store_id: str('ID des Ladens'), name: str('neuer Name'), section_order: arr('Kategorie-IDs in Laufreihenfolge'), learn: bool('Reihenfolge beim Einkaufen mitlernen'), forget_learned: bool('gelernte Reihenfolge vergessen') }, ['store_id']), scope: 'write',
    run: async (_a, args, c) => {
      const id = enc(args.store_id);
      const patch = defined({ name: args.name, sectionOrder: Array.isArray(args.section_order) ? args.section_order.map(String) : undefined, learn: args.learn });
      if (Object.keys(patch).length) await rest(c, 'PATCH', `/api/stores/${id}`, patch);
      if (args.forget_learned) await rest(c, 'DELETE', `/api/stores/${id}/learned`);
      return { ok: true };
    },
  },
  {
    name: 'delete_store', title: 'Laden löschen',
    description: 'Laden löschen (Listen verlieren die Zuordnung).',
    inputSchema: obj({ store_id: str('ID des Ladens') }, ['store_id']), scope: 'write', destructive: true,
    run: async (_a, args, c) => rest(c, 'DELETE', `/api/stores/${enc(args.store_id)}`),
  },

  // ---------- Icons ----------
  {
    name: 'get_icon_style', title: 'Icon-Stilvorlage',
    description: 'Design-Vorlage für Kiepe-Icons (Format, Farben, Stilregeln, Beispiel-SVG). Vor create_icon aufrufen und im Kiepe-Stil zeichnen, außer die Nutzerin oder der Nutzer will ausdrücklich einen anderen Stil.',
    inputSchema: obj({}), scope: 'read',
    run: async () => ICON_STYLE,
  },
  {
    name: 'create_icon', title: 'Icon anlegen',
    description: 'Eigenes Icon anlegen oder hochladen und einem Artikel zuordnen. Entweder svg (Text, bereinigt, höchstens 40 KB) oder png_base64/webp_base64/jpeg_base64 (höchstens 150 KB, am besten 256x256, der Server verkleinert nicht). Mit for_item (Artikelname) nutzt Kiepe das Icon künftig automatisch für diesen Artikel und setzt es bei offenen Artikeln mit gleichem Namen.',
    inputSchema: obj({ label: str('Anzeigename des Icons'), for_item: str('Artikelname, für den das Icon gilt (z. B. "Hafermilch")'), svg: str('SVG-Quelltext'), png_base64: str('PNG als Base64'), webp_base64: str('WebP als Base64'), jpeg_base64: str('JPEG als Base64') }, ['label']), scope: 'write',
    run: async (a, args, c) => createIcon(c.env, a.user.id, { label: String(args.label ?? args.for_item ?? ''), forName: args.for_item ? String(args.for_item) : null, svg: args.svg ? String(args.svg) : undefined, base64: args.png_base64 || args.webp_base64 || args.jpeg_base64 ? String(args.png_base64 || args.webp_base64 || args.jpeg_base64) : undefined, source: 'mcp' }),
  },
  {
    name: 'list_icons', title: 'Eigene Icons',
    description: 'Eigene Icons des Kontos mit Zuordnung zu Artikeln.',
    inputSchema: obj({}), scope: 'read',
    run: async (a, _args, c) => ({ icons: await listIcons(c.env, a.user.id) }),
  },
  {
    name: 'delete_icon', title: 'Icon löschen',
    description: 'Eigenes Icon löschen (Artikel fallen auf das normale Icon zurück).',
    inputSchema: obj({ icon_id: str('ID des Icons, beginnt mit ci_') }, ['icon_id']), scope: 'write', destructive: true,
    run: async (a, args, c) => { await deleteIcon(c.env, a.user.id, String(args.icon_id)); return { ok: true }; },
  },
];

