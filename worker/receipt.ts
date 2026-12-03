// Kassenbon: Bon-Kürzel verständlich machen, Positionen den Artikeln der Liste zuordnen, Preise speichern.
import type { Env } from './env';
import type { Actor } from './lists';
import { broadcastChange, itemKey, setItemStatus } from './lists';
import { loadCatalog } from './catalog';
import { normalize } from '../shared/normalize';
import type { Matcher } from '../shared/matcher';
import { now, randomId } from './util';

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

export async function applyReceipt(env: Env, actor: Actor, listId: string, userId: string, lines: ApplyLine[], opts: { storeId?: string | null; date?: string | null }) {
  let storeId = opts.storeId ?? null;
  if (storeId) storeId = (await env.DB.prepare('SELECT id FROM stores WHERE id = ? AND user_id = ?').bind(storeId, userId).first<{ id: string }>())?.id ?? null;
  else storeId = (await env.DB.prepare('SELECT store_id FROM lists WHERE id = ?').bind(listId).first<{ store_id: string | null }>())?.store_id ?? null;
  const day = opts.date && /^\d{4}-\d{2}-\d{2}$/.test(opts.date) ? Date.parse(`${opts.date}T12:00:00Z`) : NaN;
  const boughtAt = Number.isFinite(day) && day <= now() + 864e5 ? day : now();
  let checked = 0;
  const stmts: D1PreparedStatement[] = [];
  const seen = new Set<string>();
  for (const l of lines) {
    const item = l.itemId ? await env.DB.prepare('SELECT id, name, catalog_id, status FROM list_items WHERE id = ? AND list_id = ?').bind(l.itemId, listId).first<ReceiptItem>() : null;
    if (item) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      // Preis zuerst, damit der Einkaufsverlauf (purchases) ihn schon sieht
      await env.DB.prepare('UPDATE list_items SET price_cents = ?, updated_at = ? WHERE id = ?').bind(l.priceCents, now(), item.id).run();
      if (l.check && item.status === 'open') { await setItemStatus(env, actor, listId, item.id, 'done', { preauthorized: true, quiet: true, learn: false }); checked++; }
    }
    const name = (item?.name ?? l.name).trim().slice(0, 120);
    if (!name) continue;
    const qty = l.quantity && l.quantity > 1 ? l.quantity : 1;
    stmts.push(env.DB.prepare('INSERT INTO prices (id, user_id, list_id, store_id, name, norm, catalog_id, price_cents, quantity_text, bought_at, source) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(randomId(), userId, listId, storeId, name, itemKey(name), item?.catalog_id ?? null, Math.round(l.priceCents / qty), qty > 1 ? `${qty}×` : '', boughtAt, 'receipt'));
  }
  for (let i = 0; i < stmts.length; i += 50) await env.DB.batch(stmts.slice(i, i + 50));
  if (checked || seen.size) await broadcastChange(env, listId, actor);
  return { checked, saved: stmts.length };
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
