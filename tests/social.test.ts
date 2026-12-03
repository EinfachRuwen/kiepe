import { describe, it, expect } from 'vitest';
import { parseSocialPage, detectPlatform, instagramShortcode, youtubeId, parseInstagram, parseTikTok, parseYouTube, parsePinterest, mergeOembed, normalizeCaption, recipeFromPost, recipeQuality, titleFromCaption, linksIn, toPostedAt } from '../shared/recipe/social';

const CAPTION_DE = `Cremige One-Pot-Pasta mit Spinat 🍝💚 in 20 Minuten!

🛒 ZUTATEN (2 Portionen) 🛒
🍝 250 g Spaghetti
🧄 2 Knoblauchzehen
🥬 100 g Babyspinat
🥛 200 ml Sahne
🧀 50 g Parmesan
🧂 Salz & Pfeffer

👩‍🍳 ZUBEREITUNG
1️⃣ Spaghetti mit Knoblauch, Sahne und 400 ml Wasser in einen Topf geben.
2️⃣ Aufkochen und 10 Minuten köcheln lassen, dabei öfter umrühren.
3️⃣ Spinat und Parmesan unterheben, mit Salz und Pfeffer abschmecken.

Speichere dir das Rezept! 💾
Folge mir für mehr schnelle Rezepte 👉 @kochmitlea
.
.
.
#onepotpasta #pasta #schnellerezepte #rezept #foodblogger`;

const CAPTION_EN = `Brown butter banana bread 🍌🤎 Ingredients: 3 ripe bananas • 1/2 cup butter, browned • 1/2 cup brown sugar • 1 egg • 2 cups flour • 1 tsp baking soda
Method:
- Mash bananas and mix with the brown butter and sugar.
- Add the egg, then fold in flour and baking soda.
- Bake at 350°F for 50 minutes.
#bananabread #baking`;

