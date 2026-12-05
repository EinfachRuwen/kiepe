// Artikel und Produkte (Konzept: docs/konzept/ARTIKEL-UND-PRODUKTE.md).
// Käufe und Preise merken sich das Produkt; welcher Artikel (eigenes Wort) dazugehört, wird erst beim Lesen nachgeschlagen.
// Ändert man eine Zuordnung, stimmen Verlauf, Preise und „Bald wieder nötig“ sofort und rückwirkend.
import type { Env } from './env';
import { loadCatalog } from './catalog';
import { normalize } from '../shared/normalize';
import type { CatalogItem } from '../shared/types';
import type { Matcher } from '../shared/matcher';
import { articleKey, articleName, mayReassign, sameAbbreviated, stableId, storeKey, strictCatalog, textKey, type ArticleSource } from '../shared/products';
import { HttpError, now } from './util';
import { dropMemo } from './memo';

export interface ArticleRow { id: string; owner_id: string; name: string; norm: string; catalog_id: string | null; aliases: string }
export interface ProductRow { id: string; owner_id: string; store_key: string; name: string; catalog_id: string | null; article_id: string | null; article_source: string | null }

/** Wem gehören Artikel und Produkte? Dem Haushalt, sonst der Person. Erster Eintrag = wohin Neues kommt. */
export async function scopesOf(env: Env, userId: string): Promise<string[]> {
  const h = await env.DB.prepare('SELECT household_id FROM household_members WHERE user_id = ?').bind(userId).first<{ household_id: string }>().catch(() => null);
  return h ? [`h:${h.household_id}`, `u:${userId}`] : [`u:${userId}`];
}
const inList = (a: unknown[]) => a.map(() => '?').join(',');

/** Artikel nachschlagen (nach ID, Wort und zusammengelegten Wörtern). Der Haushalt geht vor der Person. */
export class Articles {
  byId = new Map<string, ArticleRow>();
  byNorm = new Map<string, ArticleRow>();
  constructor(rows: ArticleRow[], scopes: string[]) {
    const rank = (r: ArticleRow) => { const i = scopes.indexOf(r.owner_id); return i < 0 ? 99 : i; };
    const worstFirst = [...rows].sort((a, b) => rank(b) - rank(a));
    // erst zusammengelegte Wörter, dann eigene Wörter: das eigene Wort eines Artikels schlägt den Alias eines anderen,
    // und der Haushalt schlägt die Person
    for (const r of worstFirst) for (const a of parseAliases(r.aliases)) this.byNorm.set(a, r);
    for (const r of worstFirst) { this.byId.set(r.id, r); this.byNorm.set(r.norm, r); }
  }
  add(r: ArticleRow) { this.byId.set(r.id, r); this.byNorm.set(r.norm, r); }
}
const parseAliases = (s: string | null | undefined): string[] => { try { const a = JSON.parse(s || '[]'); return Array.isArray(a) ? a.filter((x) => typeof x === 'string') : []; } catch { return []; } };

export async function loadArticles(env: Env, scopes: string[]): Promise<Articles> {
  const { results } = await env.DB.prepare(`SELECT id, owner_id, name, norm, catalog_id, aliases FROM articles WHERE owner_id IN (${inList(scopes)})`).bind(...scopes).all<ArticleRow>();
  return new Articles(results, scopes);
}

/** Wie ein Kauf, Preis oder Listeneintrag gezählt wird: Schlüssel, Anzeigename, Katalog-ID (für Icon und Bereich). */
export interface Resolved { key: string; name: string; catalogId: string | null; articleId: string | null; productId: string | null; productName: string | null }

export interface Resolver { (row: { name: string; catalog_id?: string | null; product_id?: string | null }): Resolved }

/**
 * Schlüssel für Auswertungen: immer das Wort eines Artikels ('k:wasser'), auch für Käufe ohne Bon (Listenname) und für
 * Katalogtreffer (Katalogname). Nur ein Produkt ohne Artikel und ohne Katalog zählt für sich ('p:<id>').
 */
