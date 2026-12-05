// Rezept-Feeds (RSS/Atom von Blogs) für „Entdecken“: lesen, Feed einer Webseite finden, Abrufe zwischenspeichern.
import { HttpError } from './util';
import { assertPublicUrl, FETCH_HEADERS } from './net';
import { decodeEntities, cleanText, httpUrlOrNull } from '../shared/recipe/model';

export interface FeedItem { title: string; link: string; image: string | null; date: number; feed: string; /** Titel nur aus der Adresse geraten (Sitemap) */ guess?: boolean }

const tag = (xml: string, name: string) => {
  const m = new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)</${name}>`, 'i').exec(xml);
  return m ? decodeEntities(m[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')).trim() : '';
};
const attrOf = (el: string, name: string) => {
  const m = new RegExp(`\\s${name}\\s*=\\s*["']([^"']*)["']`, 'i').exec(el);
  return m ? decodeEntities(m[1]) : null;
};

/** Newsletter- und Tracking-Anhängsel aus Links entfernen (utm_*, adt_ei={$email}, *|EMAIL|* …). */
export function cleanLink(raw: string): string | null {
  const url = httpUrlOrNull(raw.trim());
  if (!url) return null;
  try {
    const u = new URL(url);
    for (const k of [...u.searchParams.keys()]) {
      const v = u.searchParams.get(k) ?? '';
      if (/^(utm_|mc_|adt_|fbclid|gclid|_hs|mkt_|ref$|source$)/i.test(k) || /\{\$?\w+\}|\*\|\w+\|\*|%7B|%2A%7C/i.test(v)) u.searchParams.delete(k);
    }
    u.hash = '';
    return u.toString();
  } catch { return url; }
}

/** Emojis, Avatare, Zählpixel und Videodateien sind keine Rezeptfotos. */
const isPhoto = (u: string) => !/emoji|gravatar|avatar|\.svg(\?|$)|pixel|feedburner|1x1|spacer|\.(mp4|mov|webm|m3u8|mp3)(\?|$)|youtube\.com\/v\//i.test(u);

function itemImage(x: string): string | null {
  const candidates: string[] = [];
  for (const m of x.matchAll(/<media:thumbnail\b[^>]*>/gi)) candidates.push(attrOf(m[0], 'url') ?? '');
  for (const m of x.matchAll(/<media:content\b[^>]*>/gi)) {
    const el = m[0];
    const type = attrOf(el, 'type') ?? '', medium = attrOf(el, 'medium') ?? '';
    if (/^image\//i.test(type) || medium === 'image' || (!type && !medium)) candidates.push(attrOf(el, 'url') ?? '');
  }
  for (const m of x.matchAll(/<enclosure\b[^>]*>/gi)) if (/image\//i.test(attrOf(m[0], 'type') ?? '')) candidates.push(attrOf(m[0], 'url') ?? '');
  for (const m of x.matchAll(/<itunes:image\b[^>]*>/gi)) candidates.push(attrOf(m[0], 'href') ?? '');
  // Bilder im Beitragstext (auch verzögert geladene)
  for (const m of decodeEntities(x.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')).matchAll(/<img\b[^>]*>/gi)) {
    candidates.push(attrOf(m[0], 'data-lazy-src') ?? attrOf(m[0], 'data-src') ?? attrOf(m[0], 'src') ?? '');
  }
  for (const c of candidates) { const u = httpUrlOrNull(c.trim()); if (u && isPhoto(u)) return u; }
  return null;
}

function itemLink(x: string): string | null {
  // Atom: rel="alternate" (oder ohne rel) ist der Beitrag; rel="replies"/"edit"/"self" sind es nicht
  for (const m of x.matchAll(/<link\b[^>]*>/gi)) {
    const href = attrOf(m[0], 'href');
    const rel = (attrOf(m[0], 'rel') ?? 'alternate').toLowerCase();
    if (href && rel === 'alternate') { const u = cleanLink(href); if (u) return u; }
  }
  return cleanLink(tag(x, 'link')) ?? cleanLink(tag(x, 'feedburner:origLink')) ?? (/^https?:/i.test(tag(x, 'guid')) ? cleanLink(tag(x, 'guid')) : null);
}

const tidyTitle = (t: string) => t.replace(/^[\s\-–—|:·•]+|[\s\-–—|:·•]+$/g, '').trim();

export function parseFeed(xml: string, feedTitle = ''): { title: string; items: FeedItem[] } {
  const head = xml.replace(/<(item|entry)\b[\s\S]*$/i, '');
  const title = tidyTitle(cleanText(tag(head, 'title'), 120)) || feedTitle;
  const items: FeedItem[] = [];
  const seen = new Set<string>();
  for (const m of xml.matchAll(/<(item|entry)\b[^>]*>[\s\S]*?<\/\1>/gi)) {
    const x = m[0];
    const link = itemLink(x);
    if (!link || seen.has(link)) continue;
    seen.add(link);
    const date = Date.parse(tag(x, 'pubDate') || tag(x, 'published') || tag(x, 'updated') || tag(x, 'dc:date')) || 0;
    items.push({ title: tidyTitle(cleanText(tag(x, 'title'), 200)) || link, link, image: itemImage(x), date, feed: title });
  }
  return { title, items };
}

export const isFeed = (text: string) => /<(rss|feed|rdf:RDF)\b/i.test(text.slice(0, 5000));

/** Feed-Adressen, die eine Webseite verlinkt (Kommentar-Feeds zuletzt), sonst die üblichen Adressen von WordPress, Ghost, Hugo & Co. */
export function feedCandidates(html: string, pageUrl: string): string[] {
  const linked: Array<{ url: string; comments: boolean }> = [];
  for (const m of html.matchAll(/<link\b[^>]*>/gi)) {
    const el = m[0];
    if (!/application\/(?:rss|atom)\+xml/i.test(attrOf(el, 'type') ?? '') || !/alternate/i.test(attrOf(el, 'rel') ?? '')) continue;
    const href = attrOf(el, 'href');
    if (!href) continue;
    try {
      const url = new URL(href, pageUrl).toString();
      linked.push({ url, comments: /comment|kommentar/i.test(`${attrOf(el, 'title') ?? ''} ${url}`) });
    } catch { /* ungültig */ }
  }
  const guesses = ['/feed/', '/rss', '/feed.xml', '/index.xml', '/atom.xml', '/rss.xml', '/feed'].map((p) => new URL(p, pageUrl).toString());
  return [...new Set([...linked.filter((l) => !l.comments).map((l) => l.url), ...guesses, ...linked.filter((l) => l.comments).map((l) => l.url)])];
}

const XML_ACCEPT = 'application/rss+xml, application/atom+xml, application/xml, text/xml, text/html;q=0.8';
const PAGE_ACCEPT = 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8';

export async function fetchText(url: string, timeout = 8000, accept = XML_ACCEPT): Promise<{ text: string; url: string }> {
  const u = assertPublicUrl(url);
  let r: Response;
  try {
    r = await fetch(u.toString(), { headers: { ...FETCH_HEADERS, accept }, redirect: 'follow', signal: AbortSignal.timeout(timeout) });
  } catch { throw new HttpError(422, 'fetch_failed', 'Die Seite ist gerade nicht erreichbar.'); }
  if (!r.ok) throw new HttpError(422, 'fetch_failed', `Die Seite antwortet mit ${r.status}`);
  const bytes = new Uint8Array(await r.arrayBuffer());
  // gepackte Sitemaps (sitemap.xml.gz) selbst entpacken
  const body = bytes[0] === 0x1f && bytes[1] === 0x8b
    ? await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer().catch(() => bytes.buffer)
    : bytes;
  return { text: new TextDecoder().decode(body).slice(0, 3_000_000), url: r.url || u.toString() };
}

// ---------- Sitemaps: für Seiten ohne RSS (viele große Rezeptseiten) ----------
export const isSitemap = (text: string) => /<(urlset|sitemapindex)\b/i.test(text.slice(0, 5000));

/** Titel aus der Adresse raten: „/rezepte/cremiges-veganes-pilz-risotto-123.html“ → „Cremiges veganes Pilz risotto“. */
export function titleFromUrl(url: string): string {
  try {
    const last = decodeURIComponent(new URL(url).pathname.replace(/\/+$/, '').split('/').pop() ?? '');
    const words = last.replace(/\.(html?|php|aspx?)$/i, '').replace(/[-_]+/g, ' ').replace(/\b\d{2,}\s+(?:rzpt|rtkl|cstr)\b|\b(?:rzpt|rtkl|cstr|di)\s+\d{2,}\b|\b\d{2,}\b/gi, ' ').replace(/\s+/g, ' ').trim();
    return words ? words[0].toUpperCase() + words.slice(1) : '';
  } catch { return ''; }
}

/** Übersichts-, Kategorie- und Personenseiten sind keine Rezepte. */
const NOT_ARTICLE = /\/(?:kategorie|category|categories|tag|tags|thema|themen|topic|autor|author|authors|page|seite|suche|search|impressum|datenschutz|kontakt|about|ueber-uns|shop|produkte?|newsletter)(?:\/|$)|\/feed\/?$/i;

export function parseSitemap(xml: string, prefix = ''): { items: FeedItem[]; children: Array<{ url: string; date: number }> } {
  const children: Array<{ url: string; date: number }> = [];
  for (const m of xml.matchAll(/<sitemap\b[^>]*>([\s\S]*?)<\/sitemap>/gi)) {
    const url = httpUrlOrNull(tag(m[1], 'loc'));
    if (url) children.push({ url, date: Date.parse(tag(m[1], 'lastmod')) || 0 });
  }
  const items: FeedItem[] = [];
  for (const m of xml.matchAll(/<url\b[^>]*>([\s\S]*?)<\/url>/gi)) {
    const x = m[1];
    const link = httpUrlOrNull(tag(x, 'loc'));
    if (!link) continue;
    const path = new URL(link).pathname;
    if (path.length < 6 || NOT_ARTICLE.test(path) || (prefix && !path.startsWith(prefix))) continue;
    const date = Date.parse(tag(x, 'news:publication_date') || tag(x, 'lastmod')) || 0;
    if (!date) continue; // ohne Datum lässt sich „neu“ nicht bestimmen
    const named = cleanText(tag(x, 'news:title') || tag(x, 'image:title'), 200).replace(/\s+(?:rezept|recipe)$/i, '');
    const image = httpUrlOrNull(tag(x, 'image:loc'));
    items.push({ title: named || titleFromUrl(link) || link, link, image: image && isPhoto(image) ? image : null, date, feed: '', guess: !named });
  }
  return { items, children };
}

/** Untersitemaps: News und Rezepte zuerst, dann die zuletzt geänderten. */
const childRank = (c: { url: string; date: number }) => (/news/i.test(c.url) ? 4e15 : 0) + (/rezept|recipe|post|article|artikel|magazin/i.test(c.url) ? 2e15 : 0) + c.date - (/image|video|page|categor|tag|author|autor/i.test(c.url) ? 8e15 : 0);

/** Sitemap (auch Sitemap-Index) als Feed lesen. Die Adresse darf „#pfad=/de“ tragen: nur Seiten unter diesem Pfad. */
export async function sitemapFeed(url: string, first?: string): Promise<{ title: string; items: FeedItem[] }> {
  const prefix = /#pfad=(\/[^#]*)$/.exec(url)?.[1] ?? '';
  const clean = url.replace(/#.*$/, '');
  const text = first ?? (await fetchText(clean, 10_000)).text;
  if (!isSitemap(text)) throw new HttpError(422, 'no_feed', 'Keine Sitemap');
  const top = parseSitemap(text, prefix);
  const items = [...top.items];
  const kids = [...top.children].sort((a, b) => childRank(b) - childRank(a)).slice(0, 2);
  for (const k of kids) {
    try { items.push(...parseSitemap((await fetchText(k.url, 10_000)).text, prefix).items); } catch { /* nächste */ }
  }
  const seen = new Set<string>();
  let fresh = items.sort((a, b) => b.date - a.date).filter((i) => !seen.has(i.link) && seen.add(i.link));
  // ohne Sprachpfad: übersetzte Fassungen („/nl/…“, „/en/…“) auslassen, wenn genug übrig bleibt
  if (!prefix) { const own = fresh.filter((i) => !/^\/[a-z]{2}(?:-[a-z]{2})?\//i.test(new URL(i.link).pathname)); if (own.length >= 3) fresh = own; }
  fresh = fresh.slice(0, 30);
  return { title: new URL(clean).hostname.replace(/^www\./, ''), items: fresh };
}

export interface FoundFeed { url: string; title: string; items: FeedItem[] }

/** Webseite, Feed- oder Sitemap-Adresse → Feed. Ohne RSS/Atom dient die Sitemap der Seite als Feed. */
export async function findFeed(input: string): Promise<FoundFeed> {
  const first = await fetchText(input, 8000, PAGE_ACCEPT);
  if (isFeed(first.text)) return { url: first.url, ...parseFeed(first.text) };
  if (isSitemap(first.text)) return { url: first.url, ...(await sitemapFeed(first.url, first.text)) };
  for (const cand of feedCandidates(first.text, first.url).slice(0, 8)) {
    try { const r = await fetchText(cand, 6000); if (isFeed(r.text)) { const f = parseFeed(r.text); if (f.items.length) return { url: r.url, ...f }; } } catch { /* nächste Adresse */ }
  }
  // kein Feed: Sitemap aus robots.txt oder an den üblichen Stellen
  const origin = new URL(first.url).origin;
  const sitemaps: string[] = [];
  try {
    const robots = (await fetchText(`${origin}/robots.txt`, 5000, 'text/plain')).text;
    for (const m of robots.matchAll(/^\s*sitemap:\s*(\S+)/gim)) { const u = httpUrlOrNull(m[1]); if (u && new URL(u).hostname === new URL(origin).hostname) sitemaps.push(u); }
  } catch { /* keine robots.txt */ }
  sitemaps.push(`${origin}/sitemap_index.xml`, `${origin}/sitemap.xml`);
  // Sprachpfad der eingegebenen Adresse („/de“) beibehalten
  const lang = /^\/([a-z]{2})(?:\/|$)/.exec(new URL(first.url).pathname)?.[1];
  for (const sm of [...new Set(sitemaps)].slice(0, 4)) {
    try {
      const url = lang ? `${sm}#pfad=/${lang}/` : sm;
      const f = await sitemapFeed(url);
      if (f.items.length >= 3) return { url, ...f };
    } catch { /* nächste Sitemap */ }
  }
  throw new HttpError(422, 'no_feed', 'Auf dieser Seite wurde weder ein Feed noch eine Sitemap mit neuen Rezepten gefunden.');
}

