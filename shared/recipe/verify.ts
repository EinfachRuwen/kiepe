/**
 * Prüfschritt für KI-Ergebnisse: Die KI darf Zutaten und Schritte nur ordnen, nicht umschreiben,
 * erfinden oder weglassen. Jede Zeile muss im Quelltext stehen (Wörter und Zahlen), und jede vom
 * Text-Leser erkannte Zutat und jeder erkannte Schritt muss im KI-Ergebnis wiederzufinden sein.
 */
import type { ImportedRecipe } from './model';

const EMOJI = /[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\u{FE0F}\u{200D}\u{20E3}]/gu;
const FRACTIONS: Record<string, string> = { '½': '1/2', '¼': '1/4', '¾': '3/4', '⅓': '1/3', '⅔': '2/3', '⅛': '1/8' };

/** Wörter und Zahlen einer Zeile, klein, ohne Emojis, Satzzeichen und Aufzählungszeichen. */
export function tokens(text: string): string[] {
  const t = text.replace(EMOJI, ' ').replace(/[½¼¾⅓⅔⅛]/g, (m) => ` ${FRACTIONS[m]} `)
    .replace(/(\d),(\d)/g, '$1.$2').toLowerCase();
  return t.match(/\d+(?:[./]\d+)?|\p{L}+/gu) ?? [];
}

const isNum = (t: string) => /^\d/.test(t);
/** Wort im Quelltext wiederfinden, auch in anderer Beugung (Tomate/Tomaten, würfeln/würfel). */
function inSource(word: string, src: Set<string>, list: string[]): boolean {
  if (src.has(word)) return true;
  if (word.length < 4) return false;
  const stem = word.slice(0, Math.max(4, word.length - 2));
  return list.some((s) => s.length >= 4 && (s.startsWith(stem) || word.startsWith(s.slice(0, Math.max(4, s.length - 2)))));
}

export interface LineCheck { line: string; ok: boolean; why?: 'number' | 'words' }

/** Steht die Zeile im Quelltext? Zahlen müssen exakt vorkommen, von den Wörtern mindestens `minWords`. */
export function lineInSource(line: string, srcTokens: string[], minWords = 0.8): LineCheck {
  const src = new Set(srcTokens);
  const toks = tokens(line);
  const nums = toks.filter(isNum), words = toks.filter((t) => !isNum(t));
  if (nums.some((n) => !src.has(n))) return { line, ok: false, why: 'number' };
  if (!words.length) return { line, ok: true };
  const hit = words.filter((w) => inSource(w, src, srcTokens)).length;
  return hit / words.length >= minWords ? { line, ok: true } : { line, ok: false, why: 'words' };
}

const body = (l: string[]) => l.filter((x) => !x.startsWith('#'));

export interface Verdict { ok: boolean; problems: string[] }

/**
 * `ai` ist das KI-Ergebnis, `source` der Originaltext, `reader` das Ergebnis des Text-Lesers ohne KI.
 * Nicht ok: eine Zeile steht nicht im Quelltext, oder der Leser hat Zeilen gefunden, die in der KI fehlen.
 */
export function verifyAiRecipe(ai: Pick<ImportedRecipe, 'ingredients' | 'steps'>, source: string, reader: Pick<ImportedRecipe, 'ingredients' | 'steps'>): Verdict {
  const src = tokens(source);
  const problems: string[] = [];
  for (const l of body(ai.ingredients)) { const c = lineInSource(l, src, 0.8); if (!c.ok) problems.push(`Zutat nicht im Text (${c.why}): ${l}`); }
  for (const l of body(ai.steps)) { const c = lineInSource(l, src, 0.7); if (!c.ok) problems.push(`Schritt nicht im Text (${c.why}): ${l}`); }
  const aiIng = tokens(body(ai.ingredients).join(' ')), aiSteps = tokens(body(ai.steps).join(' '));
  const missing = (lines: string[], pool: string[]) => {
    const set = new Set(pool);
    return lines.filter((l) => { const t = tokens(l); return t.length && t.filter((w) => inSource(w, set, pool)).length / t.length < 0.8; });
  };
  for (const l of missing(body(reader.ingredients), aiIng)) problems.push(`Zutat fehlt im KI-Ergebnis: ${l}`);
  for (const l of missing(body(reader.steps), aiSteps)) problems.push(`Schritt fehlt im KI-Ergebnis: ${l}`);
  return { ok: problems.length === 0, problems };
}
