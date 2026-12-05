import { describe, it, expect, beforeEach } from 'vitest';
import { createEnv, hasSqlite } from '../support/d1';
import { migrate } from '../../worker/schema';
import { createList, listDetail } from '../../worker/lists';
import { sha256 } from '../../worker/util';
import { detectShare, firstUrl, looksLikeRecipe, looksLikeReceipt, setupCode, sniffFile, splitChoices, uniqueLabels, weekText } from '../../shared/shortcut';
import worker from '../../worker/index';
import { readFile } from 'node:fs/promises';

const user = { id: 'u1', email: 'a@example.org', name: 'Ada', role: 'admin', lang: 'de', theme: 'system', email_verified: 1, notify_push: 0, notify_digest: 0, default_list_id: null, created_at: 0 } as const;
const ctx = { waitUntil: () => undefined, passThroughOnException: () => undefined } as any;

const RECIPE = `Linsensuppe

Zutaten
200 g rote Linsen
1 Zwiebel
2 Karotten
1 l Gemüsebrühe

Zubereitung
1. Zwiebel und Karotten klein schneiden und in etwas Öl andünsten.
2. Linsen und Brühe dazugeben und 20 Minuten köcheln lassen, dann pürieren.`;

const BON = `REWE Markt GmbH
Milch 1,5% 1L          1,19 A
Bananen                1,99 A
SUMME EUR              3,18
Datum 05.12.2026`;

describe('Kurzbefehle: Erkennung', () => {
  it('erkennt Links, Rezepttexte und Einkaufsartikel', () => {
    expect(detectShare({ url: 'https://www.instagram.com/reel/abc/' })).toBe('recipe-url');
    expect(detectShare({ text: 'Schau mal: https://www.chefkoch.de/rezepte/123/x.html!' })).toBe('recipe-url');
    expect(detectShare({ text: RECIPE })).toBe('recipe-text');
    expect(detectShare({ text: 'Milch, Brot und 2 kg Äpfel' })).toBe('items');
    expect(detectShare({ text: '' })).toBe('empty');
    expect(detectShare({ text: 'Milch', as: 'recipe' })).toBe('recipe-text');
    expect(detectShare({ url: 'https://example.org/x', as: 'items', text: 'Brot' })).toBe('items');
  });
  it('legt PDFs als Bon oder Rezept ab und fragt bei Fotos nach dem Zweck', () => {
    expect(detectShare({ fileType: 'pdf', pdfText: BON })).toBe('receipt-pdf');
    expect(detectShare({ fileType: 'pdf', pdfText: RECIPE })).toBe('recipe-pdf');
    expect(detectShare({ fileType: 'pdf', pdfText: '' })).toBe('receipt-pdf');
    expect(detectShare({ fileType: 'image' })).toBe('receipt-image');
    expect(detectShare({ fileType: 'image', as: 'recipe' })).toBe('recipe-image');
  });
  it('hat sichere Hilfen für Text, Dateien und Auswahllisten', () => {
    expect(firstUrl('Link: https://a.example/b?c=1).')).toBe('https://a.example/b?c=1');
    expect(looksLikeRecipe('Milch\nBrot\nEier\nButter')).toBe(false);
    expect(looksLikeReceipt(BON)).toBe(true);
    expect(sniffFile(new TextEncoder().encode('%PDF-1.7'))).toBe('pdf');
    expect(sniffFile(new Uint8Array([0xff, 0xd8, 0xff]))).toBe('image');
    expect(sniffFile(new Uint8Array([1, 2, 3]))).toBe('other');
    expect(uniqueLabels(['Milch', 'Brot', 'Milch'])).toEqual(['Milch', 'Brot', 'Milch (2)']);
    expect(splitChoices('Milch\n Brot \n\n')).toEqual(['Milch', 'Brot']);
    expect(JSON.parse(setupCode('https://k.example/', 'kp_x'))).toEqual({ kiepe: 'setup', url: 'https://k.example', token: 'kp_x' });
  });
  it('schreibt den Essensplan als eine Zeile pro Tag', () => {
    const t = weekText([{ day: '2026-12-07', slot: 'dinner', title: 'Linsensuppe' }], '2026-12-07', 2);
    expect(t).toBe('Mo 7.12.  Linsensuppe\nDi 8.12.  –');
  });
});

