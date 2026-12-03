// Saisonkalender: Monate pro Zutatenbild (data/seasons.txt, eingebaut als shared/seasons.generated.ts).
import { SEASON_NAMES, SEASON_TEXT } from './seasons.generated';

const parse = (text: string): Map<string, number> => {
  const out = new Map<string, number>();
  for (const line of text.split('\n')) {
    const [id, spec] = line.split('|');
    if (!id || !spec) continue;
    let mask = 0;
    for (const part of spec.split(',')) {
      const [a, b = a] = part.split('-').map(Number);
      if (!(a >= 1 && a <= 12 && b >= 1 && b <= 12)) continue;
      for (let m = a; ; m = (m % 12) + 1) { mask |= 1 << (m - 1); if (m === b) break; }
    }
    out.set(id.trim(), mask);
  }
  return out;
};
const SEASONS = parse(SEASON_TEXT);

/** Hat die Zutat (Bild-ID) im Monat (1-12) Saison? Zutaten ohne Eintrag gelten als ganzjährig verfügbar: false. */
export const inSeason = (id: string | null | undefined, month: number): boolean => !!id && ((SEASONS.get(id) ?? 0) & (1 << ((month - 1 + 12) % 12))) !== 0;
/** Hat die Zutat überhaupt einen Saisoneintrag? */
export const hasSeason = (id: string | null | undefined): boolean => !!id && SEASONS.has(id);
/** Alle Bild-IDs mit Saison im Monat. */
export const seasonalNow = (month: number): string[] => [...SEASONS.keys()].filter((id) => inSeason(id, month));
/** Alle IDs mit Eintrag (für Tests). */
export const seasonIds = (): string[] => [...SEASONS.keys()];
/** Deutscher Name der Zutat (Bild-ID) für Anzeigen wie „Jetzt gut: Kürbis“. */
export const seasonName = (id: string): string => SEASON_NAMES[id] ?? id;
