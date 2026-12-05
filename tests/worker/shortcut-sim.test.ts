// Ganze Abläufe der fertigen Kurzbefehle gegen den echten Worker (Simulator: tests/support/shortcut-sim.ts).
import { describe, it, expect, beforeEach } from 'vitest';
import { createEnv, hasSqlite } from '../support/d1';
import { install, runShortcut, type SimEnv } from '../support/shortcut-sim';
import { migrate } from '../../worker/schema';
import { addItems, createList, listDetail } from '../../worker/lists';
import { sha256 } from '../../worker/util';
import { setupCode } from '../../shared/shortcut';
import worker from '../../worker/index';

const defs: any = await import(/* @vite-ignore */ new URL('../../scripts/shortcuts/definitions.mjs', import.meta.url).href);
const plistOf = (n: string) => defs.buildAll().find((s: any) => s.name === n).plist();

const user = { id: 'u1', email: 'a@example.org', name: 'Ada', role: 'admin', lang: 'de', theme: 'system', email_verified: 1, notify_push: 0, notify_digest: 0, default_list_id: null, created_at: 0 } as const;
const ctx = { waitUntil: () => undefined, passThroughOnException: () => undefined } as any;
const BASE = 'https://kiepe.example';
const token = 'kp_simtoken1234567890abc';

const RECIPE = `Linsensuppe

Zutaten
200 g rote Linsen
1 Zwiebel
2 Karotten

Zubereitung
1. Zwiebel und Karotten klein schneiden und in etwas Öl andünsten.
2. Linsen und Brühe dazugeben und 20 Minuten köcheln lassen.`;