describe.skipIf(!hasSqlite)('Kurzbefehle: /api/shortcut', () => {
  let env: any;
  let listId: string;
  const token = 'kp_shortcuttoken1234567';
  const call = (path: string, body?: unknown, method = body === undefined ? 'GET' : 'POST') => worker.fetch(new Request(`https://kiepe.example${path}`, {
    method, headers: { authorization: `Bearer ${token}`, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, body: body === undefined ? undefined : JSON.stringify(body),
  }), env, ctx);
  const json = async (r: Response) => ({ status: r.status, ...(await r.json() as any) });

  beforeEach(async () => {
    ({ env } = createEnv());
    await migrate(env.DB);
    await env.DB.prepare("INSERT INTO users (id, email, name, password_hash, role, created_at) VALUES ('u1', 'a@example.org', 'Ada', 'x', 'admin', 0)").run();
    listId = await createList(env, { ...user }, { name: 'Einkauf' });
    await env.DB.prepare("INSERT INTO api_tokens (id, user_id, name, token_hash, prefix, scopes, created_at) VALUES ('t1', 'u1', 'Kurzbefehle', ?, 'kp_short', 'read,write', 0)").bind(await sha256(token)).run();
  });

  it('meldet die Verbindung mit Namen und Listen', async () => {
    const r = await json(await call('/api/shortcut/hello'));
    expect(r).toMatchObject({ ok: true, name: 'Ada', lists: ['Einkauf'], defaultList: 'Einkauf' });
    expect(r.message).toMatch(/Verbunden mit .* als Ada/);
  });

  it('Teilen: Text landet auf der Liste, Rezepttext wird ein Rezept', async () => {
    let r = await json(await call('/api/shortcut/share', { text: 'Milch und 2 kg Äpfel' }));
    expect(r).toMatchObject({ ok: true, kind: 'items', list: 'Einkauf' });
    expect((await listDetail(env, 'u1', listId)).items.map((i) => i.name).sort()).toEqual(['Milch', 'Äpfel']);
    r = await json(await call('/api/shortcut/share', { text: RECIPE }));
    expect(r).toMatchObject({ ok: true, kind: 'recipe', title: 'Linsensuppe' });
    expect(r.open).toBe(`https://kiepe.example/recipes/${r.id}`);
  });

  it('Teilen: PDF-Bon wird mit Positionen abgelegt', async () => {
    const pdf = btoa('%PDF-1.4 fake');
    const r = await json(await call('/api/shortcut/share', { file: pdf, pdfText: BON }));
    expect(r.status).toBe(201);
    expect(r).toMatchObject({ ok: true, kind: 'receipt' });
    expect(r.message).toMatch(/Rewe · 3,18 € abgelegt, 2 Positionen erkannt/);
  });

  it('Liste ansehen und per Beschriftung abhaken', async () => {
    await call('/api/shortcut/add', { text: 'Milch, Brot, Eier' });
    let r = await json(await call('/api/shortcut/list'));
    expect(r.count).toBe(3);
    expect(r.labels).toContain('Brot');
    r = await json(await call('/api/shortcut/check', { items: 'Brot\nEier' }));
    expect(r.message).toBe('Abgehakt: Brot, Eier.');
    r = await json(await call('/api/shortcut/list?list=einkauf'));
    expect(r.labels).toEqual(['Milch']);
    r = await json(await call('/api/shortcut/check', { all: true }));
    expect((await json(await call('/api/shortcut/list'))).count).toBe(0);
  });

  it('Rezepte suchen, auf die Liste setzen und für heute planen', async () => {
    await call('/api/shortcut/share', { text: RECIPE });
    let r = await json(await call('/api/shortcut/recipes?q=linsen'));
    expect(r.labels).toEqual(['Linsensuppe']);
    r = await json(await call('/api/shortcut/recipe', { recipe: 'Linsensuppe', q: 'linsen', action: 'list' }));
    expect(r.message).toMatch(/Zutaten von „Linsensuppe“ stehen jetzt auf „Einkauf“/);
    r = await json(await call('/api/shortcut/recipe', { recipe: 'Linsensuppe', action: 'today', day: '2026-12-07' }));
    expect(r.message).toBe('„Linsensuppe“ ist für heute geplant.');
    r = await json(await call('/api/shortcut/week?from=2026-12-07'));
    expect(r.text.split('\n')[0]).toBe('Mo 7.12.  Linsensuppe');
    r = await json(await call('/api/shortcut/recipe', { recipe: 'Linsensuppe' }));
    expect(r.text).toMatch(/200 g rote Linsen/);
    r = await json(await call('/api/shortcut/recipe', { recipe: 'Gibtsnicht' }));
    expect(r.status).toBe(404);
    expect(r.message).toMatch(/Kein Rezept/);
  });

  it('Fehler kommen mit lesbarer Meldung, ohne Token gibt es nichts', async () => {
    const r = await json(await call('/api/shortcut/share', {}));
    expect(r.status).toBe(400);
    expect(r.message).toBeTruthy();
    const anon = await worker.fetch(new Request('https://kiepe.example/api/shortcut/hello'), env, ctx);
    expect(anon.status).toBe(401);
  });
});

describe.skipIf(!hasSqlite)('Kurzbefehle: Download', () => {
  // ASSETS wie auf Cloudflare: Dateien aus public/, sonst (SPA-Rückfall) die Startseite als HTML
  const assets = {
    fetch: async (req: Request) => {
      const path = decodeURIComponent(new URL(req.url).pathname);
      try { return new Response(await readFile(new URL(`../../public${path}`, import.meta.url) as any)); } catch { return new Response('<!doctype html><html></html>', { headers: { 'content-type': 'text/html' } }); }
    },
  };
  let env: any;
  beforeEach(async () => { ({ env } = createEnv()); await migrate(env.DB); env.ASSETS = assets; });
  const get = (path: string) => worker.fetch(new Request(`https://kiepe.example${path}`), env, ctx);

  it('liefert jeden Kurzbefehl ohne Anmeldung als Download aus', async () => {
    const { SHORTCUT_FILES, shortcutFileUrl } = await import('../../shared/shortcut');
    for (const name of SHORTCUT_FILES) {
      const r = await get(shortcutFileUrl(name));
      expect(r.status, name).toBe(200);
      expect(r.headers.get('content-type')).toBe('application/octet-stream');
      expect(r.headers.get('content-disposition')).toContain(`filename="${name}.shortcut"`);
      expect(new TextDecoder().decode(new Uint8Array(await r.arrayBuffer()).subarray(0, 4))).toBe('AEA1');
    }
  });

  it('gibt nie eine HTML-Seite als Kurzbefehl aus', async () => {
    expect((await get('/api/shortcut/file/Unbekannt')).status).toBe(404);
    env.ASSETS = { fetch: async () => new Response('<!doctype html>', { headers: { 'content-type': 'text/html' } }) };
    expect((await get('/api/shortcut/file/Kiepe')).status).toBe(404);
  });
});
