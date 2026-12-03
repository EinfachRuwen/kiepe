/**
 * Eingabeleiste für alles (docs/konzept/KONZEPT.md §4): Was jemand tippt, wird im Browser erkannt, in dieser Reihenfolge:
 *  1. Link (http…): Rezeptimport,
 *  2. Frage („?“ am Ende oder erstes Wort was/wie/welche/…): Suche in der eigenen Sammlung,
 *  3. alles andere: Artikel für die Standardliste.
 * Die Erkennung ist reine Logik ohne Oberfläche, damit sie sich testen lässt.
 */

export type OmniKind = 'url' | 'question' | 'cook' | 'items';
export interface Omni { kind: OmniKind; /** Link bzw. Suchbegriff bzw. getrimmter Text */ value: string }

const URL_RE = /^(?:https?:\/\/|www\.)\S+$/i;
const URL_IN_TEXT_RE = /https?:\/\/\S+/i;
const QUESTION_WORDS = /^(?:was|wie|welche[rsmn]?|wer|wo|wann|warum|wieso|weshalb|womit|wofür|what|how|which|who|where|when|why)\b/i;
/** Füllwörter vor dem eigentlichen Suchbegriff: „Was koche ich mit Linsen?“ → „Linsen“ */
const SEARCH_LEAD = /^(?:was|wie|welche[rsmn]?|what|how|which)\s+(?:(?:kann|könnte|koche|kochen|mache|machen|gibt\s+es|gibt's|can\s+i|do\s+i|could\s+i|should\s+i|shall\s+i|i\s+can)\s+)?(?:ich\s+|wir\s+|man\s+|i\s+|we\s+)?(?:(?:koche|kochen|mache|machen|cook|make)\s+)?(?:(?:heute|morgen|today|tonight)\s+)?(?:(?:mit|aus|ohne|from|with|using|out\s+of)\s+)?/i;

/** „Was kann ich kochen?“, „Was koche ich heute?“, „Was gibt es zu essen?“: ohne Zutat, also nach Vorrat sortieren statt suchen. */
const COOK_RE = /^(?:was|what)\s+(?:kann|könnte|soll|sollen|koche|kochen|mache|machen|gibt(?:'s|\s+es)|can|could|should|shall|do|to)\s*(?:ich|wir|man|i|we)?\s*(?:(?:heute|morgen|jetzt|noch|bloß|eigentlich|today|tonight|tomorrow|now)\s*)*(?:(?:alles\s+)?(?:kochen|machen|essen|cook|make|eat)(?:\s+(?:heute|morgen|jetzt|today|tonight|tomorrow|now))*|(?:zu\s+)?essen|(?:zum\s+)?(?:abend|mittag)essen|(?:heute|morgen)(?:\s+(?:abend|mittag))?(?:\s+(?:kochen|essen))?)?\s*[?？!.]*$/i;
const COOK_RE2 = /^(?:was|what)\s+(?:koche|kochen|mache|machen|cook|make)\s+(?:ich|wir|man|i|we)(?:\s+(?:heute|morgen|jetzt|today|tonight|tomorrow|now))*(?:\s+(?:abend|mittag))?\s*[?？!.]*$/i;
export const isCookQuestion = (text: string): boolean => { const t = text.trim().replace(/\s+/g, ' '); return COOK_RE.test(t) || COOK_RE2.test(t); };

/** Erkennt, was eingegeben wurde. Leere Eingabe ergibt `null`. */
export function classifyOmni(input: string): Omni | null {
  const text = input.trim();
  if (!text) return null;
  // Nur ein Link (ggf. mit Text drumherum aus dem Teilen-Menü): Rezeptimport
  if (URL_RE.test(text)) return { kind: 'url', value: /^www\./i.test(text) ? `https://${text}` : text };
  const inText = text.match(URL_IN_TEXT_RE)?.[0];
  if (inText && !text.includes(',') && text.split(/\s+/).length <= 8) return { kind: 'url', value: inText.replace(/[).,;]+$/, '') };
  if (isCookQuestion(text)) return { kind: 'cook', value: '' };
  if (text.endsWith('?') || (QUESTION_WORDS.test(text) && /\s/.test(text))) {
    const q = searchTerm(text);
    if (q) return { kind: 'question', value: q };
  }
  return { kind: 'items', value: text };
}

/** Suchbegriff aus einer Frage: Fragewort und Füllwörter weg, Fragezeichen weg („Was koche ich mit Linsen?“ → „Linsen“). */
export function searchTerm(text: string): string {
  const base = text.trim().replace(/[?？]+$/, '').trim();
  const stripped = base.replace(SEARCH_LEAD, '').replace(/^(?:ich|wir|man|i|we)\s+/i, '').trim();
  return stripped || base;
}

/** Ziel in der App. Die Rezeptseite liest `q` als Suchbegriff (siehe web/src/recipes/Library.tsx). */
export function omniPath(o: Omni): string | null {
  if (o.kind === 'url') return `/recipes/import?url=${encodeURIComponent(o.value)}`;
  if (o.kind === 'cook') return '/recipes?cook=1';
  if (o.kind === 'question') return `/recipes?q=${encodeURIComponent(o.value)}`;
  return null;
}
