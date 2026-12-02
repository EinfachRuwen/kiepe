/**
 * Webseiten-Import. Reihenfolge wie bei bewährten Rezept-Scrapern: schema.org als JSON-LD, dann Microdata,
 * dann Seitentext mit Überschriften-Heuristik. Titelbild aus den Daten, sonst og:image.
 */
import { decodeEntities, cleanText, hostName, httpUrlOrNull, type ImportedRecipe } from './model';
import { findRecipeNode, fromSchemaRecipe } from './formats';
import { parseRecipeText } from './textimport';

export type PageResult = { ok: true; recipe: ImportedRecipe; via: 'jsonld' | 'microdata' | 'text' } | { ok: false; reason: 'blocked' | 'no_recipe' };

function attr(tag: string, name: string): string | null {
  const m = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag);
  return m ? decodeEntities(m[1] ?? m[2] ?? m[3] ?? '') : null;
}

function meta(html: string, key: string): string | null {
  for (const m of html.matchAll(/<meta\b[^>]*>/gi)) {
    const tag = m[0];
    const k = attr(tag, 'property') ?? attr(tag, 'name') ?? attr(tag, 'itemprop');
    if (k && k.toLowerCase() === key) { const c = attr(tag, 'content'); if (c) return c.trim(); }
  }
  return null;
}

function lenientJson(raw: string): unknown {
  const s = raw.trim().replace(/^<!\[CDATA\[|\]\]>$/g, '').replace(/^\s*\/\/.*$/gm, '');
  try { return JSON.parse(s); } catch { /* weiter */ }
  try { return JSON.parse(s.replace(/[\u0000-\u001f]+/g, ' ')); } catch { /* weiter */ }
  try { return JSON.parse(s.replace(/[\u0000-\u001f]+/g, ' ').replace(/,\s*([}\]])/g, '$1')); } catch { return null; }
}

export function jsonLdBlocks(html: string): unknown[] {
  const out: unknown[] = [];
  for (const m of html.matchAll(/<script\b[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi)) {
    const d = lenientJson(m[1]);
    if (d) out.push(d);
  }
  return out;
}

/** Inhalt eines Elements ab Position `from` (nach dem öffnenden Tag) bis zum passenden schließenden Tag. */
function innerOf(html: string, from: number, tag: string): string {
  const re = new RegExp(`<(/?)${tag}\\b[^>]*>`, 'gi');
  re.lastIndex = from;
  let depth = 1;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    if (m[0].endsWith('/>')) continue;
    depth += m[1] ? -1 : 1;
    if (depth === 0) return html.slice(from, m.index);
    if (re.lastIndex - from > 200_000) break;
  }
  return html.slice(from, from + 2000);
}

const VOID = new Set(['img', 'meta', 'link', 'br', 'hr', 'input', 'source']);

