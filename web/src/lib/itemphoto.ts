// Welches Zutatenfoto zeigt ein Artikel? Reine Regel, damit sie testbar ist (Anzeige: ItemPic in ui.tsx).
import type { IconKind } from '../../../shared/iconrules';
import type { IconStyle } from './prefs';

export interface PhotoInput {
  name: string;
  catalogId: string | null;
  /** Deutscher Katalogname des Artikels, falls er im Katalog steht */
  catalogDe?: string;
}

/**
 * Unter welchem Namen wird das Zutatenfoto gesucht (oder null: kein Foto, es bleibt das Icon)?
 * - Von Hand gewählte oder unsichere Icons bleiben immer, wie sie sind.
 * - Stil „Fotos“: jeder Artikel sucht sein Foto, Katalogartikel über ihren deutschen Katalognamen.
 * - Sonstige Stile: nur eigene Artikel ohne Katalogeintrag (wie bisher).
 */
export function photoLookupName(style: IconStyle, kind: IconKind, it: PhotoInput): string | null {
  if (kind !== 'auto') return null;
  if (style === 'fotos') return it.catalogDe || it.name;
  return it.catalogId ? null : it.name;
}
