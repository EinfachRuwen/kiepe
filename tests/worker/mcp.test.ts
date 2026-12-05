import { describe, it, expect, beforeEach } from 'vitest';
import { createEnv, hasSqlite } from '../support/d1';
import { migrate } from '../../worker/schema';
import { sha256 } from '../../worker/util';
import worker from '../../worker/index';

const ctx = { waitUntil: () => undefined, passThroughOnException: () => undefined } as any;

describe.skipIf(!hasSqlite)('MCP', () => {
  let env: any;
  const tokens = { rw: 'kp_ada_token_123456789', ro: 'kp_ada_lesen_123456789' };
  let id = 0;
  const rpc = async (method: string, params?: unknown, tok: keyof typeof tokens = 'rw') => {
    const r = await worker.fetch(new Request('https://kiepe.example/mcp', { method: 'POST', headers: { authorization: `Bearer ${tokens[tok]}`, 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }) }), env, ctx);
    return (await r.json()) as any;
  };
  const tool = async (name: string, args: unknown = {}) => {
    const r = await rpc('tools/call', { name, arguments: args });
    if (r.result?.isError) throw new Error(`${name}: ${r.result.content[0].text}`);
    return JSON.parse(r.result.content[0].text);
  };

  beforeEach(async () => {
    ({ env } = createEnv());
    await migrate(env.DB);
    await env.DB.prepare("INSERT INTO users (id, email, name, password_hash, role, created_at) VALUES ('u1', 'a@example.org', 'Ada', 'x', 'admin', 0)").run();
    await env.DB.prepare("INSERT INTO api_tokens (id, user_id, name, token_hash, prefix, scopes, created_at) VALUES ('t1', 'u1', 'rw', ?, 'kp_test', 'read,write', 0), ('t2', 'u1', 'ro', ?, 'kp_test', 'read', 0)").bind(await sha256(tokens.rw), await sha256(tokens.ro)).run();
  });

  it('meldet Werkzeuge mit Titel und Hinweisen, Prompts und Ressourcen', async () => {
    const init = await rpc('initialize', { protocolVersion: '2025-06-18' });
    expect(init.result.capabilities).toMatchObject({ tools: {}, prompts: {}, resources: {} });
    const { tools } = (await rpc('tools/list')).result;
    const names = tools.map((t: any) => t.name);
    expect(new Set(names).size).toBe(names.length);
    for (const t of tools) expect(t.title && t.annotations).toBeTruthy();
    expect(tools.find((t: any) => t.name === 'get_today').annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false });
    expect(tools.find((t: any) => t.name === 'delete_list').annotations).toMatchObject({ readOnlyHint: false, destructiveHint: true });
    const ro = (await rpc('tools/list', undefined, 'ro')).result.tools;
    expect(ro.every((t: any) => t.annotations.readOnlyHint)).toBe(true);

    const prompts = (await rpc('prompts/list')).result.prompts;
    expect(prompts.map((p: any) => p.name)).toContain('wocheneinkauf');
    const p = (await rpc('prompts/get', { name: 'was_koche_ich', arguments: { zutat: 'Zucchini' } })).result;
    expect(p.messages[0].content.text).toContain('Zucchini');
    expect((await rpc('prompts/get', { name: 'gibtsnicht' })).error.code).toBe(-32602);
  });

  it('Listen: schnell hinzufügen, ändern, mehrere abhaken, aufräumen, Ressource, löschen', async () => {
    const { id: listId } = await tool('create_list', { name: 'Wocheneinkauf' });
    const q = await tool('quick_add', { text: 'Milch, 2 kg Äpfel', list: 'Wocheneinkauf' });
    expect(q.message).toBeTruthy();
    let l = await tool('get_list', { list_id: listId });
    expect(l.items.map((i: any) => i.name).sort()).toEqual(['Milch', 'Äpfel']);

    const u = await tool('update_item', { list_id: listId, item: 'Milch', spec: 'fettarm', price: '1,19', due: '2030-01-01' });
    expect(u.item).toMatchObject({ name: 'Milch', spec: 'fettarm', price: 1.19, due: '2030-01-01' });
    expect((await tool('update_item', { list_id: listId, item: 'Milch', due: '' })).item.due).toBeNull();

    const res = (await rpc('resources/read', { uri: `kiepe://list/${listId}` })).result.contents[0];
    expect(res.text).toContain('- [ ] Milch (fettarm)');
    expect((await rpc('resources/list')).result.resources.map((r: any) => r.uri)).toContain(`kiepe://list/${listId}`);

    expect(await tool('complete_items', { list_id: listId, items: ['Milch', 'Äpfel', 'Brot'] })).toEqual({ changed: 2, missing: ['Brot'] });
    l = await tool('get_list', { list_id: listId, include_done: true });
    expect(l.items.every((i: any) => i.status === 'done')).toBe(true);
    await tool('complete_items', { list_id: listId, clear_done: true });

    await tool('update_list', { list_id: listId, name: 'Samstag' });
    await tool('update_list', { list_id: listId, archived: true });
    expect((await tool('list_lists')).map((x: any) => x.id)).not.toContain(listId);
    expect((await tool('list_lists', { archived: true })).map((x: any) => x.id)).toEqual([listId]);
    await tool('update_list', { list_id: listId, archived: false });
    expect((await tool('list_lists')).find((x: any) => x.id === listId).name).toBe('Samstag');

    const tpl = await tool('create_list', { name: 'Basis', kind: 'template' });
    await tool('add_items', { list_id: tpl.id, items: ['Butter', 'Eier'] });
    expect((await tool('apply_template', { list_id: listId, source_list_id: tpl.id })).added).toBe(2);

    expect((await tool('get_list_activity', { list_id: listId })).activity.length).toBeGreaterThan(0);
    await tool('delete_list', { list_id: listId });
    expect((await rpc('tools/call', { name: 'get_list', arguments: { list_id: listId } })).result.isError).toBe(true);
  });

  it('Läden, Kassenbon und Preise', async () => {
    const { id: listId } = await tool('create_list', { name: 'Einkauf' });
    await tool('add_items', { list_id: listId, text: 'Butter' });
    const s = await tool('create_store', { name: 'Markt' });
    await tool('update_store', { store_id: s.id, name: 'Markt Mitte' });
    expect((await tool('list_stores')).stores.map((x: any) => x.name)).toContain('Markt Mitte');
    await tool('update_list', { list_id: listId, store_id: s.id });
    const r = await tool('apply_receipt', { list_id: listId, store_id: s.id, lines: [{ name: 'BUTTER 250G', price: 2.49, item: 'Butter' }] });
    expect(r).toBeTruthy();
    expect((await tool('get_list', { list_id: listId })).items).toHaveLength(0);
    // ohne item: Kiepe ordnet wie in der App zu, versteht Bon-Kürzel; Vorschau speichert nichts
    await tool('add_items', { list_id: listId, items: ['Milch', 'Zwiebeln'] });
    const pre = await tool('apply_receipt', { list_id: listId, preview: true, lines: [{ name: 'H-MILCH 1,5% 1L', price: 1.19 }, { name: 'GEMUES.ZWIEBELN 500G', price: 0.99 }, { name: 'PFAND', price: 0.25 }] });
    expect(pre.lines.map((l: any) => [l.item, l.status])).toEqual([['Milch', 'erkannt'], [null, 'unsicher'], [null, 'Pfand']]);
    expect(pre.lines[1].vielleicht).toBe('Zwiebeln');
    expect((await tool('get_list', { list_id: listId })).items).toHaveLength(2);
    const done = await tool('apply_receipt', { list_id: listId, lines: [{ name: 'H-MILCH 1,5% 1L', price: 1.19 }, { name: 'GEMUES.ZWIEBELN 500G', price: 0.99, item: 'Zwiebeln' }] });
    expect(done.checked).toBe(2);
    expect((await tool('get_list', { list_id: listId })).items).toHaveLength(0);
    expect(JSON.stringify(await tool('get_prices', { name: 'Milch' }))).toContain('119');
    const prices = await tool('get_prices', { name: 'Butter' });
    // von Hand eingetragener Preis zählt als bekannter Preis
    const k = await (await worker.fetch(new Request('https://kiepe.example/api/prices/known', { headers: { authorization: `Bearer ${tokens.rw}` } }), env, ctx)).json() as any;
    expect(k.prices['n:butter'][0].c).toBe(249);
    expect(JSON.stringify(prices)).toContain('249');
    await tool('delete_store', { store_id: s.id });
  });

  it('Eigene Wörter: article am Bon, Rabatt verrechnet, zuordnen und zusammenlegen', async () => {
    const { id: listId } = await tool('create_list', { name: 'Wörter' });
    const day = new Date().toISOString().slice(0, 10);
    const r = await tool('apply_receipt', { list_id: listId, date: day, lines: [
      { name: 'Saskia Mineralw. medium', price: 0.19, article: 'Wasser' }, { name: 'Pfand 0,25 EM', price: 0.25 },
      { name: 'Nuss-Nougat-Creme', price: 1.99 }, { name: 'Lidl Plus Rabatt', price: -0.5 },
    ] });
    expect(r.lines.map((l: any) => l.status)).toEqual(['nicht zugeordnet', 'Pfand', 'nicht zugeordnet', 'Rabatt (wird vom Produkt darüber abgezogen)']);
    const hist = (await tool('get_purchase_history', { days: 2 })).purchases;
    expect(hist.map((h: any) => h.name).sort()).toEqual(['Nuss-Nougat-Creme', 'Wasser']);
    expect(hist.find((h: any) => h.name === 'Nuss-Nougat-Creme').priceCents).toBe(149);
    const pre = await tool('apply_receipt', { list_id: listId, preview: true, lines: [{ name: 'X', price: 1 }] });
    expect(pre.vocabulary).toContain('Wasser');
    // zweimal gekauft → taucht in „ohne Wort“ auf
    await tool('apply_receipt', { list_id: listId, date: new Date(Date.now() - 3 * 864e5).toISOString().slice(0, 10), lines: [{ name: 'Nuss-Nougat-Creme', price: 1.99 }] });
    const un = (await tool('list_unassigned_products')).products;
    const nn = un.find((p: any) => p.name === 'Nuss-Nougat-Creme');
    expect(nn).toBeTruthy();
    await tool('assign_products', { product_ids: [nn.id], word: 'Nutella' });
    const arts = (await tool('get_articles')).articles;
    expect(arts.map((a: any) => a.name)).toEqual(expect.arrayContaining(['Nutella', 'Wasser']));
    expect((await tool('get_purchase_history', { days: 5 })).purchases.filter((h: any) => h.name === 'Nutella')).toHaveLength(2);
    const nutella = arts.find((a: any) => a.name === 'Nutella'), wasser = arts.find((a: any) => a.name === 'Wasser');
    await tool('rename_article', { article_id: nutella.id, name: 'Nuss-Creme' });
    await tool('merge_articles', { from_ids: [nutella.id], into_id: wasser.id });
    expect((await tool('get_articles')).articles.map((a: any) => a.name)).not.toContain('Nuss-Creme');
  });

  it('Kassenbon wird Einkauf: Kaufverlauf mit Bon-Datum, Statistik, doppelt erkannt, löschbar', async () => {
    const { id: listId } = await tool('create_list', { name: 'Unterwegs' });
    await tool('add_items', { list_id: listId, items: ['Milch'] });
    const s = await tool('create_store', { name: 'Aldi' });
    const s2 = await tool('create_store', { name: 'Rewe' });
    const d1 = new Date(Date.now() - 864e5).toISOString().slice(0, 10), d2 = new Date().toISOString().slice(0, 10);
    const bon = { list_id: listId, store_id: s.id, date: d1, lines: [{ name: 'H-MILCH 1,5% 1L', price: 0.99 }, { name: 'BANANEN', price: 1.49 }, { name: 'KASSENZETTEL XQZ', price: 0.5 }] };
    const r = await tool('apply_receipt', bon);
    expect(r).toMatchObject({ checked: 1, saved: 3 });
    expect((await tool('apply_receipt', bon)).duplicate).toBe(true);
    await tool('apply_receipt', { list_id: listId, store_id: s2.id, date: d2, lines: [{ name: 'Milch', price: 1.19 }] });

    const hist = await tool('get_purchase_history', { days: 3650 });
    expect(hist.purchases).toHaveLength(4);
    expect(hist.purchases.filter((p: any) => p.name === 'Milch').map((p: any) => p.boughtAt.slice(0, 10)).sort()).toEqual([d1, d2]);
    expect(hist.purchases.find((p: any) => /banane/i.test(p.name)).category).toBeTruthy();

    const cmp = await tool('compare_stores', {});
    expect(cmp.items[0]).toMatchObject({ name: 'Milch', cheapest: 'Aldi', saveCents: 20 });
    const recs = (await tool('list_receipts', {})).receipts;
    expect(recs.map((x: any) => [x.date, x.store, x.totalCents])).toEqual([[d2, 'Rewe', 119], [d1, 'Aldi', 298]]);
    expect((await tool('get_receipt', { receipt_id: recs[1].id })).items).toHaveLength(3);

    const st = await (await worker.fetch(new Request('https://kiepe.example/api/stats?days=365', { headers: { authorization: `Bearer ${tokens.rw}` } }), env, ctx)).json() as any;
    expect(st.kpi).toMatchObject({ trips: 2, items: 4, spendCents: 417 });
    expect(st.receipts).toHaveLength(2);
    expect(st.cheaper[0].name).toBe('Milch');

    await tool('delete_receipt', { receipt_id: recs[0].id });
    expect((await tool('get_purchase_history', { days: 3650 })).purchases).toHaveLength(3);

    // vergessener alter Bon: zählt, hakt aber den Artikel der aktuellen Liste nicht ab
    await tool('add_items', { list_id: listId, items: ['Butter'] });
    const late = await tool('apply_receipt', { list_id: listId, date: '2026-06-01', lines: [{ name: 'Butter', price: 1.99, item: 'Butter' }] });
    expect(late.checked).toBe(0);
    expect((await tool('get_list', { list_id: listId })).items.find((i: any) => i.name === 'Butter').status).toBe('open');
    expect((await tool('get_purchase_history', { days: 3650 })).purchases.some((p: any) => p.name === 'Butter' && p.boughtAt.startsWith('2026-06-01'))).toBe(true);
  });

  it('Bon-Ablage: ablegen mit Original, suchen, Fristen, Art wechseln, Positionen, Export', async () => {
    const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
    const api = async (method: string, path: string, body?: unknown) => {
      const r = await worker.fetch(new Request(`https://kiepe.example${path}`, { method, headers: { authorization: `Bearer ${tokens.rw}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }), env, ctx);
      return r;
    };
    await tool('create_list', { name: 'Zuhause' });
    const f = await tool('save_receipt', { merchant: 'MediaMarkt', date: '2026-11-20', total: 39.99, kind: 'other', lines: [{ name: 'Föhn Turbo 2000', price: 39.99 }], image_base64: PNG, warranty_until: '2028-11-20', note: 'für Lisa', external_id: 'mm:123' });
    expect(f).toMatchObject({ kind: 'other', hasFile: true, merchant: 'MediaMarkt', totalCents: 3999, warrantyUntil: '2028-11-20', source: 'mcp', duplicate: false });
    expect((await tool('save_receipt', { merchant: 'MediaMarkt', date: '2026-11-20', external_id: 'mm:123' })).duplicate).toBe(true);
    expect((await tool('get_purchase_history', { days: 3650 })).purchases).toHaveLength(0); // Sonstiges zählt nicht im Kaufverlauf

    const k = await tool('save_receipt', { merchant: 'Kaufland', date: '2026-11-21', lines: [{ name: 'BUTTER', price: 2.49 }, { name: 'EIER 10ER', price: 3.29 }] });
    expect(k).toMatchObject({ kind: 'groceries', totalCents: 578, lines: 2 });
    expect((await tool('get_purchase_history', { days: 3650 })).purchases).toHaveLength(2);

    expect((await tool('search_receipts', { q: 'föhn' })).receipts.map((r: any) => r.id)).toEqual([f.id]);
    expect((await tool('search_receipts', { q: 'lisa' })).receipts).toHaveLength(1);
    expect((await tool('search_receipts', { kind: 'warranty' })).receipts.map((r: any) => r.id)).toEqual([f.id]);
    expect((await tool('search_receipts', { kind: 'groceries' })).receipts.map((r: any) => r.id)).toEqual([k.id]);
    expect((await tool('search_receipts', { from: '2026-11-21', to: '2026-11-30' })).receipts.map((r: any) => r.id)).toEqual([k.id]);

    // Original fürs Nachlesen
    const withImg = await rpc('tools/call', { name: 'get_receipt', arguments: { receipt_id: f.id, include_image: true } });
    expect(withImg.result.content[1]).toMatchObject({ type: 'image', mimeType: 'image/png', data: PNG });
    const file = await api('GET', `/api/receipts/${f.id}/file`);
    expect(file.headers.get('content-type')).toBe('image/png');

    // Art wechseln: Lebensmittel → Kaufverlauf, zurück → raus
    await tool('update_receipt', { receipt_id: k.id, kind: 'other' });
    expect((await tool('get_purchase_history', { days: 3650 })).purchases).toHaveLength(0);
    await tool('update_receipt', { receipt_id: k.id, kind: 'groceries', return_until: '2026-12-05' });
    expect((await tool('get_purchase_history', { days: 3650 })).purchases).toHaveLength(2);
    const lines = await tool('set_receipt_lines', { receipt_id: k.id, lines: [{ name: 'Butter', price: 2.49 }, { name: 'Eier', price: 3.29 }, { name: 'Milch', price: 0.99 }] });
    expect(lines.items.map((l: any) => l.name)).toEqual(['Butter', 'Eier', 'Milch']);
    expect((await tool('get_purchase_history', { days: 3650 })).purchases).toHaveLength(3);
    await tool('update_receipt', { receipt_id: k.id, return_until: '' });
    expect((await tool('get_receipt', { receipt_id: k.id })).returnUntil).toBeNull();

    // PDF über die REST-API (z. B. Home Assistant), Haushaltsbuch, CSV
    const pdf = `data:application/pdf;base64,${btoa('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF')}`;
    const p = await (await api('POST', '/api/receipts', { file: pdf, merchant: 'dm', date: '2026-11-22', totalCents: 1250, kind: 'other', externalId: 'dm:42' })).json() as any;
    expect(p).toMatchObject({ hasFile: true, source: 'api', merchant: 'dm' });
    expect((await api('GET', `/api/receipts/${p.id}/file`)).headers.get('content-type')).toBe('application/pdf');
    // Original nachreichen
    expect((await tool('get_receipt', { receipt_id: k.id })).hasFile).toBe(false);
    expect(await tool('attach_receipt_file', { receipt_id: k.id, image_base64: PNG })).toMatchObject({ hasFile: true });
    expect((await api('GET', `/api/receipts/${k.id}/file`)).headers.get('content-type')).toBe('image/png');
    const sum = await tool('get_receipt_summary', { months: 24 });
    expect(sum.merchants.map((m: any) => m.merchant)).toEqual(expect.arrayContaining(['MediaMarkt', 'Kaufland', 'dm']));
    const csv = await (await api('GET', '/api/receipts/export.csv')).text();
    expect(csv).toContain('Föhn Turbo 2000;1;39,99');
    expect(csv.split('\r\n').filter(Boolean)).toHaveLength(1 + 1 + 3 + 1);

    // Text eines digitalen Bons (PDF-Textebene, Importskript): ohne KI gelesen
    const t = await (await api('POST', '/api/receipts', { text: 'Kaufland\nMilch 0,99 A\nBananen 1,58 A\n2 x 0,79\nSumme 2,57\n02.12.2026', externalId: 'kaufland:77' })).json() as any;
    expect(t).toMatchObject({ merchant: 'Kaufland', date: '2026-12-02', totalCents: 257, kind: 'groceries' });
    expect(t.items.map((l: any) => [l.name, l.quantity])).toEqual([['Milch', null], ['Bananen', 2]]);

    await tool('delete_receipt', { receipt_id: f.id });
    expect((await api('GET', `/api/receipts/${f.id}/file`)).status).toBe(404);
    expect(await env.DB.prepare('SELECT COUNT(*) AS n FROM photos').first()).toMatchObject({ n: 2 });
  });

  it('wandelt alte Bon-Preise einmalig in Einkäufe um und datiert abgehakte Käufe um', async () => {
    const { id: listId } = await tool('create_list', { name: 'Zuhause' });
    const day = Date.parse('2026-10-01T12:00:00Z');
    // Stand vor den Einkäufen: Preise ohne Bon, ein abgehakter Kauf mit falschem Datum (heute)
    await env.DB.prepare("INSERT INTO prices (id, user_id, list_id, store_id, name, norm, catalog_id, price_cents, quantity_text, bought_at, source) VALUES ('p1', 'u1', ?, NULL, 'Butter', 'butter', NULL, 249, '', ?, 'receipt'), ('p2', 'u1', ?, NULL, 'Eier', 'eier', NULL, 150, '2×', ?, 'receipt')").bind(listId, day, listId, day).run();
    await env.DB.prepare("INSERT INTO purchases (id, list_id, user_id, name, price_cents, purchased_at) VALUES ('k1', ?, 'u1', 'Butter', 249, ?)").bind(listId, Date.now()).run();
    await env.DB.prepare("DELETE FROM settings WHERE key = 'receipts_backfill'").run();
    const recs = (await tool('list_receipts', {})).receipts;
    expect(recs).toEqual([expect.objectContaining({ date: '2026-10-01', totalCents: 549, lines: 2 })]);
    const hist = (await tool('get_purchase_history', { days: 3650 })).purchases;
    expect(hist.map((p: any) => [p.name, p.priceCents, p.boughtAt.slice(0, 10)]).sort()).toEqual([['Butter', 249, '2026-10-01'], ['Eier', 300, '2026-10-01']]);
  });

  it('Essensplan, Vorschläge, Was kann ich kochen, Saison, Rezept-Extras', async () => {
    const a = (await tool('create_recipe', { title: 'Zucchini-Pfanne', servings: 2, ingredients: ['2 Zucchini', '1 Zwiebel', '200 g Feta'], steps: ['Alles 15 Minuten braten.'], tags: ['Schnell'] })).id;
    await tool('create_recipe', { title: 'Linsensuppe', servings: 4, ingredients: ['200 g Linsen', '1 Möhre'], steps: ['30 Minuten kochen.'] });
    const pantry = await tool('create_list', { name: 'Vorrat', kind: 'pantry' });
    await tool('add_items', { list_id: pantry.id, items: ['Zucchini', 'Zwiebel'] });

    const cook = await tool('what_can_i_cook', {});
    expect(cook.recipes[0]).toMatchObject({ title: 'Zucchini-Pfanne', have: 2 });
    expect((await tool('what_can_i_cook', { uses: 'Linsen' })).recipes.map((r: any) => r.title)).toEqual(['Linsensuppe']);
    const season = await tool('get_seasonal', { month: 7 });
    expect(season.in_season.length).toBeGreaterThan(5);
    expect(season.recipes.map((r: any) => r.title)).toContain('Zucchini-Pfanne');

    const day = new Date().toISOString().slice(0, 10);
    const sug = await tool('suggest_meals', { from: day, days: 3 });
    expect(sug.suggestions).toHaveLength(3);

    const { id: meal } = await tool('plan_meal', { day, recipe_id: a, servings: 4 });
    await tool('update_meal', { meal_id: meal, note: 'mit Reis' });
    expect((await tool('get_meal_plan', { from: day, to: day })).entries[0]).toMatchObject({ note: 'mit Reis', servings: 4 });
    const shop = await tool('create_list', { name: 'Einkauf' });
    const to = await tool('meal_plan_to_list', { list_id: shop.id, from: day, to: day });
    expect(to.added).toBeGreaterThan(0);
    expect(JSON.parse((await rpc('resources/read', { uri: 'kiepe://mealplan/week' })).result.contents[0].text).entries).toHaveLength(1);
    await tool('delete_meal', { meal_id: meal });
    expect((await tool('get_meal_plan', { from: day, to: day })).entries).toHaveLength(0);

    const today = await tool('get_today', {});
    expect(today).toBeTruthy();

    const dup = await tool('duplicate_recipe', { recipe_id: a, title: 'Zucchini-Pfanne scharf' });
    expect(dup.id).toBeTruthy();
    await tool('add_recipe_comment', { recipe_id: a, text: 'Mehr Knoblauch!' });
    const com = await tool('get_recipe_comments', { recipe_id: a });
    expect(com.comments[0].text).toBe('Mehr Knoblauch!');
    await tool('delete_recipe_comment', { comment_id: com.comments[0].id });
    await tool('rename_recipe_tag', { from: 'Schnell', to: 'Fix' });
    expect((await tool('get_recipe', { recipe_id: a })).tags).toEqual(['Fix']);
    const md = (await rpc('resources/read', { uri: `kiepe://recipe/${a}` })).result.contents[0].text;
    expect(md).toContain('Zucchini-Pfanne');
  });
});
