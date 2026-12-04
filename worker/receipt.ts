// Kassenbon: Bon-Kürzel verständlich machen, Positionen den Artikeln der Liste zuordnen, Preise speichern.
import type { Env } from './env';
import type { Actor } from './lists';
import { broadcastChange, itemKey, setItemStatus } from './lists';
import { loadCatalog } from './catalog';
import { normalize } from '../shared/normalize';
import type { Matcher } from '../shared/matcher';
import { HttpError, now, randomId } from './util';
import { dropMemo } from './memo';
import { unwrapDb } from './d1guard';

/** Abkürzungen auf Bons (normalisiert, ohne Umlaute) -> ausgeschriebene Form. '' = weglassen. */
const ABBR: Record<string, string> = {
  gemues: 'gemuese', gem: 'gemuese', kart: 'kartoffeln', kartoff: 'kartoffeln', vollm: 'vollmilch', jog: 'joghurt', joghurt: 'joghurt',
  frischk: 'frischkaese', mozz: 'mozzarella', zwieb: 'zwiebeln', gurk: 'gurke', toma: 'tomaten', tomat: 'tomaten', bana: 'bananen',
  broetch: 'broetchen', schoko: 'schokolade', erdb: 'erdbeeren', paprik: 'paprika', hack: 'hackfleisch', hae: 'haehnchen', haehn: 'haehnchen',
  // Füllwörter, Packungsangaben und Qualitätsstufen
  h: '', tk: '', bio: '', stk: '', st: '', pck: '', pk: '', pkg: '', btl: '', fl: '', ds: '', eur: '', kl: '', gr: '', cl: '', mw: '', ew: '',
  vegan: '', natur: '', classic: '', ja: '', gut: '', favorital: '', milbona: '', rewe: '', edeka: '', kaufland: '', lidl: '', aldi: '',
};

/** Bon-Zeile zu einem Suchbegriff: „H-MILCH 1,5% 1L“ -> „milch“, „GEMUES.ZWIEBELN 500G“ -> „gemuese zwiebeln“. */
export function receiptQuery(raw: string): string {
  const s = raw
    .toLowerCase()
    .replace(/\d+(?:[.,]\d+)?\s*%/g, ' ') // Fettstufen
    .replace(/\b\d+(?:[.,]\d+)?\s*(?:x|kg|g|gr|ml|cl|l|ltr|stk|st|er|pk|pck)\b/g, ' ') // Mengen
    .replace(/\b\d+\s*x\b/g, ' ')
    .replace(/\b[a-z]?\d+[a-z]?\b/g, ' '); // Restzahlen, Artikelnummern
  const words = normalize(s).split(' ').filter(Boolean).map((w) => (w in ABBR ? ABBR[w] : w)).filter((w) => w.length > 1);
  return words.join(' ').trim();
}

export interface ReceiptItem { id: string; name: string; catalog_id: string | null; status: 'open' | 'done' }
export interface ReceiptMatch { itemId?: string; name: string; confidence: number }
export interface ReceiptInLine { text: string; priceCents: number; quantity?: number | null }

/** Ordnet Bon-Positionen den Artikeln der Liste zu. Gierig nach Sicherheit; jeder Artikel höchstens einmal. */
export function matchReceipt(lines: ReceiptInLine[], items: ReceiptItem[], matcher: Matcher): Array<ReceiptMatch | null> {
  const cat = new Map(items.map((i) => [i.id, i.catalog_id ?? matcher.best(i.name, 0.7)?.item.id ?? null]));
  const norms = new Map(items.map((i) => [i.id, normalize(i.name)]));
  const out: Array<ReceiptMatch | null> = lines.map(() => null);
  type Cand = { line: number; item: ReceiptItem; conf: number };
  const cands: Cand[] = [];
  const catalogOnly: Array<ReceiptMatch | null> = lines.map(() => null);
  lines.forEach((l, li) => {
    const q = receiptQuery(l.text);
    if (!q) return;
    const res = matcher.best(q, 0.6);
    for (const it of items) {
      const nm = norms.get(it.id)!;
      let conf = 0;
      if (res && cat.get(it.id) === res.item.id) conf = res.score;
      else if (nm && (q === nm || q.split(' ').includes(nm))) conf = 0.72;
      if (conf) cands.push({ line: li, item: it, conf: conf - (it.status === 'done' ? 0.01 : 0) });
    }
    if (res) catalogOnly[li] = { name: res.item.de, confidence: Math.round(res.score * 100) / 100 };
  });
  cands.sort((a, b) => b.conf - a.conf);
  const used = new Set<string>();
  for (const c of cands) {
    if (out[c.line] || used.has(c.item.id)) continue;
    used.add(c.item.id);
    out[c.line] = { itemId: c.item.id, name: c.item.name, confidence: Math.round(c.conf * 100) / 100 };
  }
  return out.map((m, i) => m ?? catalogOnly[i]);
}