/** schema.org-Microdata in ein JSON-LD-ähnliches Objekt übersetzen (genügt für fromSchemaRecipe). */
export function microdataRecipe(html: string): any {
  const start = /itemtype\s*=\s*["']https?:\/\/schema\.org\/Recipe["']/i.exec(html);
  if (!start) return null;
  const scope = html.slice(start.index, start.index + 600_000);
  const node: any = { '@type': 'Recipe', recipeIngredient: [], recipeInstructions: [] };
  for (const m of scope.matchAll(/<([a-z0-9]+)\b[^>]*\sitemprop\s*=\s*["']([^"']+)["'][^>]*>/gi)) {
    const tag = m[1].toLowerCase();
    const props = m[2].split(/\s+/);
    const el = m[0];
    let value = attr(el, 'content') ?? attr(el, 'datetime') ?? (tag === 'img' || tag === 'source' ? attr(el, 'src') ?? attr(el, 'data-src') : null) ?? (tag === 'a' || tag === 'link' ? attr(el, 'href') : null);
    if (value === null && !VOID.has(tag)) value = innerOf(scope, m.index! + m[0].length, tag);
    if (value === null) continue;
    for (const p of props) {
      if (p === 'recipeIngredient' || p === 'ingredients') node.recipeIngredient.push(cleanText(value, 300));
      else if (p === 'recipeInstructions') node.recipeInstructions.push(htmlToText(value));
      else if (p === 'image' && !node.image) node.image = value;
      else if (['name', 'description', 'recipeYield', 'prepTime', 'cookTime', 'totalTime', 'recipeCategory', 'recipeCuisine', 'keywords'].includes(p) && node[p] === undefined) node[p] = cleanText(value, 2000);
    }
  }
  if (!node.recipeIngredient.length && !node.recipeInstructions.length) return null;
  return node;
}

/** HTML → Text mit Zeilen, Listenpunkten und Markdown-Überschriften (für die Text-Heuristik). */
export function htmlToText(html: string): string {
  return decodeEntities(
    html
      .replace(/<(script|style|noscript|svg|template|iframe|form|button|select)\b[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<h([1-6])\b[^>]*>/gi, (_m, n) => `\n${'#'.repeat(Math.min(6, Math.max(2, Number(n))))} `)
      .replace(/<li\b[^>]*>/gi, '\n- ')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|li|h[1-6]|tr|ul|ol|section|article|header|footer|figure|table|dd|dt)>/gi, '\n')
      .replace(/<[^>]+>/g, ' '),
  )
    .split('\n')
    .map((l) => l.replace(/[\t  ]+/g, ' ').trim())
    .filter((l, i, a) => l || (a[i - 1] ?? '') !== '')
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Bot-Schutz- und Einwilligungsseiten erkennen (statt „kein Rezept gefunden“). */
export function isBlockedPage(html: string): boolean {
  const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? '';
  if (/just a moment|one moment, please|checking your browser|attention required|access denied|zugriff verweigert|bevor sie zur google|before you continue|are you a robot|captcha|security check|one more step/i.test(title)) return true;
  return /cf-chl-|challenge-platform|__cf_chl|px-captcha|_Incapsula_Resource|datadome/i.test(html) && html.length < 60_000;
}

/** Hauptinhalt: <article>, <main> oder ein Container mit „recipe“ im Klassennamen. */
function mainContent(html: string): string {
  const body = /<body\b[^>]*>([\s\S]*)<\/body>/i.exec(html)?.[1] ?? html;
  const cleaned = body.replace(/<(header|footer|nav|aside)\b[\s\S]*?<\/\1>/gi, ' ');
  const recipe = /<(div|section|article)\b[^>]*class\s*=\s*["'][^"']*\b(?:wprm-recipe-container|tasty-recipes|mv-create-card|recipe-card|recipe-content|recipe)\b[^"']*["'][^>]*>/i.exec(cleaned);
  if (recipe) return innerOf(cleaned, recipe.index + recipe[0].length, recipe[1]);
  const art = /<article\b[^>]*>/i.exec(cleaned);
  if (art) return innerOf(cleaned, art.index + art[0].length, 'article');
  const main = /<main\b[^>]*>/i.exec(cleaned);
  if (main) return innerOf(cleaned, main.index + main[0].length, 'main');
  return cleaned;
}

export function parseRecipePage(html: string, url: string): PageResult {
  const page = html.slice(0, 4_000_000);
  // Binärdaten (z. B. falsch dekodiert) gar nicht erst als Text lesen
  if ((page.slice(0, 20000).match(/\uFFFD/g) ?? []).length > 40) return { ok: false, reason: 'no_recipe' };
  let recipe: ImportedRecipe | null = null;
  let via: 'jsonld' | 'microdata' | 'text' = 'jsonld';
  for (const block of jsonLdBlocks(page)) {
    const node = findRecipeNode(block);
    if (node) { recipe = fromSchemaRecipe(node, url); break; }
  }
  if (!recipe || (!recipe.ingredients.length && !recipe.steps.length)) {
    const md = microdataRecipe(page);
    if (md) { recipe = fromSchemaRecipe(md, url); via = 'microdata'; }
  }
  if (!recipe || (!recipe.ingredients.length && !recipe.steps.length)) {
    if (isBlockedPage(page)) return { ok: false, reason: 'blocked' };
    const text = parseRecipeText(htmlToText(mainContent(page)));
    if (text.ingredients.length >= 2 && text.steps.length >= 1) {
      recipe = text;
      recipe.title = '';
      recipe.description = '';
      via = 'text';
    } else return { ok: false, reason: 'no_recipe' };
  }
  const r = recipe;
  const ogTitle = meta(page, 'og:title');
  const docTitle = cleanText(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(page)?.[1] ?? '', 200);
  if (!r.title || r.title === 'Rezept') r.title = cleanText(ogTitle ?? docTitle.split(/\s[|–—-]\s/)[0], 200) || 'Rezept';
  if (!r.description && via !== 'text') r.description = cleanText(meta(page, 'og:description') ?? meta(page, 'description') ?? '', 600);
  const canonical = /<link\b[^>]*rel\s*=\s*["']canonical["'][^>]*>/i.exec(page);
  const canonUrl = canonical ? httpUrlOrNull(attr(canonical[0], 'href') ?? '') : null;
  r.sourceUrl = httpUrlOrNull(url) ?? canonUrl;
  r.sourceName = cleanText(meta(page, 'og:site_name') ?? '', 120) || hostName(r.sourceUrl);
  const og = meta(page, 'og:image') ?? meta(page, 'og:image:url') ?? meta(page, 'twitter:image') ?? meta(page, 'twitter:image:src');
  if (og) { try { const abs = new URL(og, url).toString(); if (httpUrlOrNull(abs) && !r.images.includes(abs)) r.images.push(abs); } catch { /* egal */ } }
  r.imageUrl = r.images.find((x) => httpUrlOrNull(x)) ?? null;
  return { ok: true, recipe: r, via };
}
