// Zutatenbilder: Index erst laden, wenn ein Rezept angezeigt wird (eigener, gecachter Chunk).
import { useEffect, useState } from 'preact/hooks';
import { makeIngredientImageMatcher } from '../../../shared/recipe/ingredient-image';

type Match = (name: string) => string | null;
let matcher: Match | null = null;
let loading: Promise<Match> | null = null;
const load = () => (loading ??= import('../../../shared/recipe/ingredient-images.generated').then((m) => (matcher = makeIngredientImageMatcher(m.INGREDIENT_TERMS))));

/** Liefert eine Funktion Zutatenname → Bildadresse (oder null), sobald der Index geladen ist. */
export function useIngredientImage(): (name: string) => string | null {
  const [m, setM] = useState<Match | null>(matcher);
  useEffect(() => { if (!m) void load().then((x) => setM(() => x)); }, []);
  return (name) => { const id = m?.(name); return id ? `/ingredients/${id}.webp` : null; };
}
