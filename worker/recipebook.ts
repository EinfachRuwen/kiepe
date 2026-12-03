import { bookAudience, emit } from './extensions';
/**
 * Rezepte und Kochbücher: Rechte, Lesen, Schreiben. Jedes Rezept gehört zu einem Kochbuch; ein Kochbuch hat Mitglieder
 * (Besitz, Bearbeiten, Nur lesen) wie eine Liste. Wer noch keines hat, bekommt beim ersten Zugriff „Meine Rezepte“.
 */
import type { Env } from './env';
import { HttpError, now, randomId } from './util';
import { sanitizeRecipe, type RecipeData } from '../shared/recipe/model';
import { deletePhoto } from './photos';

export type BookRole = 'owner' | 'editor' | 'viewer';
const RANK: Record<BookRole, number> = { viewer: 1, editor: 2, owner: 3 };
export const BOOK_COLORS = ['weide', 'moos', 'hafer', 'beere', 'see', 'kohle', 'paprika', 'lavendel'];

export interface RecipeRow {
  id: string; owner_id: string; cookbook_id: string | null; title: string; description: string; servings: number; yield_text: string;
  prep_min: number | null; cook_min: number | null; total_min: number | null; ingredients: string; instructions: string; notes: string; nutrition: string; tags: string;
  source_url: string | null; source_name: string; author: string; image_url: string | null; image_id: string | null; rating: number; favorite: number;
  source_uid: string | null; cooked_count: number; last_cooked_at: number | null; created_at: number; updated_at: number;
}

const json = <T>(s: string | null | undefined, fallback: T): T => { try { return s ? JSON.parse(s) : fallback; } catch { return fallback; } };
export const stepsOf = (instructions: string): string[] => instructions.split('\n').map((s) => s.trim()).filter(Boolean);

export function serializeRecipe(r: RecipeRow, extra: { folderIds?: string[]; imagePath?: string } = {}) {
  const steps = stepsOf(r.instructions ?? '');
  return {
    id: r.id, cookbookId: r.cookbook_id, title: r.title, description: r.description ?? '', servings: r.servings > 0 ? r.servings : null, yieldText: r.yield_text ?? '',
    prepMin: r.prep_min, cookMin: r.cook_min, totalMin: r.total_min, ingredients: json<string[]>(r.ingredients, []), steps, instructions: steps.join('\n'),
    notes: r.notes ?? '', nutrition: json<Record<string, string>>(r.nutrition, {}), tags: json<string[]>(r.tags, []),
    sourceUrl: r.source_url, sourceName: r.source_name ?? '', author: r.author ?? '', imageUrl: r.image_url,
    image: r.image_id ? (extra.imagePath ?? `/api/recipes/${r.id}/image?v=${r.image_id}`) : r.image_url,
    hasOwnImage: !!r.image_id, rating: r.rating ?? 0, favorite: !!r.favorite, cookedCount: r.cooked_count ?? 0, lastCookedAt: r.last_cooked_at,
    createdBy: r.owner_id, createdAt: r.created_at, updatedAt: r.updated_at, folderIds: extra.folderIds ?? [],
  };
}
export type RecipeJson = ReturnType<typeof serializeRecipe>;

/** Persönliches Kochbuch anlegen und alte Rezepte ohne Kochbuch dorthin verschieben. Liefert das Standard-Kochbuch. */
export async function ensureCookbooks(env: Env, userId: string, lang = 'de'): Promise<string> {
  let book = await env.DB.prepare("SELECT c.id FROM cookbooks c JOIN cookbook_members m ON m.cookbook_id = c.id WHERE m.user_id = ? ORDER BY CASE WHEN c.owner_id = ? THEN 0 ELSE 1 END, c.created_at LIMIT 1").bind(userId, userId).first<{ id: string }>();
  if (!book) {
    const id = randomId();
    const t = now();
    await env.DB.batch([
      env.DB.prepare('INSERT INTO cookbooks (id, name, owner_id, color, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)').bind(id, lang === 'en' ? 'My recipes' : 'Meine Rezepte', userId, 'weide', t, t),
      env.DB.prepare("INSERT INTO cookbook_members (cookbook_id, user_id, role, joined_at) VALUES (?, ?, 'owner', ?)").bind(id, userId, t),
    ]);
    book = { id };
  }
  const orphan = await env.DB.prepare('SELECT 1 FROM recipes WHERE owner_id = ? AND cookbook_id IS NULL LIMIT 1').bind(userId).first();
  if (orphan) {
    await env.DB.batch([
      env.DB.prepare('UPDATE meal_plan SET cookbook_id = ? WHERE user_id = ? AND cookbook_id IS NULL AND recipe_id IN (SELECT id FROM recipes WHERE owner_id = ? AND cookbook_id IS NULL)').bind(book.id, userId, userId),
      env.DB.prepare('UPDATE recipes SET cookbook_id = ? WHERE owner_id = ? AND cookbook_id IS NULL').bind(book.id, userId),
    ]);
  }
  return book.id;
}

