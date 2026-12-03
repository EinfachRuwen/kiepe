// MCP-Werkzeuge für den Alltag: Heute, Essensplan (ändern, löschen, auf die Liste, Vorschläge), Saison, „Was kann ich kochen?“.
import type { Context } from 'hono';
import type { AppEnv, AuthInfo } from './env';
import { serializeRecipe } from './recipebook';
import { normalize } from '../shared/normalize';
import { availability, cmpAvailability, seasonCounts, suggestForDays, type SuggestRecipe } from '../shared/recipe/suggest';
import { parseIngredient, type Ingredient } from '../shared/recipe/ingredient';
import { makeIngredientImageMatcher } from '../shared/recipe/ingredient-image';
import { seasonName, seasonalNow } from '../shared/seasons';
import { type McpTool, defined, num, obj, rest, str, DAY } from './mcp-kit';

const enc = encodeURIComponent;
const SLOT = { type: 'string', enum: ['breakfast', 'lunch', 'dinner', 'snack'] };
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (day: string, n: number) => ymd(new Date(Date.parse(`${day}T12:00:00Z`) + n * 864e5));
const isDay = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);

let idOfCache: ((name: string) => string | null) | null = null;
/** Zutatenname → Zutaten-ID (für Saison und „Sahne = Schlagsahne“); die große Begriffstabelle wird erst bei Bedarf geladen. */
async function ingredientId(): Promise<(name: string) => string | null> {
  if (!idOfCache) {
    const { INGREDIENT_TERMS } = await import('../shared/recipe/ingredient-images.generated');
    const m = makeIngredientImageMatcher(INGREDIENT_TERMS);
    idOfCache = (name) => m(name.replace(/\[\[|\]\]/g, ''));
  }
  return idOfCache;
}

type R = ReturnType<typeof serializeRecipe>;
async function myRecipes(c: Context<AppEnv>, a: AuthInfo): Promise<R[]> {
  const { results } = await c.env.DB.prepare('SELECT * FROM recipes WHERE cookbook_id IN (SELECT cookbook_id FROM cookbook_members WHERE user_id = ?) LIMIT 3000').bind(a.user.id).all<any>();
  return results.map((r) => serializeRecipe(r));
}

const BOUGHT_MS = 4 * 864e5;
/** „Habe ich da?“ wie in der App: Vorrat mit Bestand genug/voll und in den letzten 4 Tagen Gekauftes. */
async function haveFn(c: Context<AppEnv>, a: AuthInfo, idOf: (n: string) => string | null): Promise<(ing: Ingredient) => boolean> {
  const { results } = await c.env.DB.prepare(
    `SELECT i.name FROM list_items i JOIN lists l ON l.id = i.list_id JOIN list_members m ON m.list_id = l.id
     WHERE m.user_id = ? AND ((l.kind = 'pantry' AND COALESCE(i.stock, 2) >= 2) OR (l.kind != 'pantry' AND i.status = 'done' AND i.done_at > ?))`,
  ).bind(a.user.id, Date.now() - BOUGHT_MS).all<{ name: string }>();
  const names = new Set(results.map((r) => normalize(r.name)));
  const ids = new Set(results.map((r) => idOf(r.name)).filter(Boolean));
  return (ing) => {
    if (ing.section) return false;
    const n = ing.name.replace(/\[\[|\]\]/g, '');
    if (names.has(normalize(n))) return true;
    const id = idOf(n);
    return !!id && ids.has(id);
  };
}

const short = (r: R) => ({ id: r.id, title: r.title, minutes: r.totalMin ?? ((r.prepMin ?? 0) + (r.cookMin ?? 0) || null), rating: r.rating, favorite: r.favorite, tags: r.tags });

