/**
 * Zubereitungsschritte lesen: Zeiten (→ Timer), Temperaturen (→ °C/°F), Mengen (→ umrechnen) und erwähnte Zutaten
 * (→ Menge im Schritt anzeigen) werden im Text erkannt und als Abschnitte markiert.
 */
import { normalize, stemWord } from '../normalize';
import type { Ingredient } from './ingredient';
import { cToF, fToC, findUnit, parseAmount, unitById, UNIT_WORDS, VULGAR_CHARS, type Measure } from './units';

export type Segment =
  | { k: 'text'; text: string }
  | { k: 'timer'; text: string; seconds: number; secondsMax?: number }
  | { k: 'temp'; text: string; c: number; cMax?: number; f: number; fMax?: number; from: 'C' | 'F' }
  | { k: 'qty'; text: string; measure: Measure }
  | { k: 'ing'; text: string; index: number };

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const NUMW = `(?:\\d+(?:[.,]\\d+)?\\s*[${VULGAR_CHARS}]?|[${VULGAR_CHARS}]|ein(?:e|er|en)?|zwei|drei|vier|fünf|sechs|sieben|acht|zehn|zwölf|fünfzehn|zwanzig|dreißig|vierzig|sechzig|one|two|three|four|five|six|ten|fifteen|twenty|thirty|forty|sixty|an?)`;
const SEC = 'sekunden|sekunde|sek\\.?|seconds?|secs?\\.?|s(?![a-zäöüß])';
const MIN = 'minuten|minute|min\\.?|mins?\\.?|minutes?';
const HRS = 'stunden|stunde|std\\.?|hours?|hrs?\\.?|h(?![a-zäöüß])';
const DUR_RE = new RegExp(`(?<![\\p{L}\\d])(?:(?:ca\\.?|etwa|about|ungefähr)\\s*)?(?:(einer?\\s+halben?|eine?\\s+halbe|half\\s+an?|anderthalb|eineinhalb)\\s+(stunden?|hour)|(${NUMW})(?:\\s*(?:-|–|—|bis|to|oder|or)\\s*(${NUMW}))?\\s*(${SEC}|${MIN}|${HRS}))(?![\\p{L}])`, 'giu');
const TEMP_RE = /(?<![\d.,])(\d{2,3})(?:\s*(?:-|–|bis|to)\s*(\d{2,3}))?\s*(?:°\s*([CF])?|℃|℉|grad(?:\s+(celsius|fahrenheit))?|degrees?(?:\s+(celsius|fahrenheit|[CF]))?)(?![\p{L}])/giu;

const WORD_NUM: Record<string, number> = { zehn: 10, zwölf: 12, fünfzehn: 15, zwanzig: 20, dreißig: 30, vierzig: 40, sechzig: 60, fifteen: 15, twenty: 20, thirty: 30, forty: 40, sixty: 60 };
function num(s: string | undefined): number | undefined {
  if (!s) return undefined;
  const t = s.trim().toLowerCase();
  return WORD_NUM[t] ?? parseAmount(t.replace(/\s+/g, '')) ?? parseAmount(t);
}
function unitSeconds(u: string): number {
  const x = u.toLowerCase();
  if (/^(st|h)/.test(x)) return 3600;
  if (/^m/.test(x)) return 60;
  return 1;
}

interface Hit { start: number; end: number; seg: Segment }

export function findTimers(text: string): Hit[] {
  const hits: Hit[] = [];
  for (const m of text.matchAll(DUR_RE)) {
    let seconds: number | undefined;
    let secondsMax: number | undefined;
    if (m[1]) {
      seconds = /anderthalb|eineinhalb/i.test(m[1]) ? 5400 : 1800;
    } else {
      const a = num(m[3]);
      const b = num(m[4]);
      const mult = unitSeconds(m[5]);
      if (a === undefined) continue;
      seconds = Math.round(a * mult);
      if (b !== undefined && b > a) secondsMax = Math.round(b * mult);
    }
    if (!seconds || seconds > 72 * 3600) continue;
    hits.push({ start: m.index!, end: m.index! + m[0].length, seg: { k: 'timer', text: m[0], seconds, secondsMax } });
  }
  // „1 Std. 20 Min.“ / „1 Stunde und 15 Minuten“ zu einem Timer zusammenfassen
  const merged: Hit[] = [];
  for (const h of hits) {
    const prev = merged[merged.length - 1];
    const gap = prev ? text.slice(prev.end, h.start) : '';
    if (prev && /^\s*(?:,|und|and)?\s*$/i.test(gap) && prev.seg.k === 'timer' && h.seg.k === 'timer' && prev.seg.seconds > h.seg.seconds && !prev.seg.secondsMax) {
      prev.seg = { k: 'timer', text: text.slice(prev.start, h.end), seconds: prev.seg.seconds + h.seg.seconds, secondsMax: h.seg.secondsMax ? prev.seg.seconds + h.seg.secondsMax : undefined };
      prev.end = h.end;
    } else merged.push(h);
  }
  return merged;
}

