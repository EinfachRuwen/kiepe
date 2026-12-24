import { useSyncExternalStore } from 'react';
/** Winziger geteilter Zustand für Dinge, die nicht in den gemeinsamen Store gehören. */
export function signal<V>(initial: V) {
  let v = initial;
  const subs = new Set<() => void>();
  const sub = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
  return { get: () => v, set: (n: V) => { if (n !== v) { v = n; subs.forEach((f) => f()); } }, use: () => useSyncExternalStore(sub, () => v, () => v), sub };
}
export const profileOpen = signal(false);
export const newListOpen = signal(false);
/** Zählt hoch, wenn „Heute“ neu geladen werden soll */
export const todayDirty = signal(0);
/** Zählt hoch, wenn die Eingabeleiste der Liste den Fokus bekommen soll (Schnellaktion „Artikel hinzufügen“) */
export const focusAdd = signal(0);
/** Zuletzt geöffnete Liste (Reiter „Einkauf“), sonst gilt die gespeicherte */
export const lastList = signal<string | null>(null);
