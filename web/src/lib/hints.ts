// Einmalige Hinweise („Lang drücken für Details“) und die Bedingung für den Einstieg. Alles Reine ist ohne Browser testbar.
import { useEffect, useState } from 'preact/hooks';
import { safeGet, safeSet } from './storage';

export type HintId = 'list.longpress' | 'shop.strike' | 'today.omni';

const hintKey = (id: HintId) => `kiepe.hint.${id}`;
const gone = new Set<HintId>();
const subs = new Set<() => void>();

/** Wurde der Hinweis schon geschlossen oder durch Benutzen erledigt? */
export function hintSeen(id: HintId, read: (k: string) => string | null = safeGet): boolean {
  return gone.has(id) || read(hintKey(id)) === '1';
}

/** Hinweis erledigen (Schließen oder erstes Benutzen). Wiederholtes Aufrufen ist harmlos. */
export function dismissHint(id: HintId, write: (k: string, v: string) => boolean = safeSet) {
  if (gone.has(id)) return;
  gone.add(id);
  write(hintKey(id), '1');
  for (const f of subs) f();
}

/** [sichtbar, schließen]. `active`: nur zeigen, wenn der Hinweis an dieser Stelle auch etwas bedeutet (z. B. die Liste Artikel hat). */
export function useHint(id: HintId, active = true): [boolean, () => void] {
  const [, force] = useState(0);
  useEffect(() => { const f = () => force((n) => n + 1); subs.add(f); return () => { subs.delete(f); }; }, []);
  return [active && !hintSeen(id), () => dismissHint(id)];
}

// ---------- Einstieg ----------
const DAY = 86_400_000;
/** Konten, die älter sind, bekommen den Einstieg nicht mehr, auch wenn sie leer sind. */
export const ONBOARDING_MAX_AGE = 14 * DAY;
export const onboardKey = (userId: string) => `kiepe.onboarded.${userId}`;

export interface OnboardingInput {
  /** Merker für dieses Konto gesetzt (Einstieg schon durchlaufen oder übersprungen)? */
  done: boolean;
  lists: Array<{ openCount?: number; memberCount?: number }>;
  /** Anzahl Rezepte; null, solange die Sammlung noch lädt. */
  recipes: number | null;
  /** Anlegezeit des Kontos in ms, falls bekannt. */
  createdAt?: number | null;
  now: number;
}

/** Nur neue, leere Konten: ohne Merker, höchstens eine Liste ohne Artikel, keine Rezepte, nicht älter als zwei Wochen. */
export function needsOnboarding(i: OnboardingInput): boolean {
  if (i.done || i.recipes === null || i.recipes > 0) return false;
  if (i.lists.length > 1 || i.lists.some((l) => (l.openCount ?? 0) > 0 || (l.memberCount ?? 1) > 1)) return false;
  if (i.createdAt && i.now - i.createdAt > ONBOARDING_MAX_AGE) return false;
  return true;
}

/** Hat das Konto erkennbar schon Daten? Dann wird der Merker still gesetzt, damit der Einstieg später nie auftaucht. */
export function hasData(i: Pick<OnboardingInput, 'lists' | 'recipes'>): boolean {
  return (i.recipes ?? 0) > 0 || i.lists.length > 1 || i.lists.some((l) => (l.openCount ?? 0) > 0);
}

export const isOnboarded = (userId: string, read: (k: string) => string | null = safeGet) => read(onboardKey(userId)) === '1';
export const markOnboarded = (userId: string, write: (k: string, v: string) => boolean = safeSet) => { write(onboardKey(userId), '1'); };

/** Die fünf Artikel der ersten Liste. */
export const STARTER_ITEMS = ['Milch', 'Brot', 'Eier', 'Äpfel', 'Butter'] as const;