export function makeResolver(arts: Articles, products: Map<string, ProductRow>, catalog: Map<string, CatalogItem>): Resolver {
  const fromArticle = (a: ArticleRow, p: ProductRow | null): Resolved => ({ key: `k:${a.norm}`, name: a.name, catalogId: a.catalog_id ?? p?.catalog_id ?? null, articleId: a.id, productId: p?.id ?? null, productName: p?.name ?? null });
  const fromCatalog = (c: CatalogItem, p: ProductRow | null): Resolved => {
    const a = arts.byNorm.get(normalize(c.de));
    return a ? fromArticle(a, p) : { key: `k:${normalize(c.de)}`, name: c.de, catalogId: c.id, articleId: null, productId: p?.id ?? null, productName: p?.name ?? null };
  };
  return (row) => {
    const p = row.product_id ? products.get(row.product_id) ?? null : null;
    if (p) {
      const a = p.article_id ? arts.byId.get(p.article_id) : undefined;
      if (a) return fromArticle(a, p);
      const c = p.catalog_id ? catalog.get(p.catalog_id) : undefined;
      if (c) return fromCatalog(c, p);
      return { key: `p:${p.id}`, name: p.name, catalogId: null, articleId: null, productId: p.id, productName: p.name };
    }
    const own = arts.byNorm.get(articleKey(row.name));
    if (own) return fromArticle(own, null);
    const c = row.catalog_id ? catalog.get(row.catalog_id) : undefined;
    if (c) return fromCatalog(c, null);
    const name = articleName(row.name) || row.name;
    return { key: `k:${articleKey(row.name)}`, name, catalogId: null, articleId: null, productId: null, productName: null };
  };
}

/** Resolver für eine Person: lädt Artikel ihres Haushalts und die angefragten Produkte. */
export async function resolverFor(env: Env, userId: string, productIds: Iterable<string | null | undefined>): Promise<{ resolve: Resolver; articles: Articles; scopes: string[] }> {
  const scopes = await scopesOf(env, userId);
  const [articles, { byId }] = await Promise.all([loadArticles(env, scopes), loadCatalog(env)]);
  const ids = [...new Set([...productIds].filter((x): x is string => !!x))];
  const products = new Map<string, ProductRow>();
  for (let i = 0; i < ids.length; i += 90) {
    const part = ids.slice(i, i + 90);
    const { results } = await env.DB.prepare(`SELECT * FROM products WHERE id IN (${inList(part)})`).bind(...part).all<ProductRow>();
    for (const r of results) products.set(r.id, r);
  }
  // Artikel anderer Haushalte (z. B. geteilte Liste einer Person außerhalb des Haushalts) auch kennen
  const foreign = [...new Set([...products.values()].map((p) => p.article_id).filter((a): a is string => !!a && !articles.byId.has(a)))];
  for (let i = 0; i < foreign.length; i += 90) {
    const part = foreign.slice(i, i + 90);
    const { results } = await env.DB.prepare(`SELECT id, owner_id, name, norm, catalog_id, aliases FROM articles WHERE id IN (${inList(part)})`).bind(...part).all<ArticleRow>();
    for (const r of results) articles.byId.set(r.id, r);
  }
  return { resolve: makeResolver(articles, products, byId), articles, scopes };
}

export function invalidateInsights(env: Env, userId: string) {
  dropMemo(env, `stats-v2:${userId}:`);
  dropMemo(env, `stats:${userId}:`);
  dropMemo(env, `repurchase:${userId}:`);
}

/**
 * Produkte eines Ladens erkennen und anlegen. Sammelt Anweisungen (INSERT OR IGNORE mit festen IDs, also gefahrlos doppelt),
 * die der Aufrufer zusammen mit seinen eigenen in einem Batch ausführt.
 */
export class ProductBook {
  readonly stmts: D1PreparedStatement[] = [];
  private aliases = new Map<string, string>(); // text_key -> product_id
  private products = new Map<string, ProductRow>();
  private constructor(private env: Env, readonly scope: string, readonly scopes: string[], readonly store: string, readonly articles: Articles, private matcher: Matcher, private catalog: Map<string, CatalogItem>) {}

