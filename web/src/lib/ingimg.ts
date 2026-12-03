// Zutatenbilder: Index erst laden, wenn ein Rezept angezeigt wird (eigener, gecachter Chunk).
import { h } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { makeIngredientImageMatcher } from '../../../shared/recipe/ingredient-image';

type Match = (name: string) => string | null;
let matcher: Match | null = null;
let loading: Promise<Match> | null = null;
const load = () => (loading ??= import('../../../shared/recipe/ingredient-images.generated').then((m) => (matcher = makeIngredientImageMatcher(m.INGREDIENT_TERMS))));

/** Liefert eine Funktion Zutatenname → Bildadresse (oder null), sobald der Index geladen ist. */
export function useIngredientImage(): (name: string) => string | null {
  const [m, setM] = useState<Match | null>(() => matcher); // Funktion: nicht direkt übergeben, sonst ruft useState sie als Initialisierer auf
  useEffect(() => { if (!m) void load().then((x) => setM(() => x)); }, []);
  return (name) => { const id = m?.(name); return id ? `/ingredients/${id}.webp` : null; };
}

/** Zutatenfoto oder Platzhalter gleicher Größe (damit Spalten bündig bleiben). */
export function IngImg({ src, size }: { src: string | null; size: number }) {
  return src
    ? h('img', { class: 'ing-img', src, alt: '', width: size, height: size, loading: 'lazy', decoding: 'async', draggable: false, onError: (e: Event) => { (e.target as HTMLElement).style.visibility = 'hidden'; } })
    : h('span', { class: 'ing-img', style: { width: `${size}px`, height: `${size}px` }, 'aria-hidden': 'true' });
}
