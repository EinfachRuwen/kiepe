// „Heute“: alle Bausteine für den Startbildschirm in einem Aufruf (Notiz, Gericht des Abends, Einkaufsstand).
// Sparsam für D1: wenige, indizierte Abfragen; Nachkauf kommt aus dem 10-Minuten-Zwischenspeicher (insights.ts).
import { Hono } from 'hono';
import type { AppEnv } from '../env';
import { requireScope } from '../auth';
import { repurchase } from '../insights';
import { makeAheadStep } from '../../shared/recipe/steps';
import { buildToday, type TodayInput } from '../../shared/today';
import { etagMatches, makeEtag } from '../etag';

export const todayRoutes = new Hono<AppEnv>();

const ymd = (d: Date) => d.toISOString().slice(0, 10);

todayRoutes.get('/today', async (c) => {
  const a = requireScope(c, 'read');
  const uid = a.user.id;
  // Datum des Geräts (Zeitzone), sonst UTC
  const day = /^\d{4}-\d{2}-\d{2}$/.test(c.req.query('day') ?? '') ? c.req.query('day')! : ymd(new Date());
  const end = ymd(new Date(Date.parse(day + 'T00:00:00Z') + 7 * 864e5));
  const listId = a.user.default_list_id ?? (await c.env.DB.prepare('SELECT list_id FROM list_members WHERE user_id = ? ORDER BY joined_at LIMIT 1').bind(uid).first<{ list_id: string }>())?.list_id ?? null;

  const [list, counts, going, plan, rep] = await Promise.all([
    listId ? c.env.DB.prepare('SELECT id, name FROM lists WHERE id = ?').bind(listId).first<{ id: string; name: string }>() : null,
    listId ? c.env.DB.prepare("SELECT SUM(status = 'open') AS open, SUM(status = 'done') AS done FROM list_items WHERE list_id = ?").bind(listId).first<{ open: number; done: number }>() : null,
    // letzte Einkaufsmeldung der Liste in den letzten 90 Minuten (going ohne späteres done)
    listId ? c.env.DB.prepare("SELECT a.type, a.user_id, u.name FROM activity a LEFT JOIN users u ON u.id = a.user_id WHERE a.list_id = ? AND a.created_at > ? AND a.type IN ('notify_going', 'notify_done') ORDER BY a.created_at DESC LIMIT 1").bind(listId, Date.now() - 90 * 60_000).first<{ type: string; user_id: string; name: string | null }>() : null,
    c.env.DB.prepare(
      `SELECT p.day, p.slot, p.title, p.recipe_id, p.servings, r.instructions, r.image_id, r.image_url, r.total_min, r.prep_min, r.cook_min FROM meal_plan p LEFT JOIN recipes r ON r.id = p.recipe_id
       WHERE p.day >= ? AND p.day <= ? AND (p.user_id = ? OR p.cookbook_id IN (SELECT m.cookbook_id FROM cookbook_members m WHERE m.user_id = ? AND (SELECT COUNT(*) FROM cookbook_members x WHERE x.cookbook_id = m.cookbook_id) > 1))
       ORDER BY p.day, CASE p.slot WHEN 'dinner' THEN 0 WHEN 'lunch' THEN 1 ELSE 2 END LIMIT 20`,
    ).bind(day, end, uid, uid).all<{ day: string; slot: string; title: string; recipe_id: string | null; servings: number; instructions: string | null; image_id: string | null; image_url: string | null; total_min: number | null; prep_min: number | null; cook_min: number | null }>(),
    repurchase(c.env, uid, { limit: 3 }).catch(() => null),
  ]);

  const meals = plan.results;
  const tonight = meals.find((m) => m.day === day) ?? null;
  const tomorrowDay = ymd(new Date(Date.parse(day + 'T00:00:00Z') + 864e5));
  const tomorrow = meals.find((m) => m.day === tomorrowDay && m.instructions);
  const prepStep = tomorrow ? makeAheadStep((tomorrow.instructions ?? '').split('\n').filter(Boolean)) : null;
  const shopper = going && going.type === 'notify_going' && going.user_id !== uid ? { name: going.name ?? '' } : null;

  const input: TodayInput = {
    today: day,
    lang: a.user.lang === 'en' ? 'en' : 'de',
    list: list ? { id: list.id, name: list.name, open: Number(counts?.open ?? 0), done: Number(counts?.done ?? 0) } : null,
    shopper: shopper?.name ? shopper : null,
    repurchase: (rep?.suggestions ?? []).map((s: { name: string }) => s.name),
    upcoming: meals.filter((m) => m.day > day).map((m) => ({ day: m.day, title: m.title, recipeId: m.recipe_id })),
    prep: tomorrow && prepStep ? { day: tomorrow.day, title: tomorrow.title, step: prepStep, recipeId: tomorrow.recipe_id } : null,
  };

  c.header('cache-control', 'private, no-cache');
  const body = {
    day,
    note: buildToday(input),
    tonight: tonight ? {
      title: tonight.title, recipeId: tonight.recipe_id, servings: tonight.servings,
      minutes: tonight.total_min ?? ((tonight.prep_min ?? 0) + (tonight.cook_min ?? 0) || null),
      image: tonight.recipe_id && tonight.image_id ? `/api/recipes/${tonight.recipe_id}/image?v=${tonight.image_id}` : tonight.image_url ?? null,
    } : null,
    list: input.list,
    shopper: input.shopper,
    repurchase: input.repurchase,
  };
  // unverändert seit dem letzten Abruf: 304 ohne Körper (der Client fragt höchstens minütlich)
  const etag = await makeEtag(JSON.stringify(body));
  c.header('etag', etag);
  if (etagMatches(c, etag)) return c.body(null, 304);
  return c.json(body);
});
