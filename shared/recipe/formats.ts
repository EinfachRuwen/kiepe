/**
 * Import aus Dateiformaten anderer Rezept-Apps und aus schema.org-Daten.
 * Alles hier arbeitet auf bereits gelesenem JSON (die Datei-/ZIP-Behandlung macht zip.ts bzw. der Browser).
 */
import { cleanBlock, cleanText, emptyImport, httpUrlOrNull, hostName, toLines, type ImportedRecipe, type Nutrition } from './model';
import { parseDuration } from './steps';
import { parseNutritionText, parseRecipeText } from './textimport';
import { formatNumber } from './units';

// ---------- .crumb (JSON) ----------
const CRUMB_UNITS: Record<string, string> = {
  GRAMS: 'g', GRAM: 'g', KGS: 'kg', KILOGRAMS: 'kg', MILLIGRAMS: 'mg', MILLS: 'ml', MILLILITERS: 'ml', LITRES: 'l', LITERS: 'l', CENTILITER: 'cl', CENTILITERS: 'cl', DECILITER: 'dl', DECILITERS: 'dl',
  TABLESPOON: 'EL', TABLESPOONS: 'EL', TEASPOON: 'TL', TEASPOONS: 'TL', CUP: 'Cup', CUPS: 'Cup', CAN: 'Dose', CANS: 'Dose', PACKET: 'Pck.', PACKETS: 'Pck.', PACK: 'Pck.',
  BUNCH: 'Bund', PINCH: 'Prise', OUNCE: 'oz', OUNCES: 'oz', POUND: 'lb', POUNDS: 'lb', FLUID_OUNCE: 'fl oz', FLUIDOUNCE: 'fl oz', PINT: 'Pint', QUART: 'Quart', GALLON: 'Gallon',
  CLOVE: 'Zehe', CLOVES: 'Zehen', SLICE: 'Scheibe', SLICES: 'Scheiben', HANDFUL: 'Handvoll', SPRIG: 'Zweig', DASH: 'Spritzer', DROP: 'Tropfen', STICK: 'Stange', BOTTLE: 'Flasche', JAR: 'Glas', ITEM: '',
};

function fmtAmount(n: unknown): string {
  const v = typeof n === 'number' ? n : parseFloat(String(n));
  return isFinite(v) ? formatNumber(v, { fraction: v < 10 && !Number.isInteger(v) }) : '';
}

export function isCrumb(d: any): boolean {
  return d && typeof d === 'object' && typeof d.name === 'string' && Array.isArray(d.ingredients) && Array.isArray(d.steps) && ('uuid' in d || 'folderIDs' in d);
}

