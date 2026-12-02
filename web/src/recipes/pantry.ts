// Vorrat abgleichen: Welche Zutaten stehen auf einer Vorratsliste (Bestand > leer)?
import { useEffect, useMemo } from 'preact/hooks';
import { getMatcher, refreshList, useStore } from '../store';
import { normalize } from '../../../shared/normalize';
import { parseEntry } from '../../../shared/parser';
import type { Ingredient } from '../../../shared/recipe/ingredient';
import { isStaple } from '../../../shared/recipe/ingredient';

export function usePantry(): (ing: Ingredient) => boolean {
  const lists = useStore((s) => s.lists.filter((l) => l.kind === 'pantry'));
  const details = useStore((s) => s.details);
  useEffect(() => { for (const l of lists) if (!details[l.id]) void refreshList(l.id).catch(() => undefined); }, [lists.length]);
  const have = useMemo(() => {
    const set = new Set<string>();
    for (const l of lists) for (const it of details[l.id]?.items ?? []) {
      if ((it.stock ?? 2) <= 0) continue;
      set.add(normalize(it.name));
      if (it.catalogId) set.add(`c:${it.catalogId}`);
    }
    return set;
  }, [lists.length, details]);
  return (ing) => {
    if (!have.size || ing.section) return false;
    const name = ing.name.replace(/\[\[|\]\]/g, '');
    if (have.has(normalize(name))) return true;
    const p = parseEntry(name, getMatcher());
    return !!p.item && have.has(`c:${p.item.id}`);
  };
}

/** Für die Einkaufsliste vorauswählen: weder Grundzutat noch im Vorrat. */
export const needsBuying = (ing: Ingredient, inPantry: (i: Ingredient) => boolean) => !ing.section && !isStaple(ing) && !inPantry(ing);
