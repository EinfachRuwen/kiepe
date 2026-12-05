/**
 * KI über Cloudflare Workers AI (optional, Binding „AI“): Rezepte aus Fotos und PDFs lesen, Nährwerte schätzen,
 * Rezepte übersetzen. Ohne Binding antworten die Endpunkte mit einem Hinweis statt eines Fehlers.
 * Kosten: Workers AI hat ein tägliches Freikontingent, darüber wird nach Verbrauch abgerechnet.
 */
import type { Env } from './env';
import { HttpError } from './util';
import { emptyImport, sanitizeRecipe, type ImportedRecipe, type Nutrition, type RecipeData } from '../shared/recipe/model';
import { parseRecipeText } from '../shared/recipe/textimport';
import { NEURONS_PER_IMAGE, textNeurons } from './aiusage';
import { recordError } from './errors';

/** Zählt den Verbrauch eines Vorgangs mit (Neurons), damit die Limits für KI-Bilder ihn kennen. */
export interface Meter { neurons: number; /** davon für Bilder */ imageNeurons?: number }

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

async function ask(env: Env, system: string, content: unknown, maxTokens = 2500, meter?: Meter): Promise<any> {
  const ai = need(env);
  let res: any;
  try {
    res = await ai.run(model(env), { messages: [{ role: 'system', content: system }, { role: 'user', content }], max_tokens: maxTokens, temperature: 0.1 });
  } catch (e) {
    await recordError(env, { kind: 'ai', code: 'text_failed', message: String((e as Error)?.message ?? e), path: 'ask' });
    throw e;
  }
  if (meter) {
    const parts = Array.isArray(content) ? content : [content];
    const chars = system.length + parts.reduce((n: number, p: any) => n + (typeof p === 'string' ? p.length : typeof p?.text === 'string' ? p.text.length : 0), 0);
    meter.neurons += textNeurons(res, chars, parts.filter((p: any) => p?.type === 'image_url').length);
  }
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
export async function scanRecipe(env: Env, input: { images?: string[]; text?: string; pdf?: Uint8Array }, meter?: Meter): Promise<ImportedRecipe> {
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
  const r = recipeFromAi(await ask(env, SCAN_PROMPT, content, 2500, meter));
  if (!r.ingredients.length && !r.steps.length) await recordError(env, { kind: 'ai', code: 'no_recipe', message: 'Auf Bild oder Text wurde kein Rezept erkannt', path: 'scan' });
  if (!r.ingredients.length && !r.steps.length) throw new HttpError(422, 'no_recipe', 'Darauf wurde kein Rezept erkannt. Ein schärferes Foto mit dem ganzen Rezept hilft.');
  return r;
}

export async function estimateNutrition(env: Env, r: Pick<RecipeData, 'title' | 'servings' | 'ingredients'>, meter?: Meter): Promise<Nutrition> {
  const j = await ask(env, 'Du schätzt Nährwerte aus Zutatenlisten mit Standardwerten (z. B. BLS/USDA). Antworte nur mit JSON: {"calories":"480 kcal","protein":"20 g","fat":"18 g","carbs":"55 g","sugar":"8 g","fiber":"6 g","salt":"1,5 g"} – Werte pro Portion, gerundet, deutsches Zahlenformat.',
    `Rezept: ${r.title}\nPortionen: ${r.servings ?? 1}\nZutaten:\n${r.ingredients.filter((l) => !l.startsWith('#')).join('\n')}`, 400, meter);
  const out: Nutrition = {};
  for (const k of ['calories', 'protein', 'fat', 'carbs', 'sugar', 'fiber', 'salt'] as const) if (j?.[k]) out[k] = String(j[k]).slice(0, 40);
  if (!out.calories) throw new HttpError(422, 'ai_failed', 'Die Schätzung hat nicht geklappt. Versuch es noch einmal.');
  return out;
}

export async function translateRecipe(env: Env, r: RecipeData, lang: string, meter?: Meter): Promise<ImportedRecipe> {
  const target = lang === 'en' ? 'Englisch' : 'Deutsch';
  const j = await ask(env, `Übersetze das Rezept ins ${target}. Mengen und Einheiten bleiben, Einheiten in der üblichen Abkürzung der Zielsprache (EL/TL bzw. tbsp/tsp). Antworte nur mit JSON in dieser Form: ${RECIPE_JSON}`,
    JSON.stringify({ title: r.title, description: r.description, servings: r.servings, yield: r.yieldText, prepMinutes: r.prepMin, cookMinutes: r.cookMin, ingredients: r.ingredients, steps: r.steps, notes: r.notes, tags: r.tags }), 3500, meter);
  const t = recipeFromAi(j);
  if (!t.ingredients.length) throw new HttpError(422, 'ai_failed', 'Die Übersetzung hat nicht geklappt.');
  return { ...t, sourceUrl: r.sourceUrl, sourceName: r.sourceName, nutrition: r.nutrition };
}

// ---------- Rezepte aus Social-Media-Beiträgen ----------
const SOCIAL_PROMPT = `Du machst aus Social-Media-Beiträgen (Instagram, TikTok, YouTube) ordentliche Rezepte. Antworte ausschließlich mit JSON in genau dieser Form: ${RECIPE_JSON}
Regeln: Sprache wie im Beitrag. Hashtags, Werbung, Aufrufe („Folge mir“, „Link in Bio“) und Emojis weglassen. Titel kurz und sachlich (ohne Emojis). Zutaten und Schritte nur ordnen, nie umschreiben: Wortlaut, Mengen, Einheiten und Reihenfolge aus dem Text unverändert übernehmen, nichts zusammenfassen, nichts weglassen, nichts ergänzen. Zutaten eine pro Eintrag (Menge zuerst, wenn der Text sie so hat), Zwischenüberschriften als "# Name". Schritte einer pro Eintrag, ohne Nummern. Steht keine Menge im Text (oder auf dem Bild als Texteinblendung), die Zutat ohne Menge aufführen. Fehlen Schritte im Text, die Liste der Schritte leer lassen. Nichts erfinden, was weder im Text noch auf dem Bild steht. Kein Rezept erkennbar: leere Listen.`;

export async function socialRecipeAi(env: Env, input: { caption: string; title?: string; author?: string; image?: string | null }, meter?: Meter): Promise<ImportedRecipe> {
  const text = `${input.title ? `Titel: ${input.title}\n` : ''}${input.author ? `Von: ${input.author}\n` : ''}Beitragstext:\n${input.caption.slice(0, 12_000) || '(kein Text, nur Bild)'}`;
  const content = input.image ? [{ type: 'text', text }, { type: 'image_url', image_url: { url: input.image } }] : text;
  return recipeFromAi(await ask(env, SOCIAL_PROMPT, content, 2500, meter));
}

const WEB_PROMPT = `Du liest den Text einer Webseite (Food-Blog, Rezeptseite, Magazin) und gibst das Rezept darauf zurück. Antworte ausschließlich mit JSON in genau dieser Form: ${RECIPE_JSON}
Regeln: Sprache wie auf der Seite. Navigation, Werbung, Einleitungsgeschichten, Kommentare, Bewertungen, Newsletter-Hinweise und Links zu anderen Rezepten weglassen. Titel kurz und sachlich. Zutaten und Schritte nur ordnen, nie umschreiben: Wortlaut, Mengen, Einheiten und Reihenfolge aus dem Text unverändert übernehmen, nichts zusammenfassen, nichts weglassen, nichts ergänzen. Zutaten eine pro Eintrag (Menge zuerst, wenn der Text sie so hat), Zwischenüberschriften als "# Name". Schritte einer pro Eintrag, ohne Nummern. Stehen mehrere Rezepte auf der Seite, nur das Hauptrezept. Nichts erfinden. Kein Rezept erkennbar: leere Listen.`;

/** Text einer Webseite ohne Rezeptdaten (kein schema.org) → Rezept. */
export async function webRecipeAi(env: Env, input: { text: string; title?: string }, meter?: Meter): Promise<ImportedRecipe> {
  const text = `${input.title ? `Seitentitel: ${input.title}\n` : ''}Seitentext:\n${input.text.slice(0, 14_000)}`;
  return recipeFromAi(await ask(env, WEB_PROMPT, text, 2500, meter));
}

// ---------- KI-Bilder (flux-1-schnell) ----------
export const IMAGE_MODEL = '@cf/black-forest-labs/flux-1-schnell';
export type ImageKind = 'icon' | 'recipe' | 'photo';

const STYLE: Record<ImageKind, (subject: string) => string> = {
  // im Kiepe-Icon-Look: weiche, glänzende Cartoon-Illustration, später im Browser freigestellt
  icon: (s) => `A single ${s}, centered, cute glossy soft 3D cartoon icon illustration, smooth gradients, gentle white highlight at the top left, warm friendly colors, isolated on a plain pure white background, no shadow, no text, no letters, no border, no frame, simple, high quality`,
  recipe: (s) => `Professional food photography of ${s}, freshly served and appetizing, natural soft daylight, 45 degree angle, shallow depth of field, styled on a ceramic plate on a rustic wooden table, no text, no people, no hands, high detail`,
  photo: (s) => `Realistic studio product photo of ${s}, centered, soft even studio lighting, subtle natural shadow, plain white background, sharp focus, no text, no packaging labels, high detail`,
};

/** Deutsche Beschreibung in eine knappe englische Bildbeschreibung übersetzen (Bildmodelle verstehen Englisch am besten). */
async function englishSubject(env: Env, kind: ImageKind, subject: string, details: string, meter: Meter): Promise<string> {
  const hint = kind === 'recipe' ? 'a dish: describe how the finished dish looks, mention 2 to 4 visible main ingredients' : 'a single object or food item: name it precisely, add color or typical form if helpful';
  try {
    const j = await ask(env, `You write short English subject descriptions for an image generator. The input is ${hint}. Answer only with JSON {"en":"..."} (at most 30 words, no style words, nothing unsafe).`,
      `${subject}${details ? `\n${details}` : ''}`.slice(0, 1200), 120, meter);
    const en = typeof j?.en === 'string' ? j.en.replace(/[\r\n"]+/g, ' ').trim().slice(0, 300) : '';
    if (en) return en;
  } catch { /* ohne Übersetzung weiter */ }
  return subject;
}

/** Erstellt ein Bild und gibt es als data:-URL (JPEG) zurück. Wirft verständliche Fehler. */
export async function generateImage(env: Env, input: { kind: ImageKind; subject: string; details?: string; seed?: number }, meter: Meter, debug = false): Promise<string> {
  const ai = need(env);
  const subject = input.subject.replace(/\s+/g, ' ').trim().slice(0, 200);
  if (!subject) throw new HttpError(400, 'empty', 'Beschreibung fehlt');
  const en = await englishSubject(env, input.kind, subject, (input.details ?? '').slice(0, 1000), meter);
  let res: any;
  try {
    res = await ai.run(IMAGE_MODEL, { prompt: STYLE[input.kind](en).slice(0, 2000), steps: 4, ...(input.seed !== undefined ? { seed: input.seed } : {}) });
  } catch (e) {
    const msg = String((e as Error)?.message ?? e);
    console.error('KI-Bild fehlgeschlagen:', msg);
    await recordError(env, { kind: 'ai', code: /3036|daily|allocation|quota|limit/i.test(msg) ? 'quota' : /nsfw|safety|flagged/i.test(msg) ? 'refused' : 'image_failed', message: msg, path: `image/${input.kind}` });
    const why = debug ? ` (Workers AI: ${msg.slice(0, 300)})` : '';
    if (/3036|daily|allocation|quota|limit/i.test(msg)) throw new HttpError(429, 'ai_quota', 'Das KI-Kontingent dieser Kiepe ist für heute aufgebraucht. Morgen geht es wieder.' + why);
    if (/nsfw|safety|flagged/i.test(msg)) throw new HttpError(422, 'ai_refused', 'Dazu erstellt die KI kein Bild. Versuch eine andere Beschreibung.');
    throw new HttpError(502, 'ai_failed', 'Das Bild konnte gerade nicht erstellt werden. Versuch es gleich noch einmal.' + why);
  }
  meter.neurons += NEURONS_PER_IMAGE;
  meter.imageNeurons = (meter.imageNeurons ?? 0) + NEURONS_PER_IMAGE;
  // je nach Laufzeit: { image: base64 }, rohe Bytes oder ein Stream
  let b64 = typeof res?.image === 'string' ? res.image.replace(/^data:[^,]*,/, '') : '';
  if (!b64 && res && typeof res === 'object') {
    let bytes: Uint8Array | null = null;
    if (res instanceof Uint8Array) bytes = res;
    else if (res instanceof ArrayBuffer) bytes = new Uint8Array(res);
    else if (typeof (res as ReadableStream).getReader === 'function') bytes = new Uint8Array(await new Response(res as ReadableStream).arrayBuffer());
    if (bytes?.length) { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); b64 = btoa(s); }
  }
  // JPEG (/9j/), PNG (iVBOR) oder WebP (UklGR)
  const mime = b64.startsWith('/9j/') ? 'image/jpeg' : b64.startsWith('iVBOR') ? 'image/png' : b64.startsWith('UklGR') ? 'image/webp' : null;
  if (!mime) {
    const shape = res === null || res === undefined ? String(res) : typeof res === 'object' ? `Felder: ${Object.keys(res).slice(0, 8).join(', ') || '(keine)'}` : typeof res;
    console.error('KI-Bild: unerwartete Antwort', shape);
    await recordError(env, { kind: 'ai', code: 'image_empty', message: `Unerwartete Antwort: ${shape}`, path: `image/${input.kind}` });
    throw new HttpError(502, 'ai_failed', 'Die KI hat kein Bild geliefert. Versuch es noch einmal.' + (debug ? ` (Antwort: ${shape})` : ''));
  }
  return `data:${mime};base64,${b64}`;
}

// ---------- Kassenbon lesen ----------
export interface ReceiptRead { store: string; date: string | null; totalCents: number | null; lines: Array<{ text: string; quantity: number | null; priceCents: number }> }

const RECEIPT_PROMPT = `Du liest Kassenbons. Antworte ausschließlich mit JSON in genau dieser Form: {"store":"Rewe","date":"2026-03-14","total":23.47,"items":[{"name":"H-MILCH 1,5%","quantity":1,"price":1.19}]}
Regeln: Jede gekaufte Position ein Eintrag, der Name genau wie auf dem Bon. quantity ist die Stückzahl (Gewichtsware: 1). price ist der Gesamtpreis der Zeile in Euro als Zahl mit Punkt. Pfand, Rabatte, Zwischensummen, Zahlungsarten, MwSt und Treuepunkte weglassen. date als JJJJ-MM-TT, total ist der Endbetrag. Nichts erfinden, Unlesbares weglassen, fehlende Werte leer oder null.`;

export async function receiptAi(env: Env, image: string, meter?: Meter): Promise<ReceiptRead> {
  if (!/^data:image\/(jpeg|png|webp);base64,/.test(image)) throw new HttpError(400, 'bad_image', 'Bitte ein Foto (JPEG, PNG oder WebP) senden.');
  const j = await ask(env, RECEIPT_PROMPT, [{ type: 'text', text: 'Lies den Kassenbon auf dem Bild.' }, { type: 'image_url', image_url: { url: image } }], 3000, meter);
  const cents = (v: unknown) => { const n = typeof v === 'number' ? v : parseFloat(String(v ?? '').replace(',', '.')); return Number.isFinite(n) ? Math.round(n * 100) : null; };
  const lines: ReceiptRead['lines'] = [];
  for (const it of Array.isArray(j?.items) ? j.items.slice(0, 120) : []) {
    const text = String(it?.name ?? '').replace(/\s+/g, ' ').trim().slice(0, 120);
    const priceCents = cents(it?.price);
    if (!text || priceCents === null || priceCents <= 0 || priceCents > 5_000_000) continue;
    const q = Number(it?.quantity);
    lines.push({ text, quantity: Number.isInteger(q) && q > 1 && q < 100 ? q : null, priceCents });
  }
  if (!lines.length) await recordError(env, { kind: 'ai', code: 'no_receipt', message: 'Auf dem Kassenbon wurden keine Positionen erkannt', path: 'receipt' });
  if (!lines.length) throw new HttpError(422, 'no_receipt', 'Auf dem Foto wurden keine Positionen erkannt. Ein schärferes Foto, auf dem der ganze Bon zu sehen ist, hilft.');
  const date = typeof j?.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(j.date) ? j.date : null;
  return { store: String(j?.store ?? '').trim().slice(0, 60), date, totalCents: cents(j?.total), lines };
}
