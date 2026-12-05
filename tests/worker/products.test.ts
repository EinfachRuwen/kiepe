import { describe, it, expect, beforeEach } from 'vitest';
import { createEnv, hasSqlite } from '../support/d1';
import { migrate } from '../../worker/schema';
import { saveBon } from '../../worker/bons';
import { repurchase, purchaseHistory } from '../../worker/insights';
import { knownPrices } from '../../worker/receipt';
import { statsOverview } from '../../worker/stats';
import { migrateProducts, resetProductMigration } from '../../worker/products-backfill';
import { assignProducts, listArticles, mergeArticles, renameArticle, unassignedProducts, scopesOf } from '../../worker/products';
import { dropMemo } from '../../worker/memo';

const DAY = 864e5;
const day = (d: number) => new Date(Date.now() - d * DAY).toISOString().slice(0, 10);
const actor = { id: 'u1', name: 'Ada' };

describe.skipIf(!hasSqlite)('Artikel und Produkte', () => {
  let env: any;
  const q = async (sql: string, ...b: unknown[]) => (await env.DB.prepare(sql).bind(...b).all()).results as any[];
  const fresh = () => { dropMemo(env, ''); };
  beforeEach(async () => {
    ({ env } = createEnv());
    await migrate(env.DB);
    await env.DB.prepare("INSERT INTO users (id, email, name, password_hash, role, created_at) VALUES ('u1', 'a@example.org', 'Ada', 'x', 'admin', 0), ('u2', 'b@example.org', 'Bob', 'x', 'user', 0)").run();
    await env.DB.prepare("INSERT INTO lists (id, name, owner_id, created_at, updated_at) VALUES ('l1', 'Einkauf', 'u1', 0, 0)").run();
    await env.DB.prepare("INSERT INTO list_members (list_id, user_id, role, joined_at) VALUES ('l1', 'u1', 'owner', 0)").run();
    await env.DB.prepare("INSERT INTO settings (key, value) VALUES ('products_v1', '1')").run(); // neue Datenbank: nichts zu übernehmen
  });

  const lidl = (daysAgo: number, extra: Array<{ name: string; priceCents: number; raw?: string }> = []) => saveBon(env, actor, 'u1', null, [
    { name: 'Mineralwasser medium', raw: 'SASKIA MIN.WASS.MED', priceCents: 19, check: false },
    { name: 'Pfand 0,25 EM', priceCents: 25, check: false },
    { name: 'Rügenwalder Spicker Grillgemüse', priceCents: 199, check: false },
    { name: 'Lidl Plus Rabatt', priceCents: -50, check: false },
    { name: 'Papiertragetasche', priceCents: 20, check: false },
    ...extra.map((x) => ({ ...x, check: false })),
  ], { merchant: 'Lidl', date: day(daysAgo) });

  it('zählt Rabatt, Pfand und Tüte nicht als Kauf und verrechnet den Rabatt', async () => {
    const r = await lidl(1);
    expect(r.saved).toBe(5);
    const purchases = await q('SELECT name, price_cents, product_id FROM purchases ORDER BY name');
    expect(purchases.map((p) => p.name)).toEqual(['Mineralwasser medium', 'Rügenwalder Spicker Grillgemüse']);
    expect(purchases.find((p) => p.name.startsWith('Rügen')).price_cents).toBe(149);
    expect(purchases.every((p) => p.product_id)).toBe(true);
    const lines = await q('SELECT name, kind, net_cents, raw_text, product_id FROM receipt_lines ORDER BY pos');
    expect(lines.map((l) => l.kind)).toEqual(['product', 'deposit', 'product', 'discount', 'bag']);
    expect(lines[0].raw_text).toBe('SASKIA MIN.WASS.MED');
    expect((await q('SELECT total_cents FROM receipts'))[0].total_cents).toBe(213); // Summe bleibt auf den Cent gleich
    expect(await q("SELECT * FROM prices WHERE name LIKE '%Rabatt%' OR name LIKE '%Pfand%'")).toEqual([]);
  });

  it('erkennt dasselbe Produkt am Bon-Text wieder, auch wenn die KI es anders nennt', async () => {
    await lidl(10);
    await saveBon(env, actor, 'u1', null, [{ name: 'Saskia Mineralwasser Medium 1,5 l', raw: 'SASKIA MIN.WASS.MED', priceCents: 19, check: false }], { merchant: 'LIDL', date: day(3) });
    await saveBon(env, actor, 'u1', null, [{ name: 'Rügenwalder-Spicker Grillgemüse', priceCents: 199, check: false }], { merchant: 'Lidl', date: day(2) });
    expect((await q('SELECT COUNT(DISTINCT product_id) AS n FROM purchases'))[0].n).toBe(2);
  });

  it('Bald wieder nötig zählt nach dem eigenen Wort, rückwirkend nach einer Zuordnung', async () => {
    for (const d of [70, 56, 42, 28, 14]) await lidl(d, [{ name: 'Mineralwasser still', priceCents: 19 }]);
    fresh();
    let r: any = await repurchase(env, 'u1', { limit: 20 });
    const names = () => r.suggestions.map((s: any) => s.name);
    expect(names().some((n: string) => /rabatt|pfand|tasche/i.test(n))).toBe(false);
    // Katalog: beide Wasser landen beim Katalogwort „Mineralwasser“
    expect(names()).toContain('Mineralwasser');
    // Ich schreibe „Wasser“ und „Aufschnitt“: zuordnen
    const un = await unassignedProducts(env, 'u1', { includeCatalog: true });
    const water = un.filter((p) => /wasser/i.test(p.name)).map((p) => p.id);
    expect(water).toHaveLength(2);
    await assignProducts(env, 'u1', water, 'Wasser');
    await assignProducts(env, 'u1', un.filter((p) => /spicker/i.test(p.name)).map((p) => p.id), 'Aufschnitt');
    fresh();
    r = await repurchase(env, 'u1', { limit: 20 });
    expect(names()).toEqual(expect.arrayContaining(['Wasser', 'Aufschnitt']));
    expect(names()).not.toContain('Mineralwasser');
    const w = r.suggestions.find((s: any) => s.name === 'Wasser');
    expect(w.purchases).toBe(5);
    expect(w.reason).toMatch(/zuletzt vor/);
    // „+“ legt das eigene Wort auf die Liste; steht es schon drauf, kommt kein Vorschlag
    await env.DB.prepare("INSERT INTO list_items (id, list_id, name, status, created_at, updated_at) VALUES ('i1', 'l1', 'Wasser', 'open', 0, 0)").run();
    r = await repurchase(env, 'u1', { limit: 20 });
    expect(names()).not.toContain('Wasser');
  });

  it('Preise finden das Produkt unter dem eigenen Wort, auch unter zusammengelegten Wörtern', async () => {
    await env.DB.prepare("INSERT INTO stores (id, user_id, name, created_at) VALUES ('s1', 'u1', 'Lidl', 0), ('s2', 'u1', 'Kaufland', 0)").run();
    await saveBon(env, actor, 'u1', null, [{ name: 'Nuss-Nougat-Creme', priceCents: 149, check: false }], { merchant: 'Lidl', date: day(2) });
    const [p] = await unassignedProducts(env, 'u1', { minPurchases: 1 });
    expect(p.name).toBe('Nuss-Nougat-Creme');
    await assignProducts(env, 'u1', [p.id], 'Nussaufstrich');
    const [a] = await listArticles(env, 'u1');
    await renameArticle(env, 'u1', a.id, 'Nutella');
    let known: any = await knownPrices(env, 'u1');
    expect(known['n:nutella'][0]).toMatchObject({ c: 149, p: 'Nuss-Nougat-Creme' });
    expect(known['n:nussaufstrich']).toBeTruthy(); // altes Wort bleibt als Alias
    // zusammenlegen
    await saveBon(env, actor, 'u1', null, [{ name: 'Nusskati', priceCents: 129, check: false }], { merchant: 'Kaufland', date: day(1) });
    const k = (await unassignedProducts(env, 'u1', { minPurchases: 1 })).find((x) => x.name === 'Nusskati')!;
    const res = await assignProducts(env, 'u1', [k.id], 'Schokocreme');
    await mergeArticles(env, 'u1', [res.article!.id], a.id);
    known = await knownPrices(env, 'u1');
    expect(known['n:nutella'].map((x: any) => x.p).sort()).toEqual(['Nuss-Nougat-Creme', 'Nusskati']);
  });

  it('ein Bon, der einen Listeneintrag abhakt, bringt dem Produkt das eigene Wort bei', async () => {
    await env.DB.prepare("INSERT INTO list_items (id, list_id, name, status, created_at, updated_at) VALUES ('i1', 'l1', 'Aufschnitt', 'open', 0, 0), ('i2', 'l1', 'Nutella', 'open', 0, 0)").run();
    const r = await saveBon(env, actor, 'u1', 'l1', [
      { itemId: 'i1', name: 'Aufschnitt', raw: 'RUEGENW.SPICK.GRILL', product: 'Rügenwalder Spicker Grillgemüse', priceCents: 199, check: true },
      { name: 'Nusskati', raw: 'NUSSKATI', priceCents: 129, check: true },
    ], { merchant: 'Lidl', date: day(0) });
    expect(r.checked).toBe(1);
    const prod = (await q("SELECT p.name, a.name AS article, p.article_source FROM products p JOIN articles a ON a.id = p.article_id WHERE p.name LIKE 'Rügen%'"))[0];
    expect(prod).toMatchObject({ article: 'Aufschnitt', article_source: 'list' });
    // Rest-Frage: offen geblieben ist „Nutella“, neu war „Nusskati“
    expect(r.leftovers!.items.map((i: any) => i.name)).toEqual(['Nutella']);
    expect(r.leftovers!.products.map((p: any) => p.name)).toEqual(['Nusskati']);
    const hist = await purchaseHistory(env, 'u1', 30);
    expect(hist.find((h) => h.name === 'Aufschnitt')?.product).toBe('Rügenwalder Spicker Grillgemüse');
    // nächster Bon mit demselben Text: ohne Liste schon „Aufschnitt“
    await saveBon(env, actor, 'u1', null, [{ name: 'Veganer Aufschnitt Grillgut', raw: 'RUEGENW.SPICK.GRILL', priceCents: 199, check: false }], { merchant: 'Lidl', date: day(0) });
    const h2 = await purchaseHistory(env, 'u1', 30);
    expect(h2.filter((h) => h.name === 'Aufschnitt')).toHaveLength(2);
  });

  it('Haushalt teilt die Zuordnungen', async () => {
    await env.DB.prepare("INSERT INTO households (id, name, owner_id, created_at) VALUES ('h1', 'Zuhause', 'u1', 0)").run().catch(async () => env.DB.prepare("INSERT INTO households (id, name, owner_id) VALUES ('h1', 'Zuhause', 'u1')").run());
    await env.DB.prepare("INSERT INTO household_members (household_id, user_id, joined_at) VALUES ('h1', 'u1', 0), ('h1', 'u2', 0)").run().catch(async () => env.DB.prepare("INSERT INTO household_members (household_id, user_id) VALUES ('h1', 'u1'), ('h1', 'u2')").run());
    expect(await scopesOf(env, 'u2')).toEqual(['h:h1', 'u:u2']);
    await saveBon(env, actor, 'u1', null, [{ name: 'Edamer Scheiben', priceCents: 199, check: false }], { merchant: 'Lidl', date: day(1) });
    const [p] = await unassignedProducts(env, 'u2', { minPurchases: 1, includeCatalog: true });
    await assignProducts(env, 'u2', [p.id], 'Käse');
    expect((await listArticles(env, 'u1')).map((a) => a.name)).toContain('Käse');
  });

  it('Statistik: Gespart und Pfandkonto', async () => {
    await lidl(3);
    await saveBon(env, actor, 'u1', null, [{ name: 'Pfandrückgabe', priceCents: -10, check: false }], { merchant: 'Lidl', date: day(2) });
    fresh();
    const s: any = await statsOverview(env, 'u1', 30);
    expect(s.extras).toEqual({ savedCents: 50, depositPaidCents: 25, depositBackCents: 10, depositOpenCents: 15 });
    expect(s.top.map((t: any) => t.name)).not.toContain('Lidl Plus Rabatt');
  });
});

