/**
 * Rezepte aus Social-Media-Beiträgen (Instagram, TikTok, YouTube, Pinterest, Facebook, Threads, X):
 * Plattform erkennen, Beschreibungstext (Caption) und Bild aus den Seiten lesen, Caption in ein Rezept verwandeln.
 * Alles ohne Netzwerk, damit es sich mit gespeicherten Beispielseiten testen lässt.
 */
import { decodeEntities, emptyImport, httpUrlOrNull, type ImportedRecipe } from './model';
import { parseRecipeText } from './textimport';

export type Platform = 'instagram' | 'tiktok' | 'youtube' | 'pinterest' | 'facebook' | 'threads' | 'x';

export const PLATFORM_NAMES: Record<Platform, string> = {
  instagram: 'Instagram', tiktok: 'TikTok', youtube: 'YouTube', pinterest: 'Pinterest', facebook: 'Facebook', threads: 'Threads', x: 'X',
};

export function detectPlatform(raw: string): Platform | null {
  let h: string;
  try { h = new URL(raw).hostname.toLowerCase().replace(/^(www|m|mobile|vm|vt|de|at|ch)\./, ''); } catch { return null; }
  if (/(^|\.)instagram\.com$|^instagr\.am$|^ig\.me$/.test(h)) return 'instagram';
  if (/(^|\.)tiktok\.com$/.test(h)) return 'tiktok';
  if (/(^|\.)youtube\.com$|^youtu\.be$/.test(h)) return 'youtube';
  if (/(^|\.)pinterest\.[a-z.]+$|^pin\.it$/.test(h)) return 'pinterest';
  if (/(^|\.)facebook\.com$|^fb\.watch$|^fb\.com$/.test(h)) return 'facebook';
  if (/(^|\.)threads\.(net|com)$/.test(h)) return 'threads';
  if (/^(x|twitter)\.com$/.test(h)) return 'x';
  return null;
}

/** Instagram-Kurzcode aus /p/, /reel/, /reels/, /tv/ (auch mit Nutzername davor). */
export function instagramShortcode(raw: string): string | null {
  const m = /instagram\.com\/(?:[^/]+\/)?(?:p|reels?|tv)\/([A-Za-z0-9_-]{5,})/.exec(raw);
  return m ? m[1] : null;
}

export function youtubeId(raw: string): string | null {
  const m = /(?:youtu\.be\/|[?&]v=|\/shorts\/|\/live\/|\/embed\/)([A-Za-z0-9_-]{11})/.exec(raw);
  return m ? m[1] : null;
}

export interface SocialPost {
  platform: Platform;
  url: string;
  caption: string;
  title?: string;
  author?: string;
  images: string[];
  /** Links zur eigentlichen Rezeptseite (z. B. Pinterest-Quelle oder Link in der Beschreibung) */
  links: string[];
  /** Die Plattform gibt ohne Anmeldung nur einen gekürzten Text heraus (Facebook): Zutaten und Schritte können fehlen. */
  truncated?: boolean;
  /** Veröffentlichungsdatum des Beitrags (ISO 8601, UTC), falls die Seite es liefert */
  postedAt?: string;
}