export function fromCrumb(d: any): ImportedRecipe {
  const r = emptyImport();
  r.title = cleanText(d.name, 200);
  r.sourceUid = typeof d.uuid === 'string' ? `crumb:${d.uuid}` : null;
  r.servings = typeof d.serves === 'number' && d.serves > 0 ? d.serves : null;
  r.prepMin = typeof d.duration === 'number' && d.duration > 0 ? Math.round(d.duration) : null;
  r.cookMin = typeof d.cookingDuration === 'number' && d.cookingDuration > 0 ? Math.round(d.cookingDuration) : null;
  r.sourceUrl = httpUrlOrNull(d.webLink);
  r.sourceName = cleanText(d.sourceName, 120) || hostName(r.sourceUrl);
  r.notes = cleanBlock(d.notes);
  if (typeof d.neutritionalInfo === 'string') r.nutrition = parseNutritionText(d.neutritionalInfo);
  else if (typeof d.nutritionalInfo === 'string') r.nutrition = parseNutritionText(d.nutritionalInfo);
  const ings = [...(d.ingredients as any[])].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  for (const i of ings) {
    const name = cleanText(i?.ingredient?.name ?? i?.name, 300);
    if (!name) continue;
    if (i.isSection) { r.ingredients.push(`# ${name}`); continue; }
    const q = i.quantity;
    let qty = '';
    if (q && (q.amount !== undefined || q.quantityType)) {
      const unit = CRUMB_UNITS[String(q.quantityType ?? '').toUpperCase()] ?? String(q.quantityType ?? '').toLowerCase();
      const a = q.amount !== undefined ? fmtAmount(q.amount) : '';
      const b = q.secondaryAmount !== undefined && q.secondaryAmount !== q.amount ? fmtAmount(q.secondaryAmount) : '';
      qty = [a && b ? `${a}–${b}` : a, unit].filter(Boolean).join(' ');
    }
    r.ingredients.push([qty, name].filter(Boolean).join(' '));
  }
  const steps = [...(d.steps as any[])].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  for (const s of steps) {
    const text = cleanText(s?.step, 4000);
    if (!text) continue;
    r.steps.push(s.isSection ? `# ${text}` : text);
  }
  for (const t of Array.isArray(d.tags) ? d.tags : []) {
    const name = cleanText(typeof t === 'string' ? t : t?.name, 40);
    if (!name) continue;
    r.tags.push(name);
    if (t?.color && /^#[0-9a-f]{6}$/i.test(t.color)) r.tagColors[name] = t.color;
  }
  for (const img of Array.isArray(d.images) ? d.images : []) {
    if (typeof img === 'string' && img.length > 100) r.images.push(img.startsWith('data:') ? img : `data:${sniffMime(img)};base64,${img}`);
    else if (typeof img === 'string') { const u = httpUrlOrNull(img); if (u) r.images.push(u); }
  }
  if (!r.ingredients.length && !r.steps.length) r.warnings.push(r.sourceUrl ? 'empty_web' : 'empty');
  if (/^(checking your browser|just a moment|bevor sie zur google|attention required|access denied)/i.test(r.title)) r.warnings.push('blocked_page');
  return r;
}

/** MIME-Typ an den ersten Base64-Zeichen erkennen */
export function sniffMime(b64: string): string {
  if (b64.startsWith('/9j/')) return 'image/jpeg';
  if (b64.startsWith('iVBOR')) return 'image/png';
  if (b64.startsWith('UklGR')) return 'image/webp';
  if (b64.startsWith('R0lGOD')) return 'image/gif';
  if (b64.startsWith('AAAA')) return 'image/heic';
  return 'image/jpeg';
}

// ---------- Paprika (.paprikarecipe: gzip-JSON) ----------
export function isPaprika(d: any): boolean {
  return d && typeof d === 'object' && typeof d.name === 'string' && ('directions' in d || 'photo_data' in d) && typeof d.ingredients === 'string';
}
export function fromPaprika(d: any): ImportedRecipe {
  const r = emptyImport();
  r.title = cleanText(d.name, 200);
  r.sourceUid = d.uid ? `paprika:${d.uid}` : null;
  r.description = cleanBlock(d.description, 2000);
  r.ingredients = toLines(d.ingredients).map(sectionize);
  r.steps = splitSteps(d.directions);
  r.notes = cleanBlock(d.notes);
  const s = /(\d+)/.exec(String(d.servings ?? ''));
  r.servings = s ? parseInt(s[1], 10) || null : null;
  if (!r.servings && d.servings) r.yieldText = cleanText(d.servings, 60);
  r.prepMin = parseDuration(d.prep_time);
  r.cookMin = parseDuration(d.cook_time);
  r.totalMin = parseDuration(d.total_time);
  r.sourceUrl = httpUrlOrNull(d.source_url);
  r.sourceName = cleanText(d.source, 120) || hostName(r.sourceUrl);
  r.rating = Math.max(0, Math.min(5, Number(d.rating) || 0));
  r.favorite = !!d.on_favorites;
  r.tags = (Array.isArray(d.categories) ? d.categories : []).map((c: unknown) => cleanText(c, 40)).filter(Boolean);
  if (typeof d.nutritional_info === 'string') r.nutrition = parseNutritionText(d.nutritional_info);
  if (typeof d.photo_data === 'string' && d.photo_data.length > 100) r.images.push(`data:${sniffMime(d.photo_data)};base64,${d.photo_data}`);
  else { const u = httpUrlOrNull(d.image_url); if (u) r.images.push(u); }
  return r;
}

// ---------- Mela (.melarecipe: JSON) ----------
export function isMela(d: any): boolean {
  return d && typeof d === 'object' && typeof d.title === 'string' && typeof d.instructions === 'string' && ('yield' in d || 'link' in d || 'wantToCook' in d || 'images' in d) && !('@type' in d);
}
export function fromMela(d: any): ImportedRecipe {
  const r = emptyImport();
  r.title = cleanText(d.title, 200);
  r.sourceUid = d.id ? `mela:${d.id}` : null;
  r.description = cleanBlock(d.text, 2000);
  r.ingredients = toLines(d.ingredients).map(sectionize);
  r.steps = splitSteps(d.instructions);
  r.notes = cleanBlock(d.notes);
  const s = /(\d+)/.exec(String(d.yield ?? ''));
  r.servings = s ? parseInt(s[1], 10) || null : null;
  if (d.yield && !/^\s*\d+\s*(portionen|personen|servings?|people)?\s*$/i.test(String(d.yield))) r.yieldText = cleanText(d.yield, 60);
  r.prepMin = parseDuration(d.prepTime);
  r.cookMin = parseDuration(d.cookTime);
  r.totalMin = parseDuration(d.totalTime);
  r.sourceUrl = httpUrlOrNull(d.link);
  r.sourceName = hostName(r.sourceUrl) || (r.sourceUrl ? '' : cleanText(d.link, 120));
  r.favorite = !!d.favorite;
  r.tags = (Array.isArray(d.categories) ? d.categories : []).map((c: unknown) => cleanText(c, 40)).filter(Boolean);
  if (typeof d.nutrition === 'string') r.nutrition = parseNutritionText(d.nutrition);
  for (const img of Array.isArray(d.images) ? d.images : []) if (typeof img === 'string' && img.length > 100) r.images.push(`data:${sniffMime(img)};base64,${img}`);
  return r;
}

/** „# Abschnitt“ bleibt, „Für den Teig:“ wird zu „# Für den Teig“ */
function sectionize(l: string): string {
  if (/^#/.test(l)) return `# ${l.replace(/^#+\s*/, '')}`;
  return /:$/.test(l) && l.length < 60 && !/\d/.test(l) ? `# ${l.slice(0, -1)}` : l;
}
function splitSteps(v: unknown): string[] {
  if (typeof v !== 'string') return toLines(v);
  const s = v.replace(/\r\n?/g, '\n');
  // Absätze sind Schritte; nummerierte Zeilen werden entnummeriert
  const parts = /\n\s*\n/.test(s) ? s.split(/\n\s*\n/) : s.split('\n');
  return parts.map((p) => cleanText(p.replace(/\n/g, ' '), 4000).replace(/^(?:schritt\s*|step\s*)?\d{1,2}\s*[.):]\s+/i, '')).filter(Boolean).map((p) => (/^#/.test(p) ? `# ${p.replace(/^#+\s*/, '')}` : p));
}

// ---------- schema.org/Recipe (JSON-LD, Microdata-Ersatzobjekt) ----------
function isRecipeNode(node: any): boolean {
  const t = node?.['@type'];
  return t === 'Recipe' || (Array.isArray(t) && t.includes('Recipe')) || t === 'schema:Recipe' || t === 'http://schema.org/Recipe';
}
export function findRecipeNode(node: any, depth = 0): any {
  if (!node || typeof node !== 'object' || depth > 8) return null;
  if (Array.isArray(node)) {
    for (const n of node) { const r = findRecipeNode(n, depth + 1); if (r) return r; }
    return null;
  }
  if (isRecipeNode(node)) return node;
  for (const k of ['@graph', 'mainEntity', 'mainEntityOfPage', 'itemListElement', 'item', 'about', 'hasPart']) {
    if (node[k]) { const r = findRecipeNode(node[k], depth + 1); if (r) return r; }
  }
  return null;
}

function stepsFromLd(ins: any, out: string[], depth = 0): void {
  if (!ins || depth > 6) return;
  if (typeof ins === 'string') {
    // Ein einzelner Textblock: an Zeilenumbrüchen bzw. nummerierten Sätzen trennen
    const block = cleanBlock(ins);
    const parts = block.includes('\n') ? block.split(/\n+/) : block.split(/(?<=[.!?])\s+(?=\d{1,2}[.)]\s)/);
    for (const p of parts) { const t = cleanText(p, 4000).replace(/^\d{1,2}[.)]\s+/, ''); if (t) out.push(t); }
    return;
  }
  if (Array.isArray(ins)) { for (const x of ins) stepsFromLd(x, out, depth + 1); return; }
  const type = ins['@type'];
  if (type === 'HowToSection' || (Array.isArray(type) && type.includes('HowToSection'))) {
    const name = cleanText(ins.name, 200);
    if (name) out.push(`# ${name}`);
    stepsFromLd(ins.itemListElement ?? ins.steps, out, depth + 1);
    return;
  }
  if (ins.itemListElement && !ins.text) { stepsFromLd(ins.itemListElement, out, depth + 1); return; }
  const text = cleanText(ins.text ?? ins.description ?? ins.name, 4000);
  if (text) out.push(text);
}

function imageFromLd(img: any, depth = 0): string[] {
  if (!img || depth > 4) return [];
  if (typeof img === 'string') return [img];
  if (Array.isArray(img)) return img.flatMap((x) => imageFromLd(x, depth + 1));
  return [img.url ?? img.contentUrl ?? img['@id']].filter((x) => typeof x === 'string');
}

function str(v: any): string {
  if (v === null || v === undefined) return '';
  if (Array.isArray(v)) return v.map(str).filter(Boolean).join(', ');
  if (typeof v === 'object') return str(v.name ?? v['@value'] ?? '');
  return String(v);
}

function yieldOf(y: any): { servings: number | null; text: string } {
  const parts: string[] = (Array.isArray(y) ? y : [y]).map((x) => cleanText(x, 60)).filter(Boolean);
  let servings: number | null = null;
  let text = '';
  for (const p of parts) {
    const m = /(\d+(?:[.,]\d+)?)/.exec(p);
    const n = m ? Math.round(parseFloat(m[1].replace(',', '.'))) : NaN;
    if (servings === null && n > 0 && n < 1000) servings = n;
    if (!/^\s*\d+\s*(portionen|personen|servings?|people|persons|portions?|serves)?\s*$/i.test(p) && !text) text = p;
  }
  return { servings, text: /\d/.test(text) && servings !== null && /portion|person|serving|people/i.test(text) ? '' : text };
}

const LD_NUTRI: Array<[string, keyof Nutrition]> = [['calories', 'calories'], ['proteinContent', 'protein'], ['fatContent', 'fat'], ['saturatedFatContent', 'saturatedFat'], ['carbohydrateContent', 'carbs'], ['sugarContent', 'sugar'], ['fiberContent', 'fiber'], ['sodiumContent', 'sodium'], ['servingSize', 'servingSize']];

export function fromSchemaRecipe(node: any, pageUrl?: string): ImportedRecipe {
  const r = emptyImport();
  r.title = cleanText(node.name ?? node.headline, 200);
  r.description = cleanBlock(node.description, 2000);
  const ingr = Array.isArray(node.recipeIngredient) ? node.recipeIngredient : Array.isArray(node.ingredients) ? node.ingredients : typeof node.recipeIngredient === 'string' ? node.recipeIngredient.split(/\n|,(?=\s*\d)/) : [];
  r.ingredients = ingr.map((x: unknown) => cleanText(str(x), 300).replace(/\(\(([^()]*)\)\)/g, '($1)').replace(/\(\s*\)/g, '').trim()).filter(Boolean).map(sectionize);
  stepsFromLd(node.recipeInstructions ?? node.instructions, r.steps);
  const y = yieldOf(node.recipeYield ?? node.yield);
  r.servings = y.servings;
  r.yieldText = y.text;
  r.prepMin = parseDuration(str(node.prepTime));
  r.cookMin = parseDuration(str(node.cookTime));
  r.totalMin = parseDuration(str(node.totalTime));
  if (r.totalMin && ((r.prepMin && r.cookMin && r.totalMin === r.prepMin + r.cookMin) || (!(r.prepMin && r.cookMin) && (r.totalMin === r.prepMin || r.totalMin === r.cookMin)))) r.totalMin = null;
  const abs = (u: string) => { try { return new URL(u, pageUrl).toString(); } catch { return u; } };
  r.images = imageFromLd(node.image ?? node.thumbnailUrl).map(abs).filter((u) => httpUrlOrNull(u));
  const kw = typeof node.keywords === 'string' ? node.keywords.split(',') : Array.isArray(node.keywords) ? node.keywords : [];
  const cats = [node.recipeCategory, node.recipeCuisine].flatMap((c) => (Array.isArray(c) ? c : typeof c === 'string' ? c.split(',') : []));
  const author = cleanText(str(node.author), 120).toLowerCase();
  const seen = new Set<string>(['rezept', 'rezepte', 'zutaten', 'anlässe', 'anlaesse', 'recipe', 'recipes', 'food', 'essen', 'kochen', 'backen', 'gerichte', 'cooking', author]);
  for (const t of [...cats, ...kw].map((x: unknown) => cleanText(str(x), 40)).filter(Boolean)) {
    const k = t.toLowerCase();
    if (seen.has(k) || k.length > 30 || k === r.title.toLowerCase()) continue;
    seen.add(k);
    r.tags.push(t);
  }
  r.tags = r.tags.slice(0, 6);
  const n = node.nutrition;
  if (n && typeof n === 'object') for (const [from, to] of LD_NUTRI) { const v = cleanText(str(n[from]), 40); if (v) r.nutrition[to] = v; }
  r.author = cleanText(str(node.author), 120);
  r.sourceUrl = httpUrlOrNull(pageUrl ?? node.url);
  r.sourceName = hostName(r.sourceUrl);
  if (node.publisher && !r.sourceName) r.sourceName = cleanText(str(node.publisher), 120);
  return r;
}

// ---------- Kiepe-Export ----------
export function isKiepeExport(d: any): boolean {
  return d && typeof d === 'object' && (d.format === 'kiepe-recipes' || d.format === 'kiepe-recipe') && (Array.isArray(d.recipes) || d.recipe);
}
export function fromKiepe(d: any): ImportedRecipe[] {
  const arr = Array.isArray(d.recipes) ? d.recipes : [d.recipe];
  return arr.filter((x: any) => x && typeof x === 'object').map((x: any) => {
    const r = emptyImport();
    Object.assign(r, {
      title: cleanText(x.title, 200), description: cleanBlock(x.description, 2000), servings: Number(x.servings) || null, yieldText: cleanText(x.yieldText, 60),
      prepMin: Number(x.prepMin) || null, cookMin: Number(x.cookMin) || null, totalMin: Number(x.totalMin) || null,
      ingredients: toLines(x.ingredients), steps: toLines(x.steps ?? x.instructions), notes: cleanBlock(x.notes),
      nutrition: typeof x.nutrition === 'object' && x.nutrition ? x.nutrition : {}, tags: Array.isArray(x.tags) ? x.tags.map((t: unknown) => cleanText(t, 40)).filter(Boolean) : [],
      sourceUrl: httpUrlOrNull(x.sourceUrl), sourceName: cleanText(x.sourceName, 120), author: cleanText(x.author, 120), rating: Number(x.rating) || 0, favorite: !!x.favorite,
      folders: Array.isArray(x.folders) ? x.folders.map((f: unknown) => cleanText(f, 60)).filter(Boolean) : [],
      sourceUid: x.uid ? `kiepe:${cleanText(x.uid, 80)}` : null,
    });
    if (typeof x.image === 'string' && (x.image.startsWith('data:image/') || httpUrlOrNull(x.image))) r.images.push(x.image);
    else if (httpUrlOrNull(x.imageUrl)) r.images.push(x.imageUrl);
    return r;
  });
}

/** Erkennt das Format eines JSON-Dokuments und liefert die enthaltenen Rezepte. */
export function recipesFromJson(d: any, name = ''): ImportedRecipe[] {
  if (isKiepeExport(d)) return fromKiepe(d);
  if (Array.isArray(d)) return d.flatMap((x) => recipesFromJson(x, name));
  if (isCrumb(d)) return [fromCrumb(d)];
  if (isPaprika(d)) return [fromPaprika(d)];
  if (isMela(d)) return [fromMela(d)];
  const node = findRecipeNode(d);
  if (node) return [fromSchemaRecipe(node)];
  return [];
}

/** Datei nach Endung/Inhalt einlesen (Text bereits dekodiert). ZIP/Gzip übernimmt der Aufrufer. */
export function recipesFromText(text: string, fileName = ''): ImportedRecipe[] {
  const t = text.trim();
  if (/^[[{]/.test(t)) {
    try { return recipesFromJson(JSON.parse(t), fileName); } catch { /* kein JSON: als Text lesen */ }
  }
  if (/^\s*<(!doctype|html|head|body|div)/i.test(t) || /\.html?$/i.test(fileName)) return [];
  const r = parseRecipeText(t);
  if (!r.ingredients.length && !r.steps.length) return [];
  if (r.title === 'Rezept' && fileName) r.title = fileName.replace(/\.[^.]+$/, '');
  return [r];
}
