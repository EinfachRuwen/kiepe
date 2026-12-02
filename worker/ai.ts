/**
 * KI über Cloudflare Workers AI (optional, Binding „AI“): Rezepte aus Fotos und PDFs lesen, Nährwerte schätzen,
 * Rezepte übersetzen. Ohne Binding antworten die Endpunkte mit einem Hinweis statt eines Fehlers.
 * Kosten: Workers AI hat ein tägliches Freikontingent, darüber wird nach Verbrauch abgerechnet.
 */
import type { Env } from './env';
import { HttpError } from './util';
import { emptyImport, sanitizeRecipe, type ImportedRecipe, type Nutrition, type RecipeData } from '../shared/recipe/model';
import { parseRecipeText } from '../shared/recipe/textimport';

const DEFAULT_MODEL = '@cf/meta/llama-4-scout-17b-16e-instruct';
export const hasAI = (env: Env) => !!env.AI;
const model = (env: Env) => env.AI_MODEL || DEFAULT_MODEL;

function need(env: Env) {
  if (!env.AI) throw new HttpError(501, 'ai_off', 'Für diese Funktion braucht Kiepe Workers AI. In wrangler.jsonc ist dafür der Block "ai" vorgesehen (siehe DEPLOY.md).');
  return env.AI as { run: (m: string, i: unknown) => Promise<any>; toMarkdown?: (f: unknown) => Promise<any> };
}

/** JSON aus einer Modellantwort holen (auch wenn drumherum Text oder ```json steht). */
export function extractJson(res: unknown): any {
  const r = (res as any)?.response ?? res;
  if (r && typeof r === 'object') return r;
  const s = String(r ?? '');
  const start = s.indexOf('{');
  const end = s.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try { return JSON.parse(s.slice(start, end + 1)); } catch { return null; }
}

async function ask(env: Env, system: string, content: unknown, maxTokens = 2500): Promise<any> {
  const ai = need(env);
  const res = await ai.run(model(env), { messages: [{ role: 'system', content: system }, { role: 'user', content }], max_tokens: maxTokens, temperature: 0.1 });
  return extractJson(res);
}

const RECIPE_JSON = '{"title":"","description":"","servings":4,"yield":"","prepMinutes":0,"cookMinutes":0,"ingredients":["200 g Mehl","# Für die Soße","1 Zwiebel"],"steps":["…"],"notes":"","tags":[]}';
const SCAN_PROMPT = `Du erfasst Rezepte aus Fotos, Scans und Texten. Antworte ausschließlich mit JSON in genau dieser Form: ${RECIPE_JSON}
Regeln: Sprache wie im Original. Zutaten genau übernehmen, Menge zuerst, eine pro Eintrag; Zwischenüberschriften als "# Name". Schritte ohne Nummern, einer pro Eintrag. Zeiten und Temperaturen ausschreiben. Nichts erfinden; Unlesbares weglassen. Fehlende Werte leer lassen oder 0.`;

export function recipeFromAi(j: any): ImportedRecipe {
  const r = emptyImport();
  if (!j || typeof j !== 'object') return r;
  const d = sanitizeRecipe({
    title: j.title, description: j.description, servings: Number(j.servings) || null, yieldText: j.yield ?? j.yieldText,
    prepMin: Number(j.prepMinutes ?? j.prepMin) || null, cookMin: Number(j.cookMinutes ?? j.cookMin) || null, totalMin: Number(j.totalMinutes) || null,
    ingredients: Array.isArray(j.ingredients) ? j.ingredients.map(String) : [], steps: Array.isArray(j.steps) ? j.steps.map(String) : [],
    notes: j.notes, tags: Array.isArray(j.tags) ? j.tags.map(String) : [],
  });
  return { ...r, ...d };
}

