// Designs: verändern Farben, Schrift, Formen und einzelne Bausteine der ganzen App. Gespeichert pro Gerät.
import { useEffect, useState } from 'preact/hooks';

export type Design = 'kiepe' | 'apple' | 'klar' | 'markt';
/** Alle Designs, die es als Datei gibt. */
export const ALL_DESIGNS: Design[] = ['kiepe', 'apple', 'klar', 'markt'];
/**
 * Wählbar ist vorerst nur „Kiepe“: Apple, Klar und Markt sind für die alte Kachelwand gebaut und werden für das Regal
 * (Stand Etappe 1A) überarbeitet. Eine früher gespeicherte Wahl wird ignoriert, nicht gelöscht.
 */
export const DESIGNS: Design[] = ['kiepe'];
const KEY = 'kiepe.design';

export function getDesign(): Design {
  try { const d = localStorage.getItem(KEY) as Design; return DESIGNS.includes(d) ? d : 'kiepe'; } catch { return 'kiepe'; }
}

/** Farbe der Browserleiste passend zum Design (hell/dunkel). */
const THEME_COLORS: Record<Design, [string, string]> = {
  kiepe: ['#f3efe6', '#15120e'],
  apple: ['#f2f2f7', '#000000'],
  klar: ['#f7f7f5', '#121212'],
  markt: ['#fff6e5', '#1a1410'],
};

export function applyDesign(d: Design = getDesign()) {
  const root = document.documentElement;
  root.dataset.design = d;
  const [light, dark] = THEME_COLORS[d];
  for (const m of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
    m.content = (m.media ?? '').includes('dark') ? dark : light;
  }
}

const subs = new Set<() => void>();
export function setDesign(d: Design) {
  try { localStorage.setItem(KEY, d); } catch { /* egal */ }
  applyDesign(d);
  subs.forEach((s) => s());
}
export function useDesign(): Design {
  const [, force] = useState(0);
  useEffect(() => { const f = () => force((n) => n + 1); subs.add(f); return () => { subs.delete(f); }; }, []);
  return getDesign();
}

/** Farbton je Bereich (für Designs, die Kacheln nach Bereich einfärben). */
export function categoryHue(category: string | null | undefined): number {
  if (!category) return 40;
  let h = 7;
  for (const c of category) h = (h * 31 + c.charCodeAt(0)) % 360;
  return h;
}

// ---------- Barrierefreiheit: Schriftgröße und hoher Kontrast (pro Gerät) ----------
export type TextSize = 'm' | 'l' | 'xl' | 'xxl';
export const TEXT_SIZES: Record<TextSize, string> = { m: '100%', l: '112.5%', xl: '125%', xxl: '140%' };
export function getA11y(): { size: TextSize; contrast: boolean } {
  try { const size = localStorage.getItem('kiepe.textSize') as TextSize; return { size: size in TEXT_SIZES ? size : 'm', contrast: localStorage.getItem('kiepe.contrast') === '1' }; } catch { return { size: 'm', contrast: false }; }
}
export function applyA11y() {
  const { size, contrast } = getA11y();
  document.documentElement.style.fontSize = TEXT_SIZES[size];
  if (contrast) document.documentElement.dataset.contrast = 'high'; else delete document.documentElement.dataset.contrast;
}
export function setA11y(p: { size?: TextSize; contrast?: boolean }) {
  try {
    if (p.size) localStorage.setItem('kiepe.textSize', p.size);
    if (p.contrast !== undefined) localStorage.setItem('kiepe.contrast', p.contrast ? '1' : '0');
  } catch { /* egal */ }
  applyA11y();
  subs.forEach((s) => s());
}
