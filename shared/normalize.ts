/** Text-Normalisierung für die Artikelerkennung (Umlaute, ß, Akzente, Satzzeichen). */
export function normalize(input: string): string {
  return input
    .toLowerCase()
    .replace(/ß/g, 'ss')
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Faltet Umlaut-Umschreibungen zurück (aepfel -> apfel), damit Plural-Umlaute matchen. */
export function foldUmlauts(n: string): string {
  return n.replace(/ae/g, 'a').replace(/oe/g, 'o').replace(/ue/g, 'u');
}

const SUFFIXES = ['en', 'er', 'es', 'n', 'e', 's'];

/** Sehr leichter Stemmer für deutsche (und englische) Plural-/Flexionsformen. */
export function stemWord(word: string): string {
  let w = foldUmlauts(word);
  // englisch: berries -> berry, cherries -> cherry
  if (w.length > 5 && w.endsWith('ies')) w = w.slice(0, -3) + 'y';
  // Endungen iterativ abschneiden, bis ein Fixpunkt erreicht ist (Kekse -> Keks -> Kek, Keks -> Kek)
  let changed = true;
  while (changed) {
    changed = false;
    for (const suf of SUFFIXES) {
      if (w.length - suf.length >= 3 && w.endsWith(suf)) {
        w = w.slice(0, -suf.length);
        changed = true;
        break;
      }
    }
  }
  return w;
}

export function stem(normalized: string): string {
  return normalized.split(' ').filter(Boolean).map(stemWord).join(' ');
}

/** Damerau-Levenshtein-Distanz (optimal string alignment) mit Abbruchschwelle. */
export function damerauLevenshtein(a: string, b: string, max = Infinity): number {
  const la = a.length, lb = b.length;
  if (Math.abs(la - lb) > max) return max + 1;
  if (la === 0) return lb;
  if (lb === 0) return la;
  let prev2: number[] = new Array(lb + 1).fill(0);
  let prev: number[] = Array.from({ length: lb + 1 }, (_, i) => i);
  let cur: number[] = new Array(lb + 1).fill(0);
  for (let i = 1; i <= la; i++) {
    cur[0] = i;
    let rowMin = cur[0];
    for (let j = 1; j <= lb; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2] + 1);
      cur[j] = v;
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > max) return max + 1;
    [prev2, prev, cur] = [prev, cur, prev2];
  }
  return prev[lb];
}

export function trigrams(s: string): string[] {
  const p = `  ${s} `;
  const out: string[] = [];
  for (let i = 0; i < p.length - 2; i++) out.push(p.slice(i, i + 3));
  return out;
}
