import { HttpError } from './util';
import { parseRecipePage } from '../shared/recipe/html';
import type { ImportedRecipe } from '../shared/recipe/model';
import { assertPublicUrl, FETCH_HEADERS } from './net';

export type { ImportedRecipe };

/** Lädt eine Rezeptseite und liest das Rezept aus (schema.org, Microdata, Seitentext). Bilder bleiben Adressen. */
export async function importRecipe(url: string, givenHtml?: string): Promise<ImportedRecipe> {
  const u = assertPublicUrl(url);
  let r: Response;
  if (givenHtml) r = new Response(givenHtml, { status: 200 });
  else {
    try {
      r = await fetch(u.toString(), { headers: { ...FETCH_HEADERS, accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8' }, redirect: 'follow' });
    } catch {
      throw new HttpError(422, 'fetch_failed', 'Die Seite ist gerade nicht erreichbar.');
    }
  }
  const html = (await r.text()).slice(0, 4_000_000);
  const res = parseRecipePage(html, r.url || u.toString());
  if (res.ok) {
    res.recipe.sourceUrl = u.toString();
    // Bilder ohne data:-URLs (die gibt es auf Webseiten nicht, aber sicher ist sicher)
    res.recipe.images = res.recipe.images.filter((x) => /^https?:/.test(x)).slice(0, 6);
    return res.recipe;
  }
  if (res.reason === 'blocked' || r.status === 403 || r.status === 429 || r.status === 503) {
    throw new HttpError(422, 'blocked', 'Die Seite lässt keine automatischen Abrufe zu. Öffne sie im Browser, kopiere den Rezepttext und nutze „Aus Text“.');
  }
  if (!r.ok) throw new HttpError(422, 'fetch_failed', `Die Seite antwortet mit ${r.status}.`);
  throw new HttpError(422, 'no_recipe', 'Auf dieser Seite wurde kein Rezept gefunden. Kopiere den Text und nutze „Aus Text“.');
}

/** Älteres Format (eine Zeile pro Schritt in `instructions`), für bestehende Aufrufer. */
export function parseRecipeHtml(html: string, url: string) {
  const res = parseRecipePage(html, url);
  if (!res.ok) throw new HttpError(422, 'no_recipe', 'Auf dieser Seite wurde kein Rezept gefunden.');
  const r = res.recipe;
  return { title: r.title, servings: r.servings ?? 4, ingredients: r.ingredients, instructions: r.steps.filter((s) => !s.startsWith('# ')).join('\n'), imageUrl: r.imageUrl, sourceUrl: url, tags: r.tags };
}