export function findTemps(text: string): Hit[] {
  const hits: Hit[] = [];
  for (const m of text.matchAll(TEMP_RE)) {
    const a = parseInt(m[1], 10);
    const b = m[2] ? parseInt(m[2], 10) : undefined;
    const marker = (m[3] || m[4] || m[5] || '').toLowerCase();
    const fahrenheit = marker.startsWith('f') || /℉/.test(m[0]) || (!marker && a >= 250 && !/grad/i.test(m[0]));
    if (a < 30 || a > 600) continue;
    const seg: Segment = fahrenheit
      ? { k: 'temp', text: m[0], f: a, fMax: b, c: fToC(a), cMax: b ? fToC(b) : undefined, from: 'F' }
      : { k: 'temp', text: m[0], c: a, cMax: b, f: cToF(a), fMax: b ? cToF(b) : undefined, from: 'C' };
    hits.push({ start: m.index!, end: m.index! + m[0].length, seg });
  }
  return hits;
}

const QTY_UNITS = UNIT_WORDS.filter((w) => { const u = findUnit(w); return u && u.dim !== 'count' && !['t', 'c', 'h'].includes(w); });
const QTY_RE = new RegExp(`(?<![\\p{L}\\d])(\\d+(?:[.,]\\d+)?|\\d*\\s*[${VULGAR_CHARS}]|\\d+/\\d+)(?:\\s*(?:-|–|bis)\\s*(\\d+(?:[.,]\\d+)?))?\\s*(${QTY_UNITS.map(esc).join('|')})(?![\\p{L}])`, 'giu');

export function findQuantities(text: string): Hit[] {
  const hits: Hit[] = [];
  for (const m of text.matchAll(QTY_RE)) {
    const amount = parseAmount(m[1].replace(/\s+/g, ''));
    const unit = findUnit(m[3]);
    if (amount === undefined || !unit) continue;
    const amountMax = m[2] ? parseAmount(m[2]) : undefined;
    hits.push({ start: m.index!, end: m.index! + m[0].length, seg: { k: 'qty', text: m[0], measure: { amount, amountMax, unit: unit.id } } });
  }
  return hits;
}

const STOP = new Set(('frisch frische frischer frisches gehackt gehackte getrocknet getrocknete gemahlen gemahlener gross grosse grosser kleine klein klein rot rote roter gruen gruene gelb gelbe weiss weisse schwarz schwarzer fein feine grob grobe tk tiefgekuehlt tiefgekuehlte bio '
  + 'passiert passierte fluessig fluessige kalt kalte kaltes warm warme weich weiche zimmerwarm zimmerwarme geschaelt geschaelte gewuerfelt extra nativ natives und oder mit von zum zur fuer ohne gerieben geriebener geriebene '
  + 'glatte glatt halbe halber ganze ganz reif reife mehlig festkochend festkochende kochend heiss heisses evtl etwas nach belieben stueck stk prise pck packung dose dosen '
  + 'of and the fresh chopped dried ground large small medium red green white black fine finely to taste for some cup cups').split(' '));

/** Wort-Schlüssel einer Zutat für den Abgleich mit Schritt-Text. */
function keysOf(name: string): string[] {
  return normalize(name).split(' ').filter((w) => w.length >= 3 && !STOP.has(w) && !/^\d/.test(w)).map(stemWord).filter((w) => w.length >= 3);
}

export function findIngredients(text: string, ingredients: Ingredient[]): Hit[] {
  const keyed = ingredients.map((ing, index) => ({ index, keys: ing.section ? [] : keysOf(ing.name) }));
  const hits: Hit[] = [];
  for (const m of text.matchAll(/[\p{L}][\p{L}\-]*/gu)) {
    const n = normalize(m[0]).replace(/ /g, '');
    if (n.length < 3 || STOP.has(n)) continue;
    const st = stemWord(n);
    let best: { index: number; score: number } | undefined;
    for (const k of keyed) {
      for (const key of k.keys) {
        let score = 0;
        if (key === st) score = 3;
        else if (key.length >= 4 && st.length >= 3 && key.endsWith(st)) score = 2; // „Brühe“ im Schritt, „Gemüsebrühe“ als Zutat
        else if (key.length >= 4 && st.endsWith(key)) score = 1.5; // „Zitronensaft“ im Schritt, „Saft“ als Zutat
        if (score && (!best || score > best.score)) best = { index: k.index, score };
      }
    }
    if (best) hits.push({ start: m.index!, end: m.index! + m[0].length, seg: { k: 'ing', text: m[0], index: best.index } });
  }
  return hits;
}