  static async open(env: Env, userId: string, merchant: string | null | undefined): Promise<ProductBook> {
    const scopes = await scopesOf(env, userId);
    const store = storeKey(merchant);
    const [articles, cat, aliases, products] = await Promise.all([
      loadArticles(env, scopes), loadCatalog(env),
      env.DB.prepare(`SELECT text_key, product_id FROM product_aliases WHERE owner_id IN (${inList(scopes)}) AND store_key = ?`).bind(...scopes, store).all<{ text_key: string; product_id: string }>(),
      env.DB.prepare(`SELECT * FROM products WHERE owner_id IN (${inList(scopes)}) AND store_key = ?`).bind(...scopes, store).all<ProductRow>(),
    ]);
    const b = new ProductBook(env, scopes[0], scopes, store, articles, cat.matcher, cat.byId);
    for (const p of products.results) b.products.set(p.id, p);
    for (const a of aliases.results) if (b.products.has(a.product_id)) b.aliases.set(a.text_key, a.product_id);
    return b;
  }

  get(id: string): ProductRow | undefined { return this.products.get(id); }

  /** Produkt zu Bon-Text (roh) und Name finden oder anlegen. */
  resolve(raw: string | null | undefined, name: string): ProductRow {
    const display = name.trim().slice(0, 120) || (raw ?? '').trim().slice(0, 120) || '?';
    const keys = [...new Set([raw ? textKey(raw) : '', textKey(display)].filter(Boolean))];
    let p: ProductRow | undefined;
    for (const k of keys) { const id = this.aliases.get(k); if (id) { p = this.products.get(id); if (p) break; } }
    if (!p) p = [...this.products.values()].find((x) => sameAbbreviated(x.name, display));
    if (!p) {
      const t = now();
      const cat = strictCatalog(this.matcher, display) ?? (raw ? strictCatalog(this.matcher, raw) : null);
      p = { id: stableId('pr', this.scope, this.store, keys[keys.length - 1]), owner_id: this.scope, store_key: this.store, name: display, catalog_id: cat?.item.id ?? null, article_id: null, article_source: null };
      this.stmts.push(this.env.DB.prepare('INSERT OR IGNORE INTO products (id, owner_id, store_key, name, catalog_id, article_id, article_source, created_at, updated_at) VALUES (?, ?, ?, ?, ?, NULL, NULL, ?, ?)')
        .bind(p.id, p.owner_id, p.store_key, p.name, p.catalog_id, t, t));
      this.products.set(p.id, p);
      // Gleichnamiger Artikel (Produkt „Zucchini“, Wort „Zucchini“) oder sicherer Katalogtreffer: vorläufig zuordnen
      const same = this.articles.byNorm.get(articleKey(display));
      if (same) this.assign(p.id, same.name, 'catalog');
      else if (cat) this.assign(p.id, cat.item.de, 'catalog', cat.item.id);
    }
    for (const k of keys) {
      if (this.aliases.get(k) === p.id) continue;
      this.aliases.set(k, p.id);
      this.stmts.push(this.env.DB.prepare('INSERT OR IGNORE INTO product_aliases (owner_id, store_key, text_key, product_id) VALUES (?, ?, ?, ?)').bind(this.scope, this.store, k, p.id));
    }
    return p;
  }

  /** Artikel mit diesem Wort (anlegen, falls neu). */
  article(word: string, catalogId?: string | null): ArticleRow {
    const name = articleName(word) || word.trim().slice(0, 80);
    const norm = articleKey(name);
    const have = this.articles.byNorm.get(norm);
    if (have) return have;
    const t = now();
    const cat = catalogId ?? strictCatalog(this.matcher, name)?.item.id ?? null;
    const a: ArticleRow = { id: stableId('ar', this.scope, norm), owner_id: this.scope, name, norm, catalog_id: cat, aliases: '[]' };
    this.stmts.push(this.env.DB.prepare('INSERT OR IGNORE INTO articles (id, owner_id, name, norm, catalog_id, aliases, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').bind(a.id, a.owner_id, a.name, a.norm, a.catalog_id, '[]', t, t));
    this.articles.add(a);
    return a;
  }

