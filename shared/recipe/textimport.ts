/**
 * Rezept aus freiem Text oder Markdown lesen (eingefügter Text, .txt/.md-Dateien, Text einer Webseite ohne strukturierte Daten).
 * Erkennt Überschriften wie „Zutaten“ / „Zubereitung“, nummerierte Schritte, Portionen, Zeiten und YAML-Kopfdaten.
 */
import { emptyImport, type ImportedRecipe, cleanText, httpUrlOrNull } from './model';
import { isSectionLine, parseIngredient } from './ingredient';
import { parseDuration } from './steps';

const H_INGR = /^(?:zutaten|zutatenliste|ingredients?|einkaufsliste|du brauchst|ihr braucht|man braucht|you(?:'ll)? need|what you need)\b/i;
const H_STEPS = /^(?:zubereitung|anleitung|so geht'?s|so wird'?s gemacht|schritte|arbeitsschritte|instructions?|directions?|method|preparation|steps|how to make)\b/i;
const H_NOTES = /^(?:tipps?|notizen|anmerkungen?|hinweise?|notes?|tips?|variationen|variante)\b/i;
const H_NUTRI = /^(?:nährwerte|naehrwerte|nutrition)\b/i;
const NUM_STEP = /^\s*(?:schritt\s*)?(?:step\s*)?\d{1,2}\s*[.):\-–]\s*/i;
const BULLET = /^\s*(?:[-*•·▢□☐◦‣]|\[\s?[xX ]?\s?\])\s+/;

function servingsFrom(s: string): number | null {
  const m = /(?:für|for|serves|ergibt|portionen|personen|servings|yield|menge)\s*:?\s*(\d{1,3})|(\d{1,3})\s*(?:portionen|personen|servings|people|persons|stück|stk)/i.exec(s);
  const n = m ? parseInt(m[1] ?? m[2], 10) : NaN;
  return n > 0 && n < 1000 ? n : null;
}

/** Zeile, die nur die Portionen nennt („4 Portionen“, „Für 2-3 Personen“): sieht sonst aus wie eine Zutat mit Menge. */
const ONLY_SERVINGS = /^(?:(?:für|for|serves|ergibt|reicht für)\s+)?(\d{1,3})(?:\s*[-–]\s*\d{1,3})?\s*(?:portion(?:en)?|person(?:en|s)?|servings?|people)\s*[.:]?$/i;

function metaLine(r: ImportedRecipe, line: string): boolean {
  const kv = /^\s*(zubereitungszeit|vorbereitungszeit|vorbereitung|arbeitszeit|prep(?:aration)?\s*time|prep|kochzeit|backzeit|garzeit|cook(?:ing)?\s*time|bake time|gesamtzeit|total\s*time|ruhezeit|portionen|personen|servings|serves|yield|quelle|source|url|tags?|kategorien?|categories)\s*:\s*(.+)$/i.exec(line);
  if (!kv) return false;
  const key = kv[1].toLowerCase();
  const val = kv[2].trim();
  if (/^(zubereitungszeit|vorbereitungszeit|vorbereitung|arbeitszeit|prep)/.test(key)) r.prepMin = parseDuration(val);
  else if (/^(kochzeit|backzeit|garzeit|cook|bake)/.test(key)) r.cookMin = parseDuration(val);
  else if (/^(gesamtzeit|total)/.test(key)) r.totalMin = parseDuration(val);
  else if (/^ruhezeit/.test(key)) r.totalMin = r.totalMin ?? null;
  else if (/^(portionen|personen|servings|serves|yield)/.test(key)) { r.servings = servingsFrom(`für ${val}`) ?? servingsFrom(val); if (!r.servings) r.yieldText = val.slice(0, 60); }
  else if (/^(quelle|source|url)/.test(key)) { const u = httpUrlOrNull(val); if (u) r.sourceUrl = u; else r.sourceName = val.slice(0, 120); }
  else if (/^(tags?|kategorien?|categories)/.test(key)) r.tags = val.split(/[,;]/).map((t) => t.trim().replace(/^#/, '')).filter(Boolean);
  return true;
}

/** Wirkt die Zeile wie eine Zutat (kurz, mit Menge am Anfang)? */
function looksLikeIngredient(line: string): boolean {
  if (line.length > 90) return false;
  const p = parseIngredient(line);
  if (p.amount !== undefined) return /^[\d½¼¾⅓⅔]|^(ein|eine|zwei|drei|vier|a|an|one|two)\b/i.test(line.trim()) && !/[.!?]$/.test(line.trim());
  return BULLET.test(line) && line.length < 60;
}

export function parseRecipeText(input: string): ImportedRecipe {
  const r = emptyImport();
  let text = input.replace(/\r\n?/g, '\n').replace(/ /g, ' ');
  // YAML-Kopf (unser Markdown-Export)
  const fm = /^---\n([\s\S]*?)\n---\n?/.exec(text);
  if (fm) {
    for (const l of fm[1].split('\n')) {
      const m = /^(\w+):\s*(.*)$/.exec(l);
      if (!m) continue;
      const v = m[2].replace(/^["']|["']$/g, '');
      if (m[1] === 'title') r.title = v;
      else if (m[1] === 'servings') r.servings = parseInt(v, 10) || null;
      else if (m[1] === 'source') r.sourceUrl = httpUrlOrNull(v);
      else if (m[1] === 'tags') r.tags = v.replace(/^\[|\]$/g, '').split(',').map((t) => t.trim().replace(/^["']|["']$/g, '')).filter(Boolean);
      else if (m[1] === 'prep') r.prepMin = parseDuration(v);
      else if (m[1] === 'cook') r.cookMin = parseDuration(v);
      else if (m[1] === 'total') r.totalMin = parseDuration(v);
      else if (m[1] === 'image') { const u = httpUrlOrNull(v); if (u) r.images.push(u); }
      else if (m[1] === 'rating') r.rating = parseInt(v, 10) || 0;
    }
    text = text.slice(fm[0].length);
  }
  const lines = text.split('\n').map((l) => l.replace(/\s+$/, ''));
  type Mode = 'head' | 'ingr' | 'steps' | 'notes' | 'nutri';
  let mode: Mode = 'head';
  const head: string[] = [];
  const ingr: string[] = [];
  const steps: string[] = [];
  const notes: string[] = [];
  let pendingStep = '';
  const flushStep = () => { if (pendingStep.trim()) steps.push(pendingStep.trim()); pendingStep = ''; };

  for (const raw of lines) {
    const line = raw.trim();
    // Markdown-Bild: ![](url)
    const img = /^!\[[^\]]*\]\((https?:[^)\s]+)\)/.exec(line);
    if (img) { r.images.push(img[1]); continue; }
    if (!line) { if (mode === 'steps') flushStep(); continue; }
    const heading = /^#{1,6}\s*(.+?)\s*#*$/.exec(line);
    const plain = (heading ? heading[1] : line).replace(/[*_]/g, '').replace(/:$/, '').trim();
    if (!r.title && heading && /^#\s/.test(line) && mode === 'head') { r.title = plain; continue; }
    if (plain.length < 40 && H_INGR.test(plain)) { flushStep(); mode = 'ingr'; const s = servingsFrom(plain); if (s) r.servings = s; continue; }
    if (plain.length < 40 && H_STEPS.test(plain)) { flushStep(); mode = 'steps'; continue; }
    if (plain.length < 40 && H_NOTES.test(plain)) { flushStep(); mode = 'notes'; continue; }
    if (plain.length < 40 && H_NUTRI.test(plain)) { flushStep(); mode = 'nutri'; continue; }
    if (metaLine(r, line.replace(/^[*_-]+\s*/, '').replace(/\*\*/g, ''))) continue;
    const only = mode === 'head' || mode === 'ingr' ? ONLY_SERVINGS.exec(plain.replace(BULLET, '')) : null;
    if (only && Number(only[1]) > 0) { r.servings ??= Number(only[1]); continue; }
    if (mode === 'head') {
      if (!r.title && !looksLikeIngredient(line)) { r.title = plain; continue; }
      if (looksLikeIngredient(line)) { mode = 'ingr'; ingr.push(line.replace(BULLET, '')); continue; }
      const s = servingsFrom(line);
      if (s && line.length < 50) { r.servings = s; continue; }
      head.push(line);
      continue;
    }
    if (mode === 'ingr') {
      // Zwischenüberschrift innerhalb der Zutaten („Für den Teig:“ oder „## Teig“)
      const sec = heading ? plain : isSectionLine(line);
      if (sec) { ingr.push(`# ${sec}`); continue; }
      // langer Satz ohne Menge nach den Zutaten: wahrscheinlich beginnt die Zubereitung ohne Überschrift
      if (!looksLikeIngredient(line) && (line.length > 90 || NUM_STEP.test(line)) && ingr.length > 1) { mode = 'steps'; }
      else { ingr.push(line.replace(BULLET, '')); continue; }
    }
    if (mode === 'steps') {
      if (heading) { flushStep(); steps.push(`# ${plain}`); continue; }
      const sec = isSectionLine(line);
      if (sec && line.length < 40) { flushStep(); steps.push(`# ${sec}`); continue; }
      if (NUM_STEP.test(line) || BULLET.test(line)) { flushStep(); pendingStep = line.replace(NUM_STEP, '').replace(BULLET, ''); continue; }
      pendingStep = pendingStep ? `${pendingStep} ${line}` : line;
      // ohne Nummerierung: jede Zeile, die mit Satzzeichen endet, ist ein Schritt
      if (/[.!?)]$/.test(line)) flushStep();
      continue;
    }
    if (mode === 'notes') { notes.push(line); continue; }
    if (mode === 'nutri') {
      const m = /^[-*•]?\s*([^:]+):\s*(.+)$/.exec(line);
      if (m) applyNutrition(r, m[1], m[2]);
      continue;
    }
  }
  flushStep();
  // Text ohne Überschriften: Kopfzeilen sind Beschreibung bzw. Schritte
  if (!steps.length && head.length && ingr.length) steps.push(...head.splice(0));
  if (!ingr.length && !steps.length && head.length) {
    for (const l of head.splice(0)) (looksLikeIngredient(l) ? ingr : steps).push(l);
  }
  r.description = head.join('\n').slice(0, 2000);
  r.ingredients = ingr.map((l) => l.replace(/^\s*[-*]\s+/, '').replace(/\*\*/g, '').trim()).filter(Boolean);
  r.steps = steps.map((s) => s.replace(/\*\*/g, '').trim()).filter(Boolean);
  r.notes = notes.join('\n');
  r.title = cleanText(r.title.replace(/[*_#]/g, ''), 200) || 'Rezept';
  return r;
}

const NUTRI_MAP: Array<[RegExp, keyof ImportedRecipe['nutrition']]> = [
  [/^(kalorien|brennwert|energie|kcal|calories|energy)/i, 'calories'],
  [/^(eiweiß|eiweiss|protein)/i, 'protein'],
  [/^(davon gesättigt|gesättigte|saturated)/i, 'saturatedFat'],
  [/^(fett|fat)/i, 'fat'],
  [/^(davon zucker|zucker|sugar)/i, 'sugar'],
  [/^(kohlenhydrate|kohlehydrate|carb)/i, 'carbs'],
  [/^(ballaststoffe|fiber|fibre)/i, 'fiber'],
  [/^(salz|salt)/i, 'salt'],
  [/^(natrium|sodium)/i, 'sodium'],
  [/^(portionsgröße|portionsgroesse|serviergröße|serving)/i, 'servingSize'],
];
export function applyNutrition(r: { nutrition: ImportedRecipe['nutrition'] }, key: string, value: string) {
  const k = key.trim();
  for (const [re, field] of NUTRI_MAP) {
    if (re.test(k)) { r.nutrition[field] = cleanText(value.replace(/,\s*$/, ''), 40); return; }
  }
}

/** „Kohlenhydrate: 93,39g,\nFett: 3,70g“ → Nährwerte */
export function parseNutritionText(s: string): ImportedRecipe['nutrition'] {
  const out: { nutrition: ImportedRecipe['nutrition'] } = { nutrition: {} };
  for (const part of s.split(/\n|;|,(?=\s*[A-Za-zÄÖÜäöü][^,:]*:)/)) {
    const m = /^\s*([^:]+):\s*(.+?)\s*,?\s*$/.exec(part);
    if (m) applyNutrition(out, m[1], m[2]);
  }
  return out.nutrition;
}