describe('Social Media: Links erkennen', () => {
  it('erkennt Plattformen und IDs', () => {
    expect(detectPlatform('https://www.instagram.com/reel/C9abcDEF123/?igsh=xyz')).toBe('instagram');
    expect(detectPlatform('https://vm.tiktok.com/ZMabc123/')).toBe('tiktok');
    expect(detectPlatform('https://youtube.com/shorts/dQw4w9WgXcQ')).toBe('youtube');
    expect(detectPlatform('https://pin.it/3abc')).toBe('pinterest');
    expect(detectPlatform('https://www.threads.net/@a/post/1')).toBe('threads');
    expect(detectPlatform('https://x.com/a/status/1')).toBe('x');
    expect(detectPlatform('https://www.chefkoch.de/rezepte/1/x.html')).toBeNull();
    expect(instagramShortcode('https://www.instagram.com/kochmitlea/reel/C9abcDEF123/')).toBe('C9abcDEF123');
    expect(instagramShortcode('https://instagram.com/p/Cx_y-z12345')).toBe('Cx_y-z12345');
    expect(youtubeId('https://youtu.be/dQw4w9WgXcQ?si=1')).toBe('dQw4w9WgXcQ');
    expect(youtubeId('https://www.youtube.com/shorts/dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
  });
  it('findet Rezeptlinks, aber keine Social-Links', () => {
    expect(linksIn('Rezept auf https://www.lea-kocht.de/pasta/. Mehr auf https://instagram.com/x')).toEqual(['https://www.lea-kocht.de/pasta/']);
  });
});

describe('Social Media: Seiten lesen', () => {
  it('Instagram-Einbettung (klassisch) mit Caption, Name und Bild', () => {
    const html = `<html><body><div class="EmbeddedMedia"><img class="EmbeddedMediaImage" src="https://scontent.cdninstagram.com/v/a.jpg?x=1&amp;y=2"></div>
      <div class="Caption"><a class="CaptionUsername" href="#">kochmitlea</a><br>${CAPTION_DE.replace(/\n/g, '<br>').replace(/&/g, '&amp;')}<div class="CaptionComments"></div></div></body></html>`;
    const p = parseInstagram(html, 'https://www.instagram.com/reel/C9abcDEF123/');
    expect(p.author).toBe('@kochmitlea');
    expect(p.caption).toContain('250 g Spaghetti');
    expect(p.caption).toContain('Salz & Pfeffer');
    expect(p.images[0]).toBe('https://scontent.cdninstagram.com/v/a.jpg?x=1&y=2');
  });
  it('Instagram-Einbettung (JSON) und normale Seite (og:description)', () => {
    const json = `<script>window.__x={"shortcode_media":{"edge_media_to_caption":{"edges":[{"node":{"text":"Linsensalat\\n\\nZutaten:\\n200 g Linsen\\n1 Zwiebel"}}]},"display_url":"https:\\/\\/scontent.cdninstagram.com\\/b.jpg","owner":{"username":"lea"}}}</script>`;
    const p = parseInstagram(json, 'https://instagram.com/p/X');
    expect(p.caption).toBe('Linsensalat\n\nZutaten:\n200 g Linsen\n1 Zwiebel');
    expect(p.images).toEqual(['https://scontent.cdninstagram.com/b.jpg']);
    expect(p.author).toBe('@lea');
    const og = `<meta property="og:description" content="1,234 likes, 56 comments - kochmitlea on March 3, 2026: &quot;Linsensalat Zutaten: 200 g Linsen&quot;."><meta property="og:image" content="https://scontent.cdninstagram.com/c.jpg">`;
    const q = parseInstagram(og, 'https://instagram.com/p/X');
    expect(q.caption).toBe('Linsensalat Zutaten: 200 g Linsen');
    expect(q.author).toBe('@kochmitlea');
  });
  it('Instagram-oEmbed liefert Caption, Autor und Titelbild, wenn die Seite leer bleibt', () => {
    // Echter Abruf (02.12.2026): die Reel-Seite und /embed/captioned/ liefern nur noch die App-Hülle ohne Inhalt,
    // die öffentliche Einbettungs-Schnittstelle antwortet weiterhin mit JSON.
    const shell = '<html class="_9dls" lang="de"><head><title>Instagram</title></head><body></body></html>';
    const empty = parseInstagram(shell, 'https://www.instagram.com/reel/DeG198TOPYP/');
    expect(empty.caption).toBe('');
    const oembed = { version: '1.0', title: 'Lemony Hummus Pasta\n\nZutaten:\n300 g Spaghetti\n1 Zitrone', author_name: 'nytcooking', author_url: 'https://www.instagram.com/nytcooking', thumbnail_url: 'https://scontent.cdninstagram.com/v/t51.82787-15/cover.jpg', type: 'video' };
    const merged = mergeOembed(empty, oembed);
    expect(merged.caption).toContain('Lemony Hummus Pasta');
    expect(merged.caption).toContain('300 g Spaghetti');
    expect(merged.author).toBe('nytcooking');
    expect(merged.images).toEqual(['https://scontent.cdninstagram.com/v/t51.82787-15/cover.jpg']);
  });
  it('TikTok aus den Seitendaten, ergänzt durch oEmbed', () => {
    const data = { __DEFAULT_SCOPE__: { 'webapp.video-detail': { itemInfo: { itemStruct: { desc: CAPTION_EN, author: { uniqueId: 'bakewithsam' }, video: { cover: 'https://p16.tiktokcdn.com/cover.jpg' } } } } } };
    const p = parseTikTok(`<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__" type="application/json">${JSON.stringify(data)}</script>`, 'https://www.tiktok.com/@bakewithsam/video/1');
    expect(p).toMatchObject({ author: '@bakewithsam', images: ['https://p16.tiktokcdn.com/cover.jpg'] });
    expect(p.caption).toContain('2 cups flour');
    const empty = parseTikTok('<html></html>', 'https://www.tiktok.com/@x/video/2');
    const merged = mergeOembed(empty, { title: 'Pancakes: 2 Eier, 200 g Mehl', author_name: 'X', thumbnail_url: 'https://p16.tiktokcdn.com/t.jpg' });
    expect(merged).toMatchObject({ caption: 'Pancakes: 2 Eier, 200 g Mehl', author: 'X', images: ['https://p16.tiktokcdn.com/t.jpg'] });
  });
  it('YouTube-Beschreibung und Pinterest-Quelle', () => {
    const yt = `<script>var ytInitialPlayerResponse = {"videoDetails":{"videoId":"dQw4w9WgXcQ","title":"Beste Lasagne","author":"Kochkanal","shortDescription":"Zutaten:\\n500 g Hackfleisch\\nRezept: https://kochkanal.de/lasagne"}};</script>`;
    const y = parseYouTube(yt, 'https://youtu.be/dQw4w9WgXcQ');
    expect(y).toMatchObject({ title: 'Beste Lasagne', author: 'Kochkanal', links: ['https://kochkanal.de/lasagne'] });
    expect(y.images[0]).toBe('https://i.ytimg.com/vi/dQw4w9WgXcQ/maxresdefault.jpg');
    const pin = parsePinterest('<meta property="og:see_also" content="https://blog.example/kuchen"><meta property="og:image" content="https://i.pinimg.com/a.jpg">', 'https://pinterest.com/pin/1');
    expect(pin.links).toEqual(['https://blog.example/kuchen']);
  });
});

describe('Social Media: Caption → Rezept ohne KI', () => {
  it('liest typische Instagram-Captions mit Emojis, Ziffern-Emojis und Hashtags', () => {
    const r = recipeFromPost({ platform: 'instagram', url: 'https://www.instagram.com/reel/C9abcDEF123/', caption: CAPTION_DE, author: '@kochmitlea', images: ['https://scontent.cdninstagram.com/a.jpg'], links: [] });
    expect(r.title).toBe('Cremige One-Pot-Pasta mit Spinat 🍝💚 in 20 Minuten');
    expect(r.servings).toBe(2);
    expect(r.ingredients).toEqual(['250 g Spaghetti', '2 Knoblauchzehen', '100 g Babyspinat', '200 ml Sahne', '50 g Parmesan', 'Salz & Pfeffer']);
    expect(r.steps).toHaveLength(3);
    expect(r.steps[0]).toBe('Spaghetti mit Knoblauch, Sahne und 400 ml Wasser in einen Topf geben.');
    expect(r.steps.join(' ')).not.toMatch(/Folge mir|#/);
    expect(r.sourceName).toBe('Instagram · @kochmitlea');
    expect(r.imageUrl).toBe('https://scontent.cdninstagram.com/a.jpg');
    expect(r.notes).toContain('Originaltext (Instagram, @kochmitlea)');
    expect(recipeQuality(r)).toBe(3);
  });
  it('teilt Inline-Aufzählungen mit • auf', () => {
    const r = recipeFromPost({ platform: 'tiktok', url: 'https://www.tiktok.com/@s/video/1', caption: CAPTION_EN, images: [], links: [] });
    expect(r.title).toBe('Brown butter banana bread 🍌🤎');
    expect(r.ingredients).toContain('2 cups flour');
    expect(r.ingredients).toContain('1/2 cup butter, browned');
    expect(r.steps).toHaveLength(3);
  });
  it('räumt auf und erkennt Titel', () => {
    expect(normalizeCaption('🥗 ZUTATEN:\n🍅 2 Tomaten #lecker #rezept\n#foodie #yummy')).toBe('Zutaten:\n- 2 Tomaten');
    expect(titleFromCaption('✨ Rezept: Bester Käsekuchen! Ganz einfach. #kuchen')).toBe('Bester Käsekuchen');
  });
  it('ohne Rezept im Text: Qualität 0, Originaltext bleibt erhalten', () => {
    const r = recipeFromPost({ platform: 'instagram', url: 'https://instagram.com/p/X', caption: 'So lecker 😍 Rezept in der Bio! #food', images: ['https://scontent.cdninstagram.com/z.jpg'], links: [] });
    expect(recipeQuality(r)).toBe(0);
    expect(r.notes).toContain('So lecker');
    expect(r.imageUrl).toBe('https://scontent.cdninstagram.com/z.jpg');
  });
});

describe('Social Media: Facebook', () => {
  const FB = `<html><head><meta property="og:type" content="article" /><meta property="og:title" content="Leckere K&#xfc;che - 2 Minuten sp&#xe4;ter nichts mehr da: Mein..." /><meta property="og:description" content="2 Minuten sp&#xe4;ter nichts mehr da: Mein erfrischender Thunfisch&#x2011;Gurken&#x2011;Salat &#x2014; der perfekte Low&#x2011;Carb&#x2011;Hit! Knackig, s&#xfc;ndhaft cremig und in 5 Minuten fertig...." /><meta property="og:image" content="https://scontent.xx.fbcdn.net/v/cover.jpg?a=1&amp;b=2" /></head></html>`;
  it('liest Titel, Anfangstext und Cover und merkt die Kürzung', () => {
    const p = parseSocialPage('facebook', FB, 'https://www.facebook.com/share/1BZfSCDpZb/');
    expect(p.caption).toContain('Thunfisch‑Gurken‑Salat');
    expect(p.images).toEqual(['https://scontent.xx.fbcdn.net/v/cover.jpg?a=1&b=2']);
    expect(p.truncated).toBe(true);
  });
  it('ein vollständiger Text gilt nicht als gekürzt', () => {
    const full = FB.replace(/fertig\.\.\.\./, 'fertig.').replace(/(og:description" content=")/, '$1');
    expect(parseSocialPage('facebook', full, 'https://www.facebook.com/x').truncated).toBeUndefined();
  });
});

describe('Datum des Beitrags (postedAt)', () => {
  it('toPostedAt nimmt Sekunden und Datumstexte und verwirft Unsinn', () => {
    expect(toPostedAt(1700000000)).toBe('2023-11-14T22:13:20.000Z');
    expect(toPostedAt('1700000000')).toBe('2023-11-14T22:13:20.000Z');
    expect(toPostedAt('2024-03-05T10:00:00-08:00')).toBe('2024-03-05T18:00:00.000Z');
    expect(toPostedAt('2024-03-05')).toBe('2024-03-05T00:00:00.000Z');
    expect(toPostedAt('kein Datum')).toBeUndefined();
    expect(toPostedAt(12345)).toBeUndefined();
    expect(toPostedAt(null)).toBeUndefined();
    expect(toPostedAt(4102444800)).toBeUndefined(); // Jahr 2100
  });
  it('Instagram: taken_at_timestamp', () => {
    const html = '<script>{"shortcode_media":{"taken_at_timestamp":1700000000,"edge_media_to_caption":{"edges":[{"node":{"text":"Pasta"}}]}}}</script>';
    expect(parseInstagram(html, 'https://www.instagram.com/p/abc123/').postedAt).toBe('2023-11-14T22:13:20.000Z');
    expect(parseInstagram('<html></html>', 'https://www.instagram.com/p/abc123/').postedAt).toBeUndefined();
  });
  it('TikTok: createTime (Text oder Zahl)', () => {
    const page = (c: string) => `<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__" type="application/json">${JSON.stringify({ __DEFAULT_SCOPE__: { 'webapp.video-detail': { itemInfo: { itemStruct: { desc: 'Rezept', createTime: c, author: { uniqueId: 'koch' } } } } } })}</script>`;
    expect(parseTikTok(page('1700000000'), 'https://www.tiktok.com/@koch/video/1').postedAt).toBe('2023-11-14T22:13:20.000Z');
  });
  it('YouTube: publishDate, sonst itemprop datePublished', () => {
    expect(parseYouTube('{"videoDetails":{"title":"X"}} "publishDate":"2024-03-05T10:00:00-08:00"', 'https://youtu.be/abcdefghijk').postedAt).toBe('2024-03-05T18:00:00.000Z');
    expect(parseYouTube('<meta itemprop="datePublished" content="2024-03-05">', 'https://youtu.be/abcdefghijk').postedAt).toBe('2024-03-05T00:00:00.000Z');
  });
  it('og article:published_time (Facebook, Pinterest …) und Durchreichen ins Rezept', () => {
    const html = '<meta property="og:description" content="Kuchen"><meta property="article:published_time" content="2025-01-02T03:04:05+00:00">';
    const post = parseSocialPage('facebook', html, 'https://www.facebook.com/x/posts/1');
    expect(post.postedAt).toBe('2025-01-02T03:04:05.000Z');
    expect(recipeFromPost(post).postedAt).toBe('2025-01-02T03:04:05.000Z');
    expect(recipeFromPost(parseSocialPage('facebook', '<meta property="og:description" content="Kuchen">', 'https://www.facebook.com/x/posts/1')).postedAt).toBeUndefined();
  });
});
