// Bon-Ablage: jeder Kassenbon ist ein Einkauf mit Datum, Laden/Händler, Summe, Positionen und (optional) dem Original.
// Lebensmittel-Bons zählen zusätzlich in Preisen und Kaufverlauf (Statistik, Nachkauf, Ausgaben); andere Bons
// (Drogerie, Baumarkt, Elektronik …) liegen nur in der Ablage, mit Umtausch- und Garantiefrist und Erinnerung.
import type { Env } from './env';
import type { Actor } from './lists';
import { broadcastChange, itemKey, setItemStatus } from './lists';
import { loadCatalog } from './catalog';
import type { ReceiptItem } from './receipt';
import { netLines } from '../shared/products';
import { ProductBook, invalidateInsights, runBatched } from './products';
import { HttpError, now, randomId } from './util';
import { dropMemo } from './memo';
import { unwrapDb } from './d1guard';
import { deletePhoto } from './photos';
import { pushToUsers } from './push';

const DAY_MS = 864e5;
export type BonKind = 'groceries' | 'other';
/**
 * Eine Bon-Zeile zum Übernehmen. name: Anzeigename (Artikel der Liste oder Produkt), raw: genau der Bon-Text,
 * product: sauberer Produktname, article: eigenes Wort (z. B. vom Assistenten), itemId: Artikel der Liste.
 */
export interface ApplyLine { itemId?: string; name: string; priceCents: number; check: boolean; quantity?: number | null; raw?: string | null; product?: string | null; article?: string | null }
export interface BonMeta {
  storeId?: string | null; merchant?: string | null; date?: string | null; kind?: BonKind; fileId?: string | null; source?: string;
  externalId?: string | null; returnUntil?: string | null; warrantyUntil?: string | null; note?: string | null; totalCents?: number | null;
}
const isDay = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);

function invalidate(env: Env, userId: string) {
  dropMemo(env, `stats-v2:${userId}:`);
  invalidateInsights(env, userId);
}

async function ownStore(env: Env, userId: string, storeId: string | null | undefined) {
  if (!storeId) return null;
  return (await env.DB.prepare('SELECT id, name FROM stores WHERE id = ? AND user_id = ?').bind(storeId, userId).first<{ id: string; name: string }>()) ?? null;
}
/** Händlername → eigener Laden mit gleichem Namen (z. B. „Kaufland“), damit Preise je Laden vergleichbar werden. */
async function storeByName(env: Env, userId: string, merchant: string) {
  const m = merchant.trim().toLowerCase();
  if (!m) return null;
  const { results } = await env.DB.prepare('SELECT id, name FROM stores WHERE user_id = ?').bind(userId).all<{ id: string; name: string }>();
  return results.find((s) => s.name.toLowerCase() === m) ?? results.find((s) => m.startsWith(s.name.toLowerCase()) || s.name.toLowerCase().startsWith(m)) ?? null;
}

/** Händlername für Produkte: eingetragener Händler, sonst Name des Ladens. */
async function merchantOf(env: Env, merchant: string | null | undefined, storeId: string | null | undefined): Promise<string> {
  if (merchant && merchant.trim()) return merchant;
  if (!storeId) return '';
  return (await env.DB.prepare('SELECT name FROM stores WHERE id = ?').bind(storeId).first<{ name: string }>())?.name ?? '';
}

/** Standardliste für Lebensmittel-Bons ohne Liste (Kaufverlauf braucht eine Liste). */
async function defaultShoppingList(env: Env, userId: string): Promise<string | null> {
  const u = await env.DB.prepare('SELECT default_list_id FROM users WHERE id = ?').bind(userId).first<{ default_list_id: string | null }>();
  if (u?.default_list_id) return u.default_list_id;
  const l = await env.DB.prepare("SELECT l.id FROM lists l JOIN list_members m ON m.list_id = l.id WHERE m.user_id = ? AND l.kind = 'shopping' AND l.archived = 0 ORDER BY m.position, l.created_at LIMIT 1").bind(userId).first<{ id: string }>();
  return l?.id ?? null;
}

/**
 * Bon anlegen. Mit list_id und Artikeln der Liste werden diese abgehakt (Einkauf aus der Liste);
 * Lebensmittel-Bons landen in Preisen und Kaufverlauf, andere nur in der Ablage.
 */
