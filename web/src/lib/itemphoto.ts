// Welches Zutatenfoto zeigt ein Artikel? Reine Regel, damit sie testbar ist (Anzeige: ItemPic in ui.tsx).
import type { IconKind } from '../../../shared/iconrules';
import type { IconStyle } from './prefs';

export interface PhotoInput {
  name: string;
  catalogId: string | null;
  /** Deutscher Katalogname des Artikels, falls er im Katalog steht */
  catalogDe?: string;
  /** Gibt es ein passendes Icon (nicht nur den leeren Korb als Ersatz)? */
  hasIcon?: boolean;
}

/**
 * Unter welchem Namen wird das Zutatenfoto gesucht (oder null: kein Foto, es bleibt das Icon)?
 * - Von Hand gewählte Icons bleiben immer, wie sie sind.
 * - Stil „Fotos“: jeder Artikel sucht sein Foto, Katalogartikel über ihren deutschen Katalognamen.
 * - Frisch/Klassisch: Icons, ein Foto nur für Artikel ohne passendes Icon.
 */
export function photoLookupName(style: IconStyle, kind: IconKind, it: PhotoInput): string | null {
  // Bewusst gewählte Icons bleiben; alles andere folgt einheitlich dem Stil
  if (kind === 'manual') return null;
  if (style === 'fotos') return it.catalogDe || it.name;
  // Frisch/Klassisch: einheitlich Icons; ein Foto nur, wo es gar kein passendes Icon gibt (sonst stünde der leere Korb da)
  return it.hasIcon ? null : it.name;
}
