// Was Widgets zeigen: Einkaufszettel und die Gerichte der nächsten Tage, in den Farben des gewählten Designs.
import { getState, itemLabel, refreshList, refreshLists } from '@web/store';
import { getLang, t } from '@web/i18n';
import { orderFor } from '@web/lib/aisles';
import { safeGet, safeSet } from '@web/lib/storage';
import { get } from '@/platform/api';
import { getSession } from '@/platform/session';
import { mix, toRgb } from '@/theme/color';
import { getMode } from '@/theme/mode';
import { rooms } from '@/theme/palettes';
import { L } from '@/features/text';

export interface WColors { paper: string; ink: string; ink2: string; ink3: string; rule: string; accent: string; accentInk: string }
export interface WTheme { light: WColors; dark: WColors }
export interface ListWidget { id: string; title: string; open: number; items: Array<{ id: string; name: string; spec: string }>; empty: string; missing: string; more: string; theme: WTheme }
export interface Meal { day: string; title: string; sub: string }
export interface TodayWidget { label: string; title: string; sub: string; nextLabel: string; next: string; none: string; has: boolean; theme: WTheme }

const KEY = 'kiepe.widgetMeals';
export const MAX = 14;
const day = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
/** Widgets kennen nur deckende Hex-Farben: Durchscheinendes wird auf das Papier gerechnet */
const solid = (c: string, paper: string) => mix(c, paper, toRgb(c)[3]);
function theme(): WTheme {
  const m = getMode();
  const one = (dark: boolean): WColors => {
    const p = rooms(m.design, dark, m.accent).base;
    const s = (c: string) => solid(c, p.paper);
    return { paper: s(p.paper), ink: s(p.ink), ink2: s(p.ink2), ink3: s(p.ink3), rule: s(p.rule), accent: s(p.accent), accentInk: s(p.accentInk) };
  };
  return { light: one(false), dark: one(true) };
}
export function widgetListId(): string | null {
  const s = getState(); const last = safeGet('kiepe.lastList');
  return (s.lists.find((l) => l.id === s.me?.default_list_id) ?? s.lists.find((l) => l.id === last) ?? s.lists.find((l) => l.kind === 'shopping') ?? s.lists[0])?.id ?? null;
}
export function listData(): ListWidget {
  const id = widgetListId(); const s = getState();
  const d = id ? s.details[id] : undefined; const today = day(new Date());
  const order = d ? orderFor(d, s.catalog.categories) : [];
  const at = (c: string | null) => { const i = order.indexOf(c ?? ''); return i < 0 ? 999 : i; };
  const open = (d?.items ?? []).filter((i) => i.status === 'open' && (!i.dueDate || i.dueDate <= today)).sort((a, b) => at(a.category) - at(b.category) || itemLabel(a).localeCompare(itemLabel(b), getLang()));
  return {
    id: id ?? '', title: d?.list.name ?? 'Kiepe', open: open.length,
    items: open.slice(0, MAX).map((i) => ({ id: i.id, name: itemLabel(i), spec: i.spec ?? '' })),
    empty: d ? L('Alles da', 'All set') : L('Öffne Kiepe', 'Open Kiepe'), missing: open.length === 1 ? L('Sache fehlt', 'item missing') : L('Sachen fehlen', 'items missing'),
    more: L('weitere', 'more'), theme: theme(),
  };
}
export const readMeals = (): Meal[] => { try { return JSON.parse(safeGet(KEY) ?? '[]') as Meal[]; } catch { return []; } };
/** Die Karte eines Tages: das Abendessen, sonst was sonst geplant ist, dazu der nächste Tag */
export function todayData(offset = 0): TodayWidget {
  const meals = readMeals();
  const d = new Date(); d.setDate(d.getDate() + offset);
  const n = new Date(d); n.setDate(n.getDate() + 1);
  const a = meals.find((m) => m.day === day(d)); const b = meals.find((m) => m.day === day(n));
  return { label: t('nav.today'), title: a?.title ?? '', sub: a?.sub ?? '', nextLabel: L('Morgen', 'Tomorrow'), next: b?.title ?? '', none: L('Noch nichts geplant', 'Nothing planned yet'), has: !!a, theme: theme() };
}
/** Frisch vom Server; ohne Netz bleibt der letzte Stand. */
export async function fetchData(): Promise<void> {
  if (!getSession()) return;
  if (!getState().lists.length) await refreshLists();
  const id = widgetListId(); if (id) await refreshList(id);
  await fetchMeals();
}
export async function fetchMeals(): Promise<void> {
  const from = new Date(); const to = new Date(); to.setDate(to.getDate() + 7);
  const rank = ['dinner', 'lunch', 'breakfast', 'snack'];
  const r = await get<{ entries: Array<{ day: string; slot: string; title: string; servings: number; minutes: number | null }> }>(`/api/mealplan?from=${day(from)}&to=${day(to)}`);
  const best = new Map<string, (typeof r.entries)[number]>();
  for (const e of r.entries) { const x = best.get(e.day); if (!x || rank.indexOf(e.slot) < rank.indexOf(x.slot)) best.set(e.day, e); }
  safeSet(KEY, JSON.stringify([...best.values()].map((e): Meal => ({ day: e.day, title: e.title, sub: [e.minutes ? `${e.minutes} Min` : '', `${e.servings} ${L(e.servings === 1 ? 'Portion' : 'Portionen', e.servings === 1 ? 'serving' : 'servings')}`].filter(Boolean).join(' · ') }))));
}