describe.skipIf(!hasSqlite)('Kurzbefehle im Simulator', () => {
  let env: any;
  let listId: string;
  let sim: SimEnv;
  /** eingerichteter Kurzbefehl: Kiepe-Code beim Hinzufügen eingefügt */
  const byName = (n: string) => install(plistOf(n), [setupCode(BASE, token)]);
  const connected = () => new Map<string, string>();

  beforeEach(async () => {
    ({ env } = createEnv());
    await migrate(env.DB);
    await env.DB.prepare("INSERT INTO users (id, email, name, password_hash, role, created_at) VALUES ('u1', 'a@example.org', 'Ada', 'x', 'admin', 0)").run();
    listId = await createList(env, { ...user }, { name: 'Einkauf' });
    await env.DB.prepare("INSERT INTO api_tokens (id, user_id, name, token_hash, prefix, scopes, created_at) VALUES ('t1', 'u1', 'Kurzbefehle', ?, 'kp_simto', 'read,write', 0)").bind(await sha256(token)).run();
    sim = { fetch: async (req) => worker.fetch(req, env, ctx), files: new Map() };
  });

  it('fragt beim Hinzufügen nach dem Kiepe-Code', () => {
    for (const sc of defs.buildAll()) {
      const p = sc.plist();
      expect(p.WFWorkflowImportQuestions, sc.name).toHaveLength(1);
      expect(p.WFWorkflowImportQuestions[0]).toMatchObject({ Category: 'Parameter', ParameterKey: 'WFTextActionText', Text: defs.QUESTION });
      expect(p.WFWorkflowActions[p.WFWorkflowImportQuestions[0].ActionIndex].WFWorkflowActionIdentifier).toBe('is.workflow.actions.gettext');
    }
  });

  it('ohne Code: freundlicher Hinweis und Ende, keine Anfrage', async () => {
    const r = await runShortcut(install(plistOf('Kiepe'), ['']), sim);
    expect(r.shown).toEqual([{ kind: 'alert', title: 'Kiepe verbinden', text: expect.stringContaining('Seite „Kurzbefehle“') }]);
    expect(r.requests).toEqual([]);
  });

  it('mit Code: Verbindung meldet Name und Instanz', async () => {
    const r = await runShortcut(byName('Kiepe'), { ...sim, answers: ['Verbindung', 'Passt'] });
    expect(r.requests.map((q) => q.url)).toEqual([`${BASE}/api/shortcut/menu?name=main&v=2&day=2026-12-07`, `${BASE}/api/shortcut/menu?name=connection&v=2`]);
    expect(r.lists[1].prompt).toBe('Verbunden mit Kiepe als Ada.');
    expect(r.lists[1].items[0]).toMatchObject({ name: 'Passt', sub: expect.stringContaining('Kurzbefehle v2'), photo: true });
    expect(r.shown).toEqual([]);
  });

  it('Hauptmenü: Karten mit Symbol und Live-Unterzeile, in fester Reihenfolge', async () => {
    await worker.fetch(new Request(`${BASE}/api/shortcut/add`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ text: 'Milch, Brot, Eier' }) }), env, ctx);
    const r = await runShortcut(byName('Kiepe'), { ...sim, answers: ['Kiepe öffnen'] });
    const menu = r.lists[0];
    expect(menu.prompt).toBe('Kiepe');
    expect(menu.items.map((i) => i.name)).toEqual(['Auf die Liste', 'Einkaufsliste', 'Heute', 'Essensplan', 'Rezepte', 'Rezept aus der Zwischenablage', 'Kassenbon fotografieren', 'Einkauf melden', 'Kiepe öffnen', 'Verbindung']);
    expect(menu.items.every((i) => i.photo)).toBe(true);
    expect(menu.items[1].sub).toBe('3 offen · Einkauf');
    expect(menu.items[2].sub).toBe('Noch nichts geplant');
    expect(menu.items[3].sub).toBe('0 von 7 Tagen geplant');
    expect(r.opened).toEqual([`${BASE}/`]);
  });

  it('Hauptmenü: ältere Kurzbefehle bekommen oben „Neue Kurzbefehle“', async () => {
    const r = await worker.fetch(new Request(`${BASE}/api/shortcut/menu?name=main&v=1`, { headers: { authorization: `Bearer ${token}` } }), env, ctx);
    const m: any = await r.json();
    expect(m.names[0]).toBe('Neue Kurzbefehle');
    expect(m.keys['Neue Kurzbefehle']).toBe('update');
    expect(m.update).toBe(`${BASE}/kurzbefehle`);
  });

  it('Karten auf Englisch: andere Namen, gleiche Wege', async () => {
    await env.DB.prepare("UPDATE users SET lang = 'en' WHERE id = 'u1'").run();
    await worker.fetch(new Request(`${BASE}/api/shortcut/add`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ text: 'Milch' }) }), env, ctx);
    const r = await runShortcut(byName('Kiepe'), { ...sim, answers: ['Shopping list', ['Milch']] });
    expect(r.lists[0].items[1]).toMatchObject({ name: 'Shopping list', sub: '1 open · Einkauf' });
    expect(r.shown.at(-1)?.text).toBe('Checked off: Milch.');
  });

  it('Einkaufsliste: Sonderzeichen überstehen die Karten (vCard-Maskierung)', async () => {
    await addItems(env, { id: 'u1', name: 'Ada' }, listId, [{ name: 'Brot, dunkel; groß' }, { name: 'Back\\slash' }, { name: 'Milch' }] as any);
    const r = await runShortcut(byName('Kiepe'), { ...sim, answers: ['Einkaufsliste', ['Brot, dunkel; groß', 'Back\\slash']] });
    expect(r.lists[1].items.map((i) => i.name).sort()).toEqual(['Back\\slash', 'Brot, dunkel; groß', 'Milch']);
    expect(r.lists[1].prompt).toBe('Einkauf · 3 offen – was ist im Korb?');
    expect((await listDetail(env, 'u1', listId)).items.filter((i) => i.status === 'open').map((i) => i.name)).toEqual(['Milch']);
  });

  it('Heute ohne Plan: „Rezept aussuchen“ führt in die Rezepte', async () => {
    await runShortcut(byName('Kiepe'), { ...sim, answers: ['Fertig'] }, { type: 'Text', text: RECIPE });
    const r = await runShortcut(byName('Kiepe'), { ...sim, answers: ['Heute', 'Rezept aussuchen', '', 'Linsensuppe', 'Heute kochen'] });
    expect(r.lists[1].prompt).toMatch(/Für heute Abend ist nichts geplant/);
    expect(r.shown.at(-1)?.text).toBe('„Linsensuppe“ ist für heute geplant.');
    const again = await runShortcut(byName('Kiepe'), { ...sim, answers: ['Heute', 'Zutaten auf die Liste'] });
    expect(again.lists[0].items[2].sub).toMatch(/^Linsensuppe/);
    expect(again.shown.at(-1)?.text).toMatch(/Zutaten von „Linsensuppe“ stehen jetzt auf „Einkauf“/);
  });

  it('Code mit Leerzeichen und Zeilenumbruch (beim Einfügen) geht auch', async () => {
    const r = await runShortcut(install(plistOf('Auf die Einkaufsliste'), [`\n  ${setupCode(BASE, token)}  \n`]), { ...sim, answers: ['Milch'] });
    expect(r.shown[0].text).toMatch(/Milch steht jetzt auf „Einkauf“/);
  });

  it('Siri: auf die Einkaufsliste', async () => {
    const r = await runShortcut(byName('Auf die Einkaufsliste'), { ...sim, files: connected(), answers: ['2 kg Äpfel und Milch'] });
    expect(r.shown).toEqual([{ kind: 'result', text: '2 kg Äpfel und Milch stehen jetzt auf „Einkauf“.' }]);
    expect((await listDetail(env, 'u1', listId)).items).toHaveLength(2);
  });

  it('Teilen: Rezepttext wird Rezept, danach Zutaten auf die Liste', async () => {
    const r = await runShortcut(byName('Kiepe'), { ...sim, files: connected(), answers: ['Zutaten auf die Liste'] }, { type: 'Text', text: RECIPE });
    expect(r.requests[0].body).toMatchObject({ as: 'auto', text: RECIPE });
    expect(r.shown.at(-1)?.text).toMatch(/Zutaten von „Linsensuppe“ stehen jetzt auf „Einkauf“/);
  });

  it('Teilen: einfacher Text landet als Artikel auf der Liste', async () => {
    const r = await runShortcut(byName('Kiepe'), { ...sim, files: connected() }, { type: 'Text', text: 'Brot, Butter' });
    expect(r.shown).toEqual([{ kind: 'notification', text: 'Brot und Butter stehen jetzt auf „Einkauf“.' }]);
  });

  it('Teilen: PDF-Bon über „Bon an Kiepe“', async () => {
    const pdf = new TextEncoder().encode('%PDF-1.4 bon');
    const r = await runShortcut(byName('Bon an Kiepe'), { ...sim, files: connected() }, { type: 'PDF', bytes: pdf, pdfText: 'LIDL\nBananen 1,99 A\nSUMME 1,99\n05.12.2026' });
    expect(r.requests[0].body).toMatchObject({ as: 'receipt', pdfText: expect.stringContaining('LIDL') });
    expect(r.shown[0].text).toMatch(/Lidl · 1,99 € abgelegt/);
  });

  it('Teilen: Foto fragt nach dem Zweck', async () => {
    const r = await runShortcut(byName('Kiepe'), { ...sim, files: connected(), answers: ['Kassenbon'] }, { type: 'Image', bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]) });
    expect(r.lists[0].items.map((i) => i.name)).toEqual(['Kassenbon', 'Rezept']);
    expect(r.requests[1].body).toMatchObject({ as: 'receipt' });
    expect(r.shown[0].kind).toBe('notification');
  });

  it('Menü: Einkaufsliste ansehen und abhaken', async () => {
    await worker.fetch(new Request(`${BASE}/api/shortcut/add`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ text: 'Milch, Brot, Eier' }) }), env, ctx);
    const r = await runShortcut(byName('Kiepe'), { ...sim, files: connected(), answers: ['Einkaufsliste', ['Brot', 'Eier']] });
    expect(r.shown.at(-1)).toEqual({ kind: 'notification', text: 'Abgehakt: Brot, Eier.' });
    expect((await listDetail(env, 'u1', listId)).items.filter((i) => i.status === 'open').map((i) => i.name)).toEqual(['Milch']);
  });

  it('Menü: Rezept suchen und für heute planen, dann „Was gibt es heute“', async () => {
    await runShortcut(byName('Kiepe'), { ...sim, files: connected(), answers: ['Fertig'] }, { type: 'Text', text: RECIPE });
    let r = await runShortcut(byName('Kiepe'), { ...sim, files: connected(), answers: ['Rezepte', 'linsen', 'Linsensuppe', 'Heute kochen'] });
    expect(r.shown.at(-1)?.text).toBe('„Linsensuppe“ ist für heute geplant.');
    r = await runShortcut(byName('Was gibt es heute'), { ...sim, files: connected() });
    expect(r.shown[0].kind).toBe('result');
    expect(r.shown[0].text).toMatch(/Linsensuppe/);
    r = await runShortcut(byName('Kiepe'), { ...sim, files: connected(), answers: ['Essensplan'] });
    expect(r.shown[0].text.split('\n')[0]).toBe('Mo 7.12.  Linsensuppe');
  });

  it('Menü: Einkauf melden und „Ich gehe einkaufen“', async () => {
    let r = await runShortcut(byName('Kiepe'), { ...sim, files: connected(), answers: ['Einkauf melden', 'Einkauf erledigt'] });
    expect(r.shown[0].text).toBe('Auf „Einkauf“ ist sonst noch niemand. Lade jemanden ein, dann kommt die Nachricht an.');
    r = await runShortcut(byName('Ich gehe einkaufen'), { ...sim, files: connected() });
    expect(r.shown[0].text).toMatch(/Auf „Einkauf“ ist sonst noch niemand\. Lade jemanden ein, dann kommt die Nachricht an\.\nAuf „Einkauf“ steht nichts\./);
  });

  it('Rezept an Kiepe ohne Eingabe nimmt die Zwischenablage', async () => {
    const r = await runShortcut(byName('Rezept an Kiepe'), { ...sim, files: connected(), clipboard: RECIPE, answers: ['Fertig'] });
    expect(r.requests[0].body).toMatchObject({ as: 'recipe' });
    expect(r.shown).toEqual([]);
  });

  it('meldet eine falsche Adresse verständlich', async () => {
    const bad: SimEnv = { ...sim, files: connected(), fetch: async () => new Response('<html>nope</html>', { status: 404 }), answers: ['Was fehlt'] };
    const r = await runShortcut(byName('Auf die Einkaufsliste'), { ...bad, answers: ['Milch'] });
    expect(r.shown[0]).toMatchObject({ kind: 'alert', title: 'Kiepe' });
    expect(r.shown[0].text).toMatch(/nicht wie erwartet geantwortet/);
  });
});