/** Bilder (data:-URLs, max. 4) und/oder Text (z. B. aus einem PDF) → Rezept. */
export async function scanRecipe(env: Env, input: { images?: string[]; text?: string; pdf?: Uint8Array }): Promise<ImportedRecipe> {
  let text = input.text ?? '';
  if (input.pdf) {
    const ai = need(env);
    if (!ai.toMarkdown) throw new HttpError(501, 'ai_off', 'PDF-Umwandlung ist in dieser Umgebung nicht verfügbar.');
    const out = await ai.toMarkdown([{ name: 'rezept.pdf', blob: new Blob([input.pdf as unknown as ArrayBuffer], { type: 'application/pdf' }) }]);
    text = (Array.isArray(out) ? out : [out]).map((o: any) => o?.data ?? '').join('\n').slice(0, 30_000);
    // gut gegliederte PDFs brauchen kein Sprachmodell
    const local = parseRecipeText(text);
    if (local.ingredients.length >= 2 && local.steps.length >= 1) return local;
  }
  const images = (input.images ?? []).filter((x) => /^data:image\/(jpeg|png|webp);base64,/.test(x)).slice(0, 4);
  if (!images.length && !text.trim()) throw new HttpError(400, 'empty', 'Kein Bild und kein Text');
  const content = [{ type: 'text', text: text ? `Rezepttext:\n${text}` : 'Lies das Rezept auf den Bildern.' }, ...images.map((url) => ({ type: 'image_url', image_url: { url } }))];
  const r = recipeFromAi(await ask(env, SCAN_PROMPT, content));
  if (!r.ingredients.length && !r.steps.length) throw new HttpError(422, 'no_recipe', 'Darauf wurde kein Rezept erkannt. Ein schärferes Foto mit dem ganzen Rezept hilft.');
  return r;
}

export async function estimateNutrition(env: Env, r: Pick<RecipeData, 'title' | 'servings' | 'ingredients'>): Promise<Nutrition> {
  const j = await ask(env, 'Du schätzt Nährwerte aus Zutatenlisten mit Standardwerten (z. B. BLS/USDA). Antworte nur mit JSON: {"calories":"480 kcal","protein":"20 g","fat":"18 g","carbs":"55 g","sugar":"8 g","fiber":"6 g","salt":"1,5 g"} – Werte pro Portion, gerundet, deutsches Zahlenformat.',
    `Rezept: ${r.title}\nPortionen: ${r.servings ?? 1}\nZutaten:\n${r.ingredients.filter((l) => !l.startsWith('#')).join('\n')}`, 400);
  const out: Nutrition = {};
  for (const k of ['calories', 'protein', 'fat', 'carbs', 'sugar', 'fiber', 'salt'] as const) if (j?.[k]) out[k] = String(j[k]).slice(0, 40);
  if (!out.calories) throw new HttpError(422, 'ai_failed', 'Die Schätzung hat nicht geklappt. Versuch es noch einmal.');
  return out;
}

export async function translateRecipe(env: Env, r: RecipeData, lang: string): Promise<ImportedRecipe> {
  const target = lang === 'en' ? 'Englisch' : 'Deutsch';
  const j = await ask(env, `Übersetze das Rezept ins ${target}. Mengen und Einheiten bleiben, Einheiten in der üblichen Abkürzung der Zielsprache (EL/TL bzw. tbsp/tsp). Antworte nur mit JSON in dieser Form: ${RECIPE_JSON}`,
    JSON.stringify({ title: r.title, description: r.description, servings: r.servings, yield: r.yieldText, prepMinutes: r.prepMin, cookMinutes: r.cookMin, ingredients: r.ingredients, steps: r.steps, notes: r.notes, tags: r.tags }), 3500);
  const t = recipeFromAi(j);
  if (!t.ingredients.length) throw new HttpError(422, 'ai_failed', 'Die Übersetzung hat nicht geklappt.');
  return { ...t, sourceUrl: r.sourceUrl, sourceName: r.sourceName, nutrition: r.nutrition };
}
