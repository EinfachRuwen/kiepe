// Bereichs-Reihenfolge pro Geschäft lernen: reine Funktionen (Server und Tests).

export interface CategoryPair { before: string; after: string; n: number }

/** Wie lange Abhaken im selben Geschäft als ein Einkauf zählt */
export const TRIP_MS = 2 * 60 * 60 * 1000;
/** Ab so vielen Beobachtungen mit anderen Bereichen wird ein Bereich einsortiert */
export const MIN_OBSERVATIONS = 2;

/**
 * Neue Paare für einen Kauf: alle Bereiche, die in diesem Einkauf schon vorher abgehakt wurden, kommen vor dem
 * aktuellen. Wurde der aktuelle Bereich in diesem Einkauf schon einmal abgehakt, gibt es nichts Neues (sonst zählte
 * ein Bereich mit vielen Artikeln mehrfach).
 */
export function pairsForPurchase(earlier: Array<string | null>, category: string | null): Array<{ before: string; after: string }> {
  const cat = category || 'other';
  const seen = [...new Set(earlier.map((c) => c || 'other'))];
  if (seen.includes(cat)) return [];
  return seen.map((before) => ({ before, after: cat }));
}

/**
 * Wendet die gelernte Reihenfolge auf eine Grundreihenfolge an. Bereiche mit genug Beobachtungen werden nach ihrem
 * Punktestand sortiert (wie oft vor anderen minus wie oft nach anderen) und nehmen die Plätze ein, die gelernte Bereiche
 * in der Grundreihenfolge hatten. Alle anderen bleiben, wo sie sind – so verschiebt das Lernen nichts, was es nicht kennt.
 */
export function learnedSectionOrder(base: string[], pairs: CategoryPair[], min = MIN_OBSERVATIONS): string[] {
  const order = [...new Set(base)];
  const score = new Map<string, number>();
  const seen = new Map<string, number>();
  for (const p of pairs) {
    if (p.before === p.after || p.n <= 0) continue;
    score.set(p.before, (score.get(p.before) ?? 0) + p.n);
    score.set(p.after, (score.get(p.after) ?? 0) - p.n);
    seen.set(p.before, (seen.get(p.before) ?? 0) + p.n);
    seen.set(p.after, (seen.get(p.after) ?? 0) + p.n);
  }
  const learned = new Set([...seen].filter(([, n]) => n >= min).map(([c]) => c));
  if (learned.size < 2) return order;
  // gelernte, aber in der Grundreihenfolge fehlende Bereiche vor "Sonstiges" einreihen
  for (const c of learned) {
    if (order.includes(c)) continue;
    const o = order.indexOf('other');
    if (o >= 0 && c !== 'other') order.splice(o, 0, c); else order.push(c);
  }
  const slots = order.map((c, i) => (learned.has(c) ? i : -1)).filter((i) => i >= 0);
  const sorted = slots.map((i) => order[i]).sort((a, b) => (score.get(b) ?? 0) - (score.get(a) ?? 0) || order.indexOf(a) - order.indexOf(b));
  const out = [...order];
  slots.forEach((slot, k) => { out[slot] = sorted[k]; });
  return out;
}