export async function bookRole(env: Env, userId: string, cookbookId: string, min: BookRole): Promise<BookRole> {
  const m = await env.DB.prepare('SELECT role FROM cookbook_members WHERE cookbook_id = ? AND user_id = ?').bind(cookbookId, userId).first<{ role: BookRole }>();
  if (!m) throw new HttpError(404, 'not_found', 'Kochbuch nicht gefunden');
  if (RANK[m.role] < RANK[min]) throw new HttpError(403, 'forbidden', 'Dafür fehlen dir in diesem Kochbuch die Rechte');
  return m.role;
}

/** Rezept mit Rechteprüfung über das Kochbuch. */
export async function recipeFor(env: Env, userId: string, recipeId: string, min: BookRole): Promise<{ row: RecipeRow; role: BookRole }> {
  // Zugriff über das eigene Kochbuch des Rezepts oder über ein Kochbuch, in dem es zusätzlich liegt (beste Rolle gilt)
  const row = await env.DB.prepare(
    `SELECT r.*, m.role AS member_role FROM recipes r JOIN cookbook_members m ON m.user_id = ? AND (m.cookbook_id = r.cookbook_id OR m.cookbook_id IN (SELECT cookbook_id FROM recipe_links WHERE recipe_id = r.id))
     WHERE r.id = ? ORDER BY CASE m.role WHEN 'owner' THEN 0 WHEN 'editor' THEN 1 ELSE 2 END LIMIT 1`,
  ).bind(userId, recipeId).first<RecipeRow & { member_role: BookRole }>();
  if (!row) {
    // altes Rezept ohne Kochbuch: einmal einsortieren und erneut versuchen
    const legacy = await env.DB.prepare('SELECT 1 FROM recipes WHERE id = ? AND owner_id = ? AND cookbook_id IS NULL').bind(recipeId, userId).first();
    if (legacy) { await ensureCookbooks(env, userId); return recipeFor(env, userId, recipeId, min); }
    throw new HttpError(404, 'not_found', 'Rezept nicht gefunden');
  }
  if (RANK[row.member_role] < RANK[min]) throw new HttpError(403, 'forbidden', 'Dafür fehlen dir in diesem Kochbuch die Rechte');
  const { member_role, ...r } = row;
  return { row: r as RecipeRow, role: member_role };
}

export async function listCookbooks(env: Env, userId: string) {
  const { results } = await env.DB.prepare(
    `SELECT c.id, c.name, c.color, c.owner_id, m.role,
       (SELECT COUNT(*) FROM cookbook_members x WHERE x.cookbook_id = c.id) AS members,
       (SELECT COUNT(*) FROM recipes r WHERE r.cookbook_id = c.id) + (SELECT COUNT(*) FROM recipe_links k WHERE k.cookbook_id = c.id) AS recipes
     FROM cookbooks c JOIN cookbook_members m ON m.cookbook_id = c.id WHERE m.user_id = ? ORDER BY CASE WHEN c.owner_id = ? THEN 0 ELSE 1 END, c.created_at`,
  ).bind(userId, userId).all<{ id: string; name: string; color: string; owner_id: string; role: BookRole; members: number; recipes: number }>();
  return results.map((b) => ({ id: b.id, name: b.name, color: b.color, ownerId: b.owner_id, role: b.role, memberCount: b.members, recipeCount: b.recipes }));
}