  /** Produkt einem Artikel zuordnen, wenn die Quelle mindestens so verlässlich ist wie die bisherige. */
  assign(productId: string, word: string, source: ArticleSource, catalogId?: string | null): boolean {
    const p = this.products.get(productId);
    if (!p || !word.trim()) return false;
    const a = this.article(word, catalogId);
    if (p.article_id === a.id) {
      if (p.article_source !== source && mayReassign(p.article_source, source)) { p.article_source = source; this.stmts.push(this.env.DB.prepare('UPDATE products SET article_source = ?, updated_at = ? WHERE id = ?').bind(source, now(), p.id)); }
      return false;
    }
    if (!mayReassign(p.article_source, source)) return false;
    p.article_id = a.id;
    p.article_source = source;
    this.stmts.push(this.env.DB.prepare('UPDATE products SET article_id = ?, article_source = ?, updated_at = ? WHERE id = ?').bind(a.id, source, now(), p.id));
    return true;
  }
}

/** Batch in Teilen ausführen (D1 mag keine riesigen Batches). */
export async function runBatched(env: Env, stmts: D1PreparedStatement[], size = 80) {
  for (let i = 0; i < stmts.length; i += size) await env.DB.batch(stmts.slice(i, i + size));
}

// ---------- Verwaltung (App, MCP) ----------

async function ownedProduct(env: Env, scopes: string[], id: string) {
  const p = await env.DB.prepare(`SELECT * FROM products WHERE id = ? AND owner_id IN (${inList(scopes)})`).bind(id, ...scopes).first<ProductRow>();
  if (!p) throw new HttpError(404, 'not_found', 'Produkt nicht gefunden');
  return p;
}
async function ownedArticle(env: Env, scopes: string[], id: string) {
  const a = await env.DB.prepare(`SELECT * FROM articles WHERE id = ? AND owner_id IN (${inList(scopes)})`).bind(id, ...scopes).first<ArticleRow>();
  if (!a) throw new HttpError(404, 'not_found', 'Artikel nicht gefunden');
  return a;
}

/** Käufe, letzter Preis und Laden je Produkt (für Listen der Verwaltung). */
async function productStats(env: Env, ids: string[]) {
  const out = new Map<string, { n: number; last: number; cents: number | null; merchant: string | null }>();
  for (let i = 0; i < ids.length; i += 90) {
    const part = ids.slice(i, i + 90);
    const { results } = await env.DB.prepare(`SELECT p.product_id AS id, COUNT(*) AS n, MAX(p.purchased_at) AS last,
      (SELECT x.price_cents FROM purchases x WHERE x.product_id = p.product_id ORDER BY x.purchased_at DESC LIMIT 1) AS cents
      FROM purchases p WHERE p.product_id IN (${inList(part)}) GROUP BY p.product_id`).bind(...part).all<{ id: string; n: number; last: number; cents: number | null }>();
    for (const r of results) out.set(r.id, { n: r.n, last: r.last, cents: r.cents, merchant: null });
  }
  return out;
}

const storeLabel = (k: string) => (k === '-' ? null : k.charAt(0).toUpperCase() + k.slice(1));

/** Alle Artikel mit ihren Produkten (Wortschatz). */
export async function listArticles(env: Env, userId: string) {
  const scopes = await scopesOf(env, userId);
  const [{ results: arts }, { results: prods }, { byId }] = await Promise.all([
    env.DB.prepare(`SELECT * FROM articles WHERE owner_id IN (${inList(scopes)}) ORDER BY name COLLATE NOCASE`).bind(...scopes).all<ArticleRow>(),
    env.DB.prepare(`SELECT * FROM products WHERE owner_id IN (${inList(scopes)}) AND article_id IS NOT NULL`).bind(...scopes).all<ProductRow>(),
    loadCatalog(env),
  ]);
  const stats = await productStats(env, prods.map((p) => p.id));
  const by = new Map<string, ProductRow[]>();
  for (const p of prods) { const a = by.get(p.article_id!) ?? []; a.push(p); by.set(p.article_id!, a); }
  return arts.map((a) => {
    const ps = (by.get(a.id) ?? []).map((p) => ({ id: p.id, name: p.name, store: storeLabel(p.store_key), source: p.article_source, purchases: stats.get(p.id)?.n ?? 0, lastCents: stats.get(p.id)?.cents ?? null }))
      .sort((x, y) => y.purchases - x.purchases);
    return { id: a.id, name: a.name, catalogId: a.catalog_id, icon: a.catalog_id ? byId.get(a.catalog_id)?.i ?? null : null, aliases: parseAliases(a.aliases), products: ps, purchases: ps.reduce((s, p) => s + p.purchases, 0) };
  }).filter((a) => a.products.length || a.purchases);
}

