// Einmalige Übernahme des Altbestands in Artikel und Produkte (Konzept: docs/konzept/ARTIKEL-UND-PRODUKTE.md, Abschnitt 6).
// Läuft in Portionen (Bons nach rowid, Fortschritt in settings), bei Bedarf vor Auswertungen und täglich im Cron.
// Jeder Schritt setzt absolute Werte (kein Abziehen), deshalb schadet es nicht, wenn ein Bon zweimal drankommt.
//  1. Bon-Zeilen einordnen (Produkt, Rabatt, Pfand …), Rabatte mit der Zeile darüber verrechnen.
//  2. Käufe und Preise von Rabatt-, Pfand- und Tütenzeilen löschen; die übrigen bekommen ihr Produkt und den Preis nach Rabatt.
//  3. Ein Kauf, der beim Übernehmen einem Listeneintrag zugeordnet wurde (anderer Name als die Bon-Zeile), bringt dem Produkt
//     das eigene Wort bei. Katalog-IDs werden streng neu bestimmt (keine Treffer über einzelne Wörter mehr).
import type { Env } from './env';
import { unwrapDb } from './d1guard';
import { dropMemo } from './memo';
import { itemKey } from './lists';
import { classifyLine, netLines, textKey } from '../shared/products';
import { ProductBook, runBatched } from './products';

const DONE_KEY = 'products_v1';
const CURSOR_KEY = 'products_v1_cursor';
const done = new WeakSet<object>();
let running: Promise<number> | null = null;

/** Nur für Tests: die Übernahme in diesem Isolate erneut erlauben. */
export function resetProductMigration(env: Env) { done.delete(unwrapDb(env.DB)); }

/** Altbestand übernehmen, höchstens maxReceipts Bons pro Aufruf. Liefert die Zahl bearbeiteter Bons (0 = fertig). */
export function migrateProducts(env: Env, maxReceipts = 80): Promise<number> {
  const db = unwrapDb(env.DB);
  if (done.has(db)) return Promise.resolve(0);
  if (running) return running;
  running = run(env, db, maxReceipts).finally(() => { running = null; });
  return running;
}

async function setting(env: Env, key: string) {
  return (await env.DB.prepare('SELECT value FROM settings WHERE key = ?').bind(key).first<{ value: string }>().catch(() => null))?.value ?? null;
}
const put = (env: Env, key: string, value: string) => env.DB.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').bind(key, value);

async function run(env: Env, db: object, maxReceipts: number): Promise<number> {
  if (await setting(env, DONE_KEY)) { done.add(db); return 0; }
  let cursor = Number(await setting(env, CURSOR_KEY)) || 0;
  let total = 0;
  const CHUNK = 20;
  while (total < maxReceipts) {
    const { results: receipts } = await env.DB.prepare("SELECT rowid AS rid, id, user_id, merchant, store_id, list_id FROM receipts WHERE rowid > ? AND kind = 'groceries' ORDER BY rowid LIMIT ?")
      .bind(cursor, Math.min(CHUNK, maxReceipts - total)).all<{ rid: number; id: string; user_id: string; merchant: string; store_id: string | null; list_id: string | null }>();
    if (!receipts.length) {
      await put(env, DONE_KEY, String(Date.now())).run();
      done.add(db);
      dropMemo(env, 'repurchase:'); dropMemo(env, 'stats');
      return total;
    }
    await migrateChunk(env, receipts);
    cursor = receipts[receipts.length - 1].rid;
    await put(env, CURSOR_KEY, String(cursor)).run();
    total += receipts.length;
  }
  dropMemo(env, 'repurchase:'); dropMemo(env, 'stats');
  return total;
}

type Line = { id: string; receipt_id: string; pos: number; name: string; price_cents: number; quantity: number | null; raw_text: string | null };
type Purchase = { id: string; receipt_id: string; name: string; price_cents: number | null; catalog_id: string | null };
type Price = { id: string; receipt_id: string; name: string; price_cents: number; quantity_text: string };

