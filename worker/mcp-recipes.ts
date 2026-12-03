// MCP-Werkzeuge für Rezepte, Kochbücher, Ordner und Essensplan.
import type { Context } from 'hono';
import type { AppEnv, AuthInfo } from './env';
import { HttpError, baseUrl, now, randomId } from './util';
import { importAny } from './social';
import { recordUsage } from './aiusage';
import { bookRole, createRecipe, deleteRecipe, ensureCookbooks, folderByName, library, listCookbooks, recipeFor, serializeRecipe, setFolders, updateRecipe } from './recipebook';
import { adoptImage, recipeToList } from './routes/recipes';
import { parseRecipeText } from '../shared/recipe/textimport';
import { formatIngredient, parseIngredient } from '../shared/recipe/ingredient';
import { recipeToMarkdown, recipeToText } from '../shared/recipe/export';
import { matchQuery, matchRule, score, sortRecipes, type FolderRule } from '../shared/recipe/search';
import { structureSteps } from '../shared/recipe/steps';
import { totalTime, type RecipeData } from '../shared/recipe/model';
import type { UnitSystem } from '../shared/recipe/units';
import { storePhoto } from './photos';
import { bookAudience, emit, mealPayload } from './extensions';
import { type McpTool, arr, defined, fromBase64, num, obj, rest, str } from './mcp-kit';

const enc = encodeURIComponent;


const recipeProps = {
  title: str('Titel'),
  description: str('Kurze Beschreibung (optional)'),
  servings: num('Portionen, auf die sich die Mengen beziehen'),
  yield_text: str('Ergibt, wenn keine Portionen passen, z. B. "1 Blech" oder "24 Stück"'),
  prep_minutes: num('Vorbereitungszeit in Minuten'),
  cook_minutes: num('Koch-/Backzeit in Minuten'),
  total_minutes: num('Gesamtzeit inkl. Ruhezeit in Minuten (nur wenn abweichend)'),
  ingredients: arr('Zutaten, eine pro Eintrag, Menge zuerst ("200 g Mehl", "2 EL Olivenöl, extra"). Zwischenüberschriften als "# Für den Teig".'),
  steps: arr('Zubereitungsschritte, einer pro Eintrag, ohne Nummer. Abschnitte als "# Soße". Zeiten und Temperaturen ausschreiben ("10 Minuten", "180 °C"), dann erkennt der Kochmodus Timer.'),
  notes: str('Notizen, Tipps, Varianten'),
  tags: arr('Schlagwörter, z. B. "Vegetarisch", "Schnell"'),
  nutrition: { type: 'object', description: 'Nährwerte pro Portion als Text', properties: { calories: str('z. B. "480 kcal"'), protein: str(''), fat: str(''), carbs: str(''), sugar: str(''), fiber: str(''), salt: str('') } },
  source_url: str('Adresse der Quelle'),
  source_name: str('Name der Quelle (Buch, Website, Person)'),
  image_url: str('Adresse eines Fotos (wird übernommen)'),
  rating: num('Bewertung 0–5'),
  favorite: { type: 'boolean', description: 'Favorit' },
};

function dataFrom(args: any): Partial<RecipeData> {
  const out: Partial<RecipeData> = {};
  const map: Array<[string, keyof RecipeData]> = [['title', 'title'], ['description', 'description'], ['servings', 'servings'], ['yield_text', 'yieldText'], ['prep_minutes', 'prepMin'], ['cook_minutes', 'cookMin'], ['total_minutes', 'totalMin'], ['ingredients', 'ingredients'], ['steps', 'steps'], ['notes', 'notes'], ['tags', 'tags'], ['nutrition', 'nutrition'], ['source_url', 'sourceUrl'], ['source_name', 'sourceName'], ['rating', 'rating'], ['favorite', 'favorite']];
  for (const [from, to] of map) if (args[from] !== undefined) (out as any)[to] = args[from];
  if (typeof out.ingredients === 'string') out.ingredients = (out.ingredients as unknown as string).split('\n');
  if (typeof out.steps === 'string') out.steps = (out.steps as unknown as string).split('\n');
  if (typeof out.tags === 'string') out.tags = (out.tags as unknown as string).split(',');
  return out;
}

