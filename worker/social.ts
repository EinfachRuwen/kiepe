/**
 * Rezept-Import von Social Media: Seite holen (mehrere Wege je Plattform), Caption lesen, Rezeptlink folgen,
 * ohne KI auswerten und nur bei schwachem Ergebnis Workers AI fragen. Webseiten gehen weiter über importRecipe.
 */
import type { Env } from './env';
import { HttpError } from './util';
import { assertPublicUrl, fetchImage, FETCH_HEADERS } from './net';
import { importRecipe, loadPage, recipeFromPage } from './recipes';
import { finishPage, pageText } from '../shared/recipe/html';
import { verifyAiRecipe } from '../shared/recipe/verify';
import { hasAI, socialRecipeAi, webRecipeAi, type Meter } from './ai';
import { aiBudgetLeft } from './aiusage';
import { PLATFORM_NAMES, detectPlatform, finishSocial, instagramShortcode, mergeOembed, parseSocialPage, recipeFromPost, recipeQuality, youtubeId, type Platform, type SocialPost } from '../shared/recipe/social';
import type { ImportedRecipe } from '../shared/recipe/model';

const HTML_ACCEPT = { ...FETCH_HEADERS, accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8' };

async function getText(url: string, headers: Record<string, string> = HTML_ACCEPT): Promise<{ text: string; url: string; status: number } | null> {
  try {
    const r = await fetch(url, { headers, redirect: 'follow' });
    return { text: (await r.text()).slice(0, 4_000_000), url: r.url || url, status: r.status };
  } catch { return null; }
}

/** Kurzlinks (vm.tiktok.com, pin.it, instagram.com/share/…) auf die eigentliche Adresse auflösen. */
async function resolveShort(url: string): Promise<string> {
  if (!/\/\/(vm|vt)\.tiktok\.com\/|\/\/pin\.it\/|instagram\.com\/share\/|\/\/fb\.watch\/|\/t\/[A-Za-z0-9]+$/.test(url)) return url;
  try {
    const r = await fetch(url, { headers: HTML_ACCEPT, redirect: 'manual' });
    const loc = r.headers.get('location');
    if (loc) return new URL(loc, url).toString();
    const r2 = await fetch(url, { headers: HTML_ACCEPT, redirect: 'follow' });
    return r2.url || url;
  } catch { return url; }
}

const FB_UA_MOBILE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
const FB_UA_BOT = 'Twitterbot/1.0';
const hasContent = (p: SocialPost) => p.caption.trim().length > 20 || p.links.length > 0;

/** Beitrag lesen. `html` kommt optional vom Gerät der Person (wenn die Plattform Rechenzentren aussperrt). */
export async function fetchPost(platform: Platform, url: string, html?: string): Promise<SocialPost> {
  if (html) return parseSocialPage(platform, html, url);
  let best: SocialPost | null = null;
  const take = (p: SocialPost) => {
    const prev = best as SocialPost | null;
    if (!prev || p.caption.length > prev.caption.length) best = { ...p, images: [...new Set([...(p.images ?? []), ...(prev?.images ?? [])])] };
    // das Datum behalten, auch wenn es von der Seite mit dem kürzeren Text kommt
    const at = (best as SocialPost).postedAt ?? p.postedAt ?? prev?.postedAt;
    if (at) (best as SocialPost).postedAt = at;
  };

  if (platform === 'instagram') {
    const code = instagramShortcode(url);
    // Instagram sperrt Rechenzentren bei den Seiten, die öffentliche Einbettungs-Schnittstelle (oEmbed) bleibt erreichbar:
    // Caption als title, Titelbild als thumbnail_url. Läuft parallel, die Seiten bleiben als Ergänzung (mehr Bilder).
    const oeP = getText(`https://www.instagram.com/api/v1/oembed/?url=${encodeURIComponent(url)}`, { ...FETCH_HEADERS, accept: 'application/json' });
    const tries = code ? [`https://www.instagram.com/p/${code}/embed/captioned/`, `https://www.instagram.com/reel/${code}/embed/captioned/`, url] : [url];
    for (const t of tries) {
      const page = await getText(t);
      if (page && page.status < 400) { take(parseSocialPage('instagram', page.text, url)); if (hasContent(best!)) break; }
    }
    let o: any = null; try { const oe = await oeP; o = oe && oe.status < 400 ? JSON.parse(oe.text) : null; } catch { /* kein JSON */ }
    best = mergeOembed(best ?? { platform, url, caption: '', images: [], links: [] }, o);
    if (best && best.author && !best.author.startsWith('@')) best.author = '@' + best.author;
  } else if (platform === 'tiktok') {
    const [page, oe] = await Promise.all([getText(url), getText(`https://www.tiktok.com/oembed?url=${encodeURIComponent(url)}`, { ...FETCH_HEADERS, accept: 'application/json' })]);
    if (page) take(parseSocialPage('tiktok', page.text, url));
    let o: any = null; try { o = oe ? JSON.parse(oe.text) : null; } catch { /* kein JSON */ }
    best = mergeOembed(best ?? { platform, url, caption: '', images: [], links: [] }, o);
  } else if (platform === 'youtube') {
    const id = youtubeId(url);
    // Einwilligungsseite in der EU überspringen
    const page = await getText(id ? `https://www.youtube.com/watch?v=${id}&hl=de` : url, { ...HTML_ACCEPT, cookie: 'CONSENT=YES+cb; SOCS=CAI' });
    if (page) take(parseSocialPage('youtube', page.text, url));
    // oEmbed als Zusatz: Titel, Kanal und ein sicher vorhandenes Titelbild, auch wenn die Seite leer oder gesperrt ist
    const oe = await getText(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(id ? `https://www.youtube.com/watch?v=${id}` : url)}`, { ...FETCH_HEADERS, accept: 'application/json' });
    try {
      const o = oe && oe.status < 400 ? JSON.parse(oe.text) : null;
      if (o) {
        best = best ?? { platform, url, caption: '', images: [], links: [] };
        if (!best.title && typeof o.title === 'string') best.title = o.title;
        if (!best.author && typeof o.author_name === 'string') best.author = o.author_name;
        if (typeof o.thumbnail_url === 'string' && /^https:/.test(o.thumbnail_url) && !best.images.includes(o.thumbnail_url)) best.images.push(o.thumbnail_url);
      }
    } catch { /* kein JSON */ }
    // maxresdefault gibt es nicht bei jedem Video: nur Bilder behalten, die antworten
    if (best) {
      const ok: string[] = [];
      for (const img of best.images.slice(0, 3)) { try { const r = await fetch(img, { method: 'HEAD', redirect: 'follow' }); if (r.ok) ok.push(img); } catch { /* weg */ } }
      best.images = ok;
    }
  } else if (platform === 'x') {
    const oe = await getText(`https://publish.twitter.com/oembed?omit_script=1&url=${encodeURIComponent(url)}`, { ...FETCH_HEADERS, accept: 'application/json' });
    try {
      const o = JSON.parse(oe?.text ?? '');
      const text = String(o.html ?? '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&mdash;.*$/s, '').trim();
      take({ platform, url, caption: text, author: o.author_name, images: [], links: [] });
    } catch { /* weiter mit der Seite */ }
    if (!best) { const page = await getText(url); if (page) take(parseSocialPage('x', page.text, url)); }
  } else if (platform === 'facebook') {
    // Mit normaler Browserkennung leitet Facebook auf die Login-Seite. Handy-Browser und Link-Vorschau-Bots bekommen die og-Tags.
    for (const ua of [FB_UA_MOBILE, FB_UA_BOT]) {
      const page = await getText(url, { ...HTML_ACCEPT, 'user-agent': ua });
      if (page && page.status < 400) { take(parseSocialPage('facebook', page.text, page.url)); if (hasContent(best!)) break; }
    }
  } else {
    const page = await getText(url);
    if (page) take(parseSocialPage(platform, page.text, page.url));
  }
  return best ?? { platform, url, caption: '', images: [], links: [] };
}

async function imageAsDataUrl(url: string): Promise<string | null> {
  try {
    const img = await fetchImage(url, 3_000_000);
    if (!/^image\/(jpeg|png|webp)$/.test(img.mime)) return null;
    let s = ''; for (let i = 0; i < img.bytes.length; i += 0x8000) s += String.fromCharCode(...img.bytes.subarray(i, i + 0x8000));
    return `data:${img.mime};base64,${btoa(s)}`;
  } catch { return null; }
}

export interface ImportOptions { html?: string; ai?: 'auto' | 'force' | 'off' }

/**
 * Beliebigen Link importieren: Social Media mit Caption-Auswertung, alles andere wie bisher.
 * `meter` sammelt den KI-Verbrauch (wird vom Aufrufer gebucht).
 */
export async function importAny(env: Env, url: string, meter: Meter, opt: ImportOptions = {}): Promise<ImportedRecipe> {
  assertPublicUrl(url);
  const resolved = await resolveShort(url);
  const platform = detectPlatform(resolved);
  if (!platform) return importWebsite(env, resolved, meter, opt);

  const post = await fetchPost(platform, resolved, opt.html);
  if (!post.caption.trim() && !post.links.length && !post.images.length) {
    throw new HttpError(422, 'social_blocked', `${platformName(platform)} hat den Beitrag nicht herausgegeben (privat, gelöscht oder gesperrt). Tipp: In der App „Teilen → Link kopieren“ nutzen oder die Beschreibung kopieren und „Aus Text“ wählen.`);
  }

  // 1. Rezeptlink in der Beschreibung (Blog, Pinterest-Quelle): die Webseite hat meist das vollständige Rezept.
  //    Steht schon ein vollständiges Rezept im Text, bleibt der Text maßgeblich. Link-Sammler, Shops und Plattformen sind keine Rezeptseiten.
  const captionQuality = recipeQuality(recipeFromPost(post));
  for (const link of captionQuality >= 3 ? [] : post.links.filter(isRecipeLinkCandidate).slice(0, 3)) {
    try {
      const web = await importRecipe(link);
      if (recipeQuality(web) >= 2) {
        if (!web.images.length) web.images = post.images.slice(0, 6);
        if (post.postedAt) web.postedAt = post.postedAt;
        web.notes = [web.notes, `Gefunden über ${platformName(platform)}${post.author ? ` (${post.author})` : ''}: ${post.url}`].filter(Boolean).join('\n\n');
        return web;
      }
    } catch { /* kein Rezept hinter dem Link */ }
  }

  // 2. Caption → Rezept mit Workers AI (der zuverlässigste Weg). Bei wenig Text liest die KI auch das Titelbild
  //    (Texteinblendungen). Der Leser ohne KI dient als Rückfall und als Vergleich.
  const local = recipeFromPost(post);
  if (post.truncated) local.warnings.push('social_truncated');
  const q = recipeQuality(local);
  if (opt.ai !== 'off' && hasAI(env) && (await aiBudgetLeft(env))) {
    const image = post.caption.length < 400 && post.images[0] ? await imageAsDataUrl(post.images[0]) : null;
    try {
      const ai = await socialRecipeAi(env, { caption: post.caption, title: post.title, author: post.author, image }, meter);
      // Prüfschritt: Die KI darf nur ordnen. Steht etwas nicht im Originaltext oder fehlt etwas, gilt das Ergebnis des Text-Lesers.
      const verdict = image ? { ok: true, problems: [] as string[] } : verifyAiRecipe(ai, `${post.title ?? ''}\n${post.caption}`, local);
      if (!verdict.ok) { console.warn('KI-Ergebnis verworfen:', verdict.problems.slice(0, 5).join(' | ')); local.warnings.push('ai_rejected'); }
      else if (recipeQuality(ai) >= q && recipeQuality(ai) > 0) { if (post.truncated) ai.warnings.push('social_truncated'); return finishSocial(ai, post); }
    } catch { /* KI-Fehler: Leser ohne KI */ }
  } else if (opt.ai !== 'off' && hasAI(env)) local.warnings.push('ai_budget');
  if (q === 0) local.warnings.push('no_recipe_in_caption');
  return local;
}

/**
 * Normale Webseite: schema.org/Microdata zuerst (genau und kostenlos). Hat die Seite keine Rezeptdaten, ordnet Workers AI
 * den Seitentext; ein Prüfschritt verwirft alles, was nicht wörtlich auf der Seite steht. Ohne KI bleibt der Text-Leser.
 */
async function importWebsite(env: Env, url: string, meter: Meter, opt: ImportOptions): Promise<ImportedRecipe> {
  const page = await loadPage(url, opt.html);
  let found: ReturnType<typeof recipeFromPage> | null = null;
  let failure: unknown = null;
  try { found = recipeFromPage(page, url); } catch (e) { failure = e; }
  const structured = found && found.via !== 'text' && recipeQuality(found.recipe) >= 2;
  const unreachable = failure instanceof HttpError && failure.code !== 'no_recipe';
  if (structured || unreachable || opt.ai === 'off' || !hasAI(env)) { if (found) return found.recipe; throw failure; }
  const text = pageText(page.html);
  if (text.length < 120) { if (found) return found.recipe; throw failure; }
  if (!(await aiBudgetLeft(env))) {
    if (found) { found.recipe.warnings.push('ai_budget'); return found.recipe; }
    throw failure;
  }
  try {
    const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(page.html)?.[1]?.trim();
    const ai = await webRecipeAi(env, { text, title }, meter);
    // Vergleich nur mit einem echten Leser-Ergebnis (ohne Rezept hätte der Leser bloß Seitenreste gefunden)
    const reader = found?.recipe ?? { ingredients: [], steps: [] };
    const verdict = verifyAiRecipe(ai, text, reader);
    if (!verdict.ok) console.warn('KI-Ergebnis (Webseite) verworfen:', verdict.problems.slice(0, 5).join(' | '));
    else if (recipeQuality(ai) >= 2 && recipeQuality(ai) >= recipeQuality(reader)) {
      const r = finishPage(ai, page.html, page.url, 'ai');
      r.sourceUrl = assertPublicUrl(url).toString();
      r.images = r.images.filter((x) => /^https?:/.test(x)).slice(0, 6);
      return r;
    }
  } catch { /* KI-Fehler: Ergebnis ohne KI */ }
  if (found) return found.recipe;
  throw failure;
}

/** Link-Sammler, Shops, Musik und Plattformen sind keine Rezeptseiten. */
const NOT_RECIPE_HOSTS = /(^|\.)(linktr\.ee|linktree\.com|beacons\.ai|bio\.link|lnk\.bio|taplink\.cc|campsite\.bio|solo\.to|carrd\.co|amazon\.[a-z.]+|amzn\.(to|eu)|a\.co|spotify\.com|apple\.com|patreon\.com|discord\.(gg|com)|t\.me|wa\.me|whatsapp\.com|paypal\.me|ko-fi\.com|buymeacoffee\.com|shopify\.com|etsy\.com|ebay\.[a-z.]+|bit\.ly|tinyurl\.com|ow\.ly|rb\.gy|linkedin\.com|twitch\.tv|snapchat\.com)$/i;
export function isRecipeLinkCandidate(link: string): boolean {
  try { const h = new URL(link).hostname; return !detectPlatform(link) && !NOT_RECIPE_HOSTS.test(h); } catch { return false; }
}

const platformName = (p: Platform) => PLATFORM_NAMES[p];
