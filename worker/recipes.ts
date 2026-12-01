import { HttpError } from './util';

export interface ImportedRecipe {
  title: string; servings: number; ingredients: string[]; instructions: string; imageUrl: string | null; sourceUrl: string; tags: string[];
}

function decodeEntities(s: string): string {
  return s
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(parseInt(n, 10)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)));
}
const clean = (s: unknown): string => decodeEntities(String(s ?? '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

function isRecipe(node: any): boolean {
  const t = node?.['@type'];
  return t === 'Recipe' || (Array.isArray(t) && t.includes('Recipe'));
}

function findRecipe(node: any): any {
  if (!node || typeof node !== 'object') return null;
  if (Array.isArray(node)) {
    for (const n of node) { const r = findRecipe(n); if (r) return r; }
    return null;
  }
  if (isRecipe(node)) return node;
  if (node['@graph']) return findRecipe(node['@graph']);
  for (const k of ['mainEntity', 'mainEntityOfPage', 'itemListElement']) if (node[k]) { const r = findRecipe(node[k]); if (r) return r; }
  return null;
}

function instructionsToText(ins: any): string {
  if (!ins) return '';
  if (typeof ins === 'string') return clean(ins);
  if (Array.isArray(ins)) return ins.map(instructionsToText).filter(Boolean).join('\n');
  if (ins['@type'] === 'HowToSection') return [clean(ins.name), instructionsToText(ins.itemListElement)].filter(Boolean).join('\n');
  return clean(ins.text ?? ins.name ?? '');
}

function parseYield(y: any): number {
  const s = Array.isArray(y) ? y.join(' ') : String(y ?? '');
  const m = /(\d+)/.exec(s);
  const n = m ? parseInt(m[1], 10) : 0;
  return n > 0 && n < 100 ? n : 4;
}

function imageOf(img: any): string | null {
  if (!img) return null;
  if (typeof img === 'string') return img;
  if (Array.isArray(img)) return imageOf(img[0]);
  return img.url ?? null;
}

/** Liest ein Rezept aus schema.org-JSON-LD einer Webseite. */
export function parseRecipeHtml(html: string, url: string): ImportedRecipe {
  const scripts = [...html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]);
  for (const raw of scripts) {
    let data: unknown;
    try { data = JSON.parse(raw.trim()); } catch {
      try { data = JSON.parse(raw.trim().replace(/[\u0000-\u001f]+/g, ' ')); } catch { continue; }
    }
    const r = findRecipe(data);
    if (!r) continue;
    const ingredients = (Array.isArray(r.recipeIngredient) ? r.recipeIngredient : Array.isArray(r.ingredients) ? r.ingredients : []).map(clean).filter(Boolean);
    const keywords = typeof r.keywords === 'string' ? r.keywords.split(',') : Array.isArray(r.keywords) ? r.keywords : [];
    return {
      title: clean(r.name) || 'Rezept',
      servings: parseYield(r.recipeYield),
      ingredients,
      instructions: instructionsToText(r.recipeInstructions),
      imageUrl: imageOf(r.image),
      sourceUrl: url,
      tags: keywords.map(clean).filter(Boolean).slice(0, 8),
    };
  }
  throw new HttpError(422, 'no_recipe', 'Auf dieser Seite wurde kein Rezept gefunden (schema.org/Recipe fehlt).');
}

export async function importRecipe(url: string): Promise<ImportedRecipe> {
  let u: URL;
  try { u = new URL(url); } catch { throw new HttpError(400, 'bad_url', 'Ungültige Adresse'); }
  if (!/^https?:$/.test(u.protocol)) throw new HttpError(400, 'bad_url', 'Nur http(s)-Adressen');
  const r = await fetch(u.toString(), {
    headers: { 'user-agent': 'Mozilla/5.0 (compatible; KiepeRecipeImport/1.0)', accept: 'text/html,application/xhtml+xml' },
    redirect: 'follow',
  });
  if (!r.ok) throw new HttpError(422, 'fetch_failed', `Die Seite antwortet mit ${r.status}`);
  const html = (await r.text()).slice(0, 3_000_000);
  return parseRecipeHtml(html, u.toString());
}
