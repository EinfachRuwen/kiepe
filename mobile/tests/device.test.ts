// Was nur eine App kann: Küchentimer, Erinnerung am Laden, Daten für die Widgets.
import { beforeEach, expect, test, vi } from 'vitest';

const h = vi.hoisted(() => ({
  state: { lists: [] as any[], details: {} as Record<string, any>, me: { default_list_id: null as string | null }, catalog: { categories: [{ id: 'obst' }, { id: 'milch' }], items: [] } },
  told: [] as string[][], scheduled: [] as string[], cancelled: [] as string[], ringing: false, meals: [] as any[],
}));
vi.mock('@web/store', () => ({ getState: () => h.state, itemLabel: (i: any) => i.name, refreshList: async () => undefined, refreshLists: async () => undefined, setState() {}, useStore: () => undefined }));
vi.mock('@/features/notify', () => ({ tell: async (...a: string[]) => { h.told.push(a); }, ensureNotify: async () => true }));
vi.mock('@/features/alarm', () => ({ alarm: { schedule: async (t: any) => { h.scheduled.push(t.id); }, cancel: async (id: string) => { h.cancelled.push(id); }, ring: (on: boolean) => { h.ringing = on; }, activity() {} } }));
vi.mock('@/platform/api', () => ({ get: async () => ({ entries: h.meals }) }));

const item = (id: string, name: string, category: string, extra = {}) => ({ id, name, category, status: 'open', spec: '', dueDate: null, ...extra });
beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-23T10:00:00') }); vi.resetModules(); localStorage.clear();
  Object.assign(h, { told: [], scheduled: [], cancelled: [], ringing: false });
  h.state.lists = [{ id: 'a', name: 'Zuhause', kind: 'shopping', role: 'owner', storeId: null }, { id: 'b', name: 'REWE', kind: 'shopping', role: 'owner', storeId: 's1', sectionOrder: [] }];
  h.state.details = { b: { list: h.state.lists[1], items: [item('1', 'Milch', 'milch', { spec: '2 l' }), item('2', 'Äpfel', 'obst'), item('3', 'Butter', 'milch', { status: 'done' }), item('4', 'Raclettekäse', 'milch', { dueDate: '2026-12-31' })] } };
});

test('Timer läuft ab, klingelt und lässt sich verlängern', async () => {
  const t = await import('@/platform/timers');
  const a = t.startTimer(60, 'Nudeln');
  expect(h.scheduled).toEqual([a.id]);
  vi.advanceTimersByTime(30_000); t.pauseTimer(a.id);
  expect(h.cancelled).toContain(a.id);
  vi.advanceTimersByTime(600_000);
  expect(t.remainingMs(t.getTimers()[0])).toBe(30_000);
  t.resumeTimer(a.id); vi.advanceTimersByTime(31_000);
  expect(t.getTimers()[0].ringing).toBe(true); expect(h.ringing).toBe(true);
  t.addTime(a.id, 60);
  expect(t.getTimers()[0].ringing).toBe(false); expect(h.ringing).toBe(false);
  t.removeTimer(a.id); expect(t.getTimers()).toEqual([]);
});
test('Timer, der bei geschlossener App ablief, klingelt beim Öffnen', async () => {
  (await import('@/platform/timers')).startTimer(60, 'Ei');
  vi.clearAllTimers(); vi.resetModules(); vi.setSystemTime(new Date('2026-12-23T11:00:00'));
  const t = await import('@/platform/timers'); vi.advanceTimersByTime(600);
  expect(t.getTimers()[0].ringing).toBe(true);
});
test('erinnert am Laden an den passenden Zettel, aber nicht ständig', async () => {
  localStorage.setItem('kiepe.near', JSON.stringify({ s1: { name: 'REWE', lat: 1, lon: 2, label: '' } }));
  const n = await import('@/features/near');
  await n.arrived('s1'); await n.arrived('s1');
  expect(h.told).toHaveLength(1);
  expect(h.told[0][2]).toBe('2 Sachen fehlen: Milch, Äpfel');
  expect(h.told[0][3]).toBe('/lists/b/shop');
  vi.advanceTimersByTime(3 * 3600_000); await n.arrived('s1');
  expect(h.told).toHaveLength(2);
  await n.arrived('unbekannt'); expect(h.told).toHaveLength(2);
});
test('schweigt am Laden, wenn nichts fehlt', async () => {
  localStorage.setItem('kiepe.near', JSON.stringify({ s1: { name: 'REWE', lat: 1, lon: 2, label: '' } }));
  h.state.details.b.items = [];
  await (await import('@/features/near')).arrived('s1');
  expect(h.told).toEqual([]);
});
test('Widget zeigt den Zettel in Ladenreihenfolge, ohne Erledigtes und Späteres', async () => {
  localStorage.setItem('kiepe.lastList', 'b');
  const w = await import('@/widgets/data'); const d = w.listData();
  expect(d.items.map((i) => i.name)).toEqual(['Äpfel', 'Milch']);
  expect(d).toMatchObject({ id: 'b', open: 2, title: 'REWE' });
  for (const c of [...Object.values(d.theme.light), ...Object.values(d.theme.dark)]) expect(c).toMatch(/^#[0-9a-f]{6}$/i);
});
test('Widget „Heute“ bevorzugt das Abendessen und kennt morgen', async () => {
  h.meals = [{ day: '2026-12-23', slot: 'lunch', title: 'Brot', servings: 1, minutes: null }, { day: '2026-12-23', slot: 'dinner', title: 'Linsensuppe', servings: 4, minutes: 50 }, { day: '2026-12-24', slot: 'dinner', title: 'Nudeln', servings: 2, minutes: 20 }];
  const w = await import('@/widgets/data'); await w.fetchMeals();
  expect(w.todayData()).toMatchObject({ title: 'Linsensuppe', next: 'Nudeln', has: true });
  expect(w.todayData().sub).toMatch(/50 Min.*4 Portionen/);
  expect(w.todayData(1)).toMatchObject({ title: 'Nudeln', next: '' });
  expect(w.todayData(2).has).toBe(false);
});
