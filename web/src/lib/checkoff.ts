// Federstrich beim Abhaken (DESIGN.md §6): Der Artikel wird sofort gespeichert und gesynct, aber erst nach einer Frist
// aus der Liste in „Im Korb“ geschoben. Innerhalb der Frist nimmt ein zweiter Tipp es ohne Bewegung zurück.
// Reine Zeitlogik ohne DOM, damit sie sich mit gefälschten Timern testen lässt.

/** Wie lange der durchgestrichene Artikel noch an seinem Platz bleibt (ms) */
export const CHECKOFF_DELAY = 600;

export class Checkoff {
  private timers = new Map<string, ReturnType<typeof setTimeout>>();

  /** onSettle: Die Frist ist um, der Artikel darf in den Korb wandern. onChange: Die Menge der wartenden Artikel hat sich geändert. */
  constructor(private onSettle: (id: string) => void, private onChange: () => void = () => {}, private delay = CHECKOFF_DELAY) {}

  has(id: string): boolean { return this.timers.has(id); }
  ids(): string[] { return [...this.timers.keys()]; }

  /** Beginnt die Frist für einen Artikel. Gibt false zurück, wenn er schon wartet. */
  start(id: string): boolean {
    if (this.timers.has(id)) return false;
    this.timers.set(id, setTimeout(() => {
      this.timers.delete(id);
      this.onSettle(id);
    }, this.delay));
    this.onChange();
    return true;
  }

  /** Nimmt den wartenden Artikel zurück (zweiter Tipp innerhalb der Frist). Gibt false zurück, wenn er nicht wartet. */
  cancel(id: string): boolean {
    const tm = this.timers.get(id);
    if (tm === undefined) return false;
    clearTimeout(tm);
    this.timers.delete(id);
    this.onChange();
    return true;
  }

  /** Alles verwerfen, ohne zu „setzen“ (z. B. beim Verlassen der Liste) */
  dispose() {
    for (const tm of this.timers.values()) clearTimeout(tm);
    this.timers.clear();
  }
}
