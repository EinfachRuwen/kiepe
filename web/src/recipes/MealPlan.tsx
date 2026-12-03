// Wochenzettel: sieben Zeilen mit Gericht, Vorschlägen für freie Tage (ohne KI), Verschieben per Langdruck, Zutaten der Woche auf die Liste.
import { ExtLinkButtons } from '../views/Extensions';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Button, Field, Glyph, IconButton, Segmented, Sheet, Spinner, copyText } from '../ui';
import { ApiError, del, get, patch, post } from '../api';
import { errorToast, refreshList, toast, useStore } from '../store';
import { navigate } from '../router';
import { rt } from './i18n';
import { aiAvailable, useLibrary, type Recipe } from './data';
import { RecipeImage, Stepper, lang, mins } from './parts';
import { usePantry } from './pantry';
import { suggestForDays, weekIngredientCount } from '../../../shared/recipe/suggest';
import { normalize } from '../../../shared/normalize';
import { EmptyState } from '../views/EmptyState';
import { ix } from '../lib/introText';
import { matchQuery, sortRecipes } from '../../../shared/recipe/search';
import { totalTime } from '../../../shared/recipe/model';

interface Entry { id: string; day: string; slot: Slot; recipeId: string | null; title: string; servings: number; note: string; image: string | null; minutes: number | null; by: string | null; makeAhead?: string | null }
type Slot = 'breakfast' | 'lunch' | 'dinner' | 'snack';
const SLOTS: Slot[] = ['breakfast', 'lunch', 'dinner', 'snack'];

function mondayOf(d: Date) { const x = new Date(d); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); x.setHours(12, 0, 0, 0); return x; }
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const at = (day: string) => new Date(`${day}T12:00:00`);
const LONG_PRESS = 420;

/** Vorbereitungshinweis kurz: erster Satz, höchstens 56 Zeichen. */
function shortPrep(step: string): string {
  const one = step.replace(/^\s*\d+[.)]\s*/, '').split(/(?<=[.!?])\s/)[0].trim().replace(/[.!?]$/, '');
  return one.length > 56 ? `${one.slice(0, 55).replace(/\s+\S*$/, '')}…` : one;
}