/** Produkte ohne eigenes Wort (oder nur mit Katalog-Vorschlag), wichtigste zuerst: oft und zuletzt gekauft. */
export async function unassignedProducts(env: Env, userId: string, opts: { includeCatalog?: boolean; minPurchases?: number; limit?: number } = {}) {
  const scopes = await scopesOf(env, userId);
  const { results } = await env.DB.prepare(`SELECT pr.*, COUNT(p.id) AS n, MAX(p.purchased_at) AS last,
      (SELECT x.price_cents FROM purchases x WHERE x.product_id = pr.id ORDER BY x.purchased_at DESC LIMIT 1) AS cents
    FROM products pr JOIN purchases p ON p.product_id = pr.id
    WHERE pr.owner_id IN (${inList(scopes)}) AND (pr.article_id IS NULL ${opts.includeCatalog ? "OR pr.article_source = 'catalog'" : ''})
    GROUP BY pr.id HAVING COUNT(p.id) >= ? ORDER BY COUNT(p.id) DESC, MAX(p.purchased_at) DESC LIMIT ?`)
    .bind(...scopes, Math.max(1, opts.minPurchases ?? 2), Math.min(Math.max(opts.limit ?? 50, 1), 300)).all<ProductRow & { n: number; last: number; cents: number | null }>();
  const arts = await loadArticles(env, scopes);
  return results.map((p) => ({
    id: p.id, name: p.name, store: storeLabel(p.store_key), purchases: p.n, lastAt: new Date(p.last).toISOString(), lastCents: p.cents,
    suggestion: p.article_id ? arts.byId.get(p.article_id)?.name ?? null : null,
  }));
}

export async function countUnassigned(env: Env, userId: string): Promise<number> {
  const scopes = await scopesOf(env, userId);
  const r = await env.DB.prepare(`SELECT COUNT(*) AS n FROM (SELECT pr.id FROM products pr JOIN purchases p ON p.product_id = pr.id WHERE pr.owner_id IN (${inList(scopes)}) AND pr.article_id IS NULL GROUP BY pr.id HAVING COUNT(p.id) >= 2)`).bind(...scopes).first<{ n: number }>();
  return r?.n ?? 0;
}

/** Produkte einem Wort zuordnen (von Hand oder durch einen Assistenten). Legt das Wort an, wenn es neu ist. */
export async function assignProducts(env: Env, userId: string, productIds: string[], word: string, source: ArticleSource = 'manual') {
  const w = articleName(word);
  if (!w) throw new HttpError(400, 'bad_request', 'Wort fehlt');
  const scopes = await scopesOf(env, userId);
  const books = new Map<string, ProductBook>();
  let changed = 0;
  let article: ArticleRow | null = null;
  const stmts: D1PreparedStatement[] = [];
  for (const id of [...new Set(productIds)].slice(0, 200)) {
    const p = await ownedProduct(env, scopes, id);
    let b = books.get(p.store_key);
    if (!b) { b = await ProductBook.open(env, userId, p.store_key); books.set(p.store_key, b); }
    if (b.assign(p.id, w, source)) changed++;
    article = b.article(w);
  }
  for (const b of books.values()) stmts.push(...b.stmts);
  await runBatched(env, stmts);
  invalidateInsights(env, userId);
  return { article: article ? { id: article.id, name: article.name } : null, changed };
}

/** Produkt vom Artikel lösen (zählt dann wieder für sich). */
export async function unassignProduct(env: Env, userId: string, productId: string) {
  const scopes = await scopesOf(env, userId);
  await ownedProduct(env, scopes, productId);
  await env.DB.prepare("UPDATE products SET article_id = NULL, article_source = 'manual', updated_at = ? WHERE id = ?").bind(now(), productId).run();
  invalidateInsights(env, userId);
}