export const planTools: McpTool[] = [
  {
    name: 'get_today', title: 'Heute',
    description: 'Alles für heute in einem Aufruf, wie der Heute-Bildschirm: Gericht des Abends (oder Vorschläge), Vorbereitung für morgen, Einkaufsstand der Listen, bald fällige Artikel. Antwort auf „Was steht heute an?“.',
    inputSchema: obj({ day: str('anderer Tag JJJJ-MM-TT (optional)') }), scope: 'read',
    run: async (_a, args, c) => rest(c, 'GET', '/api/today', undefined, { day: isDay(args.day) ? args.day : undefined }),
  },
  {
    name: 'update_meal', title: 'Plan-Eintrag ändern',
    description: 'Eintrag im Essensplan verschieben (anderer Tag/Mahlzeit) oder Portionen, Titel, Notiz ändern. meal_id aus get_meal_plan.',
    inputSchema: obj({ meal_id: str('ID des Eintrags'), day: DAY, slot: SLOT, servings: num('Portionen'), title: str('Titel'), note: str('Notiz') }, ['meal_id']), scope: 'write',
    run: async (_a, args, c) => rest(c, 'PATCH', `/api/mealplan/${enc(args.meal_id)}`, defined({ day: args.day, slot: args.slot, servings: args.servings === undefined ? undefined : Math.round(Number(args.servings)), title: args.title, note: args.note })),
  },
  {
    name: 'delete_meal', title: 'Plan-Eintrag löschen',
    description: 'Eintrag aus dem Essensplan entfernen.',
    inputSchema: obj({ meal_id: str('ID des Eintrags') }, ['meal_id']), scope: 'write', destructive: true,
    run: async (_a, args, c) => rest(c, 'DELETE', `/api/mealplan/${enc(args.meal_id)}`),
  },
  {
    name: 'meal_plan_to_list', title: 'Plan auf die Einkaufsliste',
    description: 'Zutaten aller (oder ausgewählter) Gerichte eines Zeitraums auf eine Einkaufsliste setzen, auf die geplanten Portionen skaliert und zusammengefasst; Grundzutaten und Vorrat bleiben weg.',
    inputSchema: obj({ list_id: str('Einkaufsliste'), from: DAY, to: DAY, meal_ids: { type: 'array', items: { type: 'string' }, description: 'nur diese Einträge (optional)' } }, ['list_id', 'from', 'to']), scope: 'write',
    run: async (_a, args, c) => rest(c, 'POST', '/api/mealplan/to-list', defined({ listId: String(args.list_id), from: String(args.from), to: String(args.to), ids: Array.isArray(args.meal_ids) ? args.meal_ids.map(String) : undefined })),
  },
  {
    name: 'suggest_meals', title: 'Gerichte vorschlagen',
    description: 'Vorschläge für die freien Abende eines Zeitraums aus der eigenen Sammlung, ohne KI wie „Vorschlagen“ im Wochenzettel: berücksichtigt Bewertung, lange nicht Gekochtes, Abwechslung, Zeit unter der Woche, Saison und Vorrat. Speichert nichts; mit plan_meal eintragen.',
    inputSchema: obj({ from: str('erster Tag JJJJ-MM-TT (Standard heute)'), days: num('Anzahl Tage (Standard 7, höchstens 14)') }), scope: 'read',
    run: async (a, args, c) => {
      const from = isDay(args.from) ? args.from : ymd(new Date());
      const to = addDays(from, Math.min(Math.max(Number(args.days) || 7, 1), 14) - 1);
      const [recipes, idOf, plan] = await Promise.all([
        myRecipes(c, a), ingredientId(),
        c.env.DB.prepare(`SELECT day, slot, recipe_id FROM meal_plan WHERE day >= ? AND day <= ? AND (user_id = ? OR cookbook_id IN (SELECT cookbook_id FROM cookbook_members WHERE user_id = ?))`).bind(addDays(from, -7), to, a.user.id, a.user.id).all<{ day: string; slot: string; recipe_id: string | null }>(),
      ]);
      const taken = new Set(plan.results.filter((p) => p.slot === 'dinner' && p.day >= from).map((p) => p.day));
      const days: string[] = []; for (let d = from; d <= to; d = addDays(d, 1)) if (!taken.has(d)) days.push(d);
      const byId = new Map(recipes.map((r) => [r.id, r]));
      const planned = plan.results.map((p) => p.recipe_id && byId.get(p.recipe_id)).filter(Boolean) as R[];
      const has = await haveFn(c, a, idOf);
      const picks = suggestForDays(days, recipes as unknown as SuggestRecipe[], { now: Date.now(), planned: planned as unknown as SuggestRecipe[], has, month: Number(from.slice(5, 7)), idOf });
      return { free_days: days, suggestions: days.map((d) => ({ day: d, recipe: picks.get(d) ? short(picks.get(d) as unknown as R) : null })) };
    },
  },
  {
    name: 'suggest_week_ai', title: 'Woche mit KI planen',
    description: 'Kiepe-KI wählt für die freien Tage der Woche ab from passende Rezepte aus der eigenen Sammlung, optional mit Wünschen („wenig Fleisch, Freitag Pizza“). Speichert nichts; mit plan_meal eintragen. Ohne KI: suggest_meals.',
    inputSchema: obj({ from: DAY, wishes: str('Wünsche (optional)') }, ['from']), scope: 'write',
    run: async (_a, args, c) => rest(c, 'POST', '/api/mealplan/ai-week', defined({ from: String(args.from), wishes: args.wishes ? String(args.wishes).slice(0, 400) : undefined })),
  },
  {
    name: 'what_can_i_cook', title: 'Was kann ich kochen?',
    description: 'Rezepte der eigenen Sammlung, sortiert danach, wie viele Zutaten schon da sind (Vorratslisten mit Bestand genug/voll und in den letzten 4 Tagen Gekauftes; Grundzutaten wie Salz und Öl zählen nicht). uses findet Rezepte mit einer bestimmten Zutat (Reste verwerten).',
    inputSchema: obj({ uses: str('Zutat, die verbraucht werden soll (optional), z. B. "Zucchini"'), limit: num('max. Rezepte (Standard 10)') }), scope: 'read',
    run: async (a, args, c) => {
      const [recipes, idOf] = await Promise.all([myRecipes(c, a), ingredientId()]);
      const has = await haveFn(c, a, idOf);
      let list = recipes;
      const uses = String(args.uses ?? '').trim();
      if (uses) {
        const want = normalize(uses); const wantId = idOf(uses);
        list = list.filter((r) => r.ingredients.some((l) => { const g = parseIngredient(l); if (g.section) return false; const n = g.name.replace(/\[\[|\]\]/g, ''); return normalize(n).includes(want) || (!!wantId && idOf(n) === wantId); }));
      }
      const ranked = list.map((r) => ({ r: r as unknown as SuggestRecipe, av: availability(r, has) })).sort(cmpAvailability).slice(0, Math.min(Number(args.limit) || 10, 50));
      return { recipes: ranked.map(({ r, av }) => ({ ...short(r as unknown as R), have: av.have, total: av.total, missing: av.missing })) };
    },
  },
  {
    name: 'get_seasonal', title: 'Was hat Saison?',
    description: 'Obst und Gemüse mit Saison im Monat (Deutschland) und Rezepte der eigenen Sammlung mit den meisten Saison-Zutaten.',
    inputSchema: obj({ month: num('Monat 1–12 (Standard aktueller Monat)'), limit: num('max. Rezepte (Standard 10)') }), scope: 'read',
    run: async (a, args, c) => {
      const month = Number(args.month) >= 1 && Number(args.month) <= 12 ? Math.round(Number(args.month)) : new Date().getUTCMonth() + 1;
      const [recipes, idOf] = await Promise.all([myRecipes(c, a), ingredientId()]);
      const ranked = recipes.map((r) => ({ r, s: seasonCounts(r, idOf, month) })).filter((x) => x.s.in > 0 && x.s.in >= x.s.out)
        .sort((x, y) => y.s.in - x.s.in || y.r.rating - x.r.rating).slice(0, Math.min(Number(args.limit) || 10, 50));
      return { month, in_season: seasonalNow(month).map(seasonName), recipes: ranked.map(({ r, s }) => ({ ...short(r), seasonal: s.ids.map(seasonName) })) };
    },
  },
];