export function MealPlan() {
  const lib = useLibrary();
  const lists = useStore((s) => s.lists.filter((l) => l.kind === 'shopping' && l.role !== 'viewer'));
  const me = useStore((s) => s.me);
  const details = useStore((s) => s.details);
  const inPantry = usePantry();
  const [start, setStart] = useState(mondayOf(new Date()));
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [adding, setAdding] = useState<{ day: string; slot: Slot } | null>(null);
  const [toList, setToList] = useState(false);
  const [cal, setCal] = useState(false);
  const [menu, setMenu] = useState(false);
  const [weekAi, setWeekAi] = useState(false);
  const [ai, setAi] = useState(false);
  useEffect(() => { void aiAvailable().then(setAi); }, []);
  const [entryMenu, setEntryMenu] = useState<{ e: Entry; pickDay: boolean } | null>(null);
  const [lift, setLift] = useState<{ id: string; dy: number; over: string | null } | null>(null);
  const dragRef = useRef<{ e: Entry; x: number; y: number; timer: number; lifted: boolean } | null>(null);
  const justDragged = useRef(false);
  const days = Array.from({ length: 7 }, (_, i) => { const d = new Date(start); d.setDate(d.getDate() + i); return d; });
  const from = iso(days[0]);
  const to = iso(days[6]);
  const load = () => get<{ entries: Entry[] }>(`/api/mealplan?from=${from}&to=${to}`).then((r) => setEntries(r.entries)).catch(errorToast);
  useEffect(() => { setEntries(null); void load(); }, [from]);
  const shift = (n: number) => { const d = new Date(start); d.setDate(d.getDate() + n * 7); setStart(d); };
  const today = iso(new Date());
  const thisMonday = iso(mondayOf(new Date()));
  const recipeById = useMemo(() => new Map((lib?.recipes ?? []).map((r) => [r.id, r])), [lib]);

  // Zutaten, die schon im Vorrat oder offen auf einer Einkaufsliste stehen
  const onList = useMemo(() => {
    const s = new Set<string>();
    for (const l of lists) for (const it of details[l.id]?.items ?? []) if (it.status === 'open') s.add(normalize(it.name));
    return s;
  }, [lists, details]);
  const has = (g: { name: string; section?: string }) => inPantry(g as never) || onList.has(normalize(g.name.replace(/\[\[|\]\]/g, '')));

  const members = useMemo(() => {
    const names = new Set<string>();
    for (const m of details[me?.default_list_id ?? '']?.members ?? []) if (m.name && m.name !== me?.name) names.add(m.name);
    for (const e of entries ?? []) if (e.by) names.add(e.by);
    return [...names].slice(0, 2);
  }, [details, me, entries]);

  const plannedRecipes = useMemo(() => (entries ?? []).map((e) => (e.recipeId ? recipeById.get(e.recipeId) : undefined)).filter(Boolean) as Recipe[], [entries, recipeById]);
  const freeDays = days.map(iso).filter((d) => d >= today && !(entries ?? []).some((e) => e.day === d));
  const suggestions = useMemo(() => {
    if (!entries || !lib) return new Map<string, Recipe>();
    return suggestForDays(freeDays, lib.recipes, { now: Date.now(), planned: plannedRecipes, has });
  }, [entries, lib, details, from]);
  const ingCount = useMemo(() => weekIngredientCount(plannedRecipes, has), [plannedRecipes, details]);

  const plan = async (day: string, r: Recipe) => {
    await post('/api/mealplan', { day, slot: 'dinner', recipeId: r.id, servings: r.servings ?? 2 }).catch(errorToast);
    toast(rt('plan.planned', { t: r.title }));
    void load();
  };
  const fillFree = async () => {
    if (!lib || !entries) return;
    const free = days.map(iso).filter((d) => d >= today && !entries.some((e) => e.day === d && e.slot === 'dinner'));
    const picks = suggestForDays(free, lib.recipes, { now: Date.now(), planned: plannedRecipes, has });
    if (!picks.size) { toast(rt('plan.nothingToSuggest')); return; }
    for (const [day, r] of picks) await post('/api/mealplan', { day, slot: 'dinner', recipeId: r.id, servings: r.servings ?? 2 }).catch(errorToast);
    toast(rt('plan.suggested', { n: picks.size }));
    void load();
  };
  const moveTo = async (e: Entry, day: string) => {
    if (day === e.day) return;
    setEntries((es) => es?.map((x) => (x.id === e.id ? { ...x, day } : x)) ?? es);
    try { await patch(`/api/mealplan/${e.id}`, { day }); toast(rt('plan.moved', { d: at(day).toLocaleDateString(lang(), { weekday: 'long', day: 'numeric', month: 'numeric' }) })); }
    catch (err) { errorToast(err); void load(); }
  };

  // Langdruck hebt eine Mahlzeit an, dann lässt sie sich auf einen anderen Tag ziehen
  const dayAt = (x: number, y: number) => (document.elementFromPoint(x, y) as HTMLElement | null)?.closest<HTMLElement>('[data-day]')?.dataset.day ?? null;
  const press = (e: Entry, ev: PointerEvent) => {
    if (ev.button !== 0 || (ev.target as HTMLElement).closest('button')) return;
    const d = { e, x: ev.clientX, y: ev.clientY, timer: 0, lifted: false };
    dragRef.current = d;
    const stop = () => {
      clearTimeout(d.timer);
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', up);
      document.removeEventListener('pointercancel', cancel);
      document.removeEventListener('touchmove', block);
      dragRef.current = null;
    };
    const block = (t: TouchEvent) => { if (d.lifted && t.cancelable) t.preventDefault(); };
    const move = (m: PointerEvent) => {
      if (!d.lifted) { if (Math.hypot(m.clientX - d.x, m.clientY - d.y) > 8) stop(); return; }
      setLift({ id: e.id, dy: m.clientY - d.y, over: dayAt(m.clientX, m.clientY) });
    };
    const up = (m: PointerEvent) => {
      const over = d.lifted ? dayAt(m.clientX, m.clientY) : null;
      const was = d.lifted;
      stop();
      setLift(null);
      if (was) { justDragged.current = true; setTimeout(() => (justDragged.current = false), 80); if (over) void moveTo(e, over); }
    };
    const cancel = () => { stop(); setLift(null); };
    d.timer = window.setTimeout(() => { d.lifted = true; navigator.vibrate?.(8); setLift({ id: e.id, dy: 0, over: e.day }); }, LONG_PRESS);
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', up);
    document.addEventListener('pointercancel', cancel);
    document.addEventListener('touchmove', block, { passive: false });
  };
  const guardClick = (ev: MouseEvent) => { if (justDragged.current || dragRef.current?.lifted) ev.preventDefault(); };

  // Wischen wechselt die Woche
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const swipeEnd = (ev: TouchEvent) => {
    const s = swipe.current; swipe.current = null;
    const t = ev.changedTouches[0];
    if (!s || !t || lift) return;
    const dx = t.clientX - s.x;
    if (Math.abs(dx) > 72 && Math.abs(dx) > Math.abs(t.clientY - s.y) * 2) shift(dx < 0 ? 1 : -1);
  };

  const title = from === thisMonday ? rt('plan.week') : from === iso(new Date(mondayOf(new Date()).getTime() + 7 * 864e5)) ? rt('plan.weekNext') : from === iso(new Date(mondayOf(new Date()).getTime() - 7 * 864e5)) ? rt('plan.weekPrev') : rt('plan.weekOf', { d: days[0].toLocaleDateString(lang(), { day: 'numeric', month: 'long' }) });
  const range = rt('plan.range', {
    a: days[0].getMonth() === days[6].getMonth() ? `${days[0].getDate()}.` : days[0].toLocaleDateString(lang(), { day: 'numeric', month: 'long' }),
    b: days[6].toLocaleDateString(lang(), { day: 'numeric', month: 'long' }),
  });
  const sub = [range, members.length ? rt('plan.with', { names: members.join(', ') }) : ''].filter(Boolean).join(' · ');

  const renderEntry = (e: Entry) => {
    const r = e.recipeId ? recipeById.get(e.recipeId) : undefined;
    const meta = [e.recipeId ? (e.minutes ? mins(e.minutes) : '') : rt('plan.note'), e.recipeId ? rt('plan.servingsN', { n: e.servings }) : '', e.by ?? '', e.slot !== 'dinner' ? rt(`slot.${e.slot}`) : ''].filter(Boolean).join(' · ');
    const body = (
      <>
        <span class="r-wz-text">
          <strong>{e.title}</strong>
          {meta && <small>{meta}</small>}
          {e.makeAhead && <small class="r-wz-prep">{rt('plan.prep')}: {shortPrep(e.makeAhead)}</small>}
        </span>
        {e.recipeId && <span class="r-wz-img-wrap"><RecipeImage src={e.image} title={e.title} recipe={r} class="r-wz-img" /></span>}
      </>
    );
    const lifted = lift?.id === e.id;
    return (
      <div class={`r-wz-entry ${lifted ? 'is-lifted' : ''}`} style={lifted ? { transform: `translateY(${lift!.dy}px)` } : undefined} onPointerDown={(ev) => press(e, ev as PointerEvent)}>
        {e.recipeId ? <a href={`/recipes/${e.recipeId}`} class="r-wz-main" onClick={guardClick} draggable={false}>{body}</a> : <div class="r-wz-main">{body}</div>}
        <IconButton icon="more" label={`${rt('plan.entryMenu')}: ${e.title}`} class="r-wz-more" onClick={() => setEntryMenu({ e, pickDay: false })} />
      </div>
    );
  };

  return (
    <div class="page r-plan r-room r-room-table">
      <header class="r-wz-head">
        <div class="r-wz-title"><h1>{title}</h1><p class="muted" aria-live="polite">{sub}</p></div>
        <div class="r-wz-nav">
          <IconButton icon="back" label={rt('plan.prevWeek')} onClick={() => shift(-1)} />
          <IconButton icon="forward" label={rt('plan.nextWeek')} onClick={() => shift(1)} />
          <IconButton icon="more" label={rt('plan.menu')} onClick={() => setMenu(true)} />
        </div>
      </header>
      {entries && entries.length === 0 && (
        <EmptyState photo="baguette" title={ix('empty.plan.h')} action={<Button variant="primary" onClick={() => setAdding({ day: today >= from && today <= to ? today : from, slot: 'dinner' })}>{ix('empty.plan.act')}</Button>}>{ix('empty.plan.b')}</EmptyState>
      )}
      {!entries ? <Spinner /> : (
        <ol class={`r-wz ${lift ? 'is-dragging' : ''}`} onTouchStart={(ev) => { const t = ev.touches[0]; swipe.current = { x: t.clientX, y: t.clientY }; }} onTouchEnd={swipeEnd}>
          {days.map((d) => {
            const day = iso(d);
            const es = entries.filter((e) => e.day === day);
            const sug = suggestions.get(day);
            const free = !es.length;
            return (
              <li class={`r-wz-row ${day === today ? 'is-today' : ''} ${day < today ? 'is-past' : ''} ${lift?.over === day ? 'is-drop' : ''}`} data-day={day} aria-current={day === today ? 'date' : undefined}>
                <span class="r-wz-day"><b>{d.toLocaleDateString(lang(), { weekday: 'short' }).replace('.', '')}</b><small>{d.getDate()}.{d.getMonth() + 1}.</small></span>
                <div class="r-wz-body">
                  {es.map(renderEntry)}
                  {free && (
                    <div class="r-wz-free">
                      <button type="button" class="r-wz-freebtn" onClick={() => setAdding({ day, slot: 'dinner' })}>{rt('plan.open')}</button>
                      {sug && <p class="r-wz-sugline">{rt('plan.suggestion')}: <button type="button" class="r-wz-sug" onClick={() => void plan(day, sug)}>{sug.title}</button></p>}
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      )}
      <div class="r-wz-foot">
        <span class="r-wz-sum">{ingCount > 0 ? rt('plan.ingN', { n: ingCount }) : rt('plan.ingNone')}</span>
        <Button variant="primary" disabled={!entries?.some((e) => e.recipeId) || !lists.length} onClick={() => setToList(true)}>{rt('plan.toListShort')}</Button>
      </div>
      {menu && (
        <Sheet open onClose={() => setMenu(false)} title={rt('plan.menu')}>
          <div class="more-list">
            <button type="button" disabled={!lib?.recipes.length} onClick={() => { setMenu(false); void fillFree(); }}><Glyph name="sparkles" />{rt('plan.suggest')}</button>
            {ai && <button type="button" disabled={!lib?.recipes.length} onClick={() => { setMenu(false); setWeekAi(true); }}><Glyph name="sparkles" />{rt('week.menu')}</button>}
            <button type="button" onClick={() => { setMenu(false); setCal(true); }}><Glyph name="calendar" />{rt('plan.calendar')}</button>
            {from !== thisMonday && <button type="button" onClick={() => { setMenu(false); setStart(mondayOf(new Date())); }}><Glyph name="back" />{rt('plan.thisWeek')}</button>}
            <ExtLinkButtons place="mealplan" vars={{ week: from, from, to }} onOpen={() => setMenu(false)} />
          </div>
        </Sheet>
      )}
      {entryMenu && (
        <Sheet open onClose={() => setEntryMenu(null)} title={entryMenu.e.title}>
          {entryMenu.pickDay ? (
            <div class="more-list">
              {days.map((d) => <button type="button" disabled={iso(d) === entryMenu.e.day} onClick={() => { const e = entryMenu.e; setEntryMenu(null); void moveTo(e, iso(d)); }}>{d.toLocaleDateString(lang(), { weekday: 'long', day: 'numeric', month: 'numeric' })}</button>)}
            </div>
          ) : (
            <div class="more-list">
              {entryMenu.e.recipeId && <button type="button" onClick={() => { const id = entryMenu.e.recipeId; setEntryMenu(null); navigate(`/recipes/${id}/cook?f=1`); }}><Glyph name="pot" />{rt('plan.cook')}</button>}
              {entryMenu.e.recipeId && <button type="button" onClick={() => { const id = entryMenu.e.recipeId; setEntryMenu(null); navigate(`/recipes/${id}`); }}><Glyph name="book" />{rt('plan.openRecipe')}</button>}
              <button type="button" onClick={() => { const day = entryMenu.e.day; setEntryMenu(null); setAdding({ day, slot: 'dinner' }); }}><Glyph name="plus" />{rt('plan.addMore')}</button>
              <button type="button" onClick={() => setEntryMenu({ e: entryMenu.e, pickDay: true })}><Glyph name="calendar" />{rt('plan.moveDay')}</button>
              <button type="button" class="danger" onClick={async () => { const e = entryMenu.e; setEntryMenu(null); await del(`/api/mealplan/${e.id}`).catch(errorToast); void load(); }}><Glyph name="close" />{rt('common.remove')}</button>
            </div>
          )}
          {!entryMenu.pickDay && <p class="hint">{rt('plan.dragHint')}</p>}
        </Sheet>
      )}
      {adding && <AddMeal day={adding.day} recipes={lib?.recipes ?? []} onClose={() => setAdding(null)} onDone={() => { setAdding(null); void load(); }} />}
      {weekAi && lib && <AiWeekSheet from={from} recipes={lib.recipes} onClose={() => setWeekAi(false)} onDone={() => { setWeekAi(false); void load(); }} />}
      {cal && <CalendarSheet onClose={() => setCal(false)} />}
      {toList && entries && <WeekToList entries={entries.filter((e) => e.recipeId)} lists={lists} defaultList={me?.default_list_id ?? null} from={from} to={to} onClose={() => setToList(false)} />}
    </div>
  );
}

interface WeekDay { day: string; recipeId: string; title: string; why: string }

/** „Woche vorschlagen (KI)“: Wünsche → Vorschau (Tage tauschen oder entfernen) → Übernehmen. Gespeichert wird erst beim Übernehmen. */
function AiWeekSheet({ from, recipes, onClose, onDone }: { from: string; recipes: Recipe[]; onClose: () => void; onDone: () => void }) {
  const [wishes, setWishes] = useState('');
  const [stage, setStage] = useState<'wishes' | 'working' | 'preview'>('wishes');
  const [days, setDays] = useState<WeekDay[]>([]);
  const [error, setError] = useState('');
  const [swap, setSwap] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [saving, setSaving] = useState(false);
  const byId = useMemo(() => new Map(recipes.map((r) => [r.id, r])), [recipes]);
  const dayLabel = (day: string) => at(day).toLocaleDateString(lang(), { weekday: 'long', day: 'numeric', month: 'numeric' });
  const run = async () => {
    setStage('working'); setError('');
    try {
      const r = await post<{ days: WeekDay[] }>('/api/mealplan/ai-week', { from, wishes: wishes.trim() || undefined });
      setDays(r.days.filter((d) => byId.has(d.recipeId)));
      if (!r.days.length) { setError(rt('week.none')); setStage('wishes'); } else setStage('preview');
    } catch (e) {
      const st = e instanceof ApiError ? e.status : 0;
      setError(st === 503 || st === 429 ? rt('week.busy') : st === 501 ? rt('week.off') : rt('week.fail'));
      setStage('wishes');
    }
  };
  const apply = async () => {
    setSaving(true);
    try {
      for (const d of days) { const r = byId.get(d.recipeId); if (r) await post('/api/mealplan', { day: d.day, slot: 'dinner', recipeId: r.id, servings: r.servings ?? 2 }); }
      toast(rt('week.applied', { n: days.length }));
      onDone();
    } catch (e) { errorToast(e); setSaving(false); }
  };
  const shown = useMemo(() => (q ? recipes.filter((r) => matchQuery(r, q)) : sortRecipes(recipes, 'lastCooked', lang())).slice(0, 40), [q, recipes]);
  return (
    <Sheet open onClose={onClose} title={rt('week.title')} wide>
      <div class="form">
        {stage === 'wishes' && (
          <>
            <p class="hint">{rt('week.lede')}</p>
            <Field label={rt('week.wishes')}><input class="input" maxLength={300} value={wishes} placeholder={rt('week.wishesPh')} onInput={(e) => setWishes((e.target as HTMLInputElement).value)} onKeyDown={(e) => { if (e.key === 'Enter') void run(); }} /></Field>
            {error && <p class="r-ai-error" role="alert">{error}</p>}
            <div class="sheet-actions"><Button variant="primary" onClick={run}>{rt('week.go')}</Button></div>
          </>
        )}
        {stage === 'working' && <div class="r-ai-wait" role="status"><Spinner /><p class="hint">{rt('week.working')}</p></div>}
        {stage === 'preview' && !swap && (
          <>
            <p class="hint">{rt('week.preview')}</p>
            <ol class="r-ai-days">
              {days.map((d) => {
                const r = byId.get(d.recipeId)!;
                return (
                  <li key={d.day}>
                    <RecipeImage src={r.image} title={r.title} recipe={r} class="r-thumb" />
                    <span class="r-ai-body"><small>{dayLabel(d.day)}</small><strong>{r.title}</strong>{d.why && <em>{d.why}</em>}</span>
                    <span class="r-ai-acts">
                      <button type="button" class="link" onClick={() => { setSwap(d.day); setQ(''); }}>{rt('week.swap')}</button>
                      <button type="button" class="link" onClick={() => setDays(days.filter((x) => x.day !== d.day))}>{rt('week.remove')}</button>
                    </span>
                  </li>
                );
              })}
            </ol>
            <div class="sheet-actions split">
              <Button variant="quiet" onClick={() => setStage('wishes')}>{rt('week.again')}</Button>
              <Button variant="primary" disabled={!days.length || saving} onClick={apply}>{rt('week.apply')}</Button>
            </div>
          </>
        )}
        {stage === 'preview' && swap && (
          <>
            <p class="hint">{rt('week.pick', { d: dayLabel(swap) })}</p>
            <label class="r-search"><Glyph name="search" size={18} /><input type="search" autoFocus value={q} placeholder={rt('lib.search')} aria-label={rt('lib.searchLabel')} onInput={(e) => setQ((e.target as HTMLInputElement).value)} /></label>
            <ul class="r-pick-grid">
              {shown.map((r) => <li><button type="button" onClick={() => { setDays(days.map((d) => (d.day === swap ? { day: d.day, recipeId: r.id, title: r.title, why: '' } : d))); setSwap(null); }}><RecipeImage src={r.image} title={r.title} recipe={r} class="r-thumb" /><span><strong>{r.title}</strong></span></button></li>)}
            </ul>
            <div class="sheet-actions"><Button variant="quiet" onClick={() => setSwap(null)}>{rt('common.cancel')}</Button></div>
          </>
        )}
      </div>
    </Sheet>
  );
}

function AddMeal({ day, recipes, onClose, onDone }: { day: string; recipes: Recipe[]; onClose: () => void; onDone: () => void }) {
  const [q, setQ] = useState('');
  const [slot, setSlot] = useState<Slot>('dinner');
  const [pick, setPick] = useState<Recipe | null>(null);
  const [servings, setServings] = useState(2);
  const [free, setFree] = useState('');
  const shown = useMemo(() => (q ? recipes.filter((r) => matchQuery(r, q)) : sortRecipes(recipes, 'lastCooked', lang())).slice(0, 40), [q, recipes]);
  const save = async () => {
    await post('/api/mealplan', { day, slot, recipeId: pick?.id ?? null, title: pick ? undefined : free.trim(), servings }).catch(errorToast);
    onDone();
  };
  return (
    <Sheet open onClose={onClose} title={new Date(`${day}T12:00:00`).toLocaleDateString(lang(), { weekday: 'long', day: 'numeric', month: 'long' })} wide>
      <div class="form">
        <Segmented label={rt('plan.slot')} value={slot} onChange={setSlot} options={SLOTS.map((s) => ({ value: s, label: rt(`slot.${s}`) }))} />
        {pick ? (
          <div class="r-picked">
            <RecipeImage src={pick.image} title={pick.title} recipe={pick} class="r-thumb" />
            <strong class="grow">{pick.title}</strong>
            <button type="button" class="link" onClick={() => setPick(null)}>{rt('plan.change')}</button>
          </div>
        ) : (
          <>
            <label class="r-search"><Glyph name="search" size={18} /><input type="search" autoFocus value={q} placeholder={rt('lib.search')} aria-label={rt('lib.searchLabel')} onInput={(e) => setQ((e.target as HTMLInputElement).value)} /></label>
            <ul class="r-pick-grid">
              {shown.map((r) => <li><button type="button" onClick={() => { setPick(r); setServings(r.servings ?? 2); }}><RecipeImage src={r.image} title={r.title} recipe={r} class="r-thumb" /><span><strong>{r.title}</strong><small>{totalTime(r) ? mins(totalTime(r)) : ''}</small></span></button></li>)}
            </ul>
            <Field label={rt('plan.free')}><input class="input" value={free} placeholder={rt('plan.freePh')} onInput={(e) => setFree((e.target as HTMLInputElement).value)} /></Field>
          </>
        )}
        <Field label={rt('recipe.servings')}><Stepper value={servings} onChange={setServings} label={rt('recipe.servings')} /></Field>
        <div class="sheet-actions"><Button variant="primary" disabled={!pick && !free.trim()} onClick={save}>{rt('plan.add')}</Button></div>
      </div>
    </Sheet>
  );
}

function WeekToList({ entries, lists, defaultList, from, to, onClose }: { entries: Entry[]; lists: Array<{ id: string; name: string }>; defaultList: string | null; from: string; to: string; onClose: () => void }) {
  const [target, setTarget] = useState(lists.find((l) => l.id === defaultList)?.id ?? lists[0]?.id ?? '');
  const [sel, setSel] = useState(new Set(entries.filter((e) => e.day >= iso(new Date())).map((e) => e.id)));
  return (
    <Sheet open onClose={onClose} title={rt('plan.toList')}>
      <div class="form">
        <Field label={rt('toList.target')}><select class="input" value={target} onChange={(e) => setTarget((e.target as HTMLSelectElement).value)}>{lists.map((l) => <option value={l.id}>{l.name}</option>)}</select></Field>
        <ul class="r-tolist">
          {entries.map((e) => <li><label><input type="checkbox" checked={sel.has(e.id)} onChange={() => { const s = new Set(sel); s.has(e.id) ? s.delete(e.id) : s.add(e.id); setSel(s); }} /><span><strong>{e.title}</strong> <small class="muted">{new Date(`${e.day}T12:00:00`).toLocaleDateString(lang(), { weekday: 'short' })} · {rt('plan.servingsN', { n: e.servings })}</small></span></label></li>)}
        </ul>
        <p class="hint">{rt('plan.toListHint')}</p>
        <div class="sheet-actions"><Button variant="primary" disabled={!sel.size} onClick={async () => {
          const r = await post<{ added: number; meals: number }>('/api/mealplan/to-list', { listId: target, from, to, ids: [...sel] }).catch(errorToast);
          if (r) { toast(rt('toList.done', { n: r.added, list: lists.find((l) => l.id === target)?.name ?? '' })); void refreshList(target); onClose(); }
        }}>{rt('toList.add', { n: sel.size })}</Button></div>
      </div>
    </Sheet>
  );
}

function CalendarSheet({ onClose }: { onClose: () => void }) {
  const [url, setUrl] = useState<string | null>(null);
  const make = () => post<{ url: string }>('/api/mealplan/calendar', {}).then((r) => setUrl(r.url)).catch(errorToast);
  useEffect(() => { void make(); }, []);
  return (
    <Sheet open onClose={onClose} title={rt('plan.calendar')}>
      <div class="form">
        <p class="hint">{rt('plan.calendarHint')}</p>
        {!url ? <Spinner /> : (
          <>
            <input class="input" readOnly value={url} onFocus={(e) => (e.target as HTMLInputElement).select()} aria-label={rt('plan.calendar')} />
            <div class="row-actions wrap">
              <a class="btn btn-primary" href={url.replace(/^https?:/, 'webcal:')}><span>{rt('plan.calendar')}</span></a>
              <Button icon="copy" onClick={async () => toast((await copyText(url)) ? rt('share.copied') : rt('share.copyFailed'))}>{rt('share.copy')}</Button>
              <Button variant="quiet" onClick={make}>{rt('plan.calendarNew')}</Button>
              <Button variant="danger" onClick={async () => { await del('/api/mealplan/calendar').catch(errorToast); onClose(); }}>{rt('plan.calendarOff')}</Button>
            </div>
          </>
        )}
      </div>
    </Sheet>
  );
}