/** Alles für die Bibliothek: Rezepte aller Kochbücher, Ordner, Tag-Farben. */
export async function library(env: Env, userId: string, lang = 'de') {
  await ensureCookbooks(env, userId, lang);
  const [cookbooks, recipes, folders, items, colors] = await Promise.all([
    listCookbooks(env, userId),
    env.DB.prepare(`SELECT r.* FROM recipes r WHERE r.cookbook_id IN (SELECT cookbook_id FROM cookbook_members WHERE user_id = ?)
      OR r.id IN (SELECT k.recipe_id FROM recipe_links k JOIN cookbook_members m ON m.cookbook_id = k.cookbook_id WHERE m.user_id = ?) ORDER BY r.updated_at DESC`).bind(userId, userId).all<RecipeRow>(),
    env.DB.prepare('SELECT f.* FROM recipe_folders f JOIN cookbook_members m ON m.cookbook_id = f.cookbook_id WHERE m.user_id = ? ORDER BY f.position, f.name').bind(userId).all<{ id: string; cookbook_id: string; name: string; position: number; rule: string | null }>(),
    env.DB.prepare('SELECT i.folder_id, i.recipe_id FROM recipe_folder_items i JOIN recipe_folders f ON f.id = i.folder_id JOIN cookbook_members m ON m.cookbook_id = f.cookbook_id WHERE m.user_id = ?').bind(userId).all<{ folder_id: string; recipe_id: string }>(),
    env.DB.prepare('SELECT t.* FROM recipe_tag_colors t JOIN cookbook_members m ON m.cookbook_id = t.cookbook_id WHERE m.user_id = ?').bind(userId).all<{ cookbook_id: string; name: string; color: string }>(),
  ]);
  const links = await env.DB.prepare('SELECT k.recipe_id, k.cookbook_id FROM recipe_links k JOIN cookbook_members m ON m.cookbook_id = k.cookbook_id WHERE m.user_id = ?').bind(userId).all<{ recipe_id: string; cookbook_id: string }>();
  const sharedIn = new Map<string, string[]>();
  for (const l of links.results) sharedIn.set(l.recipe_id, [...(sharedIn.get(l.recipe_id) ?? []), l.cookbook_id]);
  const byRecipe = new Map<string, string[]>();
  for (const i of items.results) byRecipe.set(i.recipe_id, [...(byRecipe.get(i.recipe_id) ?? []), i.folder_id]);
  return {
    cookbooks,
    recipes: recipes.results.map((r) => ({ ...serializeRecipe(r, { folderIds: byRecipe.get(r.id) }), sharedIn: sharedIn.get(r.id) ?? [] })),
    folders: folders.results.map((f) => ({ id: f.id, cookbookId: f.cookbook_id, name: f.name, position: f.position, rule: json<Record<string, unknown> | null>(f.rule, null), count: items.results.filter((i) => i.folder_id === f.id).length })),
    tagColors: colors.results.map((c) => ({ cookbookId: c.cookbook_id, name: c.name, color: c.color })),
  };
}

function rowValues(d: RecipeData) {
  return {
    title: d.title, description: d.description, servings: d.servings ?? 0, yield_text: d.yieldText, prep_min: d.prepMin, cook_min: d.cookMin, total_min: d.totalMin,
    ingredients: JSON.stringify(d.ingredients), instructions: d.steps.map((s) => s.replace(/\n+/g, ' ')).join('\n'), notes: d.notes, nutrition: JSON.stringify(d.nutrition),
    tags: JSON.stringify(d.tags), source_url: d.sourceUrl, source_name: d.sourceName, author: d.author, image_url: d.imageUrl, rating: d.rating, favorite: d.favorite ? 1 : 0,
  };
}

export async function createRecipe(env: Env, userId: string, cookbookId: string, input: Partial<RecipeData>, opts: { sourceUid?: string | null; imageId?: string | null } = {}): Promise<string> {
  await bookRole(env, userId, cookbookId, 'editor');
  const d = sanitizeRecipe(input);
  const v = rowValues(d);
  const id = randomId();
  const t = now();
  const cols = ['id', 'owner_id', 'cookbook_id', ...Object.keys(v), 'image_id', 'source_uid', 'created_at', 'updated_at'];
  await env.DB.prepare(`INSERT INTO recipes (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`)
    .bind(id, userId, cookbookId, ...Object.values(v), opts.imageId ?? null, opts.sourceUid?.slice(0, 120) ?? null, t, t).run();
  emit(env, 'recipe.created', { id, title: d.title, cookbookId }, bookAudience(env, cookbookId, userId));
  return id;
}

/** Teilaktualisierung: nur übergebene Felder ändern. */
export async function updateRecipe(env: Env, userId: string, id: string, patch: Partial<RecipeData>): Promise<void> {
  const { row } = await recipeFor(env, userId, id, 'editor');
  const current = serializeRecipe(row);
  const merged = sanitizeRecipe({ ...current, ...patch, servings: patch.servings !== undefined ? patch.servings : current.servings } as Partial<RecipeData>);
  const v = rowValues(merged);
  const keys = Object.keys(v) as Array<keyof typeof v>;
  await env.DB.prepare(`UPDATE recipes SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`).bind(...keys.map((k) => v[k]), now(), id).run();
  emit(env, 'recipe.updated', { id, title: merged.title, cookbookId: row.cookbook_id, before: { title: current.title } }, bookAudience(env, row.cookbook_id, row.owner_id));
}

