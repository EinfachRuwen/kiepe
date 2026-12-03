// Vorrat abgleichen: Welche Zutaten stehen auf einer Vorratsliste (Bestand > leer)?
import { useEffect, useMemo } from 'preact/hooks';
import { getMatcher, refreshList, useStore } from '../store';
import { normalize } from '../../../shared/normalize';
import { parseEntry } from '../../../shared/parser';
import { useIngredientImage } from '../lib/ingimg';
import { ingredientIdFromUrl } from './mise-core';
import type { Ingredient } from '../../../shared/recipe/ingredient';
import { isStaple } from '../../../shared/recipe/ingredient';

export function usePantry(minStock = 1): (ing: Ingredient) => boolean {
  const lists = useStore((s) => s.lists.filter((l) => l.kind === 'pantry'));
  const details = useStore((s) => s.details);
  useEffect(() => { for (const l of lists) if (!details[l.id]) void refreshList(l.id).catch(() => undefined); }, [lists.length]);
  const have = useMemo(() => {
    const set = new Set<string>();
    for (const l of lists) for (const it of details[l.id]?.items ?? []) {
      if ((it.stock ?? 2) < minStock) continue;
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

/** Zuordnung Zutatenname → Bild-ID (Zutatenbilder-Matcher), null solange der Index lädt oder nichts passt. */
export function useIngredientId(): (name: string) => string | null {
  const img = useIngredientImage();
  return (name) => ingredientIdFromUrl(img(name.replace(/\[\[|\]\]/g, '')));
}

const BOUGHT_MS = 4 * 864e5;
/**
 * „Habe ich da?“ für „Was kann ich kochen?“: Vorrat mit Bestand genug/voll, in den letzten Tagen gekaufte (abgehakte) Artikel
 * der Einkaufslisten, Zuordnung zusätzlich über das Zutatenbild (Sahne = Schlagsahne). Grundzutaten zählt der Aufrufer nicht mit.
 */
export function useCookHave(): (ing: Ingredient) => boolean {
  const pantry = usePantry(2);
  const idOf = useIngredientId();
  const lists = useStore((s) => s.lists);
  const details = useStore((s) => s.details);
  const haveIds = useMemo(() => {
    const ids = new Set<string>();
    const names: string[] = [];
    const now = Date.now();
    for (const l of lists) for (const it of details[l.id]?.items ?? []) {
      if (l.kind === 'pantry' ? (it.stock ?? 2) >= 2 : it.status === 'done' && it.doneAt && now - it.doneAt < BOUGHT_MS) names.push(it.name);
    }
    return names;
  }, [lists, details]);
  const idSet = useMemo(() => new Set(haveIds.map((n) => idOf(n)).filter((x): x is string => !!x)), [haveIds, idOf('Zwiebel') !== null]);
  const nameSet = useMemo(() => new Set(haveIds.map(normalize)), [haveIds]);
  return (ing) => {
    if (ing.section) return false;
    if (pantry(ing)) return true;
    const name = ing.name.replace(/\[\[|\]\]/g, '');
    if (nameSet.has(normalize(name))) return true;
    const id = idOf(name);
    return !!id && idSet.has(id);
  };
}