/** Zerlegt einen Schritt in Abschnitte. Zeiten und Temperaturen haben Vorrang vor Mengen, Mengen vor Zutaten. */
export function annotateStep(text: string, ingredients: Ingredient[] = []): Segment[] {
  const taken: Hit[] = [];
  const free = (h: Hit) => !taken.some((t) => h.start < t.end && t.start < h.end);
  for (const h of [...findTimers(text), ...findTemps(text)]) if (free(h)) taken.push(h);
  for (const h of findQuantities(text)) if (free(h)) taken.push(h);
  for (const h of findIngredients(text, ingredients)) if (free(h)) taken.push(h);
  taken.sort((a, b) => a.start - b.start);
  const out: Segment[] = [];
  let pos = 0;
  for (const h of taken) {
    if (h.start > pos) out.push({ k: 'text', text: text.slice(pos, h.start) });
    out.push(h.seg);
    pos = h.end;
  }
  if (pos < text.length) out.push({ k: 'text', text: text.slice(pos) });
  return out;
}

/** Indizes der Zutaten, die in einem Schritt vorkommen (in Rezeptreihenfolge). */
export function stepIngredientIndexes(text: string, ingredients: Ingredient[]): number[] {
  return [...new Set(findIngredients(text, ingredients).map((h) => (h.seg as { index: number }).index))].sort((a, b) => a - b);
}

/** Abschnitte und Schritte aus gespeicherten Zeilen („# Abschnitt“ = Überschrift). */
export interface StepItem { text: string; section?: string; number: number }
export function structureSteps(lines: string[]): StepItem[] {
  const out: StepItem[] = [];
  let section: string | undefined;
  let n = 0;
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    const h = /^#{1,6}\s*(.+?)\s*#*$/.exec(line);
    if (h) { section = h[1].replace(/:$/, ''); continue; }
    out.push({ text: line, section, number: ++n });
  }
  return out;
}

// ---------- Dauer ----------
/** Minuten aus „PT1H30M“, „P0DT0H20M“, „90“, „1 Std. 20 Min.“, „1:30“. */
export function parseDuration(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return isFinite(v) && v > 0 ? Math.round(v) : null;
  const s = String(v).trim();
  const iso = /^P(?:(\d+(?:\.\d+)?)D)?(?:T(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?)?$/i.exec(s);
  if (iso && s.length > 1) {
    const mins = (parseFloat(iso[1] ?? '0') * 1440) + (parseFloat(iso[2] ?? '0') * 60) + parseFloat(iso[3] ?? '0') + parseFloat(iso[4] ?? '0') / 60;
    return mins > 0 ? Math.round(mins) : null;
  }
  if (/^\d+$/.test(s)) return parseInt(s, 10) || null;
  const hm = /^(\d+):(\d{2})$/.exec(s);
  if (hm) return parseInt(hm[1], 10) * 60 + parseInt(hm[2], 10) || null;
  const t = findTimers(s);
  if (t.length) return Math.round(t.reduce((a, h) => a + (h.seg as { seconds: number }).seconds, 0) / 60) || null;
  const d = /(\d+)\s*(?:tage?|days?|d\b)/i.exec(s);
  if (d) return parseInt(d[1], 10) * 1440;
  return null;
}

export function formatMinutes(min: number | null | undefined, lang: 'de' | 'en' = 'de'): string {
  if (!min || min <= 0) return '';
  const d = Math.floor(min / 1440);
  const h = Math.floor((min % 1440) / 60);
  const m = Math.round(min % 60);
  const parts: string[] = [];
  if (d) parts.push(lang === 'de' ? `${d} ${d === 1 ? 'Tag' : 'Tage'}` : `${d} d`);
  if (h) parts.push(lang === 'de' ? `${h} Std.` : `${h} h`);
  if (m) parts.push(`${m} Min.`.replace('Min.', lang === 'de' ? 'Min.' : 'min'));
  return parts.join(' ');
}

/** Timer-Anzeige „1:05:09“ bzw. „4:07“ */
export function formatClock(sec: number): string {
  const s = Math.max(0, Math.ceil(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}` : `${m}:${String(r).padStart(2, '0')}`;
}

/** Name für einen Timer aus dem Text nach der Zeitangabe („10 Minuten bei geringer Hitze kochen“ → „Bei geringer Hitze kochen“). */
export function timerLabel(text: string, end: number, fallback: string): string {
  const rest = text.slice(end).split(/[.;!?]|,\s(?:dann|danach|anschließend|und dann)\b/)[0].replace(/^[\s,]+|[\s,]+$/g, '');
  const words = rest.split(/\s+/).filter(Boolean);
  if (words.length < 1 || rest.length > 48) return fallback;
  const label = rest.charAt(0).toUpperCase() + rest.slice(1);
  return words.length === 1 ? `${fallback}: ${label}` : label;
}

export const isMetricUnit = (id: string | undefined) => !!unitById(id)?.metric;

/** Braucht das Rezept Vorlauf (über Nacht, auftauen, einweichen, marinieren, viele Stunden Ruhe)? Liefert den Schritt. */
export function makeAheadStep(steps: string[]): string | null {
  for (const s of steps) {
    if (/^#/.test(s)) continue;
    if (/über nacht|overnight|am vortag|vorabend|auftauen|thaw|einweichen|soak|marinier|marinate|night before/i.test(s)) return s;
    if (findTimers(s).some((h) => (h.seg as { seconds: number }).seconds >= 4 * 3600)) return s;
  }
  return null;
}