export async function deleteRecipe(env: Env, userId: string, id: string): Promise<void> {
  const { row } = await recipeFor(env, userId, id, 'editor');
  await env.DB.batch([
    env.DB.prepare('UPDATE meal_plan SET recipe_id = NULL WHERE recipe_id = ?').bind(id),
    env.DB.prepare('DELETE FROM recipes WHERE id = ?').bind(id),
  ]);
  // Empfänger vorher ermitteln: nach dem Löschen ist das Rezept weg, das Kochbuch aber noch da
  const audience = await bookAudience(env, row.cookbook_id, row.owner_id)();
  emit(env, 'recipe.deleted', { id, title: row.title, cookbookId: row.cookbook_id }, audience);
  if (row.image_id) await deletePhoto(env, row.image_id);
}

export async function setFolders(env: Env, userId: string, recipeId: string, folderIds: string[]): Promise<void> {
  const { row } = await recipeFor(env, userId, recipeId, 'editor');
  const valid = folderIds.length
    ? (await env.DB.prepare(`SELECT id FROM recipe_folders WHERE cookbook_id = ? AND id IN (${folderIds.map(() => '?').join(',')})`).bind(row.cookbook_id, ...folderIds).all<{ id: string }>()).results.map((f) => f.id)
    : [];
  await env.DB.batch([
    env.DB.prepare('DELETE FROM recipe_folder_items WHERE recipe_id = ?').bind(recipeId),
    ...valid.map((f) => env.DB.prepare('INSERT OR IGNORE INTO recipe_folder_items (folder_id, recipe_id, added_at) VALUES (?, ?, ?)').bind(f, recipeId, now())),
  ]);
}

/** Ordner per Name finden oder anlegen (Import). */
export async function folderByName(env: Env, cookbookId: string, name: string): Promise<string> {
  const n = name.trim().slice(0, 60);
  const ex = await env.DB.prepare('SELECT id FROM recipe_folders WHERE cookbook_id = ? AND lower(name) = lower(?)').bind(cookbookId, n).first<{ id: string }>();
  if (ex) return ex.id;
  const id = randomId();
  const pos = await env.DB.prepare('SELECT COALESCE(MAX(position), 0) + 1 AS p FROM recipe_folders WHERE cookbook_id = ?').bind(cookbookId).first<{ p: number }>();
  await env.DB.prepare('INSERT INTO recipe_folders (id, cookbook_id, name, position, rule, created_at) VALUES (?, ?, ?, ?, NULL, ?)').bind(id, cookbookId, n, pos?.p ?? 1, now()).run();
  return id;
}

/** Beim Löschen eines Kontos: gemeinsame Kochbücher weitergeben, eigene Rezepte darin dem neuen Besitz zuordnen. */
export async function transferCookbooks(env: Env, userId: string): Promise<void> {
  const { results: owned } = await env.DB.prepare('SELECT id FROM cookbooks WHERE owner_id = ?').bind(userId).all<{ id: string }>();
  for (const b of owned) {
    const next = await env.DB.prepare("SELECT user_id FROM cookbook_members WHERE cookbook_id = ? AND user_id != ? ORDER BY CASE role WHEN 'owner' THEN 0 WHEN 'editor' THEN 1 ELSE 2 END, joined_at LIMIT 1").bind(b.id, userId).first<{ user_id: string }>();
    if (next) {
      await env.DB.batch([
        env.DB.prepare("UPDATE cookbook_members SET role = 'owner' WHERE cookbook_id = ? AND user_id = ?").bind(b.id, next.user_id),
        env.DB.prepare('UPDATE cookbooks SET owner_id = ? WHERE id = ?').bind(next.user_id, b.id),
      ]);
    } else {
      const imgs = await env.DB.prepare('SELECT image_id FROM recipes WHERE cookbook_id = ? AND image_id IS NOT NULL').bind(b.id).all<{ image_id: string }>();
      await env.DB.batch([env.DB.prepare('DELETE FROM recipes WHERE cookbook_id = ?').bind(b.id), env.DB.prepare('DELETE FROM cookbooks WHERE id = ?').bind(b.id)]);
      for (const i of imgs.results) await deletePhoto(env, i.image_id);
    }
  }
  // Rezepte, die diese Person in fremden Kochbüchern angelegt hat, bleiben dort (samt Bild)
  await env.DB.batch([
    env.DB.prepare('UPDATE photos SET user_id = (SELECT c.owner_id FROM recipes r JOIN cookbooks c ON c.id = r.cookbook_id WHERE r.image_id = photos.id) WHERE user_id = ? AND id IN (SELECT image_id FROM recipes r JOIN cookbooks c ON c.id = r.cookbook_id WHERE c.owner_id != ? AND r.image_id IS NOT NULL)').bind(userId, userId),
    env.DB.prepare('UPDATE recipes SET owner_id = (SELECT owner_id FROM cookbooks c WHERE c.id = recipes.cookbook_id) WHERE owner_id = ? AND cookbook_id IN (SELECT id FROM cookbooks WHERE owner_id != ?)').bind(userId, userId),
  ]);
}