// ---------- Hilfen ----------
const meta = (html: string, name: string): string | null => {
  const re = new RegExp(`<meta[^>]+(?:property|name|itemprop)=["']${name.replace(/[:.]/g, '\\$&')}["'][^>]*>`, 'i');
  const tag = re.exec(html)?.[0];
  const c = tag && /content=(["'])([\s\S]*?)\1/i.exec(tag);
  return c ? decodeEntities(c[2]) : null;
};

/**
 * Veröffentlichungsdatum als ISO-Zeichenkette (UTC). Nimmt Unix-Sekunden (auch als Text, Instagram taken_at_timestamp, TikTok createTime)
 * oder ein Datum als Text (YouTube publishDate, og article:published_time). Unplausibles (vor 2004 oder in der Zukunft) wird verworfen.
 */
export function toPostedAt(v: unknown): string | undefined {
  if (v === null || v === undefined || v === '') return undefined;
  const raw = typeof v === 'string' ? v.trim() : v;
  const ms = typeof raw === 'number' || (typeof raw === 'string' && /^\d{9,11}$/.test(raw)) ? Number(raw) * 1000 : typeof raw === 'string' ? Date.parse(raw) : NaN;
  if (!Number.isFinite(ms) || ms < Date.UTC(2004, 0, 1) || ms > Date.now() + 864e5) return undefined;
  return new Date(ms).toISOString();
}

/** JSON-String-Inhalt aus `"key":"…"` (mit Escapes) lesen. */
function jsonString(html: string, key: string, from = 0): string | null {
  const i = html.indexOf(`"${key}":"`, from);
  if (i < 0) return null;
  let j = i + key.length + 4;
  let out = '';
  while (j < html.length && html[j] !== '"') { if (html[j] === '\\') { out += html.slice(j, j + 2); j += 2; } else out += html[j++]; }
  try { return JSON.parse(`"${out}"`); } catch { return null; }
}

function scriptJson(html: string, id: string): any {
  const m = new RegExp(`<script[^>]+id=["']${id}["'][^>]*>([\\s\\S]*?)</script>`, 'i').exec(html);
  if (!m) return null;
  try { return JSON.parse(m[1]); } catch { return null; }
}

const htmlText = (s: string) => decodeEntities(s.replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|li)>/gi, '\n').replace(/<[^>]+>/g, '')).replace(/\n{3,}/g, '\n\n').trim();

/** Links im Text, ohne Social-Media-Adressen und Linktree-Startseiten. */
export function linksIn(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/https?:\/\/[^\s"'<>)\]]+/g)) {
    const u = httpUrlOrNull(m[0].replace(/[.,;:!?]+$/, ''));
    if (u && !detectPlatform(u) && !out.includes(u)) out.push(u);
  }
  return out;
}

// ---------- Seiten lesen ----------

/** Instagram: Einbettungsseite (/embed/captioned/) oder normale Seite (og-Tags). */
export function parseInstagram(html: string, url: string): SocialPost {
  const post: SocialPost = { platform: 'instagram', url, caption: '', images: [], links: [] };
  // neuere Einbettungen: JSON mit edge_media_to_caption
  const cap = jsonString(html, 'text', Math.max(0, html.indexOf('edge_media_to_caption')));
  if (cap && html.includes('edge_media_to_caption')) post.caption = cap;
  // klassische Einbettung: <div class="Caption"> … </div>
  if (!post.caption) {
    const m = /<div class="Caption"[^>]*>([\s\S]*?)<div class="CaptionComments/i.exec(html) ?? /<div class="Caption"[^>]*>([\s\S]*?)<\/div>/i.exec(html);
    if (m) {
      const user = /class="CaptionUsername"[^>]*>([^<]+)</.exec(m[1]);
      if (user) post.author = '@' + user[1].trim();
      post.caption = htmlText(m[1].replace(/<a[^>]+class="CaptionUsername"[^>]*>[^<]*<\/a>/i, ''));
    }
  }
  // normale Seite: og:description = „123 likes, 4 comments - user am Datum: "Caption"“
  if (!post.caption) {
    const d = meta(html, 'og:description') ?? meta(html, 'description') ?? '';
    const q = /:\s*["“](.*)["”]\s*\.?\s*$/s.exec(d);
    post.caption = (q ? q[1] : d).trim();
    const who = /-\s*([A-Za-z0-9._]+)\s+(?:on|am)\s/.exec(d);
    if (who) post.author = '@' + who[1];
  }
  if (!post.author) { const u = jsonString(html, 'username'); if (u) post.author = '@' + u; }
  for (const k of ['display_url', 'thumbnail_src']) { const v = jsonString(html, k); if (v && !post.images.includes(v)) post.images.push(v); }
  const img = /<img[^>]+class="EmbeddedMediaImage"[^>]+src="([^"]+)"/i.exec(html)?.[1];
  if (img) post.images.push(decodeEntities(img));
  const og = meta(html, 'og:image');
  if (og) post.images.push(og);
  post.images = [...new Set(post.images.filter((u) => /^https:/.test(u)))];
  post.links = linksIn(post.caption);
  const ts = /"taken_at_timestamp"\s*:\s*"?(\d{9,11})/.exec(html) ?? /"taken_at"\s*:\s*"?(\d{9,11})/.exec(html);
  post.postedAt = toPostedAt(ts?.[1]) ?? toPostedAt(meta(html, 'article:published_time'));
  if (!post.postedAt) delete post.postedAt;
  return post;
}

