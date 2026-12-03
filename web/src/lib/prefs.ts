// Geräte-Einstellungen mit Standardwerten. Reine Funktionen, damit die Regeln testbar sind.

export type IconStyle = 'frisch' | 'klassisch' | 'fotos';
export type ListLayout = 'raster' | 'zeilen';
export type AddPos = 'top' | 'bottom';

/** Ab dieser Breite steht die Eingabe oben (Seitenleiste, Maus, Tastatur), darunter in der Daumenzone. */
export const DESKTOP_MIN = 900;

/**
 * Icon-Stil: Eine gespeicherte Wahl bleibt. Ohne Wahl bekommen neue Geräte „Fotos“,
 * Geräte, die Kiepe schon benutzt haben (es liegen gespeicherte Daten vor), behalten das bisherige „Frisch“.
 */
export function resolveIconStyle(stored: string | null, existingDevice: boolean): IconStyle {
  if (stored === 'frisch' || stored === 'klassisch' || stored === 'fotos') return stored;
  return existingDevice ? 'frisch' : 'fotos';
}

export function resolveListLayout(stored: string | null): ListLayout {
  return stored === 'zeilen' ? 'zeilen' : 'raster';
}

/** Position der Eingabe: gespeicherte Wahl, sonst unten auf dem Handy und oben am Desktop. */
export function resolveAddPos(stored: string | null, width: number): AddPos {
  if (stored === 'top' || stored === 'bottom') return stored;
  return width >= DESKTOP_MIN ? 'top' : 'bottom';
}
