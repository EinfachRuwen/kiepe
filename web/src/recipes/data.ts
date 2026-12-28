// Rezept-Daten im Browser: Bibliothek zwischenspeichern (auch offline), Bilder hochladen, Einstellungen merken.
import { useEffect, useState } from 'preact/hooks';
import { api, get, post } from '../api';
import type { RecipeData } from '../../../shared/recipe/model';
import type { FolderRule } from '../../../shared/recipe/search';
import type { UnitSystem } from '../../../shared/recipe/units';
import { prepareSource } from './image';

export type BookRole = 'owner' | 'editor' | 'viewer';
export interface Recipe extends RecipeData {
  id: string; cookbookId: string; instructions: string; image: string | null; hasOwnImage: boolean;
  cookedCount: number; lastCookedAt: number | null; createdBy: string; createdAt: number; updatedAt: number; folderIds: string[]; sharedIn?: string[];
}
export interface Cookbook { id: string; name: string; color: string; ownerId: string; role: BookRole; memberCount: number; recipeCount: number }
export interface Folder { id: string; cookbookId: string; name: string; position: number; rule: FolderRule | null; count: number }
export interface TagColor { cookbookId: string; name: string; color: string }
export interface Library { cookbooks: Cookbook[]; recipes: Recipe[]; folders: Folder[]; tagColors: TagColor[] }
export interface RecipePhoto { id: string; step: number | null; url: string }
export interface RecipeComment { id: string; text: string; at: number; userId: string | null; by: string | null }
export interface RecipeDetail { recipe: Recipe; role: BookRole; createdByName: string | null; cooks: Array<{ id: string; at: number; servings: number | null; note: string; by: string | null }>; shareUrl: string | null; photos?: RecipePhoto[]; comments?: RecipeComment[] }

let aiEnabled: boolean | null = null;
/** Ist Workers AI eingerichtet? (einmal pro Sitzung gefragt) */
export async function aiAvailable(): Promise<boolean> {
  if (aiEnabled === null) aiEnabled = await get<{ enabled: boolean }>('/api/ai').then((r) => r.enabled).catch(() => false);
  return aiEnabled;
}

/** Weiteres Foto (Galerie oder Schritt) verkleinern und hochladen. */
export async function uploadExtraPhoto(recipeId: string, file: Blob | string, step?: number): Promise<boolean> {
  const small = await prepareSource(file);
  if (!small) return false;
  await api('POST', `/api/recipes/${recipeId}/photos${step ? `?step=${step}` : ''}`, small);
  return true;
}

const KEY = 'kiepe.recipes';
/** Unvollständig gespeicherte Bibliothek verwerfen statt abstürzen, der Server liefert sie neu. */
const whole = (l: Library | null) => (l && [l.cookbooks, l.recipes, l.folders, l.tagColors].every(Array.isArray) ? l : null);
let lib: Library | null = (() => { try { return whole(JSON.parse(localStorage.getItem(KEY) ?? 'null')); } catch { return null; } })();
const subs = new Set<() => void>();
let loading: Promise<Library> | null = null;

function emit() { subs.forEach((s) => s()); }
function persist() {
  if (!lib) return;
  try { localStorage.setItem(KEY, JSON.stringify(lib)); } catch { /* Speicher voll: egal, Daten kommen vom Server */ }
}

export function loadLibrary(force = false): Promise<Library> {
  if (loading && !force) return loading;
  loading = get<Library>('/api/recipes').then((l) => {
    // Unverändert (der Normalfall beim Wechseln der Ansicht): nichts neu sortieren und zeichnen
    if (lib && JSON.stringify(lib) === JSON.stringify(l)) return lib;
    lib = l; persist(); emit(); return l;
  }).finally(() => { loading = null; });
  return loading;
}
export function useLibrary(): Library | null {
  const [, force] = useState(0);
  useEffect(() => {
    const f = () => force((n) => n + 1);
    subs.add(f);
    void loadLibrary().catch(() => undefined);
    return () => { subs.delete(f); };
  }, []);
  return lib;
}
export const getLibrary = () => lib;
/** Lokale Änderung sofort zeigen (optimistisch), der Server folgt. */
export function patchLocal(id: string, patch: Partial<Recipe>) {
  if (!lib) return;
  const old = lib.recipes.find((r) => r.id === id);
  if (!old || (Object.keys(patch) as Array<keyof Recipe>).every((k) => JSON.stringify(old[k]) === JSON.stringify(patch[k]))) return;
  lib = { ...lib, recipes: lib.recipes.map((r) => (r.id === id ? { ...r, ...patch } : r)) };
  persist();
  emit();
}
export function removeLocal(id: string) {
  if (!lib) return;
  lib = { ...lib, recipes: lib.recipes.filter((r) => r.id !== id) };
  persist();
  emit();
}

/** Bild verkleinern und als Rezeptbild speichern. Quelle: Datei, data:-URL oder Adresse (über den Server-Proxy). */
export async function uploadRecipeImage(recipeId: string, src: Blob | string): Promise<string | null> {
  const small = await prepareSource(src);
  if (!small) return null;
  const res = await api<{ image: string }>('PUT', `/api/recipes/${recipeId}/image`, small);
  return res.image;
}

export async function createRecipe(data: Partial<RecipeData> & { cookbookId?: string | null; folderIds?: string[] }, image?: Blob | string | null): Promise<Recipe> {
  const r = await post<{ recipe: Recipe }>('/api/recipes', data);
  if (image) await uploadRecipeImage(r.recipe.id, image).catch(() => null);
  void loadLibrary(true);
  return r.recipe;
}

// ---------- Vorlieben ----------
export interface Prefs { units: UnitSystem; sort: string; view: 'grid' | 'list'; book: string | 'all'; keepAwake: boolean; readAloud: boolean }
const PREF_KEY = 'kiepe.recipePrefs';
const DEFAULT_PREFS: Prefs = { units: 'original', sort: 'recent', view: 'grid', book: 'all', keepAwake: true, readAloud: false };
let prefs: Prefs = (() => { try { return { ...DEFAULT_PREFS, ...JSON.parse(localStorage.getItem(PREF_KEY) ?? '{}') }; } catch { return DEFAULT_PREFS; } })();
const prefSubs = new Set<() => void>();
export function usePrefs(): [Prefs, (p: Partial<Prefs>) => void] {
  const [, force] = useState(0);
  useEffect(() => { const f = () => force((n) => n + 1); prefSubs.add(f); return () => { prefSubs.delete(f); }; }, []);
  return [prefs, setPrefs];
}
export function setPrefs(p: Partial<Prefs>) {
  prefs = { ...prefs, ...p };
  try { localStorage.setItem(PREF_KEY, JSON.stringify(prefs)); } catch { /* egal */ }
  prefSubs.forEach((s) => s());
}
export const getPrefs = () => prefs;

/** Zuletzt angesehene Rezepte (für „Zuletzt angesehen“). */
export function rememberViewed(id: string) {
  try {
    const arr: string[] = JSON.parse(localStorage.getItem('kiepe.recentRecipes') ?? '[]');
    localStorage.setItem('kiepe.recentRecipes', JSON.stringify([id, ...arr.filter((x) => x !== id)].slice(0, 12)));
  } catch { /* egal */ }
}
export function recentlyViewed(): string[] {
  try { return JSON.parse(localStorage.getItem('kiepe.recentRecipes') ?? '[]'); } catch { return []; }
}