/** TikTok: Daten aus __UNIVERSAL_DATA_FOR_REHYDRATION__ (bzw. älter SIGI_STATE), sonst og-Tags. */
export function parseTikTok(html: string, url: string): SocialPost {
  const post: SocialPost = { platform: 'tiktok', url, caption: '', images: [], links: [] };
  const data = scriptJson(html, '__UNIVERSAL_DATA_FOR_REHYDRATION__');
  let item: any = data?.__DEFAULT_SCOPE__?.['webapp.video-detail']?.itemInfo?.itemStruct;
  if (!item) { const sigi = scriptJson(html, 'SIGI_STATE'); const mod = sigi?.ItemModule; item = mod ? Object.values(mod)[0] : null; }
  if (item) {
    post.caption = String(item.desc ?? '');
    if (item.author) post.author = '@' + (item.author.uniqueId ?? item.author);
    const imgs: string[] = (item.imagePost?.images ?? []).map((i: any) => i?.imageURL?.urlList?.[0]).filter(Boolean);
    post.images.push(...imgs, item.video?.originCover, item.video?.cover, item.video?.dynamicCover);
  } else {
    post.caption = jsonString(html, 'desc') ?? meta(html, 'og:description') ?? '';
    const og = meta(html, 'og:image'); if (og) post.images.push(og);
  }
  post.images = [...new Set(post.images.filter((u): u is string => typeof u === 'string' && /^https:/.test(u)))];
  post.links = linksIn(post.caption);
  const at = toPostedAt(item?.createTime) ?? toPostedAt(/"createTime"\s*:\s*"?(\d{9,11})/.exec(html)?.[1]) ?? toPostedAt(meta(html, 'article:published_time'));
  if (at) post.postedAt = at;
  return post;
}

/** TikTok-oEmbed als Ergänzung (title = Beschreibung, thumbnail_url = Titelbild). */
export function mergeOembed(post: SocialPost, o: any): SocialPost {
  if (!o || typeof o !== 'object') return post;
  const title = typeof o.title === 'string' ? o.title : '';
  if (title.length > post.caption.length) post.caption = title;
  if (!post.author && typeof o.author_unique_id === 'string') post.author = '@' + o.author_unique_id;
  if (!post.author && typeof o.author_name === 'string') post.author = o.author_name;
  if (typeof o.thumbnail_url === 'string' && /^https:/.test(o.thumbnail_url) && !post.images.includes(o.thumbnail_url)) post.images.push(o.thumbnail_url);
  post.links = linksIn(post.caption);
  return post;
}

/** YouTube (auch Shorts): Titel und Beschreibung aus ytInitialPlayerResponse. */
export function parseYouTube(html: string, url: string): SocialPost {
  const id = youtubeId(url);
  const post: SocialPost = { platform: 'youtube', url, caption: '', images: [], links: [] };
  post.title = jsonString(html, 'title', Math.max(0, html.indexOf('"videoDetails"'))) ?? meta(html, 'og:title') ?? undefined;
  post.caption = jsonString(html, 'shortDescription') ?? meta(html, 'og:description') ?? '';
  const author = jsonString(html, 'author', Math.max(0, html.indexOf('"videoDetails"')));
  if (author) post.author = author;
  if (id) post.images.push(`https://i.ytimg.com/vi/${id}/maxresdefault.jpg`, `https://i.ytimg.com/vi/${id}/hqdefault.jpg`);
  post.links = linksIn(post.caption);
  const at = toPostedAt(jsonString(html, 'publishDate')) ?? toPostedAt(jsonString(html, 'uploadDate')) ?? toPostedAt(meta(html, 'datePublished')) ?? toPostedAt(meta(html, 'article:published_time'));
  if (at) post.postedAt = at;
  return post;
}

/** Pinterest: Quelle des Pins (meist die Rezeptseite), Beschreibung und Bild. */
export function parsePinterest(html: string, url: string): SocialPost {
  const post: SocialPost = { platform: 'pinterest', url, caption: meta(html, 'og:description') ?? meta(html, 'description') ?? '', images: [], links: [] };
  post.title = meta(html, 'og:title') ?? undefined;
  const og = meta(html, 'og:image'); if (og) post.images.push(og);
  const src = meta(html, 'og:see_also') ?? jsonString(html, 'link') ?? jsonString(html, 'tracked_link');
  const u = src && httpUrlOrNull(src);
  post.links = [...(u && !detectPlatform(u) ? [u] : []), ...linksIn(post.caption)];
  const at = toPostedAt(meta(html, 'article:published_time'));
  if (at) post.postedAt = at;
  return post;
}

/** Facebook, Threads, X und alles andere: og-Tags. */
export function parseGeneric(html: string, url: string, platform: Platform): SocialPost {
  const caption = meta(html, 'og:description') ?? meta(html, 'twitter:description') ?? meta(html, 'description') ?? '';
  const img = meta(html, 'og:image') ?? meta(html, 'twitter:image');
  // Facebook kürzt og:description ohne Anmeldung auf ca. 200 Zeichen und hängt "..." an.
  const truncated = platform === 'facebook' && /(?:\.{3}|…)\s*$/.test(caption) && caption.length < 400;
  const postedAt = toPostedAt(meta(html, 'article:published_time'));
  return { platform, url, caption, title: meta(html, 'og:title') ?? undefined, images: img ? [img] : [], links: linksIn(caption), ...(truncated ? { truncated } : {}), ...(postedAt ? { postedAt } : {}) };
}

export function parseSocialPage(platform: Platform, html: string, url: string): SocialPost {
  switch (platform) {
    case 'instagram': return parseInstagram(html, url);
    case 'tiktok': return parseTikTok(html, url);
    case 'youtube': return parseYouTube(html, url);
    case 'pinterest': return parsePinterest(html, url);
    default: return parseGeneric(html, url, platform);
  }
}

// ---------- Caption → Rezept ----------

const EMOJI = /[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\u{FE0F}\u{200D}\u{20E3}]/gu;
/** Emojis, die als Aufzählungszeichen dienen (am Zeilenanfang) */
const EMOJI_BULLET = /^(?:[\p{Extended_Pictographic}\u{FE0F}\u{200D}\u{20E3}\u{1F1E6}-\u{1F1FF}]|[0-9]\u{FE0F}?\u{20E3})+\s*/u;

/** Caption für den Textleser aufbereiten: Hashtag-Blöcke, Emoji-Aufzählungen, Werbefloskeln, Satzzeichen-Trenner. */
export function normalizeCaption(caption: string): string {
  let t = caption.replace(/\r\n?/g, '\n').replace(/ /g, ' ');
  // Inline-Aufzählungen wie „Zutaten: 200 g Mehl • 2 Eier • …“ auf Zeilen verteilen
  t = t.replace(/\s+[•·▪︎◾️➖]\s+/g, '\n- ');
  // Überschriften mitten in der Zeile („Bananenbrot 🍌 Ingredients: 3 bananas“) auf eigene Zeilen
  const lines = t.split('\n').map((l) => l.trim()).flatMap((l) => {
    const m = /^(.*?\S.*?)\s*\b(Zutaten|Ingredients|Zubereitung|Anleitung|Method|Instructions|Directions)\s*:\s*(.*)$/i.exec(l.replace(EMOJI, ' ').replace(/\s+/g, ' ').trim());
    return m && /[\p{L}\p{N}]/u.test(m[1]) ? [m[1], `${m[2]}:`, m[3]] : [l];
  });
  const out: string[] = [];
  for (let line of lines) {
    // reine Hashtag-, Mention- oder Trennzeilen weglassen
    if (/^([#@][\p{L}\p{N}_.]+\s*)+$/u.test(line)) continue;
    if (/^[\p{P}\p{S}\s]*$/u.test(line.replace(EMOJI, '')) && line) continue;
    if (/^(?:link in (?:der )?bio|rezept in (?:der )?bio|follow|folg(?:e|t) (?:mir|uns)|speicher(?:e|t)? (?:dir )?(?:das|dieses) rezept|save (?:this|for later)|teile? (?:es|das))/i.test(line.replace(EMOJI, '').trim())) continue;
    // Ziffern-Emojis (1️⃣) als Schrittnummer
    line = line.replace(/^([0-9])\u{FE0F}?\u{20E3}\s*/u, '$1. ');
    const bullet = EMOJI_BULLET.test(line);
    line = line.replace(EMOJI_BULLET, '');
    // Hashtags am Zeilenende entfernen, Hashtags im Satz zu Wörtern machen
    line = line.replace(/(\s+#[\p{L}\p{N}_]+)+\s*$/u, '').replace(/#([\p{L}][\p{L}\p{N}_]*)/gu, '$1');
    // Überschriften mit Emojis/Großbuchstaben: „🛒 ZUTATEN 🛒“ → „Zutaten“
    const bare = line.replace(EMOJI, '').replace(/[*_:]+/g, '').trim();
    if (/^(zutaten|ingredients?|zubereitung|anleitung|instructions?|directions?|method|steps|so geht'?s)$/i.test(bare)) { out.push(bare.charAt(0).toUpperCase() + bare.slice(1).toLowerCase() + ':'); continue; }
    if (!line) { out.push(''); continue; }
    if (/^(zutaten|ingredients?|zubereitung|anleitung|instructions?|directions?|method)\b/i.test(bare) && bare.length < 40) { out.push(bare); continue; }
    out.push(bullet && !/^\d+[.)]/.test(line) ? `- ${line}` : line);
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** Wie gut ist ein gelesenes Rezept? 0 = nichts, 1 = nur Zutaten oder nur Schritte, 2 = brauchbar, 3 = gut. */
export function recipeQuality(r: Pick<ImportedRecipe, 'ingredients' | 'steps'>): 0 | 1 | 2 | 3 {
  const ing = r.ingredients.filter((l) => !l.startsWith('#')).length;
  const st = r.steps.filter((l) => !l.startsWith('#')).length;
  if (ing >= 3 && st >= 2) return 3;
  if (ing >= 2 && st >= 1) return 2;
  if (ing >= 2 || st >= 2) return 1;
  return 0;
}

/** Erste sinnvolle Zeile der Caption als Titel (ohne Emojis am Rand, ohne „Rezept:“). */
export function titleFromCaption(caption: string, fallback = ''): string {
  for (const raw of caption.split('\n')) {
    const l = raw.replace(/#[\p{L}\p{N}_]+/gu, '').replace(/^[\p{Extended_Pictographic}\u{FE0F}\s]+/u, '').replace(/^(?:rezept|recipe)\s*[:–-]\s*/i, '').split(/\b(?:zutaten|ingredients)\s*:/i)[0].trim();
    const bare = l.replace(EMOJI, '').replace(/[*_]/g, '').trim();
    if (bare.length < 3 || /^(zutaten|ingredients?)\b/i.test(bare) || /^\d/.test(bare)) continue;
    // ganze Sätze kürzen: bis zum ersten Punkt/Ausrufezeichen
    return l.replace(/^[\p{Extended_Pictographic}\u{FE0F}\s]+/u, '').split(/(?<=[.!?])\s/)[0].replace(/[.!]+$/, '').slice(0, 120).trim();
  }
  return fallback;
}

/** Caption ohne KI in ein Rezept verwandeln. Originaltext und Quelle bleiben erhalten. */
export function recipeFromPost(post: SocialPost): ImportedRecipe {
  const text = normalizeCaption(post.caption);
  const r = text ? parseRecipeText(text) : emptyImport();
  const title = titleFromCaption(post.caption, post.title ?? '');
  if (title) r.title = title;
  if ((!r.title || r.title === 'Rezept') && post.title) r.title = post.title.slice(0, 120);
  finishSocial(r, post);
  return r;
}

/** Quelle, Autor, Bilder und Originaltext ergänzen (auch für KI-Ergebnisse). */
export function finishSocial(r: ImportedRecipe, post: SocialPost): ImportedRecipe {
  r.sourceUrl = post.url;
  r.sourceName = PLATFORM_NAMES[post.platform] + (post.author ? ` · ${post.author}` : '');
  if (post.author && !r.author) r.author = post.author;
  if (post.postedAt) r.postedAt = post.postedAt;
  if (!r.images.length) r.images = post.images.slice(0, 6);
  if (!r.imageUrl && r.images[0]) r.imageUrl = r.images[0];
  const original = post.caption.trim();
  if (original && !r.notes.includes(original.slice(0, 40))) {
    r.notes = [r.notes, `Originaltext (${PLATFORM_NAMES[post.platform]}${post.author ? `, ${post.author}` : ''}):\n${original.slice(0, 5000)}`].filter(Boolean).join('\n\n');
  }
  return r;
}
