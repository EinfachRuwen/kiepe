// Welches Icon zeigt ein Artikel? Regel: Was der Nutzer von Hand gewählt hat, bleibt. Alles andere folgt dem Icon-Stil.
// Reine Funktionen, werden in der App (Anzeige) und im Worker (Zurücksetzen) gleich benutzt.

export interface IconItem { name: string; catalogId: string | null; icon: string | null; iconManual?: number | boolean | null }
export interface IconContext {
  /** Aktuelles Icon des Katalogeintrags (undefined, wenn es ihn nicht gibt). */
  catalogIcon(catalogId: string): string | undefined;
  /** Icon, das Kiepe heute aus dem Namen errät. */
  guess(name: string): string;
  /** Katalog-Icon (neu) -> altes Klassisch-Icon, aus shared/pics.json. */
  classic(icon: string): string | undefined;
}
/** manual: bewusst gewählt, auto: folgt dem Stil, uncertain: alter Bestand, den Kiepe nicht eindeutig einordnen kann. */
export type IconKind = 'manual' | 'auto' | 'uncertain';

/** Das Icon, das ein automatisch vergebenes Icon heute hätte. */
export function autoIcon(it: IconItem, ctx: IconContext): string {
  return (it.catalogId ? ctx.catalogIcon(it.catalogId) : undefined) ?? ctx.guess(it.name);
}

export function classifyIcon(it: IconItem, ctx: IconContext): IconKind {
  if (it.iconManual === 1 || it.iconManual === true) return 'manual';
  if (it.iconManual === 0 || it.iconManual === false) return 'auto';
  // Bestand ohne Vermerk
  const stored = it.icon;
  if (!stored) return 'auto';
  if (stored.startsWith('ci_')) return 'manual'; // eigenes Bild
  const want = autoIcon(it, ctx);
  if (stored === want || stored === ctx.classic(want)) return 'auto';
  // Katalogeintrag und Namens-Treffer können sich beim Icon-Umbau verschoben haben: beide Kandidaten prüfen
  const g = ctx.guess(it.name);
  if (stored === g || stored === ctx.classic(g)) return 'auto';
  if (it.catalogId) {
    const c = ctx.catalogIcon(it.catalogId);
    if (c && (stored === c || stored === ctx.classic(c))) return 'auto';
  }
  return 'uncertain';
}

/**
 * Icon, das angezeigt wird: nur bewusst gewählte (manual) bleiben wie gespeichert. Unklarer Altbestand (Icons aus
 * früheren Ständen ohne Vermerk) folgt dem Stil wie automatische – sonst mischen sich alte und neue Icons in einer Liste.
 */
export function displayIcon(it: IconItem, ctx: IconContext): string | null {
  return classifyIcon(it, ctx) === 'manual' ? it.icon : autoIcon(it, ctx);
}
