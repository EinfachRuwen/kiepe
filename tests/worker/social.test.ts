import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createEnv, hasSqlite } from '../support/d1';
import { migrate } from '../../worker/schema';
import { importAny } from '../../worker/social';

const CAPTION = 'Linsen-Bolognese 🍝\n\nZutaten:\n🥕 1 Karotte\n🧅 1 Zwiebel\n🫘 150 g rote Linsen\n🍅 500 g passierte Tomaten\n\nZubereitung:\n1️⃣ Gemüse würfeln und anbraten.\n2️⃣ Linsen und Tomaten zugeben, 15 Minuten köcheln.\n#vegan #rezept';
const EMBED = `<div class="EmbeddedMedia"><img class="EmbeddedMediaImage" src="https://scontent.cdninstagram.com/linsen.jpg"></div><div class="Caption"><a class="CaptionUsername">veggielea</a><br>${CAPTION.replace(/\n/g, '<br>')}<div class="CaptionComments"></div></div>`;

describe.skipIf(!hasSqlite)('Social-Import im Worker', () => {
  let env: any;
  const seen: string[] = [];
  beforeEach(async () => {
    ({ env } = createEnv());
    await migrate(env.DB);
    seen.length = 0;
    vi.stubGlobal('fetch', async (u: string) => {
      seen.push(String(u));
      if (String(u).includes('/embed/captioned/')) return new Response(EMBED, { status: 200, headers: { 'content-type': 'text/html' } });
      return new Response('nope', { status: 404 });
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('liest die Caption und lässt sie von Workers AI ordnen', async () => {
    let prompt = '';
    env.AI = { run: async (_m: string, i: any) => { prompt = JSON.stringify(i.messages[1].content); return { response: JSON.stringify({ title: 'Linsen-Bolognese', servings: 2, ingredients: ['1 Karotte', '1 Zwiebel', '150 g rote Linsen', '500 g passierte Tomaten'], steps: ['Gemüse würfeln und anbraten.', 'Linsen und Tomaten zugeben und 15 Minuten köcheln.'], tags: ['vegan'] }), usage: { prompt_tokens: 600, completion_tokens: 200 } }; } };
    const meter = { neurons: 0 };
    const r = await importAny(env, 'https://www.instagram.com/reel/C9abcDEF123/?igsh=1', meter);
    expect(seen).toContain('https://www.instagram.com/p/C9abcDEF123/embed/captioned/');
    expect(seen.some((u: string) => u.startsWith('https://www.instagram.com/api/v1/oembed/'))).toBe(true);
    expect(prompt).toContain('150 g rote Linsen');
    expect(r).toMatchObject({ title: 'Linsen-Bolognese', servings: 2, sourceName: 'Instagram · @veggielea', imageUrl: 'https://scontent.cdninstagram.com/linsen.jpg' });
    expect(r.steps).toHaveLength(2);
    expect(r.notes).toContain('Originaltext (Instagram, @veggielea)');
    expect(meter.neurons).toBeGreaterThan(0);
  });

  it('ohne Workers AI: Leser ohne KI', async () => {
    const r = await importAny(env, 'https://www.instagram.com/p/C9abcDEF123/', { neurons: 0 });
    expect(r.ingredients).toEqual(['1 Karotte', '1 Zwiebel', '150 g rote Linsen', '500 g passierte Tomaten']);
    expect(r.steps).toHaveLength(2);
  });

  it('nimmt die Seite vom Gerät, wenn Instagram den Server aussperrt', async () => {
    vi.stubGlobal('fetch', async () => new Response('', { status: 429 }));
    await expect(importAny(env, 'https://www.instagram.com/p/C9abcDEF123/', { neurons: 0 })).rejects.toMatchObject({ code: 'social_blocked' });
    const r = await importAny(env, 'https://www.instagram.com/p/C9abcDEF123/', { neurons: 0 }, { html: EMBED });
    expect(r.title).toBe('Linsen-Bolognese 🍝');
  });

  const yt = (desc: string) => `<script>var ytInitialPlayerResponse = {"videoDetails":{"title":"Linsen-Bolognese","author":"Kochkanal","shortDescription":${JSON.stringify(desc)}}};</script>`;
  it('YouTube: Link-Sammler in der Beschreibung werden nicht als Rezeptseite gelesen', async () => {
    const r = await importAny(env, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', { neurons: 0 }, { html: yt('Mein neues Video!\nAlle Links: https://linktr.ee/kochkanal\nShop: https://www.amazon.de/dp/B000') });
    expect(seen.some((u) => /linktr\.ee|amazon/.test(u))).toBe(false);
    expect(r.ingredients).toEqual([]);
  });
  it('YouTube: steht das ganze Rezept in der Beschreibung, wird kein Blog-Link befragt', async () => {
    const r = await importAny(env, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', { neurons: 0 }, { html: yt(CAPTION + '\nMehr: https://blog.example.com/linsen') });
    expect(seen.some((u) => /blog\.example\.com/.test(u))).toBe(false);
    expect(r.ingredients).toEqual(['1 Karotte', '1 Zwiebel', '150 g rote Linsen', '500 g passierte Tomaten']);
  });

  it('KI-Prüfschritt: verändert die KI Mengen oder erfindet Zutaten, gilt der Originaltext', async () => {
    env.AI = { run: async () => ({ response: JSON.stringify({ title: 'Linsen-Bolognese', servings: 2, ingredients: ['1 Karotte', '1 Zwiebel', '250 g rote Linsen', '500 g passierte Tomaten', '2 Knoblauchzehen'], steps: ['Gemüse würfeln und anbraten.', 'Linsen und Tomaten zugeben und 15 Minuten köcheln.'], tags: [] }), usage: { prompt_tokens: 600, completion_tokens: 200 } }) };
    const r = await importAny(env, 'https://www.instagram.com/p/C9abcDEF123/', { neurons: 0 });
    expect(r.ingredients).toEqual(['1 Karotte', '1 Zwiebel', '150 g rote Linsen', '500 g passierte Tomaten']);
    expect(r.warnings).toContain('ai_rejected');
  });
});