describe.skipIf(!hasSqlite)('Altbestand übernehmen', () => {
  let env: any;
  const q = async (sql: string, ...b: unknown[]) => (await env.DB.prepare(sql).bind(...b).all()).results as any[];
  beforeEach(async () => {
    ({ env } = createEnv());
    await migrate(env.DB);
    await env.DB.prepare("INSERT INTO users (id, email, name, password_hash, role, created_at) VALUES ('u1', 'a@example.org', 'Ada', 'x', 'admin', 0)").run();
    await env.DB.prepare("INSERT INTO lists (id, name, owner_id, created_at, updated_at) VALUES ('l1', 'Einkauf', 'u1', 0, 0)").run();
    await env.DB.prepare("INSERT INTO list_members (list_id, user_id, role, joined_at) VALUES ('l1', 'u1', 'owner', 0)").run();
    // Bons von früher: KI-Namen, Rabatt und Pfand als Kauf, Wort-Treffer im Katalog, ein über die Liste zugeordneter Kauf
    const old = [
      ['Stapelchips Paprika', 129, 'paprika', 'Stapelchips Paprika'],
      ['Lidl Plus Rabatt', -30, null, 'Lidl Plus Rabatt'],
      ['Pfand', 25, 'pfandflaschen', 'Pfand'],
      ['Mineralwasser medium', 19, 'mineralwasser', 'Wasser'], // auf der Liste stand „Wasser“
      ['Eier 10er Freilandh.', 229, 'eier', 'Eier 10er Freilandh.'],
    ] as const;
    for (let r = 0; r < 3; r++) {
      const rid = `r${r}`, at = Date.now() - (30 - r * 7) * DAY;
      await env.DB.prepare("INSERT INTO receipts (id, user_id, list_id, bought_at, total_cents, lines, created_at, merchant, source) VALUES (?, 'u1', 'l1', ?, 0, 5, 0, 'Lidl', 'mcp')").bind(rid, at).run();
      for (const [i, [name, cents, cat, pname]] of old.entries()) {
        const nm = r === 2 && name.startsWith('Eier') ? 'Eier 10er Freilandhaltung' : name;
        await env.DB.prepare('INSERT INTO receipt_lines (id, receipt_id, pos, name, price_cents) VALUES (?, ?, ?, ?, ?)').bind(`${rid}l${i}`, rid, i, nm, cents).run();
        await env.DB.prepare("INSERT INTO purchases (id, list_id, user_id, name, catalog_id, price_cents, purchased_at, receipt_id) VALUES (?, 'l1', 'u1', ?, ?, ?, ?, ?)").bind(`${rid}p${i}`, pname === name ? nm : pname, cat, cents, at, rid).run();
        await env.DB.prepare("INSERT INTO prices (id, user_id, list_id, name, norm, catalog_id, price_cents, bought_at, receipt_id) VALUES (?, 'u1', 'l1', ?, ?, ?, ?, ?, ?)").bind(`${rid}x${i}`, pname === name ? nm : pname, 'x', cat, cents, at, rid).run();
      }
    }
  });

  it('räumt auf, verrechnet Rabatte, hängt Produkte an und merkt sich Listenwörter', async () => {
    expect(await migrateProducts(env, 2)).toBe(2); // Portionen
    expect(await migrateProducts(env, 100)).toBe(1);
    expect(await migrateProducts(env, 100)).toBe(0);
    const p = await q('SELECT name, catalog_id, price_cents, product_id FROM purchases ORDER BY name');
    expect(p.some((x) => /rabatt|pfand/i.test(x.name))).toBe(false);
    expect(p.every((x) => x.product_id)).toBe(true);
    const chips = p.filter((x) => x.name === 'Stapelchips Paprika');
    expect(chips.every((x) => x.catalog_id !== 'paprika')).toBe(true);
    expect(chips[0].price_cents).toBe(99); // Rabatt verrechnet
    expect((await q('SELECT COUNT(DISTINCT product_id) AS n FROM purchases WHERE name LIKE ?', 'Eier%'))[0].n).toBe(1);
    const water = (await q("SELECT a.name FROM products p JOIN articles a ON a.id = p.article_id WHERE p.name = 'Mineralwasser medium'"))[0];
    expect(water.name).toBe('Wasser');
    expect(await q("SELECT * FROM prices WHERE name LIKE '%Rabatt%' OR name = 'Pfand'")).toEqual([]);
    const kinds = await q("SELECT kind, COUNT(*) AS n FROM receipt_lines GROUP BY kind ORDER BY kind");
    expect(kinds).toEqual([{ kind: 'deposit', n: 3 }, { kind: 'discount', n: 3 }, { kind: 'product', n: 9 }]);
    // zweimal laufen lassen ändert nichts
    await env.DB.prepare("DELETE FROM settings WHERE key IN ('products_v1', 'products_v1_cursor')").run();
    const before = await q('SELECT id, price_cents, product_id FROM purchases ORDER BY id');
    resetProductMigration(env);
    expect(await migrateProducts(env, 100)).toBe(3);
    expect(await q('SELECT id, price_cents, product_id FROM purchases ORDER BY id')).toEqual(before);
  });
});