export async function matchReceiptForList(env: Env, listId: string, lines: ReceiptInLine[]) {
  const catalog = await loadCatalog(env);
  // offene und gerade abgehakte Artikel (letzte 6 Stunden)
  const rows = await env.DB.prepare("SELECT id, name, catalog_id, status FROM list_items WHERE list_id = ? AND (status = 'open' OR done_at > ?) LIMIT 400")
    .bind(listId, now() - 6 * 3600_000).all<ReceiptItem>();
  return matchReceipt(lines, rows.results, catalog.matcher);
}

export interface ApplyLine { itemId?: string; name: string; priceCents: number; check: boolean; quantity?: number | null }

const DAY_MS = 864e5;

/** Bon übernehmen: ein Einkauf (receipts), je Zeile ein Preis und ein Eintrag im Kaufverlauf (purchases) mit Datum und Laden vom Bon. */
export async function applyReceipt(env: Env, actor: Actor, listId: string, userId: string, lines: ApplyLine[], opts: { storeId?: string | null; date?: string | null }) {
  let storeId = opts.storeId ?? null;
  if (storeId) storeId = (await env.DB.prepare('SELECT id FROM stores WHERE id = ? AND user_id = ?').bind(storeId, userId).first<{ id: string }>())?.id ?? null;
  else storeId = (await env.DB.prepare('SELECT store_id FROM lists WHERE id = ?').bind(listId).first<{ store_id: string | null }>())?.store_id ?? null;
  const day = opts.date && /^\d{4}-\d{2}-\d{2}$/.test(opts.date) ? Date.parse(`${opts.date}T12:00:00Z`) : NaN;
  const boughtAt = Number.isFinite(day) && day <= now() + DAY_MS ? day : now();
  const total = lines.reduce((sum, l) => sum + l.priceCents, 0);
  // Derselbe Bon zweimal (gleicher Tag, Laden, Summe, Zeilen): nicht doppelt zählen
  const dupe = await env.DB.prepare('SELECT id FROM receipts WHERE user_id = ? AND bought_at BETWEEN ? AND ? AND COALESCE(store_id, \'\') = ? AND total_cents = ? AND lines = ?')
    .bind(userId, boughtAt - DAY_MS / 2, boughtAt + DAY_MS / 2, storeId ?? '', total, lines.length).first<{ id: string }>();
  if (dupe) return { checked: 0, saved: 0, duplicate: true, receiptId: dupe.id };
  const receiptId = randomId();
  await env.DB.prepare('INSERT INTO receipts (id, user_id, list_id, store_id, bought_at, total_cents, lines, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(receiptId, userId, listId, storeId, boughtAt, total, lines.length, now()).run();
  const { matcher } = await loadCatalog(env);
  let checked = 0;
  const stmts: D1PreparedStatement[] = [];
  const seen = new Set<string>();
  const bon = { at: boughtAt, storeId, receiptId };
  for (const l of lines) {
    const item = l.itemId ? await env.DB.prepare('SELECT id, name, catalog_id, category, spec, status FROM list_items WHERE id = ? AND list_id = ?').bind(l.itemId, listId).first<ReceiptItem & { category: string | null; spec: string }>() : null;
    const qty = l.quantity && l.quantity > 1 ? l.quantity : 1;
    let name = (item?.name ?? l.name).trim().slice(0, 120);
    if (!name) continue;
    let purchased = false;
    if (item && !seen.has(item.id)) {
      seen.add(item.id);
      // Preis zuerst, damit der Kaufverlauf ihn beim Abhaken schon sieht
      await env.DB.prepare('UPDATE list_items SET price_cents = ?, updated_at = ? WHERE id = ?').bind(l.priceCents, now(), item.id).run();
      if (l.check && item.status === 'open') {
        await setItemStatus(env, actor, listId, item.id, 'done', { preauthorized: true, quiet: true, learn: false, purchase: bon });
        checked++; purchased = true;
      } else if (item.status === 'done') {
        // gerade im Laden abgehakt: diesen Kauf mit Bon-Preis, -Datum und -Laden versehen statt einen zweiten anzulegen
        const r = await env.DB.prepare('UPDATE purchases SET price_cents = ?, purchased_at = ?, store_id = COALESCE(?, store_id), receipt_id = ? WHERE id = (SELECT id FROM purchases WHERE list_id = ? AND name = ? AND receipt_id IS NULL AND purchased_at > ? ORDER BY purchased_at DESC LIMIT 1)')
          .bind(l.priceCents, boughtAt, storeId, receiptId, listId, item.name, now() - 2 * DAY_MS).run();
        purchased = !!r.meta.changes;
      }
    }
    const hit = item ? null : matcher.best(receiptQuery(l.name) || l.name, 0.8);
    if (!item && hit && !/[a-zäöü]/.test(l.name)) name = hit.item.de; // reiner Bon-Text in Großbuchstaben: Katalogname ist verständlicher
    const catalogId = item?.catalog_id ?? hit?.item.id ?? null;
    if (!purchased) {
      stmts.push(env.DB.prepare('INSERT INTO purchases (id, list_id, user_id, name, catalog_id, category, spec, price_cents, purchased_at, store_id, receipt_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(randomId(), listId, userId, name, catalogId, item?.category ?? hit?.item.c ?? null, item?.spec ?? (qty > 1 ? `${qty}×` : ''), l.priceCents, boughtAt, storeId, receiptId));
    }
    stmts.push(env.DB.prepare('INSERT INTO prices (id, user_id, list_id, store_id, name, norm, catalog_id, price_cents, quantity_text, bought_at, source, receipt_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(randomId(), userId, listId, storeId, name, itemKey(name), catalogId, Math.round(l.priceCents / qty), qty > 1 ? `${qty}×` : '', boughtAt, 'receipt', receiptId));
  }
  for (let i = 0; i < stmts.length; i += 50) await env.DB.batch(stmts.slice(i, i + 50));
  if (checked || seen.size) await broadcastChange(env, listId, actor);
  dropMemo(env, `stats-v2:${userId}:`);
  dropMemo(env, `repurchase:${userId}:`);
  return { checked, saved: lines.length, receiptId };
}

/** Datenbanken, bei denen die Umwandlung erledigt ist (pro Isolate, damit nicht jede Anfrage nachsieht). */
const backfilled = new WeakSet<object>();
/**
 * Einmalig: Bons, die vor den Einkäufen übernommen wurden, liegen nur als Preise vor. Daraus Einkäufe und Kaufverlauf machen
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
    const stmts: D1PreparedStatement[] = [env.DB.prepare('INSERT INTO receipts (id, user_id, list_id, store_id, bought_at, total_cents, lines, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(id, f.user_id, f.list_id, f.store_id, f.bought_at, g.reduce((s, r) => s + r.price_cents * qty(r), 0), g.length, now())];
    for (const r of g) {
      const total = r.price_cents * qty(r);
      stmts.push(env.DB.prepare('UPDATE prices SET receipt_id = ? WHERE id = ?').bind(id, r.id));
      const old = f.list_id ? await env.DB.prepare('SELECT id FROM purchases WHERE list_id = ? AND lower(name) = lower(?) AND receipt_id IS NULL AND price_cents IN (?, ?) AND purchased_at >= ? ORDER BY purchased_at LIMIT 1')
        .bind(f.list_id, r.name, r.price_cents, total, r.bought_at - DAY_MS).first<{ id: string }>() : null;
      if (old) { stmts.push(env.DB.prepare('UPDATE purchases SET purchased_at = ?, store_id = COALESCE(?, store_id), receipt_id = ? WHERE id = ?').bind(r.bought_at, r.store_id, id, old.id)); continue; }
      const hit = r.catalog_id ? null : matcher.best(r.name, 0.8);
      const cat = r.catalog_id ?? hit?.item.id ?? null;
      const category = cat ? byId.get(cat)?.c ?? null : null;
      stmts.push(env.DB.prepare('INSERT INTO purchases (id, list_id, user_id, name, catalog_id, category, spec, price_cents, purchased_at, store_id, receipt_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(randomId(), f.list_id, f.user_id, r.name, cat, category, r.quantity_text ?? '', total, r.bought_at, r.store_id, id));
    }
    for (let i = 0; i < stmts.length; i += 50) await env.DB.batch(stmts.slice(i, i + 50));
  }
  return results.length;
}

/** Einkäufe (Bons) der Person, neueste zuerst. */
export async function listReceipts(env: Env, userId: string, limit = 30) {
  const { results } = await env.DB.prepare('SELECT r.id, r.bought_at, r.total_cents, r.lines, r.list_id, l.name AS list, s.name AS store FROM receipts r LEFT JOIN lists l ON l.id = r.list_id LEFT JOIN stores s ON s.id = r.store_id WHERE r.user_id = ? ORDER BY r.bought_at DESC, r.created_at DESC LIMIT ?')
    .bind(userId, Math.min(Math.max(limit, 1), 200)).all<any>();
  return results.map((r) => ({ id: r.id, date: new Date(r.bought_at).toISOString().slice(0, 10), store: r.store ?? null, list: r.list ?? null, totalCents: r.total_cents, lines: r.lines }));
}

export async function receiptDetail(env: Env, userId: string, id: string) {
  const r = await env.DB.prepare('SELECT r.*, s.name AS store, l.name AS list FROM receipts r LEFT JOIN stores s ON s.id = r.store_id LEFT JOIN lists l ON l.id = r.list_id WHERE r.id = ? AND r.user_id = ?').bind(id, userId).first<any>();
  if (!r) throw new HttpError(404, 'not_found', 'Einkauf nicht gefunden');
  const { results } = await env.DB.prepare('SELECT name, price_cents, quantity_text FROM prices WHERE receipt_id = ? ORDER BY rowid').bind(id).all<any>();
  return { id: r.id, date: new Date(r.bought_at).toISOString().slice(0, 10), store: r.store ?? null, list: r.list ?? null, totalCents: r.total_cents, lines: results.map((p) => ({ name: p.name, priceCents: p.price_cents, quantity: p.quantity_text })) };
}

/** Einkauf zurücknehmen: Preise und Kaufverlauf des Bons löschen (abgehakte Artikel bleiben abgehakt). */
export async function deleteReceipt(env: Env, userId: string, id: string) {
  const r = await env.DB.prepare('SELECT id FROM receipts WHERE id = ? AND user_id = ?').bind(id, userId).first();
  if (!r) throw new HttpError(404, 'not_found', 'Einkauf nicht gefunden');
  await env.DB.batch([
    env.DB.prepare('DELETE FROM prices WHERE receipt_id = ?').bind(id),
    env.DB.prepare('DELETE FROM purchases WHERE receipt_id = ?').bind(id),
    env.DB.prepare('DELETE FROM receipts WHERE id = ?').bind(id),
  ]);
  dropMemo(env, `stats-v2:${userId}:`);
}

/**
 * Bekannte Preise für die App: je Artikel (norm und Katalog-ID) der letzte Preis pro Laden aus den letzten 180 Tagen.
 * Klein genug, um es einmal zu laden und auf der Liste, im Einkaufsmodus und beim Artikel zu nutzen.
 */
export async function knownPrices(env: Env, userId: string) {
  const since = now() - 180 * DAY_MS;
  const [bon, manual] = await Promise.all([
    env.DB.prepare('SELECT p.norm, p.catalog_id, s.name AS store, p.price_cents, p.bought_at FROM prices p LEFT JOIN stores s ON s.id = p.store_id WHERE p.user_id = ? AND p.bought_at > ? ORDER BY p.bought_at DESC LIMIT 4000').bind(userId, since).all<any>(),
    // von Hand an Artikeln eingetragene Preise landen beim Abhaken im Kaufverlauf: auch die zählen
    env.DB.prepare('SELECT p.name, p.catalog_id, s.name AS store, p.price_cents, p.purchased_at AS bought_at FROM purchases p LEFT JOIN stores s ON s.id = p.store_id WHERE p.list_id IN (SELECT list_id FROM list_members WHERE user_id = ?) AND p.receipt_id IS NULL AND p.price_cents > 0 AND p.purchased_at > ? ORDER BY p.purchased_at DESC LIMIT 2000').bind(userId, since).all<any>(),
  ]);
  const results = [...bon.results, ...manual.results.map((r) => ({ ...r, norm: itemKey(r.name) }))].sort((a, b) => b.bought_at - a.bought_at);
  type P = { s: string | null; c: number; d: string };
  const out: Record<string, P[]> = {};
  const add = (k: string, r: any) => {
    const a = (out[k] ??= []);
    if (a.length >= 5 || a.some((x) => x.s === (r.store ?? null))) return;
    a.push({ s: r.store ?? null, c: r.price_cents, d: new Date(r.bought_at).toISOString().slice(0, 10) });
  };
  for (const r of results) { add(`n:${r.norm}`, r); if (r.catalog_id) add(`c:${r.catalog_id}`, r); }
  return out;
}

/** Wo ist es günstiger? Artikel mit Preisen aus mindestens zwei Läden, sortiert nach möglicher Ersparnis. */
export async function storeComparison(env: Env, userId: string, limit = 10) {
  const known = await knownPrices(env, userId);
  const names = new Map((await env.DB.prepare('SELECT norm, name FROM prices WHERE user_id = ? AND bought_at > ? GROUP BY norm').bind(userId, now() - 180 * DAY_MS).all<{ norm: string; name: string }>()).results.map((r) => [r.norm, r.name]));
  return Object.entries(known)
    .filter(([k, a]) => k.startsWith('n:') && a.filter((x) => x.s).length >= 2)
    .map(([k, a]) => {
      const withStore = a.filter((x) => x.s).sort((x, y) => x.c - y.c);
      return { name: names.get(k.slice(2)) ?? k.slice(2), cheapest: withStore[0].s, cheapestCents: withStore[0].c, highestCents: withStore[withStore.length - 1].c, saveCents: withStore[withStore.length - 1].c - withStore[0].c, stores: withStore.map((x) => ({ store: x.s, cents: x.c, date: x.d })) };
    })
    .filter((x) => x.saveCents > 0)
    .sort((x, y) => y.saveCents - x.saveCents)
    .slice(0, limit);
}

export async function latestPrices(env: Env, userId: string, q: { name?: string; catalogId?: string }) {
  const norm = q.name ? itemKey(q.name) : '';
  const rows = await env.DB.prepare('SELECT store_id, name, price_cents, bought_at FROM prices WHERE user_id = ? AND (norm = ? OR (? != \'\' AND catalog_id = ?)) ORDER BY bought_at DESC LIMIT 60')
    .bind(userId, norm, q.catalogId ?? '', q.catalogId ?? '').all<{ store_id: string | null; name: string; price_cents: number; bought_at: number }>();
  const stores = new Map((await env.DB.prepare('SELECT id, name FROM stores WHERE user_id = ?').bind(userId).all<{ id: string; name: string }>()).results.map((s) => [s.id, s.name]));
  const seen = new Set<string>();
  const prices = [];
  for (const r of rows.results) {
    const k = r.store_id ?? '';
    if (seen.has(k)) continue;
    seen.add(k);
    prices.push({ storeId: r.store_id, store: r.store_id ? stores.get(r.store_id) ?? null : null, name: r.name, priceCents: r.price_cents, boughtAt: r.bought_at });
  }
  return prices;
}

/** Preisentwicklung der letzten Tage: je Artikel erster und letzter Preis, Veränderung in Prozent (nur bei mindestens zwei Käufen). */
export async function priceTrends(env: Env, userId: string, days = 90, limit = 12) {
  const rows = await env.DB.prepare('SELECT norm, name, price_cents, bought_at FROM prices WHERE user_id = ? AND bought_at >= ? ORDER BY norm, bought_at LIMIT 1500')
    .bind(userId, now() - days * 864e5).all<{ norm: string; name: string; price_cents: number; bought_at: number }>();
  const by = new Map<string, Array<{ name: string; p: number; t: number }>>();
  for (const r of rows.results) { const a = by.get(r.norm) ?? []; a.push({ name: r.name, p: r.price_cents, t: r.bought_at }); by.set(r.norm, a); }
  const out = [...by.values()].map((a) => {
    const first = a[0], last = a[a.length - 1];
    const changePct = a.length > 1 && first.p > 0 ? Math.round(((last.p - first.p) / first.p) * 1000) / 10 : null;
    return { name: last.name, lastCents: last.p, firstCents: first.p, changePct, n: a.length, lastAt: last.t };
  });
  out.sort((a, b) => (b.changePct !== null ? 1 : 0) - (a.changePct !== null ? 1 : 0) || Math.abs(b.changePct ?? 0) - Math.abs(a.changePct ?? 0) || b.n - a.n);
  return out.slice(0, limit);
}