// ---------- Zwischenspeicher (Cache API des Workers, geteilt über alle Konten, die denselben Blog abonnieren) ----------
const FEED_TTL = 30 * 60;
const IMAGE_TTL = 7 * 24 * 3600;
const cacheStore = (): Cache | null => (typeof caches !== 'undefined' && (caches as any).default) || null;
const cacheKey = (kind: string, url: string) => new Request(`https://kiepe-cache.invalid/${kind}/${encodeURIComponent(url)}`);

async function cached<T>(kind: string, url: string, ttl: number, load: () => Promise<T>): Promise<T> {
  const store = cacheStore();
  if (store) {
    try { const hit = await store.match(cacheKey(kind, url)); if (hit) return (await hit.json()) as T; } catch { /* kein Cache */ }
  }
  const value = await load();
  if (store) {
    try { await store.put(cacheKey(kind, url), new Response(JSON.stringify(value), { headers: { 'content-type': 'application/json', 'cache-control': `max-age=${ttl}` } })); } catch { /* egal */ }
  }
  return value;
}

/** Feed lesen (30 Minuten zwischengespeichert). */
export function loadFeed(url: string): Promise<{ title: string; items: FeedItem[] }> {
  return cached('feed', url, FEED_TTL, async () => {
    if (url.includes('#pfad=')) return sitemapFeed(url);
    const { text } = await fetchText(url);
    if (isSitemap(text)) return sitemapFeed(url, text);
    return parseFeed(text);
  });
}

