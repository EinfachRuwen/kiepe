// Designs: verändern Farben, Schrift, Formen und einzelne Bausteine der ganzen App. Gespeichert pro Gerät.
import { useEffect, useState } from 'preact/hooks';

export type Design = 'kiepe' | 'apple' | 'klar' | 'markt';
export const DESIGNS: Design[] = ['kiepe', 'apple', 'klar', 'markt'];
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
