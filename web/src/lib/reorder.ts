// Drag & Drop: reine Hilfsfunktionen für die eigene Reihenfolge (testbar ohne Browser).

/** Verschiebt id an die Stelle toIndex (Index in der Ausgangsreihenfolge, wird auf gültige Grenzen gekürzt). */
export function moveId(order: string[], id: string, toIndex: number): string[] {
  const from = order.indexOf(id);
  if (from < 0) return order;
  const to = Math.max(0, Math.min(order.length - 1, toIndex));
  if (to === from) return order;
  const next = [...order];
  next.splice(from, 1);
  next.splice(to, 0, id);
  return next;
}

export const sameOrder = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);
