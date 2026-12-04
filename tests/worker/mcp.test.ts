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
    expect(pre.lines.map((l: any) => [l.item, l.status])).toEqual([['Milch', 'erkannt'], [null, 'unsicher'], [null, 'nicht zugeordnet']]);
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

  it('Kassenbon wird Einkauf: Kaufverlauf mit Bon-Datum, Statistik, doppelt erkannt, löschbar', async () => {
    const { id: listId } = await tool('create_list', { name: 'Unterwegs' });
    await tool('add_items', { list_id: listId, items: ['Milch'] });
    const s = await tool('create_store', { name: 'Aldi' });
    const s2 = await tool('create_store', { name: 'Rewe' });
    const bon = { list_id: listId, store_id: s.id, date: '2026-11-03', lines: [{ name: 'H-MILCH 1,5% 1L', price: 0.99 }, { name: 'BANANEN', price: 1.49 }, { name: 'KASSENZETTEL XQZ', price: 0.5 }] };
    const r = await tool('apply_receipt', bon);
    expect(r).toMatchObject({ checked: 1, saved: 3 });
    expect((await tool('apply_receipt', bon)).duplicate).toBe(true);
    await tool('apply_receipt', { list_id: listId, store_id: s2.id, date: '2026-11-10', lines: [{ name: 'Milch', price: 1.19 }] });

    const hist = await tool('get_purchase_history', { days: 3650 });
    expect(hist.purchases).toHaveLength(4);
    expect(hist.purchases.filter((p: any) => p.name === 'Milch').map((p: any) => p.boughtAt.slice(0, 10)).sort()).toEqual(['2026-11-03', '2026-11-10']);
    expect(hist.purchases.find((p: any) => /banane/i.test(p.name)).category).toBeTruthy();

    const cmp = await tool('compare_stores', {});
    expect(cmp.items[0]).toMatchObject({ name: 'Milch', cheapest: 'Aldi', saveCents: 20 });
    const recs = (await tool('list_receipts', {})).receipts;
    expect(recs.map((x: any) => [x.date, x.store, x.totalCents])).toEqual([['2026-11-10', 'Rewe', 119], ['2026-11-03', 'Aldi', 298]]);
    expect((await tool('get_receipt', { receipt_id: recs[1].id })).lines).toHaveLength(3);

    const st = await (await worker.fetch(new Request('https://kiepe.example/api/stats?days=365', { headers: { authorization: `Bearer ${tokens.rw}` } }), env, ctx)).json() as any;
    expect(st.kpi).toMatchObject({ trips: 2, items: 4, spendCents: 417 });
    expect(st.receipts).toHaveLength(2);
    expect(st.cheaper[0].name).toBe('Milch');

    await tool('delete_receipt', { receipt_id: recs[0].id });
    expect((await tool('get_purchase_history', { days: 3650 })).purchases).toHaveLength(3);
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