function brief(r: ReturnType<typeof serializeRecipe>, folders: Array<{ id: string; name: string }>) {
  return { id: r.id, title: r.title, cookbook_id: r.cookbookId, servings: r.servings, minutes: totalTime(r), tags: r.tags, rating: r.rating, favorite: r.favorite, cooked: r.cookedCount, folders: folders.filter((f) => r.folderIds.includes(f.id)).map((f) => f.name), ingredients: r.ingredients.length, source: r.sourceName || null };
}

async function saveImage(c: Context<AppEnv>, a: AuthInfo, id: string, args: any): Promise<string | null> {
  if (args.image_base64) {
    const b = Uint8Array.from(atob(String(args.image_base64).replace(/^data:[^,]+,/, '')), (ch) => ch.charCodeAt(0));
    const pid = await storePhoto(c.env, a.user.id, b, 1_200_000);
    await c.env.DB.prepare('UPDATE recipes SET image_id = ?, updated_at = ? WHERE id = ?').bind(pid, now(), id).run();
    return 'gespeichert';
  }
  if (args.image_url) return (await adoptImage(c.env, a.user.id, id, String(args.image_url))).stored ? 'gespeichert' : 'verlinkt (zu groß zum Speichern)';
  return null;
}

export const recipeTools: McpTool[] = [
  {
    name: 'list_cookbooks',
    title: 'Kochbücher',
    description: 'Kochbücher (Rezeptsammlungen) des Kontos, eigene und gemeinsame, mit Rolle und Anzahl Rezepte.',
    inputSchema: { type: 'object', properties: {} },
    scope: 'read',
    run: async (a, _args, c) => { await ensureCookbooks(c.env, a.user.id, a.user.lang); return { cookbooks: await listCookbooks(c.env, a.user.id) }; },
  },
  {
    name: 'list_recipes',
    title: 'Rezepte suchen',
    description: 'Rezepte suchen und filtern. query durchsucht Titel, Zutaten, Tags und Notizen (Groß/klein und Akzente egal, "Phrase" in Anführungszeichen, -wort schließt aus). Ohne Filter: die zuletzt geänderten.',
    inputSchema: { type: 'object', properties: { query: str('Suchtext, z. B. "Linsen -Kokos"'), tag: str('nur mit diesem Tag'), folder: str('Ordnername'), cookbook_id: str('nur dieses Kochbuch'), favorites: { type: 'boolean' }, max_minutes: num('höchstens so viele Minuten Gesamtzeit'), sort: { type: 'string', enum: ['recent', 'title', 'cooked', 'lastCooked', 'time', 'rating', 'added'] }, limit: num('Anzahl (Standard 50, max 300)') } },
    scope: 'read',
    run: async (a, args, c) => {
      const lib = await library(c.env, a.user.id, a.user.lang);
      let list = lib.recipes;
      if (args.cookbook_id) list = list.filter((r) => r.cookbookId === args.cookbook_id);
      if (args.folder) {
        const f = lib.folders.find((x) => x.name.toLowerCase() === String(args.folder).toLowerCase());
        if (!f) throw new HttpError(404, 'not_found', `Ordner „${args.folder}“ nicht gefunden`);
        list = list.filter((r) => (f.rule ? f.cookbookId === r.cookbookId && matchRule(r, f.rule as FolderRule) : r.folderIds.includes(f.id)));
      }
      const rule: FolderRule = { tags: args.tag ? [String(args.tag)] : undefined, favorite: args.favorites || undefined, maxMinutes: args.max_minutes ? Number(args.max_minutes) : undefined };
      list = list.filter((r) => matchRule(r, rule) && matchQuery(r, String(args.query ?? '')));
      list = args.query && !args.sort ? [...list].sort((x, y) => score(y, String(args.query)) - score(x, String(args.query))) : sortRecipes(list, args.sort ?? 'recent', a.user.lang);
      return { total: list.length, recipes: list.slice(0, Math.min(Number(args.limit) || 50, 300)).map((r) => brief(r, lib.folders)) };
    },
  },
  {
    name: 'get_recipe',
    title: 'Rezept lesen',
    description: 'Ein Rezept vollständig: Zutaten (optional auf Portionen skaliert und in metrisch/US umgerechnet), Schritte, Notizen, Nährwerte, Ordner, Kochverlauf.',
    inputSchema: { type: 'object', properties: { recipe_id: str('ID des Rezepts'), servings: num('auf diese Portionen skalieren'), units: { type: 'string', enum: ['original', 'metric', 'us'] } }, required: ['recipe_id'] },
    scope: 'read',
    run: async (a, args, c) => {
      const { row, role } = await recipeFor(c.env, a.user.id, String(args.recipe_id), 'viewer');
      const r = serializeRecipe(row);
      const factor = args.servings && r.servings ? Number(args.servings) / r.servings : 1;
      const system = (args.units ?? 'original') as UnitSystem;
      const cooks = await c.env.DB.prepare('SELECT cooked_at, note FROM recipe_cooks WHERE recipe_id = ? ORDER BY cooked_at DESC LIMIT 10').bind(row.id).all<{ cooked_at: number; note: string }>();
      return {
        ...r, role, image: r.image ? (r.image.startsWith('/') ? baseUrl(c.req.raw, c.env) + r.image : r.image) : null,
        scaledServings: args.servings ? Number(args.servings) : r.servings,
        ingredientsScaled: r.ingredients.map((l) => { const ing = parseIngredient(l); if (ing.section) return `# ${ing.section}`; const f = formatIngredient(ing, { factor, system, lang: a.user.lang === 'en' ? 'en' : 'de' }); return [f.quantity, f.name].filter(Boolean).join(' ') + (f.note ? `, ${f.note}` : ''); }),
        stepsNumbered: structureSteps(r.steps),
        cookLog: cooks.results.map((k) => ({ at: new Date(k.cooked_at).toISOString(), note: k.note })),
      };
    },
  },
  {
    name: 'create_recipe',
    title: 'Rezept anlegen',
    description: 'Rezept anlegen, z. B. aus einem Foto, PDF, Kochbuch oder Gespräch. Zutaten und Schritte als Listen; Abschnitte mit "# Name". Optional Bild per image_url oder image_base64 (JPEG/PNG/WebP, max. 1,2 MB) und Ordner per Name.',
    inputSchema: { type: 'object', properties: { ...recipeProps, cookbook_id: str('Kochbuch (Standard: das eigene)'), folders: arr('Ordnernamen (werden bei Bedarf angelegt)'), image_base64: str('Foto als Base64') }, required: ['title', 'ingredients', 'steps'] },
    scope: 'write',
    run: async (a, args, c) => {
      const book = args.cookbook_id ? String(args.cookbook_id) : await ensureCookbooks(c.env, a.user.id, a.user.lang);
      const id = await createRecipe(c.env, a.user.id, book, dataFrom(args));
      if (Array.isArray(args.folders) && args.folders.length) await setFolders(c.env, a.user.id, id, await Promise.all(args.folders.slice(0, 20).map((f: unknown) => folderByName(c.env, book, String(f)))));
      const image = await saveImage(c, a, id, args);
      return { id, url: `${baseUrl(c.req.raw, c.env)}/recipes/${id}`, image };
    },
  },
  {
    name: 'update_recipe',
    title: 'Rezept ändern',
    description: 'Rezept ändern. Nur übergebene Felder werden ersetzt (ingredients/steps ersetzen die ganze Liste). folders setzt die Ordner neu.',
    inputSchema: { type: 'object', properties: { recipe_id: str('ID des Rezepts'), ...recipeProps, folders: arr('Ordnernamen'), image_base64: str('Foto als Base64') }, required: ['recipe_id'] },
    scope: 'write',
    run: async (a, args, c) => {
      const id = String(args.recipe_id);
      const data = dataFrom(args);
      if (Object.keys(data).length) await updateRecipe(c.env, a.user.id, id, data);
      if (Array.isArray(args.folders)) {
        const { row } = await recipeFor(c.env, a.user.id, id, 'editor');
        await setFolders(c.env, a.user.id, id, await Promise.all(args.folders.slice(0, 20).map((f: unknown) => folderByName(c.env, row.cookbook_id!, String(f)))));
      }
      const image = await saveImage(c, a, id, args);
      return { ok: true, image };
    },
  },
  {
    name: 'delete_recipe',
    destructive: true,
    title: 'Rezept löschen',
    description: 'Rezept endgültig löschen.',
    inputSchema: { type: 'object', properties: { recipe_id: str('ID des Rezepts') }, required: ['recipe_id'] },
    scope: 'write',
    run: async (a, args, c) => { await deleteRecipe(c.env, a.user.id, String(args.recipe_id)); return { ok: true }; },
  },
  {
    name: 'import_recipe',
    openWorld: true,
    title: 'Rezept importieren',
    description: 'Rezept von einer Webseite oder aus einem Social-Media-Beitrag (Instagram, TikTok, YouTube, Pinterest, Facebook, Threads, X: liest die Beschreibung) lesen und speichern, samt Foto. Blockiert die Seite automatische Abrufe, den Text selbst lesen und create_recipe nutzen.',
    inputSchema: { type: 'object', properties: { url: str('Adresse der Rezeptseite oder des Beitrags'), cookbook_id: str('Kochbuch (optional)'), folders: arr('Ordnernamen (optional)') }, required: ['url'] },
    scope: 'write',
    run: async (a, args, c) => {
      const meter = { neurons: 0 };
      let r;
      try { r = await importAny(c.env, String(args.url), meter); } finally { await recordUsage(c.env, a.user.id, 'import', meter.neurons, meter.neurons ? 1 : 0); }
      if (!r.ingredients.length && !r.steps.length) throw new HttpError(422, 'no_recipe', 'Auf der Seite wurde kein Rezept (weder Zutaten noch Schritte) erkannt, deshalb wurde nichts gespeichert. Den Text selbst lesen und import_recipe_text oder create_recipe nutzen.');
      const book = args.cookbook_id ? String(args.cookbook_id) : await ensureCookbooks(c.env, a.user.id, a.user.lang);
      const id = await createRecipe(c.env, a.user.id, book, r);
      if (Array.isArray(args.folders) && args.folders.length) await setFolders(c.env, a.user.id, id, await Promise.all(args.folders.map((f: unknown) => folderByName(c.env, book, String(f)))));
      const image = r.images[0] ? (await adoptImage(c.env, a.user.id, id, r.images[0])).stored : false;
      return { id, title: r.title, servings: r.servings, ingredients: r.ingredients, steps: r.steps.length, image, url: `${baseUrl(c.req.raw, c.env)}/recipes/${id}` };
    },
  },
  {
    name: 'import_recipe_text',
    title: 'Rezept aus Text',
    description: 'Rezept aus freiem Text oder Markdown anlegen (Überschriften wie „Zutaten“/„Zubereitung“ werden erkannt). Für strukturierte Daten besser create_recipe.',
    inputSchema: { type: 'object', properties: { text: str('Rezepttext'), cookbook_id: str('Kochbuch (optional)') }, required: ['text'] },
    scope: 'write',
    run: async (a, args, c) => {
      const r = parseRecipeText(String(args.text).slice(0, 100_000));
      if (!r.ingredients.length && !r.steps.length) throw new HttpError(422, 'no_recipe', 'Im Text wurden weder Zutaten noch Schritte erkannt.');
      const book = args.cookbook_id ? String(args.cookbook_id) : await ensureCookbooks(c.env, a.user.id, a.user.lang);
      const id = await createRecipe(c.env, a.user.id, book, r);
      return { id, title: r.title, ingredients: r.ingredients, steps: r.steps };
    },
  },
  {
    name: 'add_recipe_to_list',
    title: 'Zutaten auf die Liste',
    description: 'Zutaten eines Rezepts (auf Portionen skaliert) auf eine Einkaufsliste setzen. only: Zeilennummern (0-basiert) der Zutaten, sonst alle.',
    inputSchema: { type: 'object', properties: { recipe_id: str('ID des Rezepts'), list_id: str('ID der Liste'), servings: num('gewünschte Portionen'), only: { type: 'array', items: { type: 'number' } } }, required: ['recipe_id', 'list_id'] },
    scope: 'write',
    run: async (a, args, c) => {
      const items = await recipeToList(c.env, a.user, String(args.recipe_id), String(args.list_id), args.servings ? Number(args.servings) : undefined, Array.isArray(args.only) ? args.only.map(Number) : undefined);
      return { added: items.map((i) => `${i.name}${i.spec ? ` (${i.spec})` : ''}`) };
    },
  },
  {
    name: 'export_recipe',
    title: 'Rezept exportieren',
    description: 'Rezept als Markdown (mit Kopfdaten) oder als Text zum Teilen, optional skaliert und umgerechnet.',
    inputSchema: { type: 'object', properties: { recipe_id: str('ID des Rezepts'), format: { type: 'string', enum: ['markdown', 'text'] }, servings: num('Portionen'), units: { type: 'string', enum: ['original', 'metric', 'us'] } }, required: ['recipe_id'] },
    scope: 'read',
    run: async (a, args, c) => {
      const { row } = await recipeFor(c.env, a.user.id, String(args.recipe_id), 'viewer');
      const r = serializeRecipe(row) as unknown as RecipeData;
      const o = { servings: args.servings ? Number(args.servings) : undefined, system: (args.units ?? 'original') as UnitSystem, lang: (a.user.lang === 'en' ? 'en' : 'de') as 'de' | 'en' };
      return { content: args.format === 'text' ? recipeToText(r, o) : recipeToMarkdown(r, o) };
    },
  },
  {
    name: 'share_recipe',
    title: 'Rezept teilen',
    description: 'Öffentlichen Link zu einem Rezept erstellen (ohne Konto lesbar, jederzeit widerrufbar) oder mit revoke=true widerrufen.',
    inputSchema: { type: 'object', properties: { recipe_id: str('ID des Rezepts'), revoke: { type: 'boolean' } }, required: ['recipe_id'] },
    scope: 'write',
    run: async (a, args, c) => {
      const { row } = await recipeFor(c.env, a.user.id, String(args.recipe_id), 'editor');
      if (args.revoke) { await c.env.DB.prepare('DELETE FROM recipe_shares WHERE recipe_id = ?').bind(row.id).run(); return { revoked: true }; }
      let s = await c.env.DB.prepare('SELECT token FROM recipe_shares WHERE recipe_id = ?').bind(row.id).first<{ token: string }>();
      if (!s) { s = { token: randomId(22) }; await c.env.DB.prepare('INSERT INTO recipe_shares (token, recipe_id, created_by, created_at) VALUES (?, ?, ?, ?)').bind(s.token, row.id, a.user.id, now()).run(); }
      return { url: `${baseUrl(c.req.raw, c.env)}/r/${s.token}` };
    },
  },
  {
    name: 'list_recipe_folders',
    title: 'Rezeptordner',
    description: 'Ordner aller Kochbücher, mit Anzahl Rezepte. Intelligente Ordner haben eine Regel (Tags, Zeit, Bewertung, Favorit, Suche).',
    inputSchema: { type: 'object', properties: {} },
    scope: 'read',
    run: async (a, _args, c) => {
      const lib = await library(c.env, a.user.id, a.user.lang);
      return { folders: lib.folders.map((f) => ({ ...f, count: f.rule ? lib.recipes.filter((r) => r.cookbookId === f.cookbookId && matchRule(r, f.rule as FolderRule)).length : f.count })) };
    },
  },
  {
    name: 'create_recipe_folder',
    title: 'Ordner anlegen',
    description: 'Ordner anlegen. Mit rule entsteht ein intelligenter Ordner, z. B. {"tags":["Vegetarisch"],"maxMinutes":30}. Felder: tags, anyTags, maxMinutes, minRating, favorite, query, notCookedDays, neverCooked.',
    inputSchema: { type: 'object', properties: { name: str('Name'), cookbook_id: str('Kochbuch (optional)'), rule: { type: 'object' } }, required: ['name'] },
    scope: 'write',
    run: async (a, args, c) => {
      const book = args.cookbook_id ? String(args.cookbook_id) : await ensureCookbooks(c.env, a.user.id, a.user.lang);
      await bookRole(c.env, a.user.id, book, 'editor');
      const id = await folderByName(c.env, book, String(args.name));
      if (args.rule && typeof args.rule === 'object') await c.env.DB.prepare('UPDATE recipe_folders SET rule = ? WHERE id = ?').bind(JSON.stringify(args.rule).slice(0, 2000), id).run();
      return { id };
    },
  },
  {
    name: 'plan_meal',
    title: 'Essen einplanen',
    description: 'Essen in den Essensplan eintragen (Rezept oder freier Text). Einträge aus gemeinsamen Kochbüchern sehen alle Mitglieder.',
    inputSchema: { type: 'object', properties: { day: str('Datum JJJJ-MM-TT'), recipe_id: str('Rezept (optional)'), title: str('freier Titel, wenn kein Rezept'), slot: { type: 'string', enum: ['breakfast', 'lunch', 'dinner', 'snack'] }, servings: num('Portionen'), note: str('Notiz') }, required: ['day'] },
    scope: 'write',
    run: async (a, args, c) => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(args.day))) throw new HttpError(400, 'validation', 'Datum als JJJJ-MM-TT');
      let title = args.title ? String(args.title).slice(0, 200) : '';
      let book: string | null = null;
      if (args.recipe_id) { const { row } = await recipeFor(c.env, a.user.id, String(args.recipe_id), 'viewer'); title ||= row.title; book = row.cookbook_id; }
      if (!title) throw new HttpError(400, 'validation', 'Rezept oder Titel angeben');
      const id = randomId();
      await c.env.DB.prepare('INSERT INTO meal_plan (id, user_id, day, slot, recipe_id, title, servings, created_at, cookbook_id, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(id, a.user.id, args.day, ['breakfast', 'lunch', 'dinner', 'snack'].includes(args.slot) ? args.slot : 'dinner', args.recipe_id ?? null, title, Math.max(1, Math.min(999, Number(args.servings) || 2)), now(), book, String(args.note ?? '').slice(0, 300)).run();
      const row = await c.env.DB.prepare('SELECT * FROM meal_plan WHERE id = ?').bind(id).first<any>();
      if (row) emit(c.env, 'mealplan.created', mealPayload(row), bookAudience(c.env, book, a.user.id));
      return { id };
    },
  },
  {
    name: 'get_meal_plan',
    title: 'Essensplan lesen',
    description: 'Essensplan für einen Zeitraum (eigene und gemeinsame Einträge).',
    inputSchema: { type: 'object', properties: { from: str('JJJJ-MM-TT'), to: str('JJJJ-MM-TT') }, required: ['from', 'to'] },
    scope: 'read',
    run: async (a, args, c) => {
      const { results } = await c.env.DB.prepare('SELECT id, day, slot, recipe_id, title, servings, note FROM meal_plan WHERE day >= ? AND day <= ? AND (user_id = ? OR cookbook_id IN (SELECT cookbook_id FROM cookbook_members WHERE user_id = ?)) ORDER BY day').bind(String(args.from), String(args.to), a.user.id, a.user.id).all();
      return { entries: results };
    },
  },
  {
    name: 'log_cooked',
    title: 'Als gekocht vermerken',
    description: 'Vermerken, dass ein Rezept gekocht wurde (Kochverlauf), optional mit Notiz und Bewertung 1–5.',
    inputSchema: { type: 'object', properties: { recipe_id: str('ID des Rezepts'), note: str('Notiz'), rating: num('Bewertung 1–5') }, required: ['recipe_id'] },
    scope: 'write',
    run: async (a, args, c) => {
      const { row } = await recipeFor(c.env, a.user.id, String(args.recipe_id), 'viewer');
      const rating = Math.round(Number(args.rating));
      await c.env.DB.batch([
        c.env.DB.prepare('INSERT INTO recipe_cooks (id, recipe_id, user_id, servings, note, cooked_at) VALUES (?, ?, ?, NULL, ?, ?)').bind(randomId(), row.id, a.user.id, String(args.note ?? '').slice(0, 1000), now()),
        rating >= 1 && rating <= 5
          ? c.env.DB.prepare('UPDATE recipes SET cooked_count = cooked_count + 1, last_cooked_at = ?, rating = ? WHERE id = ?').bind(now(), rating, row.id)
          : c.env.DB.prepare('UPDATE recipes SET cooked_count = cooked_count + 1, last_cooked_at = ? WHERE id = ?').bind(now(), row.id),
      ]);
      return { ok: true };
    },
  },
  {
    name: 'duplicate_recipe', title: 'Rezept duplizieren',
    description: 'Kopie eines Rezepts anlegen, z. B. als Ausgangspunkt für eine Variante oder in einem anderen Kochbuch.',
    inputSchema: obj({ recipe_id: str('ID des Rezepts'), title: str('Titel der Kopie (optional)'), cookbook_id: str('Ziel-Kochbuch (optional)') }, ['recipe_id']), scope: 'write',
    run: async (_a, args, c) => rest(c, 'POST', `/api/recipes/${enc(args.recipe_id)}/duplicate`, defined({ title: args.title, cookbookId: args.cookbook_id })),
  },
  {
    name: 'move_recipe', title: 'Rezept verschieben',
    description: 'Rezept in ein anderes Kochbuch verschieben (z. B. ins gemeinsame Familienkochbuch). cookbook_id aus list_cookbooks.',
    inputSchema: obj({ recipe_id: str('ID des Rezepts'), cookbook_id: str('Ziel-Kochbuch') }, ['recipe_id', 'cookbook_id']), scope: 'write',
    run: async (_a, args, c) => rest(c, 'POST', `/api/recipes/${enc(args.recipe_id)}/move`, { cookbookId: String(args.cookbook_id) }),
  },
  {
    name: 'translate_recipe', title: 'Rezept übersetzen',
    description: 'Rezept mit der Kiepe-KI ins Deutsche oder Englische übersetzen. Speichert nichts; zum Übernehmen update_recipe oder create_recipe nutzen. Du kannst auch selbst übersetzen und direkt speichern.',
    inputSchema: obj({ recipe_id: str('ID des Rezepts'), lang: { type: 'string', enum: ['de', 'en'] } }, ['recipe_id', 'lang']), scope: 'write',
    run: async (_a, args, c) => rest(c, 'POST', `/api/recipes/${enc(args.recipe_id)}/translate`, { lang: args.lang === 'en' ? 'en' : 'de' }),
  },
  {
    name: 'estimate_nutrition', title: 'Nährwerte schätzen',
    description: 'Nährwerte pro Portion mit der Kiepe-KI schätzen und im Rezept speichern (überschreibt vorhandene). Eigene Werte lieber mit update_recipe (nutrition) setzen.',
    inputSchema: obj({ recipe_id: str('ID des Rezepts') }, ['recipe_id']), scope: 'write',
    run: async (_a, args, c) => rest(c, 'POST', `/api/recipes/${enc(args.recipe_id)}/nutrition`, {}),
  },
  {
    name: 'rename_recipe_tag', title: 'Schlagwort umbenennen',
    description: 'Schlagwort in allen Rezepten eines Kochbuchs umbenennen oder mit to=null entfernen.',
    inputSchema: obj({ from: str('bisheriges Schlagwort'), to: { type: ['string', 'null'], description: 'neues Schlagwort, null entfernt es' }, cookbook_id: str('Kochbuch (Standard: eigenes)') }, ['from', 'to']), scope: 'write',
    run: async (a, args, c) => rest(c, 'POST', '/api/recipe-tags/rename', { cookbookId: args.cookbook_id ? String(args.cookbook_id) : await ensureCookbooks(c.env, a.user.id, a.user.lang), from: String(args.from), to: args.to == null || args.to === '' ? null : String(args.to) }),
  },
  {
    name: 'get_recipe_comments', title: 'Kommentare lesen',
    description: 'Kommentare zu einem Rezept (z. B. Anmerkungen anderer Mitglieder eines gemeinsamen Kochbuchs).',
    inputSchema: obj({ recipe_id: str('ID des Rezepts') }, ['recipe_id']), scope: 'read',
    run: async (_a, args, c) => ({ comments: (await rest(c, 'GET', `/api/recipes/${enc(args.recipe_id)}`)).comments ?? [] }),
  },
  {
    name: 'add_recipe_comment', title: 'Kommentar schreiben',
    description: 'Kommentar zu einem Rezept schreiben (sehen alle, die das Kochbuch sehen).',
    inputSchema: obj({ recipe_id: str('ID des Rezepts'), text: str('Text') }, ['recipe_id', 'text']), scope: 'write',
    run: async (_a, args, c) => rest(c, 'POST', `/api/recipes/${enc(args.recipe_id)}/comments`, { text: String(args.text).slice(0, 2000) }),
  },
  {
    name: 'delete_recipe_comment', title: 'Kommentar löschen',
    description: 'Eigenen Kommentar löschen (ID aus get_recipe_comments).',
    inputSchema: obj({ comment_id: str('ID des Kommentars') }, ['comment_id']), scope: 'write', destructive: true,
    run: async (_a, args, c) => rest(c, 'DELETE', `/api/recipe-comments/${enc(args.comment_id)}`),
  },
  {
    name: 'add_recipe_photo', title: 'Weiteres Foto',
    description: 'Weiteres Foto zu einem Rezept hinzufügen (Galerie), optional einem Schritt zugeordnet. Das Hauptbild setzen create_recipe/update_recipe (image_url, image_base64).',
    inputSchema: obj({ recipe_id: str('ID des Rezepts'), image_base64: str('JPEG/PNG/WebP als Base64, höchstens 1,2 MB'), step: num('Schritt (ab 1, optional)') }, ['recipe_id', 'image_base64']), scope: 'write',
    run: async (_a, args, c) => rest(c, 'POST', `/api/recipes/${enc(args.recipe_id)}/photos`, fromBase64(String(args.image_base64)), { step: Number(args.step) > 0 ? Math.round(Number(args.step)) : undefined }),
  },
  {
    name: 'list_cookbook_members', title: 'Kochbuch-Mitglieder',
    description: 'Wer ein Kochbuch mitnutzt (mit Rolle) und welche Einladungslinks offen sind.',
    inputSchema: obj({ cookbook_id: str('ID des Kochbuchs') }, ['cookbook_id']), scope: 'read',
    run: async (_a, args, c) => rest(c, 'GET', `/api/cookbooks/${enc(args.cookbook_id)}/members`),
  },
  {
    name: 'invite_to_cookbook', title: 'Zum Kochbuch einladen',
    description: 'Einladungslink zu einem Kochbuch erstellen (zum Weitergeben). role editor darf Rezepte ändern, viewer nur lesen. Nur auf ausdrücklichen Wunsch.',
    inputSchema: obj({ cookbook_id: str('ID des Kochbuchs'), role: { type: 'string', enum: ['editor', 'viewer'] }, days: num('gültig für Tage (Standard 14)') }, ['cookbook_id']), scope: 'write',
    run: async (_a, args, c) => rest(c, 'POST', `/api/cookbooks/${enc(args.cookbook_id)}/invites`, defined({ role: args.role === 'viewer' ? 'viewer' : 'editor', days: args.days ? Math.round(Number(args.days)) : undefined })),
  },
];

export const RECIPE_INSTRUCTIONS = 'Rezepte: list_recipes sucht, get_recipe liefert alles (auch skaliert), create_recipe legt aus Fotos, PDFs oder Texten strukturierte Rezepte an (Zutaten mit Menge zuerst, Abschnitte als "# Name"), import_recipe holt Webseiten samt Foto.';
