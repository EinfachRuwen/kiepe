import { HttpError } from './util';
import { parseRecipePage } from '../shared/recipe/html';
import type { ImportedRecipe } from '../shared/recipe/model';
import { assertPublicUrl, FETCH_HEADERS } from './net';

export type { ImportedRecipe };

export interface WebPage { html: string; url: string; status: number }

/** Lädt eine Webseite (oder nimmt den auf dem Gerät abgerufenen Inhalt). */
export async function loadPage(url: string, givenHtml?: string): Promise<WebPage> {
  const u = assertPublicUrl(url);
  if (givenHtml) return { html: givenHtml.slice(0, 4_000_000), url: u.toString(), status: 200 };
  let r: Response;
  try {
    r = await fetch(u.toString(), { headers: { ...FETCH_HEADERS, accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8' }, redirect: 'follow', signal: AbortSignal.timeout(15_000) });
  } catch {
    throw new HttpError(422, 'fetch_failed', 'Die Seite ist gerade nicht erreichbar.');
  }
  return { html: (await r.text()).slice(0, 4_000_000), url: r.url || u.toString(), status: r.status };
}

const isBlockStatus = (s: number) => s === 401 || s === 402 || s === 403 || s === 429 || s === 503;

/** Rezept aus einer geladenen Seite lesen (schema.org, Microdata, Seitentext). Wirft verständliche Fehler. */
export function recipeFromPage(page: WebPage, url: string): { recipe: ImportedRecipe; via: 'jsonld' | 'microdata' | 'text' } {
  const res = parseRecipePage(page.html, page.url);
  // Fehlerseiten (404, Bot-Schutz) nur annehmen, wenn sie echte Rezeptdaten haben; ihr Seitentext ist nie ein Rezept
  if (res.ok && (page.status < 400 || res.via !== 'text')) {
    res.recipe.sourceUrl = assertPublicUrl(url).toString();
    // Bilder ohne data:-URLs (die gibt es auf Webseiten nicht, aber sicher ist sicher)
    res.recipe.images = res.recipe.images.filter((x) => /^https?:/.test(x)).slice(0, 6);
    return { recipe: res.recipe, via: res.via };
  }
  if ((!res.ok && res.reason === 'blocked') || isBlockStatus(page.status)) {
    throw new HttpError(422, 'blocked', 'Die Seite lässt keine automatischen Abrufe zu. Öffne sie im Browser, kopiere den Rezepttext und nutze „Aus Text“.');
  }
  if (page.status === 404 || page.status === 410) throw new HttpError(422, 'fetch_failed', 'Diese Seite gibt es nicht (mehr). Stimmt der Link?');
  if (page.status >= 400) throw new HttpError(422, 'fetch_failed', `Die Seite antwortet mit ${page.status}.`);
  throw new HttpError(422, 'no_recipe', 'Auf dieser Seite wurde kein Rezept gefunden. Kopiere den Text und nutze „Aus Text“.');
}

/** Lädt eine Rezeptseite und liest das Rezept aus (schema.org, Microdata, Seitentext). Bilder bleiben Adressen. */
export async function importRecipe(url: string, givenHtml?: string): Promise<ImportedRecipe> {
  return recipeFromPage(await loadPage(url, givenHtml), url).recipe;
}

/** Älteres Format (eine Zeile pro Schritt in `instructions`), für bestehende Aufrufer. */
export function parseRecipeHtml(html: string, url: string) {
  const res = parseRecipePage(html, url);
  if (!res.ok) throw new HttpError(422, 'no_recipe', 'Auf dieser Seite wurde kein Rezept gefunden.');
  const r = res.recipe;
  return { title: r.title, servings: r.servings ?? 4, ingredients: r.ingredients, instructions: r.steps.filter((s) => !s.startsWith('# ')).join('\n'), imageUrl: r.imageUrl, sourceUrl: url, tags: r.tags };
}
