/**
 * Zutatenzeile → Zutatenbild (/ingredients/<id>.webp). Sucht im Index aus data/ingredients/*.txt
 * (Synonyme, Mehrzahl, regionale Namen) erst die ganze Bezeichnung, dann die längste passende Wortfolge
 * (rechts bevorzugt, deutsches Grundwort steht hinten), dann Einzahl/Mehrzahl und zuletzt das Ende
 * eines zusammengesetzten Worts („Rinderhüftsteak“ → „steak“).
 */
export const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ß/g, 'ss').replace(/[^a-z0-9]+/g, ' ').trim();

const ENDINGS = ['', 'n', 'en', 'e', 's', 'er', 'nen'];

function variants(word: string): string[] {
  const out = new Set<string>([word]);
  for (const e of ENDINGS) if (e && word.endsWith(e) && word.length - e.length >= 3) out.add(word.slice(0, -e.length));
  for (const e of ENDINGS) if (e) out.add(word + e);
  return [...out];
}

export function makeIngredientImageMatcher(terms: Record<string, string>) {
  const cache = new Map<string, string | null>();
  const suffixKeys = Object.keys(terms).filter((k) => !k.includes(' ') && k.length >= 4).sort((a, b) => b.length - a.length);
  const look = (phrase: string): string | null => {
    if (terms[phrase]) return terms[phrase];
    const words = phrase.split(' ');
    const last = words.length - 1;
    for (const v of variants(words[last])) { const k = [...words.slice(0, last), v].join(' '); if (terms[k]) return terms[k]; }
    return null;
  };
  return (name: string): string | null => {
    const key = norm(name.replace(/\([^)]*\)/g, ' ').split(/[,;]| oder | or /)[0]);
    if (!key) return null;
    if (cache.has(key)) return cache.get(key)!;
    let hit: string | null = null;
    const words = key.split(' ').filter(Boolean);
    // längste zusammenhängende Wortfolge zuerst, bei gleicher Länge die weiter rechts
    outer: for (let len = Math.min(words.length, 4); len >= 1; len--) {
      for (let start = words.length - len; start >= 0; start--) {
        hit = look(words.slice(start, start + len).join(' '));
        if (hit) break outer;
      }
    }
    // zusammengesetzte Wörter: Ende des letzten (bzw. eines) Worts
    if (!hit) {
      for (const w of [...words].reverse()) {
        if (w.length < 6) continue;
        const k = suffixKeys.find((s) => w.length > s.length && w.endsWith(s));
        if (k) { hit = terms[k]; break; }
      }
    }
    cache.set(key, hit);
    return hit;
  };
}
