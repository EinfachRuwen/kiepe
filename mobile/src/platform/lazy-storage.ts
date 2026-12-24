// Jedes Schreiben in den Gerätespeicher ist ein eigener, abgesicherter Datenbankvorgang, auf den die Oberfläche wartet.
// Deshalb merkt sich diese Schicht Änderungen sofort und schreibt sie kurz danach gesammelt weg, eine pro Durchgang.
type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'clear' | 'key' | 'length'>;

/** Darf bei einem Absturz nicht fehlen: wartende Änderungen, Anmeldung und Konto. */
const URGENT = /^kiepe\.(queue|session|server|oauth|owner|me)$/;
const WAIT = 300;
/** Kleine Werte (Einstellungen, Warteschlange) werden ständig gelesen und bleiben im Arbeitsspeicher. */
const SMALL = 4096;

export class LazyStorage implements Store {
  private pending = new Map<string, string | null>();
  private known = new Map<string, string | null>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  constructor(private disk: Store) {}

  getItem(k: string): string | null {
    const p = this.pending.get(k);
    if (p !== undefined) return p;
    const seen = this.known.get(k);
    if (seen !== undefined) return seen;
    const v = this.disk.getItem(k);
    this.remember(k, v);
    return v;
  }
  setItem(k: string, value: string) {
    const v = String(value);
    if (this.getSmall(k) === v) return;
    this.write(k, v);
  }
  removeItem(k: string) { this.write(k, null); }
  clear() { this.stop(); this.pending.clear(); this.known.clear(); this.disk.clear(); }
  key(i: number) { this.flush(); return this.disk.key(i); }
  get length() { this.flush(); return this.disk.length; }

  /** Alles sofort sichern, z. B. wenn die App in den Hintergrund geht. */
  flush() {
    this.stop();
    for (const k of [...this.pending.keys()]) this.store(k);
  }

  private getSmall(k: string) { return this.pending.get(k) ?? this.known.get(k); }
  private remember(k: string, v: string | null) { if (v === null || v.length <= SMALL) this.known.set(k, v); else this.known.delete(k); }
  private write(k: string, v: string | null) {
    this.pending.set(k, v);
    this.known.delete(k);
    if (URGENT.test(k)) this.store(k); else this.timer ??= setTimeout(this.next, WAIT);
  }
  private store(k: string) {
    const v = this.pending.get(k);
    if (v === undefined) return;
    if (v === null) this.disk.removeItem(k); else this.disk.setItem(k, v);
    this.pending.delete(k);
    this.remember(k, v);
  }
  /** Ein Wert pro Durchgang: Dazwischen kommen Tippen und Scrollen dran. */
  private next = () => {
    this.timer = undefined;
    const k = this.pending.keys().next().value;
    if (k === undefined) return;
    try { this.store(k); } catch { this.pending.delete(k); /* Speicher voll: Der Zwischenspeicher ist verzichtbar */ }
    if (this.pending.size) this.timer = setTimeout(this.next, 16);
  };
  private stop() { clearTimeout(this.timer); this.timer = undefined; }
}