async function migrateChunk(env: Env, receipts: Array<{ id: string; user_id: string; merchant: string; store_id: string | null }>) {
  const ids = receipts.map((r) => r.id);
  const ph = ids.map(() => '?').join(',');
  const [lines, purchases, prices, stores] = await Promise.all([
    env.DB.prepare(`SELECT id, receipt_id, pos, name, price_cents, quantity, raw_text FROM receipt_lines WHERE receipt_id IN (${ph}) ORDER BY receipt_id, pos`).bind(...ids).all<Line>(),
    env.DB.prepare(`SELECT id, receipt_id, name, price_cents, catalog_id FROM purchases WHERE receipt_id IN (${ph})`).bind(...ids).all<Purchase>(),
    env.DB.prepare(`SELECT id, receipt_id, name, price_cents, quantity_text FROM prices WHERE receipt_id IN (${ph})`).bind(...ids).all<Price>(),
    env.DB.prepare(`SELECT id, name FROM stores WHERE id IN (SELECT store_id FROM receipts WHERE id IN (${ph}))`).bind(...ids).all<{ id: string; name: string }>(),
  ]);
  const storeName = new Map(stores.results.map((s) => [s.id, s.name]));
  const group = <T extends { receipt_id: string }>(rows: T[]) => { const m = new Map<string, T[]>(); for (const r of rows) { const a = m.get(r.receipt_id) ?? []; a.push(r); m.set(r.receipt_id, a); } return m; };
  const L = group(lines.results), P = group(purchases.results), R = group(prices.results);
  const books = new Map<string, ProductBook>();
  const stmts: D1PreparedStatement[] = [];
  for (const r of receipts) {
    const merchant = r.merchant || (r.store_id ? storeName.get(r.store_id) ?? '' : '');
    const bk = `${r.user_id}|${merchant.toLowerCase()}`;
    let book = books.get(bk);
    if (!book) { book = await ProductBook.open(env, r.user_id, merchant); books.set(bk, book); }
    const rl = L.get(r.id) ?? [];
    const netted = netLines(rl.map((l) => ({ ...l, text: l.name, priceCents: l.price_cents })));
    const productOf = new Map<number, string>(); // Zeilenindex -> Produkt
    netted.forEach((n, i) => {
      const l = rl[i];
      let pid: string | null = null;
      if (n.kind === 'product') pid = book!.resolve(l.raw_text, l.name).id;
      if (pid) productOf.set(i, pid);
      stmts.push(env.DB.prepare('UPDATE receipt_lines SET kind = ?, net_cents = ?, product_id = ? WHERE id = ?').bind(n.kind, n.netCents, pid, l.id));
    });
    // Käufe und Preise den Zeilen zuordnen: erst gleicher Name, dann gleicher Betrag
    const pair = <T>(rows: T[], name: (x: T) => string, gross: (x: T) => number | null) => {
      const used = new Set<number>();
      return rows.map((x) => {
        const k = textKey(name(x));
        let i = rl.findIndex((l, j) => !used.has(j) && textKey(l.name) === k);
        if (i < 0) i = rl.findIndex((l, j) => !used.has(j) && netted[j].kind === 'product' && gross(x) !== null && l.price_cents === gross(x));
        if (i >= 0) used.add(i);
        return i;
      });
    };
    const ps = P.get(r.id) ?? [];
    pair(ps, (x) => x.name, (x) => x.price_cents).forEach((i, k) => {
      const p = ps[k];
      const kind = i >= 0 ? netted[i].kind : classifyLine(p.name, p.price_cents ?? 0);
      if (kind !== 'product') { stmts.push(env.DB.prepare('DELETE FROM purchases WHERE id = ?').bind(p.id)); return; }
      const pid = i >= 0 ? productOf.get(i)! : book!.resolve(null, p.name).id;
      const prod = book!.get(pid)!;
      // anderer Name als die Bon-Zeile: beim Übernehmen einem Listeneintrag zugeordnet → eigenes Wort
      if (i >= 0 && textKey(p.name) !== textKey(rl[i].name)) book!.assign(pid, p.name, 'list');
      const listMatched = i >= 0 && textKey(p.name) !== textKey(rl[i].name);
      stmts.push(env.DB.prepare('UPDATE purchases SET product_id = ?, price_cents = ?, catalog_id = ? WHERE id = ?')
        .bind(pid, i >= 0 ? netted[i].netCents : p.price_cents, listMatched ? p.catalog_id : prod.catalog_id, p.id));
    });
    const qtyOf = (q: string) => Number(/^(\d+)×/.exec(q ?? '')?.[1] ?? 1) || 1;
    const pr = R.get(r.id) ?? [];
    pair(pr, (x) => x.name, (x) => x.price_cents * qtyOf(x.quantity_text)).forEach((i, k) => {
      const p = pr[k];
      const kind = i >= 0 ? netted[i].kind : classifyLine(p.name, p.price_cents);
      const net = i >= 0 ? Math.round(netted[i].netCents / qtyOf(p.quantity_text)) : p.price_cents;
      if (kind !== 'product' || net <= 0) { stmts.push(env.DB.prepare('DELETE FROM prices WHERE id = ?').bind(p.id)); return; }
      const pid = i >= 0 ? productOf.get(i)! : book!.resolve(null, p.name).id;
      const prod = book!.get(pid)!;
      stmts.push(env.DB.prepare('UPDATE prices SET product_id = ?, price_cents = ?, name = ?, norm = ?, catalog_id = ? WHERE id = ?').bind(pid, net, prod.name, itemKey(prod.name), prod.catalog_id, p.id));
    });
  }
  const all: D1PreparedStatement[] = [];
  for (const b of books.values()) all.push(...b.stmts);
  await runBatched(env, [...all, ...stmts]);
}