export async function saveBon(env: Env, actor: Actor, userId: string, listId: string | null, lines: ApplyLine[], meta: BonMeta) {
  const kind: BonKind = meta.kind === 'other' ? 'other' : 'groceries';
  let store = await ownStore(env, userId, meta.storeId);
  if (!store && !meta.storeId && listId) {
    const sid = (await env.DB.prepare('SELECT store_id FROM lists WHERE id = ?').bind(listId).first<{ store_id: string | null }>())?.store_id;
    store = await ownStore(env, userId, sid);
  }
  if (!store && meta.merchant) store = await storeByName(env, userId, meta.merchant);
  const merchant = (meta.merchant ?? '').trim().slice(0, 80) || store?.name || '';
  const day = isDay(meta.date) ? Date.parse(`${meta.date}T12:00:00Z`) : NaN;
  const boughtAt = Number.isFinite(day) && day <= now() + DAY_MS ? day : now();
  const total = meta.totalCents ?? lines.reduce((sum, l) => sum + l.priceCents, 0);
  const externalId = meta.externalId ? String(meta.externalId).slice(0, 120) : null;
  // Doppelt? Mit externer ID eindeutig, sonst gleicher Tag, Händler, Summe und Zeilen
  const dupe = externalId
    ? await env.DB.prepare('SELECT id FROM receipts WHERE user_id = ? AND external_id = ?').bind(userId, externalId).first<{ id: string }>()
    : lines.length ? await env.DB.prepare("SELECT id FROM receipts WHERE user_id = ? AND bought_at BETWEEN ? AND ? AND (COALESCE(store_id, '') = ? AND lower(merchant) = lower(?)) AND total_cents = ? AND lines = ?")
      .bind(userId, boughtAt - DAY_MS / 2, boughtAt + DAY_MS / 2, store?.id ?? '', merchant, total, lines.length).first<{ id: string }>() : null;
  if (dupe) {
    if (meta.fileId) await deletePhoto(env, meta.fileId);
    return { checked: 0, saved: 0, duplicate: true, receiptId: dupe.id };
  }
  const receiptId = randomId();
  const netted = netLines(lines.map((l) => ({ ...l, text: l.product || l.raw || l.name })));
  const lineIds = lines.map(() => randomId());
  const stmts: D1PreparedStatement[] = [env.DB.prepare(
    'INSERT INTO receipts (id, user_id, list_id, store_id, bought_at, total_cents, lines, created_at, kind, merchant, file_id, source, external_id, return_until, warranty_until, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
  ).bind(receiptId, userId, listId, store?.id ?? null, boughtAt, total, lines.length, now(), kind, merchant, meta.fileId ?? null, (meta.source ?? 'scan').slice(0, 20), externalId,
    isDay(meta.returnUntil) ? meta.returnUntil : null, isDay(meta.warrantyUntil) ? meta.warrantyUntil : null, String(meta.note ?? '').slice(0, 500))];
  lines.forEach((l, i) => stmts.push(env.DB.prepare('INSERT INTO receipt_lines (id, receipt_id, pos, name, price_cents, quantity, raw_text, kind, net_cents) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(lineIds[i], receiptId, i, (l.product || l.name).trim().slice(0, 120) || '?', l.priceCents, l.quantity && l.quantity > 1 ? l.quantity : null,
      l.raw ? String(l.raw).trim().slice(0, 120) : null, netted[i].kind, netted[i].netCents)));
  for (let i = 0; i < stmts.length; i += 50) await env.DB.batch(stmts.slice(i, i + 50));
  let checked = 0;
  let unmatched: Leftovers = { items: [], products: [] };
  // Nachgetragener älterer Bon (vergessen, Stapel vom Assistenten): zählt mit seinem Datum, hakt aber nichts auf der aktuellen Liste ab
  const late = boughtAt < now() - 2 * DAY_MS;
  if (kind === 'groceries') {
    const r = await recordGroceries(env, actor, userId, receiptId, listId ?? await defaultShoppingList(env, userId), lines.map((l, i) => ({ ...l, lineId: lineIds[i] })), { at: boughtAt, storeId: store?.id ?? null, merchant: merchant || store?.name || '' }, !!listId && !late);
    checked = r.checked;
    unmatched = r.leftovers;
  }
  invalidate(env, userId);
  return { checked, saved: lines.length, receiptId, leftovers: unmatched };
}