/** Titel und Titelbild einer Beitragsseite (og:title, og:image), für Feeds ohne Bilder und Sitemaps. Eine Woche zwischengespeichert. */
export function pageMeta(url: string): Promise<{ title: string | null; image: string | null }> {
  return cached('meta', url, IMAGE_TTL, async () => {
    const none = { title: null, image: null };
    try {
      const u = assertPublicUrl(url);
      const r = await fetch(u.toString(), { headers: { ...FETCH_HEADERS, accept: 'text/html' }, redirect: 'follow', signal: AbortSignal.timeout(5000) });
      if (!r.ok || !r.body) return none;
      // nur den Kopf lesen: og:title und og:image stehen ganz oben
      const reader = r.body.getReader();
      const dec = new TextDecoder();
      let html = '';
      while (html.length < 300_000) {
        const { done, value } = await reader.read();
        if (done) break;
        html += dec.decode(value, { stream: true });
        if (/<\/head>/i.test(html)) break;
      }
      await reader.cancel().catch(() => {});
      let title: string | null = null, image: string | null = null;
      for (const m of html.matchAll(/<meta\b[^>]*>/gi)) {
        const key = (attrOf(m[0], 'property') ?? attrOf(m[0], 'name') ?? '').toLowerCase();
        const c = attrOf(m[0], 'content');
        if (!c) continue;
        if (!title && key === 'og:title') title = tidyTitle(cleanText(c, 200).split(/\s[|–—]\s/)[0]) || null;
        if (!image && (key === 'og:image' || key === 'og:image:url' || key === 'twitter:image')) {
          try { const abs = httpUrlOrNull(new URL(c, r.url || url).toString()); if (abs && isPhoto(abs)) image = abs; } catch { /* weiter */ }
        }
      }
      return { title, image };
    } catch { return none; }
  });
}
