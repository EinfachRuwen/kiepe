// Mise en place als Bild: freigestellte Zutatenbilder, nach einer festen Komposition ausgelegt, auf einer getönten Fläche.
// Wird im Browser aus den vorhandenen Zutatenbildern zusammengesetzt (kein Speicher, kein KI-Kontingent).
import { useIngredientImage } from '../lib/ingimg';
import { composeMise, ingredientIdFromUrl, miseHue, pickMiseIds } from './mise-core';

export { composeMise, miseCompositionIndex, miseHue, pickMiseIds, MISE_COMPOSITIONS, MISE_MAX } from './mise-core';

/** Das Rezept, aus dem das Bild entsteht: die ID legt die Komposition fest, die Zutaten liefern die Bilder. */
export interface MiseSource { id?: string | null; title?: string; ingredients: string[] }

/** Ausgelegte Zutaten auf getönter Fläche. Ohne erkannte Zutatenbilder bleibt die Fläche mit dem Anfangsbuchstaben. */
export function Mise({ recipe, seedId, class: cls = '' }: { recipe: MiseSource; seedId?: string; class?: string }) {
  const img = useIngredientImage();
  const ids = pickMiseIds(recipe.ingredients, (name) => ingredientIdFromUrl(img(name)));
  const seed = seedId ?? recipe.id ?? recipe.title ?? '';
  const items = composeMise(seed, ids);
  const style = { '--mise-h': miseHue(ids) } as any;
  if (!items.length) {
    const letter = ((recipe.title ?? '').trim().match(/[\p{L}\p{N}]/u)?.[0] ?? '·').toUpperCase();
    return <span class={`r-img r-mise r-mise-empty ${cls}`} style={style} aria-hidden="true"><span>{letter}</span></span>;
  }
  return (
    <span class={`r-img r-mise ${cls}`} style={style} aria-hidden="true">
      {items.map((it) => (
        <img class="mise-it" src={`/ingredients/${it.id}.webp`} alt="" loading="lazy" decoding="async" draggable={false}
          style={{ left: `${it.x}%`, top: `${it.y}%`, width: `${it.size}cqmin`, height: `${it.size}cqmin`, transform: `translate(-50%, -50%) rotate(${it.rot}deg)` }}
          onError={(e) => { (e.target as HTMLElement).style.visibility = 'hidden'; }} />
      ))}
    </span>
  );
}