/** Bon übernehmen aus einer Liste (App, MCP): wie bisher, jetzt als Bon in der Ablage. */
export function applyReceipt(env: Env, actor: Actor, listId: string, userId: string, lines: ApplyLine[], opts: BonMeta) {
  return saveBon(env, actor, userId, listId, lines, { ...opts, kind: 'groceries' });
}

/** Was nach einem Bon übrig bleibt: offene Listeneinträge und neue Produkte ohne eigenes Wort (für die Frage „Gehört das zusammen?“). */
export interface Leftovers { items: Array<{ id: string; name: string; category: string | null }>; products: Array<{ id: string; name: string; priceCents: number }> }

/**
 * Lebensmittel-Zeilen in Preise und Kaufverlauf schreiben; Artikel der Liste abhaken, wenn gewünscht.
 * Rabatte werden mit der Zeile darüber verrechnet, Pfand, Rabatte und Tüten zählen nicht als Kauf. Jede Produktzeile
 * bekommt ihr Produkt (über Händler und Bon-Text); ein zugeordneter Listeneintrag bringt dem Produkt das eigene Wort bei.
 */
async function recordGroceries(env: Env, actor: Actor, userId: string, receiptId: string, listId: string | null, lines: Array<ApplyLine & { lineId?: string }>, at: { at: number; storeId: string | null; merchant: string }, fromList: boolean): Promise<{ checked: number; leftovers: Leftovers }> {
  const { byId } = await loadCatalog(env);
  const book = await ProductBook.open(env, userId, at.merchant);
  let checked = 0;
  const stmts: D1PreparedStatement[] = [];
  const seen = new Set<string>();
  const bon = { at: at.at, storeId: at.storeId, receiptId };
  const netted = netLines(lines.map((l) => ({ ...l, text: l.product || l.raw || l.name })));
  const fresh: Leftovers['products'] = [];
  for (const { line: l, kind, netCents } of netted) {
    if (kind !== 'product') continue;
    const item = fromList && listId && l.itemId ? await env.DB.prepare('SELECT id, name, catalog_id, category, spec, status FROM list_items WHERE id = ? AND list_id = ?').bind(l.itemId, listId).first<ReceiptItem & { category: string | null; spec: string }>() : null;
    const qty = l.quantity && l.quantity > 1 ? l.quantity : 1;
    const productName = (l.product || (item ? l.raw : null) || l.name || l.raw || '').trim().slice(0, 120);
    if (!productName) continue;
    const product = book.resolve(l.raw, productName);
    const wasKnown = !!product.article_id && product.article_source !== 'catalog';
    if (item) book.assign(product.id, item.name, 'list', item.catalog_id);
    if (l.article) book.assign(product.id, l.article, 'ai');
    if (l.lineId) stmts.push(env.DB.prepare('UPDATE receipt_lines SET product_id = ? WHERE id = ?').bind(product.id, l.lineId));
    const name = (item?.name ?? productName).slice(0, 120);
    let purchased = false;
    if (item && listId && !seen.has(item.id)) {
      seen.add(item.id);
      await env.DB.prepare('UPDATE list_items SET price_cents = ?, updated_at = ? WHERE id = ?').bind(netCents, now(), item.id).run();
      if (l.check && item.status === 'open') {
        await setItemStatus(env, actor, listId, item.id, 'done', { preauthorized: true, quiet: true, learn: false, purchase: bon });
        // der Kauf vom Abhaken bekommt Produkt und Bon-Preis
        await env.DB.prepare('UPDATE purchases SET product_id = ?, price_cents = ? WHERE id = (SELECT id FROM purchases WHERE list_id = ? AND receipt_id = ? AND name = ? AND product_id IS NULL ORDER BY purchased_at DESC LIMIT 1)')
          .bind(product.id, netCents, listId, receiptId, item.name).run();
        checked++; purchased = true;
      } else if (item.status === 'done') {
        // gerade im Laden abgehakt: diesen Kauf mit Bon-Preis, -Datum und -Laden versehen statt einen zweiten anzulegen
        const r = await env.DB.prepare('UPDATE purchases SET price_cents = ?, purchased_at = ?, store_id = COALESCE(?, store_id), receipt_id = ?, product_id = ? WHERE id = (SELECT id FROM purchases WHERE list_id = ? AND name = ? AND receipt_id IS NULL AND purchased_at > ? ORDER BY purchased_at DESC LIMIT 1)')
          .bind(netCents, at.at, at.storeId, receiptId, product.id, listId, item.name, now() - 2 * DAY_MS).run();
        purchased = !!r.meta.changes;
      }
    }
    if (!item && !wasKnown && !product.article_id && !l.article) fresh.push({ id: product.id, name: product.name, priceCents: netCents });
    const catalogId = item?.catalog_id ?? product.catalog_id ?? null;
    if (!purchased && listId) {
      stmts.push(env.DB.prepare('INSERT INTO purchases (id, list_id, user_id, name, catalog_id, category, spec, price_cents, purchased_at, store_id, receipt_id, product_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(randomId(), listId, userId, name, catalogId, item?.category ?? (catalogId ? byId.get(catalogId)?.c ?? null : null), item?.spec ?? (qty > 1 ? `${qty}×` : ''), netCents, at.at, at.storeId, receiptId, product.id));
    }
    if (netCents > 0) {
      stmts.push(env.DB.prepare('INSERT INTO prices (id, user_id, list_id, store_id, name, norm, catalog_id, price_cents, quantity_text, bought_at, source, receipt_id, product_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(randomId(), userId, listId, at.storeId, product.name, itemKey(product.name), catalogId, Math.round(netCents / qty), qty > 1 ? `${qty}×` : '', at.at, 'receipt', receiptId, product.id));
    }
  }
  await runBatched(env, [...book.stmts, ...stmts]);
  if (listId && (checked || seen.size)) await broadcastChange(env, listId, actor);
  // Reste für die Frage „Gehört das zusammen?“: offene Einträge der Liste, die der Bon nicht abgehakt hat
  let items: Leftovers['items'] = [];
  if (fromList && listId && fresh.length) {
    items = (await env.DB.prepare("SELECT id, name, category FROM list_items WHERE list_id = ? AND status = 'open' ORDER BY position LIMIT 60").bind(listId).all<{ id: string; name: string; category: string | null }>()).results
      .filter((i) => !seen.has(i.id));
  }
  return { checked, leftovers: { items, products: items.length ? fresh.slice(0, 40) : [] } };
}

async function dropGroceries(env: Env, receiptId: string) {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM prices WHERE receipt_id = ?').bind(receiptId),
    env.DB.prepare('DELETE FROM purchases WHERE receipt_id = ?').bind(receiptId),
  ]);
}

export interface BonQuery { q?: string; kind?: BonKind | 'warranty'; from?: string; to?: string; limit?: number; offset?: number }

/** Bons suchen: Text (Händler, Positionen, Notiz), Art, Zeitraum. Neueste zuerst. */
export async function listReceipts(env: Env, userId: string, query: BonQuery | number = {}) {
  const o: BonQuery = typeof query === 'number' ? { limit: query } : query;
  const where = ['r.user_id = ?'];
  const binds: unknown[] = [userId];
  if (o.kind === 'groceries' || o.kind === 'other') { where.push('r.kind = ?'); binds.push(o.kind); }
  if (o.kind === 'warranty') { where.push('(r.warranty_until >= ? OR r.return_until >= ?)'); const d = new Date().toISOString().slice(0, 10); binds.push(d, d); }
  if (isDay(o.from)) { where.push('r.bought_at >= ?'); binds.push(Date.parse(`${o.from}T00:00:00Z`)); }
  if (isDay(o.to)) { where.push('r.bought_at <= ?'); binds.push(Date.parse(`${o.to}T23:59:59Z`)); }
  const q = (o.q ?? '').trim().toLowerCase().slice(0, 60);
  if (q) {
    const like = `%${q.replace(/[%_]/g, '')}%`;
    where.push("(lower(r.merchant) LIKE ? OR lower(COALESCE(s.name, '')) LIKE ? OR lower(r.note) LIKE ? OR EXISTS (SELECT 1 FROM receipt_lines x WHERE x.receipt_id = r.id AND lower(x.name) LIKE ?) OR EXISTS (SELECT 1 FROM prices x WHERE x.receipt_id = r.id AND lower(x.name) LIKE ?))");
    binds.push(like, like, like, like, like);
  }
  const limit = Math.min(Math.max(Number(o.limit) || 30, 1), 200);
  const { results } = await env.DB.prepare(
    `SELECT r.*, l.name AS list, s.name AS store FROM receipts r LEFT JOIN lists l ON l.id = r.list_id LEFT JOIN stores s ON s.id = r.store_id WHERE ${where.join(' AND ')} ORDER BY r.bought_at DESC, r.created_at DESC LIMIT ? OFFSET ?`,
  ).bind(...binds, limit, Math.max(Number(o.offset) || 0, 0)).all<any>();
  return results.map(serializeBon);
}

function serializeBon(r: any) {
  return {
    id: r.id, date: new Date(r.bought_at).toISOString().slice(0, 10), store: r.store ?? null, merchant: r.merchant || r.store || null, list: r.list ?? null,
    totalCents: r.total_cents, lines: r.lines, kind: r.kind as BonKind, hasFile: !!r.file_id, source: r.source,
    returnUntil: r.return_until ?? null, warrantyUntil: r.warranty_until ?? null, note: r.note ?? '',
  };
}

export async function receiptDetail(env: Env, userId: string, id: string) {
  const r = await env.DB.prepare('SELECT r.*, s.name AS store, l.name AS list FROM receipts r LEFT JOIN stores s ON s.id = r.store_id LEFT JOIN lists l ON l.id = r.list_id WHERE r.id = ? AND r.user_id = ?').bind(id, userId).first<any>();
  if (!r) throw new HttpError(404, 'not_found', 'Bon nicht gefunden');
  let { results } = await env.DB.prepare('SELECT name, price_cents, quantity FROM receipt_lines WHERE receipt_id = ? ORDER BY pos').bind(id).all<any>();
  if (!results.length) { // Bons von vor der Ablage: Positionen aus den Preisen
    results = (await env.DB.prepare("SELECT name, price_cents * COALESCE(CAST(substr(quantity_text, 1, instr(quantity_text, '×') - 1) AS INTEGER), 1) AS price_cents, NULLIF(CAST(substr(quantity_text, 1, instr(quantity_text, '×') - 1) AS INTEGER), 0) AS quantity FROM prices WHERE receipt_id = ? ORDER BY rowid").bind(id).all<any>()).results;
  }
  return { ...serializeBon(r), items: results.map((p) => ({ name: p.name, priceCents: p.price_cents, quantity: p.quantity ?? null })) };
}

/** Bon bearbeiten: Händler, Datum, Art, Fristen, Notiz, Summe. Wechsel der Art nimmt Preise/Kaufverlauf heraus oder fügt sie hinzu. */
export async function updateBon(env: Env, actor: Actor, userId: string, id: string, b: { merchant?: string; date?: string; kind?: BonKind; returnUntil?: string | null; warrantyUntil?: string | null; note?: string; totalCents?: number; storeId?: string | null }) {
  const r = await env.DB.prepare('SELECT * FROM receipts WHERE id = ? AND user_id = ?').bind(id, userId).first<any>();
  if (!r) throw new HttpError(404, 'not_found', 'Bon nicht gefunden');
  const set: Record<string, unknown> = {};
  if (b.merchant !== undefined) set.merchant = b.merchant.trim().slice(0, 80);
  if (b.note !== undefined) set.note = b.note.slice(0, 500);
  if (b.totalCents !== undefined) set.total_cents = Math.max(0, Math.round(b.totalCents));
  if (b.returnUntil !== undefined) set.return_until = isDay(b.returnUntil) ? b.returnUntil : null;
  if (b.warrantyUntil !== undefined) set.warranty_until = isDay(b.warrantyUntil) ? b.warrantyUntil : null;
  if (b.storeId !== undefined) set.store_id = (await ownStore(env, userId, b.storeId))?.id ?? null;
  if (isDay(b.date)) set.bought_at = Date.parse(`${b.date}T12:00:00Z`);
  if (b.kind && b.kind !== r.kind) set.kind = b.kind;
  const keys = Object.keys(set);
  if (keys.length) await env.DB.prepare(`UPDATE receipts SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).bind(...keys.map((k) => set[k]), id).run();
  const moved = set.bought_at !== undefined || set.store_id !== undefined;
  if (set.kind === 'other') await dropGroceries(env, id);
  else if (set.kind === 'groceries' || (r.kind === 'groceries' && moved)) {
    // neu aufbauen: aus den Positionen der Ablage (abgehakte Artikel bleiben, wie sie sind)
    await dropGroceries(env, id);
    const { results } = await env.DB.prepare('SELECT id, name, price_cents, quantity, raw_text FROM receipt_lines WHERE receipt_id = ? ORDER BY pos').bind(id).all<any>();
    const storeId = (set.store_id as string | null | undefined) !== undefined ? (set.store_id as string | null) : r.store_id;
    const at = { at: (set.bought_at as number | undefined) ?? r.bought_at, storeId, merchant: await merchantOf(env, (set.merchant as string | undefined) ?? r.merchant, storeId) };
    await recordGroceries(env, actor, userId, id, r.list_id ?? await defaultShoppingList(env, userId), results.map((x) => ({ name: x.name, priceCents: x.price_cents, quantity: x.quantity, raw: x.raw_text, check: false, lineId: x.id })), at, false);
  }
  invalidate(env, userId);
  return receiptDetail(env, userId, id);
}

/** Positionen nachträglich setzen (z. B. Bon ohne KI hochgeladen, später von einem Assistenten gelesen). Ersetzt alle Positionen. */
export async function setBonLines(env: Env, actor: Actor, userId: string, id: string, lines: Array<{ name: string; priceCents: number; quantity?: number | null; raw?: string | null; product?: string | null; article?: string | null }>) {
  const r = await env.DB.prepare('SELECT * FROM receipts WHERE id = ? AND user_id = ?').bind(id, userId).first<any>();
  if (!r) throw new HttpError(404, 'not_found', 'Bon nicht gefunden');
  const stmts = [env.DB.prepare('DELETE FROM receipt_lines WHERE receipt_id = ?').bind(id)];
  const netted = netLines(lines.map((l) => ({ ...l, text: l.product || l.raw || l.name })));
  const lineIds = lines.map(() => randomId());
  lines.forEach((l, i) => stmts.push(env.DB.prepare('INSERT INTO receipt_lines (id, receipt_id, pos, name, price_cents, quantity, raw_text, kind, net_cents) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(lineIds[i], id, i, (l.product || l.name).trim().slice(0, 120) || '?', l.priceCents, l.quantity && l.quantity > 1 ? l.quantity : null, l.raw ? String(l.raw).slice(0, 120) : null, netted[i].kind, netted[i].netCents)));
  const total = lines.reduce((s, l) => s + l.priceCents, 0);
  stmts.push(env.DB.prepare('UPDATE receipts SET lines = ?, total_cents = CASE WHEN total_cents = 0 THEN ? ELSE total_cents END WHERE id = ?').bind(lines.length, total, id));
  for (let i = 0; i < stmts.length; i += 50) await env.DB.batch(stmts.slice(i, i + 50));
  if (r.kind === 'groceries') {
    await dropGroceries(env, id);
    await recordGroceries(env, actor, userId, id, r.list_id ?? await defaultShoppingList(env, userId), lines.map((l, i) => ({ ...l, check: false, lineId: lineIds[i] })), { at: r.bought_at, storeId: r.store_id, merchant: await merchantOf(env, r.merchant, r.store_id) }, false);
  }
  invalidate(env, userId);
  return receiptDetail(env, userId, id);
}

/** Bon löschen: samt Original, Positionen, Preisen und Kaufverlauf (abgehakte Artikel bleiben abgehakt). */
export async function deleteReceipt(env: Env, userId: string, id: string) {
  const r = await env.DB.prepare('SELECT id, file_id FROM receipts WHERE id = ? AND user_id = ?').bind(id, userId).first<{ id: string; file_id: string | null }>();
  if (!r) throw new HttpError(404, 'not_found', 'Bon nicht gefunden');
  await env.DB.batch([
    env.DB.prepare('DELETE FROM prices WHERE receipt_id = ?').bind(id),
    env.DB.prepare('DELETE FROM purchases WHERE receipt_id = ?').bind(id),
    env.DB.prepare('DELETE FROM receipt_lines WHERE receipt_id = ?').bind(id),
    env.DB.prepare('DELETE FROM receipts WHERE id = ?').bind(id),
  ]);
  await deletePhoto(env, r.file_id);
  invalidate(env, userId);
}

/** Original an einen vorhandenen Bon hängen (ersetzt ein altes). */
export async function setBonFile(env: Env, userId: string, id: string, fileId: string) {
  const r = await env.DB.prepare('SELECT file_id FROM receipts WHERE id = ? AND user_id = ?').bind(id, userId).first<{ file_id: string | null }>();
  if (!r) { await deletePhoto(env, fileId); throw new HttpError(404, 'not_found', 'Bon nicht gefunden'); }
  await env.DB.prepare('UPDATE receipts SET file_id = ? WHERE id = ?').bind(fileId, id).run();
  if (r.file_id && r.file_id !== fileId) await deletePhoto(env, r.file_id);
  return receiptDetail(env, userId, id);
}

/** Datei des Bons (Rechteprüfung): photo-ID oder 404. */
export async function bonFileId(env: Env, userId: string, id: string): Promise<string> {
  const r = await env.DB.prepare('SELECT file_id FROM receipts WHERE id = ? AND user_id = ?').bind(id, userId).first<{ file_id: string | null }>();
  if (!r?.file_id) throw new HttpError(404, 'not_found', 'Zu diesem Bon gibt es kein Original');
  return r.file_id;
}

/** Ausgaben aus der Ablage (alle Arten): je Monat und je Händler, für das Haushaltsbuch. */
export async function bonSummary(env: Env, userId: string, months = 12) {
  const since = Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() - (months - 1), 1);
  const [byMonth, byMerchant, open] = await Promise.all([
    env.DB.prepare("SELECT strftime('%Y-%m', bought_at / 1000, 'unixepoch') AS month, kind, SUM(total_cents) AS cents, COUNT(*) AS n FROM receipts WHERE user_id = ? AND bought_at >= ? GROUP BY month, kind ORDER BY month").bind(userId, since).all<any>(),
    env.DB.prepare("SELECT COALESCE(NULLIF(r.merchant, ''), s.name, '?') AS merchant, SUM(r.total_cents) AS cents, COUNT(*) AS n FROM receipts r LEFT JOIN stores s ON s.id = r.store_id WHERE r.user_id = ? AND r.bought_at >= ? GROUP BY 1 ORDER BY cents DESC LIMIT 12").bind(userId, since).all<any>(),
    env.DB.prepare('SELECT COUNT(*) AS n FROM receipts WHERE user_id = ? AND (warranty_until >= ? OR return_until >= ?)').bind(userId, new Date().toISOString().slice(0, 10), new Date().toISOString().slice(0, 10)).first<{ n: number }>(),
  ]);
  return { months: byMonth.results, merchants: byMerchant.results, withDeadline: open?.n ?? 0 };
}

/** CSV aller Bons (ein Eintrag je Position), Semikolon und Dezimalkomma für deutsche Tabellen. */
export async function bonCsv(env: Env, userId: string, o: { from?: string; to?: string }) {
  const list = await listReceipts(env, userId, { from: o.from, to: o.to, limit: 200 });
  const more = list.length === 200 ? await listReceipts(env, userId, { from: o.from, to: o.to, limit: 200, offset: 200 }) : [];
  const all = [...list, ...more];
  const esc = (v: unknown) => { const s = String(v ?? ''); return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const eur = (c: number) => (c / 100).toFixed(2).replace('.', ',');
  const rows = [['Datum', 'Händler', 'Art', 'Position', 'Anzahl', 'Preis', 'Bon-Summe', 'Umtausch bis', 'Garantie bis', 'Notiz', 'Bon-ID'].join(';')];
  for (const b of all) {
    const d = await receiptDetail(env, userId, b.id);
    const base = [b.date, b.merchant ?? '', b.kind === 'other' ? 'Sonstiges' : 'Lebensmittel'];
    const tail = [eur(b.totalCents), b.returnUntil ?? '', b.warrantyUntil ?? '', b.note, b.id];
    if (!d.items.length) rows.push([...base, '', '', '', ...tail].map(esc).join(';'));
    for (const l of d.items) rows.push([...base, l.name, l.quantity ?? 1, eur(l.priceCents), ...tail].map(esc).join(';'));
  }
  return '﻿' + rows.join('\r\n') + '\r\n';
}

/** Erinnerungen: Umtausch endet in 3 Tagen, Garantie endet in 30 Tagen (einmal am Stichtag, per Push). */
export async function bonReminders(env: Env) {
  const day = (n: number) => new Date(Date.now() + n * DAY_MS).toISOString().slice(0, 10);
  const { results } = await env.DB.prepare("SELECT id, user_id, merchant, return_until, warranty_until FROM receipts WHERE return_until = ? OR warranty_until = ?").bind(day(3), day(30)).all<any>();
  for (const r of results) {
    const what = r.return_until === day(3) ? `Umtausch nur noch bis ${r.return_until}` : `Garantie endet am ${r.warranty_until}`;
    await pushToUsers(env, [r.user_id], { title: `Bon${r.merchant ? ` von ${r.merchant}` : ''}`, body: what, url: `/bons?open=${r.id}`, tag: `bon-${r.id}-${r.return_until === day(3) ? 'r' : 'w'}` }).catch(() => undefined);
  }
}

const backfilled = new WeakSet<object>();
/**
 * Einmalig: Bons, die vor den Einkäufen übernommen wurden, liegen nur als Preise vor. Daraus Bons und Kaufverlauf machen
 * (Gruppe = Person, Liste, Laden, Tag). Ein beim Übernehmen abgehakter Artikel hat schon einen Kauf (mit falschem Datum): den umdatieren.
 */
export async function backfillReceipts(env: Env): Promise<number> {
  const db = unwrapDb(env.DB);
  if (backfilled.has(db)) return 0;
  const done = await env.DB.prepare("SELECT value FROM settings WHERE key = 'receipts_backfill'").first<{ value: string }>().catch(() => null);
  if (done) { backfilled.add(db); return 0; }
  const { results } = await env.DB.prepare("SELECT * FROM prices WHERE receipt_id IS NULL AND source = 'receipt' ORDER BY user_id, list_id, store_id, bought_at LIMIT 3000").all<any>();
  if (!results.length) {
    await env.DB.prepare("INSERT INTO settings (key, value) VALUES ('receipts_backfill', '1') ON CONFLICT(key) DO NOTHING").run();
    backfilled.add(db); return 0;
  }
  const { matcher, byId } = await loadCatalog(env);
  const groups = new Map<string, any[]>();
  for (const r of results) { const k = `${r.user_id}|${r.list_id ?? ''}|${r.store_id ?? ''}|${r.bought_at}`; const g = groups.get(k) ?? []; g.push(r); groups.set(k, g); }
  for (const g of groups.values()) {
    const f = g[0];
    const id = randomId();
    const qty = (r: any) => Number(/^(\d+)×/.exec(r.quantity_text ?? '')?.[1] ?? 1);
    const merchant = f.store_id ? (await env.DB.prepare('SELECT name FROM stores WHERE id = ?').bind(f.store_id).first<{ name: string }>())?.name ?? '' : '';
    const stmts: D1PreparedStatement[] = [env.DB.prepare('INSERT INTO receipts (id, user_id, list_id, store_id, bought_at, total_cents, lines, created_at, merchant, source) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(id, f.user_id, f.list_id, f.store_id, f.bought_at, g.reduce((s, r) => s + r.price_cents * qty(r), 0), g.length, now(), merchant, 'scan')];
    g.forEach((r, i) => stmts.push(env.DB.prepare('INSERT INTO receipt_lines (id, receipt_id, pos, name, price_cents, quantity) VALUES (?, ?, ?, ?, ?, ?)').bind(randomId(), id, i, r.name, r.price_cents * qty(r), qty(r) > 1 ? qty(r) : null)));
    for (const r of g) {
      const total = r.price_cents * qty(r);
      stmts.push(env.DB.prepare('UPDATE prices SET receipt_id = ? WHERE id = ?').bind(id, r.id));
      const old = f.list_id ? await env.DB.prepare('SELECT id FROM purchases WHERE list_id = ? AND lower(name) = lower(?) AND receipt_id IS NULL AND price_cents IN (?, ?) AND purchased_at >= ? ORDER BY purchased_at LIMIT 1')
        .bind(f.list_id, r.name, r.price_cents, total, r.bought_at - DAY_MS).first<{ id: string }>() : null;
      if (old) { stmts.push(env.DB.prepare('UPDATE purchases SET purchased_at = ?, store_id = COALESCE(?, store_id), receipt_id = ? WHERE id = ?').bind(r.bought_at, r.store_id, id, old.id)); continue; }
      const cat = r.catalog_id ?? matcher.best(r.name, 0.8)?.item.id ?? null;
      stmts.push(env.DB.prepare('INSERT INTO purchases (id, list_id, user_id, name, catalog_id, category, spec, price_cents, purchased_at, store_id, receipt_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(randomId(), f.list_id, f.user_id, r.name, cat, cat ? byId.get(cat)?.c ?? null : null, r.quantity_text ?? '', total, r.bought_at, r.store_id, id));
    }
    for (let i = 0; i < stmts.length; i += 50) await env.DB.batch(stmts.slice(i, i + 50));
  }
  return results.length;
}
