import { describe, it, expect, afterEach, vi } from 'vitest';
import { cleanLink, feedCandidates, findFeed, parseFeed, parseSitemap, titleFromUrl } from '../../worker/feeds';

describe('Feeds lesen', () => {
  it('nimmt in Atom den Beitragslink, nicht Kommentare', () => {
    const atom = `<feed><title>Blogger</title><entry><title>Kürbissuppe</title>
      <link rel="replies" type="application/atom+xml" href="https://k.example/feeds/1/comments/default"/>
      <link rel="alternate" type="text/html" href="https://k.example/2026/12/kuerbissuppe.html"/>
      <published>2026-12-01T10:00:00Z</published></entry></feed>`;
    expect(parseFeed(atom).items[0].link).toBe('https://k.example/2026/12/kuerbissuppe.html');
  });
  it('entfernt Newsletter-Platzhalter und Tracking aus Links', () => {
    expect(cleanLink('https://b.example/tofu/?adt_ei={$email}')).toBe('https://b.example/tofu/');
    expect(cleanLink('https://c.example/scones/?adt_ei=*|EMAIL|*')).toBe('https://c.example/scones/');
    expect(cleanLink('https://c.example/x?utm_source=rss&id=7#comments')).toBe('https://c.example/x?id=7');
  });
  it('nimmt Vorschaubilder statt Videodateien (YouTube)', () => {
    const yt = `<feed><title>Kanal</title><entry><title>Pasta</title><link rel="alternate" href="https://www.youtube.com/watch?v=abc"/>
      <media:group><media:content url="https://www.youtube.com/v/abc?version=3" type="application/x-shockwave-flash"/>
      <media:thumbnail url="https://i1.ytimg.com/vi/abc/hqdefault.jpg" width="480"/></media:group></entry></feed>`;
    expect(parseFeed(yt).items[0].image).toBe('https://i1.ytimg.com/vi/abc/hqdefault.jpg');
  });
  it('liest verzögert geladene Bilder im Beitragstext und räumt Titel auf', () => {
    const rss = `<rss><channel><title> - Kitchen Stories</title><item><title>Zimtschnecken</title><link>https://ks.example/zimt</link>
      <content:encoded><![CDATA[<img src="data:image/gif;base64,R0l" data-lazy-src="https://ks.example/zimt.jpg">]]></content:encoded></item></channel></rss>`;
    const f = parseFeed(rss);
    expect(f.title).toBe('Kitchen Stories');
    expect(f.items[0].image).toBe('https://ks.example/zimt.jpg');
  });
  it('findet verlinkte Feeds, Kommentar-Feeds zuletzt', () => {
    const html = `<head><link rel="alternate" type="application/rss+xml" title="Blog » Kommentar-Feed" href="/comments/feed/">
      <link rel="alternate" type="application/rss+xml" title="Blog » Feed" href="https://blog.example/feed/"></head>`;
    const c = feedCandidates(html, 'https://blog.example/rezept/');
    expect(c[0]).toBe('https://blog.example/feed/');
    expect(c.at(-1)).toBe('https://blog.example/comments/feed/');
  });
});

describe('Sitemaps als Feed', () => {
  it('liest News-Sitemaps mit Titel und Datum, lässt Kategorien aus', () => {
    const xml = `<urlset><url><loc>https://l.example/kohlrabi-cordon-bleu-4938.html</loc><news:news><news:publication_date>2026-12-04T16:24:08Z</news:publication_date><news:title>Kohlrabi-Cordon-bleu</news:title></news:news></url>
      <url><loc>https://l.example/kategorie/backen</loc><lastmod>2026-12-05</lastmod></url>
      <url><loc>https://l.example/ohne-datum</loc></url>
      <url><loc>https://l.example/rezepte/bratapfel-im-airfryer</loc><lastmod>2026-12-05T06:30:00+01:00</lastmod><image:image><image:loc>https://l.example/b.jpg</image:loc></image:image></url></urlset>`;
    const { items } = parseSitemap(xml);
    expect(items.map((i) => i.link)).toEqual(['https://l.example/kohlrabi-cordon-bleu-4938.html', 'https://l.example/rezepte/bratapfel-im-airfryer']);
    expect(items[0]).toMatchObject({ title: 'Kohlrabi-Cordon-bleu', guess: false });
    expect(items[1]).toMatchObject({ title: 'Bratapfel im airfryer', image: 'https://l.example/b.jpg', guess: true });
    expect(parseSitemap(xml, '/rezepte/').items).toHaveLength(1);
  });
  it('rät Titel aus der Adresse', () => {
    expect(titleFromUrl('https://e.example/rezepte/58720-rzpt-spaghetti-carbonara')).toBe('Spaghetti carbonara');
    expect(titleFromUrl('https://l.example/falscher-hase-5.html')).toBe('Falscher hase 5');
  });
});

describe('Blog hinzufügen ohne RSS', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('nimmt die Sitemap aus robots.txt', async () => {
    const pages: Record<string, string> = {
      'https://s.example/': '<html><head><title>Sally</title></head><body>kein Feed</body></html>',
      'https://s.example/robots.txt': 'User-agent: *\nSitemap: https://s.example/sitemap.xml',
      'https://s.example/sitemap.xml': `<urlset>${[1, 2, 3, 4].map((n) => `<url><loc>https://s.example/rezepte/kuchen-nummer-${n}</loc><lastmod>2026-12-0${n}</lastmod></url>`).join('')}</urlset>`,
    };
    vi.stubGlobal('fetch', async (input: string) => {
      const body = pages[String(input)];
      return new Response(body ?? 'nicht da', { status: body ? 200 : 404 });
    });
    const f = await findFeed('https://s.example/');
    expect(f.url).toBe('https://s.example/sitemap.xml');
    expect(f.items[0].link).toBe('https://s.example/rezepte/kuchen-nummer-4');
  });
});
