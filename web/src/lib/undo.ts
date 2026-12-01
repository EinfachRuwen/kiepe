// Mehrstufiges Rückgängig: ein Verlauf der eigenen Änderungen pro Liste und Browser-Tab.
// Reine Datenstruktur (ohne Netzwerk), damit sie testbar ist; ausgeführt wird das Rückgängigmachen in store.ts.

/** Was zum Wiederherstellen eines Artikels nötig ist (gelöschte Artikel werden neu angelegt). */
export interface UndoItem {
  id: string; name: string; catalogId: string | null; icon: string | null; category: string | null; spec: string;
  status: 'open' | 'done'; priceCents?: number | null; recurDays?: number | null; stock?: number | null;
}

export type UndoAction =
  /** Abgehakt oder zurückgeholt: Rückgängig setzt den alten Status */
  | { kind: 'status'; item: UndoItem; from: 'open' | 'done' }
  /** Gelöscht: Rückgängig legt den Artikel neu an */
  | { kind: 'delete'; item: UndoItem }
  /** Bearbeitet (Details, Bestand, Fälligkeit): Rückgängig setzt die alten Werte */
  | { kind: 'edit'; itemId: string; name: string; before: Record<string, unknown> }
  /** Menge per Stepper geändert: Rückgängig setzt die Angabe von vorher */
  | { kind: 'quantity'; itemId: string; name: string; before: { spec: string }; after: string }
  /** "Einkauf erledigt": Rückgängig holt alle zurück */
  | { kind: 'bulk'; ids: string[] };

export type UndoEntry = UndoAction & { id: string; at: number };

export const UNDO_LIMIT = 20;
/** Stepper-Tipps auf denselben Artikel kurz hintereinander zählen als ein Schritt */
export const QUANTITY_MERGE_MS = 4000;

interface StorageLike { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void }

let seq = 0;

export class UndoStack {
  private stacks = new Map<string, UndoEntry[]>();
  private listeners = new Set<() => void>();

  constructor(private limit = UNDO_LIMIT, private storage?: StorageLike, private prefix = 'kiepe.undo.') {}

  private load(listId: string): UndoEntry[] {
    let s = this.stacks.get(listId);
    if (s) return s;
    s = [];
    try { s = JSON.parse(this.storage?.getItem(this.prefix + listId) ?? '[]'); } catch { s = []; }
    if (!Array.isArray(s)) s = [];
    this.stacks.set(listId, s);
    return s;
  }

  private save(listId: string, s: UndoEntry[]) {
    this.stacks.set(listId, s);
    try {
      if (s.length) this.storage?.setItem(this.prefix + listId, JSON.stringify(s));
      else this.storage?.removeItem(this.prefix + listId);
    } catch { /* Speicher voll: nur im Arbeitsspeicher */ }
    this.listeners.forEach((l) => l());
  }

  onChange(fn: () => void) { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; }

  /** Legt eine Änderung ab und gibt den Eintrag zurück. Ältere Einträge über dem Limit fallen heraus. */
  push(listId: string, action: UndoAction, at = Date.now()): UndoEntry {
    const s = [...this.load(listId)];
    const top = s[s.length - 1];
    if (action.kind === 'quantity' && top?.kind === 'quantity' && top.itemId === action.itemId && at - top.at < QUANTITY_MERGE_MS) {
      // zusammenfassen: der älteste Stand bleibt das Ziel
      const merged: UndoEntry = { ...top, after: action.after, at };
      if (merged.before.spec === merged.after) { s.pop(); this.save(listId, s); return merged; }
      s[s.length - 1] = merged;
      this.save(listId, s);
      return merged;
    }
    const entry = { ...action, id: `u${Date.now().toString(36)}${(++seq).toString(36)}`, at } as UndoEntry;
    s.push(entry);
    this.save(listId, s.slice(-this.limit));
    return entry;
  }

  /** Nimmt den neuesten (oder einen bestimmten) Eintrag heraus. */
  take(listId: string, id?: string): UndoEntry | undefined {
    const s = [...this.load(listId)];
    const idx = id ? s.findIndex((e) => e.id === id) : s.length - 1;
    if (idx < 0) return undefined;
    const [e] = s.splice(idx, 1);
    this.save(listId, s);
    return e;
  }

  peek(listId: string): UndoEntry | undefined { const s = this.load(listId); return s[s.length - 1]; }
  size(listId: string): number { return this.load(listId).length; }
  entries(listId: string): UndoEntry[] { return [...this.load(listId)]; }
  clear(listId?: string) {
    if (listId) { this.save(listId, []); return; }
    for (const k of [...this.stacks.keys()]) this.save(k, []);
  }
}

/** Unterschiedliche Felder zwischen altem Artikel und Änderung: daraus wird "before" für das Rückgängigmachen. */
export function diffBefore<T extends Record<string, unknown>>(cur: T, changes: Partial<T>): Record<string, unknown> {
  const before: Record<string, unknown> = {};
  for (const k of Object.keys(changes)) {
    if (changes[k] === undefined) continue;
    const a = cur[k] ?? null;
    const b = changes[k] ?? null;
    if (a !== b) before[k] = a;
  }
  return before;
}