/** Artikel umbenennen. Das alte Wort bleibt als Alias (Käufe von der Liste unter dem alten Namen zählen weiter mit). */
export async function renameArticle(env: Env, userId: string, id: string, name: string) {
  const scopes = await scopesOf(env, userId);
  const a = await ownedArticle(env, scopes, id);
  const n = articleName(name);
  const norm = articleKey(n);
  if (!n) throw new HttpError(400, 'bad_request', 'Name fehlt');
  const other = await env.DB.prepare(`SELECT id FROM articles WHERE owner_id = ? AND norm = ? AND id != ?`).bind(a.owner_id, norm, id).first<{ id: string }>();
  if (other) return mergeArticles(env, userId, [id], other.id, n);
  const aliases = [...new Set([...parseAliases(a.aliases), a.norm].filter((x) => x !== norm))];
  await env.DB.prepare('UPDATE articles SET name = ?, norm = ?, aliases = ?, updated_at = ? WHERE id = ?').bind(n, norm, JSON.stringify(aliases), now(), id).run();
  invalidateInsights(env, userId);
  return { id, name: n };
}

/** Artikel zusammenlegen („Mineralwasser“ in „Wasser“): alle Produkte wandern, alte Wörter werden Aliasse. */
export async function mergeArticles(env: Env, userId: string, fromIds: string[], intoId: string, rename?: string) {
  const scopes = await scopesOf(env, userId);
  const into = await ownedArticle(env, scopes, intoId);
  const aliases = new Set(parseAliases(into.aliases));
  const stmts: D1PreparedStatement[] = [];
  for (const id of [...new Set(fromIds)].filter((x) => x !== intoId)) {
    const a = await ownedArticle(env, scopes, id);
    aliases.add(a.norm);
    for (const x of parseAliases(a.aliases)) aliases.add(x);
    stmts.push(env.DB.prepare("UPDATE products SET article_id = ?, article_source = 'manual', updated_at = ? WHERE article_id = ?").bind(intoId, now(), id));
    stmts.push(env.DB.prepare('DELETE FROM articles WHERE id = ?').bind(id));
  }
  const name = rename ? articleName(rename) : into.name;
  const norm = articleKey(name);
  aliases.delete(norm);
  if (norm !== into.norm) aliases.add(into.norm);
  aliases.delete(norm);
  stmts.push(env.DB.prepare('UPDATE articles SET name = ?, norm = ?, aliases = ?, updated_at = ? WHERE id = ?').bind(name, norm, JSON.stringify([...aliases]), now(), intoId));
  await runBatched(env, stmts);
  invalidateInsights(env, userId);
  return { id: intoId, name };
}

/** Artikel entfernen: Produkte zählen wieder für sich. */
export async function deleteArticle(env: Env, userId: string, id: string) {
  const scopes = await scopesOf(env, userId);
  await ownedArticle(env, scopes, id);
  await env.DB.batch([
    env.DB.prepare("UPDATE products SET article_id = NULL, article_source = 'manual', updated_at = ? WHERE article_id = ?").bind(now(), id),
    env.DB.prepare('DELETE FROM articles WHERE id = ?').bind(id),
  ]);
  invalidateInsights(env, userId);
}

/** Vorschläge für ein Produkt: passende eigene Wörter (gleiche Wörter im Namen, gleicher Katalogbereich), dann häufige. */
export async function suggestWords(env: Env, userId: string, productId: string): Promise<string[]> {
  const scopes = await scopesOf(env, userId);
  const p = await ownedProduct(env, scopes, productId);
  const [arts, { byId, matcher }] = await Promise.all([loadArticles(env, scopes), loadCatalog(env)]);
  const words = new Set(normalize(p.name).split(' ').filter((w) => w.length >= 3));
  const out: string[] = [];
  const add = (s: string | null | undefined) => { if (s && !out.some((x) => normalize(x) === normalize(s))) out.push(s); };
  const cat = p.catalog_id ? byId.get(p.catalog_id) : null;
  for (const a of arts.byId.values()) if (a.norm.split(' ').some((w) => words.has(w)) || (cat && a.catalog_id === cat.id)) add(a.name);
  if (cat) add(cat.de);
  for (const r of matcher.search(p.name, 3)) if (r.score >= 0.7) add(r.item.de);
  return out.slice(0, 6);
}
