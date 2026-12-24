// Wochenzettel: sieben Tage, Vorschläge für freie Tage (ohne KI), Verschieben per langem Druck, Zutaten der Woche auf die Liste.
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { Linking, Pressable, View, useWindowDimensions } from 'react-native';
import { useFocusEffect } from 'expo-router';
import Animated, { FadeInLeft, FadeInRight, useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import { scheduleOnRN } from 'react-native-worklets';
import { errorToast, refreshList, toast, useStore, type ListSummary } from '@web/store';
import { rt } from '@web/recipes/i18n';
import { ix } from '@web/lib/introText';
import { aiAvailable, useLibrary, type Recipe } from '@web/recipes/data';
import { usePantry } from '@web/recipes/pantry';
import { suggestForDays, weekIngredientCount } from '@shared/recipe/suggest';
import { matchQuery, sortRecipes } from '@shared/recipe/search';
import { totalTime } from '@shared/recipe/model';
import { normalize } from '@shared/normalize';
import { ApiError, copyOf, del, get, keep, patch, post } from '@/platform/api';
import { D2, D3, EASE, useTheme } from '@/theme';
import { go } from '@/features/nav';
import { todayDirty } from '@/features/signal';
import { L } from '@/features/text';
import { Button, Check, Col, Empty, Field, Glyph, Header, IconButton, Input, Line, Link, Press, Row, Screen, Segmented, Select, Sheet, Spinner, T, buzz, copyToast, isoDay, parseDay, showDay } from '@/ui';
import { ExtLinks } from './ext-links';
import { Portions } from './recipe';
import { RecipeImage } from './recipe-image';
import { lang, mins } from './recipe-parts';

type Slot = 'breakfast' | 'lunch' | 'dinner' | 'snack';
const SLOTS: Slot[] = ['breakfast', 'lunch', 'dinner', 'snack'];
interface Entry { id: string; day: string; slot: Slot; recipeId: string | null; title: string; servings: number; image: string | null; minutes: number | null; by: string | null; makeAhead?: string | null }
const monday = (d = new Date()) => { const x = new Date(d); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); x.setHours(12, 0, 0, 0); return x; };
const plus = (d: Date, n: number) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const longDay = (d: string) => showDay(d, { weekday: 'long', day: 'numeric', month: 'long' });
function shortPrep(step: string): string {
  const one = step.replace(/^\s*\d+[.)]\s*/, '').split(/(?<=[.!?])\s/)[0].trim().replace(/[.!?]$/, '');
  return one.length > 56 ? `${one.slice(0, 55).replace(/\s+\S*$/, '')}…` : one;
}

/** Diese Woche, wie sie zuletzt auf dem Gerät war (sonst null) */
const lastWeek = (d: Date) => copyOf<{ entries: Entry[] }>(`/api/mealplan?from=${isoDay(d)}&to=${isoDay(plus(d, 6))}`)?.entries ?? null;

export default function Plan() {
  const lib = useLibrary();
  const all = useStore((s) => s.lists);
  const lists = useMemo(() => all.filter((l) => l.kind === 'shopping' && l.role !== 'viewer'), [all]);
  const me = useStore((s) => s.me);
  // Vorschläge dürfen einen Moment später kommen als der Wechsel hierher
  const details = useDeferredValue(useStore((s) => s.details));
  const inPantry = usePantry();
  const [start, setStart] = useState(monday());
  const [dir, setDir] = useState(0);
  const [entries, setEntries] = useState<Entry[] | null>(() => lastWeek(monday()));
  const [adding, setAdding] = useState<string | null>(null);
  const [sheet, setSheet] = useState<'' | 'list' | 'cal' | 'menu' | 'ai'>('');
  const [entry, setEntry] = useState<{ e: Entry; days: boolean } | null>(null);
  const [ai, setAi] = useState(false);
  const [over, setOver] = useState<number | null>(null);
  const rows = useSharedValue<Array<{ y: number; h: number }>>([]);
  useEffect(() => { void aiAvailable().then(setAi); }, []);
  const days = Array.from({ length: 7 }, (_, i) => isoDay(plus(start, i)));
  const [from, to] = [days[0], days[6]];
  const wanted = useRef(from);
  wanted.current = from;
  const load = () => get<{ entries: Entry[] }>(`/api/mealplan?from=${from}&to=${to}`).then((r) => { if (wanted.current === from) setEntries(keep<Entry[] | null>(r.entries)); }).catch(errorToast);
  const changed = () => { todayDirty.set(todayDirty.get() + 1); return load(); };
  useFocusEffect(useCallback(() => { void load(); }, [from]));
  const shift = (n: number) => { buzz.tap(); setDir(n); const next = plus(start, n * 7); setEntries(lastWeek(next)); setStart(next); };
  const today = isoDay(new Date());
  const thisWeek = isoDay(monday());
  const byId = useMemo(() => new Map((lib?.recipes ?? []).map((r) => [r.id, r])), [lib]);
  // Was schon im Vorrat ist oder offen auf einer Einkaufsliste steht
  const onList = useMemo(() => { const s = new Set<string>(); for (const l of lists) for (const i of details[l.id]?.items ?? []) if (i.status === 'open') s.add(normalize(i.name)); return s; }, [lists, details]);
  const has = (g: { name: string; section?: string }) => inPantry(g as never) || onList.has(normalize(g.name.replace(/\[\[|\]\]/g, '')));
  const planned = useMemo(() => (entries ?? []).map((e) => (e.recipeId ? byId.get(e.recipeId) : undefined)).filter(Boolean) as Recipe[], [entries, byId]);
  const suggestions = useMemo(() => (entries && lib ? suggestForDays(days.filter((d) => d >= today && !entries.some((e) => e.day === d)), lib.recipes, { now: Date.now(), planned, has }) : new Map<string, Recipe>()), [entries, lib, details, from]);
  const count = useMemo(() => weekIngredientCount(planned, has), [planned, details]);
  const names = useMemo(() => { const s = new Set<string>(); for (const x of details[me?.default_list_id ?? '']?.members ?? []) if (x.name && x.name !== me?.name) s.add(x.name); for (const e of entries ?? []) if (e.by && e.by !== me?.name) s.add(e.by); return [...s].slice(0, 2); }, [details, me, entries]);

  const put = (day: string, r: Recipe) => post('/api/mealplan', { day, slot: 'dinner', recipeId: r.id, servings: r.servings ?? 2 });
  const plan = async (day: string, r: Recipe) => { buzz.light(); try { await put(day, r); toast(rt('plan.planned', { t: r.title })); void changed(); } catch (e) { errorToast(e); } };
  const fill = async () => {
    if (!lib || !entries) return;
    const picks = suggestForDays(days.filter((d) => d >= today && !entries.some((e) => e.day === d && e.slot === 'dinner')), lib.recipes, { now: Date.now(), planned, has });
    if (!picks.size) { toast(rt('plan.nothingToSuggest')); return; }
    try { for (const [d, r] of picks) await put(d, r); toast(rt('plan.suggested', { n: picks.size })); } catch (e) { errorToast(e); }
    void changed();
  };
  const move = async (e: Entry, day: string) => {
    if (day === e.day) return;
    setEntries((es) => es?.map((x) => (x.id === e.id ? { ...x, day } : x)) ?? es);
    try { await patch(`/api/mealplan/${e.id}`, { day }); buzz.light(); toast(rt('plan.moved', { d: showDay(day, { weekday: 'long', day: 'numeric', month: 'numeric' }) })); todayDirty.set(todayDirty.get() + 1); } catch (err) { errorToast(err); void load(); }
  };
  const swipe = usePanGesture({ activeOffsetX: [-32, 32], failOffsetY: [-16, 16], onDeactivate: (e) => { 'worklet'; if (Math.abs(e.translationX) > 72) scheduleOnRN(shift, e.translationX < 0 ? 1 : -1); } });

  const title = from === thisWeek ? rt('plan.week') : from === isoDay(plus(monday(), 7)) ? rt('plan.weekNext') : from === isoDay(plus(monday(), -7)) ? rt('plan.weekPrev') : rt('plan.weekOf', { d: showDay(from, { day: 'numeric', month: 'long' }) });
  const a = parseDay(from).getMonth() === parseDay(to).getMonth() && lang() === 'de' ? `${parseDay(from).getDate()}.` : showDay(from, { day: 'numeric', month: 'long' });
  const sub = [rt('plan.range', { a, b: showDay(to, { day: 'numeric', month: 'long' }) }), names.length ? rt('plan.with', { names: names.join(', ') }) : ''].filter(Boolean).join(' · ');
  const close = () => setSheet('');
  return (
    <Screen room="table" tabs onRefresh={load}>
      <Header title={title} sub={sub} actions={<><IconButton icon="back" label={rt('plan.prevWeek')} onPress={() => shift(-1)} /><IconButton icon="forward" label={rt('plan.nextWeek')} onPress={() => shift(1)} /><IconButton icon="more" label={rt('plan.menu')} onPress={() => setSheet('menu')} /></>} />
      {entries?.length === 0 && <Empty photo="baguette" title={ix('empty.plan.h')} action={<Button variant="primary" onPress={() => setAdding(today >= from && today <= to ? today : from)}>{ix('empty.plan.act')}</Button>}>{ix('empty.plan.b')}</Empty>}
      {!entries ? <Spinner /> : (
        <GestureDetector gesture={swipe}>
          <View collapsable={false}>
            <Animated.View key={from} entering={dir ? (dir > 0 ? FadeInRight : FadeInLeft).duration(D3).easing(EASE) : undefined}>
              {days.map((day, i) => {
                const es = entries.filter((e) => e.day === day).sort((x, y) => SLOTS.indexOf(x.slot) - SLOTS.indexOf(y.slot));
                return <Day key={day} day={day} today={day === today} past={day < today} drop={over === i} onRow={(y, h) => { rows.value = Object.assign([...rows.value], { [i]: { y, h } }); }} lifted={over !== null && es.length > 0}>
                  {es.map((e) => <Meal key={e.id} e={e} r={e.recipeId ? byId.get(e.recipeId) : undefined} index={i} rows={rows} onOver={setOver} onDrop={(n) => { setOver(null); if (n !== null) void move(e, days[n]); }} onMenu={() => setEntry({ e, days: false })} />)}
                  {!es.length && <Free sug={suggestions.get(day)} onOpen={() => setAdding(day)} onPick={(r) => void plan(day, r)} />}
                </Day>;
              })}
            </Animated.View>
          </View>
        </GestureDetector>
      )}
      {!!entries?.length && <Row between gap={12} style={{ paddingTop: 20 }}><T size="sm" tone="ink2" num style={{ flex: 1 }}>{count > 0 ? rt('plan.ingN', { n: count }) : rt('plan.ingNone')}</T><Button variant="primary" disabled={!entries.some((e) => e.recipeId) || !lists.length} onPress={() => setSheet('list')}>{rt('plan.toListShort')}</Button></Row>}

      <Sheet open={sheet === 'menu'} onClose={close} title={rt('plan.menu')}>
        <Col>
          <Line lead="sparkles" title={rt('plan.suggest')} disabled={!lib?.recipes.length} onPress={() => { close(); void fill(); }} />
          {ai && <Line lead="sparkles" title={rt('week.menu')} disabled={!lib?.recipes.length} onPress={() => setSheet('ai')} />}
          <Line lead="calendar" title={rt('plan.calendar')} onPress={() => setSheet('cal')} />
          {from !== thisWeek && <Line lead="back" title={rt('plan.thisWeek')} onPress={() => { close(); setDir(from > thisWeek ? -1 : 1); setEntries(lastWeek(monday())); setStart(monday()); }} />}
          <ExtLinks place="mealplan" vars={{ week: from, from, to }} onOpen={close} />
        </Col>
      </Sheet>
      <Sheet open={!!entry} onClose={() => setEntry(null)} title={entry?.e.title ?? ''}>
        {entry && (entry.days ? <Col>{days.map((d) => <Line key={d} title={longDay(d)} current={d === entry.e.day} disabled={d === entry.e.day} onPress={() => { const e = entry.e; setEntry(null); void move(e, d); }} />)}</Col> : (
          <Col>
            {entry.e.recipeId && <Line lead="pot" title={rt('plan.cook')} onPress={() => { const e = entry.e; const base = byId.get(e.recipeId!)?.servings; setEntry(null); go(`/recipes/${e.recipeId}/cook?f=${base ? e.servings / base : 1}`); }} />}
            {entry.e.recipeId && <Line lead="book" title={rt('plan.openRecipe')} onPress={() => { const e = entry.e; setEntry(null); go(`/recipes/${e.recipeId}`); }} />}
            <Line lead="plus" title={rt('plan.addMore')} onPress={() => { const d = entry.e.day; setEntry(null); setAdding(d); }} />
            <Line lead="calendar" title={rt('plan.moveDay')} onPress={() => setEntry({ e: entry.e, days: true })} />
            <Line lead="trash" tone="danger" title={rt('common.remove')} last onPress={async () => { const e = entry.e; setEntry(null); try { await del(`/api/mealplan/${e.id}`); void changed(); } catch (x) { errorToast(x); } }} />
            <T size="sm" tone="ink2" style={{ paddingTop: 12 }}>{rt('plan.dragHint')}</T>
          </Col>
        ))}
      </Sheet>
      {adding && <AddMeal day={adding} recipes={lib?.recipes ?? []} onClose={() => setAdding(null)} onDone={() => { setAdding(null); void changed(); }} />}
      {sheet === 'ai' && lib && <AiWeek from={from} recipes={lib.recipes} put={put} onClose={close} onDone={() => { close(); void changed(); }} />}
      {sheet === 'cal' && <CalendarSheet onClose={close} />}
      {sheet === 'list' && entries && <WeekToList entries={entries.filter((e) => e.recipeId)} lists={lists} preset={me?.default_list_id ?? null} from={from} to={to} onClose={close} />}
    </Screen>
  );
}
function Day({ day, today, past, drop, lifted, onRow, children }: { day: string; today: boolean; past: boolean; drop: boolean; lifted: boolean; onRow: (y: number, h: number) => void; children: React.ReactNode }) {
  const { c, r } = useTheme();
  return (
    <View onLayout={(e) => onRow(e.nativeEvent.layout.y, e.nativeEvent.layout.height)} style={{ zIndex: lifted ? 2 : 1 }}>
      <Row gap={12} top style={{ minHeight: 88, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: c.rule, backgroundColor: drop ? c.sunk : undefined, borderRadius: drop ? r.sm : 0, opacity: past ? 0.6 : 1 }}>
        <Col style={{ width: 52, paddingTop: 2 }} accessibilityLabel={longDay(day)}><T w={500} tone={today ? 'accent' : 'ink'}>{showDay(day, { weekday: 'short' }).replace('.', '')}</T><T size="sm" tone={today ? 'accent' : 'ink3'} num>{Number(day.slice(8))}.{Number(day.slice(5, 7))}.</T></Col>
        <Col flex gap={12}>{children}</Col>
      </Row>
    </View>
  );
}
function Free({ sug, onOpen, onPick }: { sug?: Recipe; onOpen: () => void; onPick: (r: Recipe) => void }) {
  return (
    <Col gap={2}>
      <Pressable onPress={onOpen} accessibilityRole="button" style={{ minHeight: 32, justifyContent: 'center' }}><T tone="ink3">{rt('plan.open')}</T></Pressable>
      {sug && <Pressable onPress={() => onPick(sug)} accessibilityRole="button" style={{ minHeight: 36, justifyContent: 'center' }}><T size="sm" tone="ink2">{rt('plan.suggestion')}: <T inherit tone="accent">{sug.title}</T></T></Pressable>}
    </Col>
  );
}
function Meal({ e, r, index, rows, onOver, onDrop, onMenu }: { e: Entry; r?: Recipe; index: number; rows: SharedValue<Array<{ y: number; h: number }>>; onOver: (n: number | null) => void; onDrop: (n: number | null) => void; onMenu: () => void }) {
  const { c, r: rad } = useTheme();
  const wide = useWindowDimensions().width >= 720;
  const dy = useSharedValue(0);
  const up = useSharedValue(0);
  const at = useSharedValue(index);
  const lift = () => { buzz.firm(); onOver(index); };
  const pan = usePanGesture({
    activateAfterLongPress: 380,
    onActivate: () => { 'worklet'; at.value = index; up.value = withTiming(1, { duration: D2 }); scheduleOnRN(lift); },
    onUpdate: (g) => {
      'worklet';
      dy.value = g.translationY;
      const own = rows.value[index];
      if (!own) return;
      const mid = own.y + own.h / 2 + g.translationY;
      let hit = index;
      rows.value.forEach((x, i) => { if (x && mid >= x.y && mid < x.y + x.h) hit = i; });
      if (hit !== at.value) { at.value = hit; scheduleOnRN(onOver, hit); }
    },
    onFinalize: () => { 'worklet'; if (up.value === 0) return; const to = at.value; up.value = withTiming(0, { duration: D2 }); dy.value = withTiming(0, { duration: to === index ? D2 : 0 }); scheduleOnRN(onDrop, to === index ? null : to); },
  });
  const style = useAnimatedStyle(() => ({ transform: [{ translateY: dy.value }, { scale: 1 + up.value * 0.02 }], zIndex: up.value > 0 ? 5 : 0, backgroundColor: up.value > 0 ? c.raised : 'transparent', borderRadius: rad.md }));
  const meta = [e.recipeId ? (e.minutes ? mins(e.minutes) : '') : rt('plan.note'), e.recipeId ? rt('plan.servingsN', { n: e.servings }) : '', e.by ?? '', e.slot !== 'dinner' ? rt(`slot.${e.slot}`) : ''].filter(Boolean).join(' · ');
  return (
    <GestureDetector gesture={pan}>
      <Animated.View style={style} collapsable={false}>
        <Row gap={12} top>
          <Press onPress={() => (e.recipeId ? go(`/recipes/${e.recipeId}`) : onMenu())} style={{ flex: 1, flexDirection: 'row', gap: 12 }}>
            <Col flex gap={2}><T serif w={500} lines={2}>{e.title}</T>{!!meta && <T size="sm" tone="ink2" num>{meta}</T>}{!!e.makeAhead && <T size="sm" tone="accent" lines={2}>{rt('plan.prep')}: {shortPrep(e.makeAhead)}</T>}</Col>
            {e.recipeId && <RecipeImage src={e.image} title={e.title} recipe={r} style={{ width: wide ? 112 : 84, height: wide ? 84 : 64, borderRadius: rad.sm }} />}
          </Press>
          <IconButton icon="more" size={18} color={c.ink3} label={`${rt('plan.entryMenu')}: ${e.title}`} onPress={onMenu} style={{ marginRight: -12 }} />
        </Row>
      </Animated.View>
    </GestureDetector>
  );
}

export function RecipePicker({ recipes, onPick, autoFocus }: { recipes: Recipe[]; onPick: (r: Recipe) => void; autoFocus?: boolean }) {
  const { c, r: rad } = useTheme();
  const [q, setQ] = useState('');
  const shown = useMemo(() => (q.trim() ? recipes.filter((r) => matchQuery(r, q)) : sortRecipes(recipes, 'lastCooked', lang())).slice(0, 40), [q, recipes]);
  return (
    <Col gap={8}>
      <Row gap={8} style={{ backgroundColor: c.sunk, borderRadius: rad.sm, paddingLeft: 12 }}><Glyph name="search" size={18} color={c.ink3} /><Input bare value={q} onChangeText={setQ} autoFocus={autoFocus} placeholder={rt('lib.search')} accessibilityLabel={rt('lib.searchLabel')} autoCorrect={false} style={{ flex: 1 }} /></Row>
      <Col>{shown.map((r) => <Line key={r.id} minHeight={68} lead={<RecipeImage src={r.image} title={r.title} recipe={r} style={{ width: 68, height: 52, borderRadius: rad.sm }} />} title={<T serif w={500} lines={2}>{r.title}</T>} sub={totalTime(r) ? mins(totalTime(r)) : ''} onPress={() => onPick(r)} label={r.title} />)}</Col>
    </Col>
  );
}
function AddMeal({ day, recipes, onClose, onDone }: { day: string; recipes: Recipe[]; onClose: () => void; onDone: () => void }) {
  const { r: rad } = useTheme();
  const [slot, setSlot] = useState<Slot>('dinner');
  const [pick, setPick] = useState<Recipe | null>(null);
  const [servings, setServings] = useState(2);
  const [free, setFree] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => { setBusy(true); try { await post('/api/mealplan', { day, slot, recipeId: pick?.id ?? null, title: pick ? undefined : free.trim(), servings }); buzz.done(); onDone(); } catch (e) { errorToast(e); setBusy(false); } };
  return (
    <Sheet open onClose={onClose} title={longDay(day)} wide footer={<Button variant="primary" full busy={busy} disabled={!pick && !free.trim()} onPress={save}>{rt('plan.add')}</Button>}>
      <Segmented label={rt('plan.slot')} value={slot} onChange={setSlot} options={SLOTS.map((s) => ({ value: s, label: rt(`slot.${s}`) }))} />
      {pick ? <><Row gap={12}><RecipeImage src={pick.image} title={pick.title} recipe={pick} style={{ width: 84, height: 64, borderRadius: rad.sm }} /><T serif w={500} style={{ flex: 1 }}>{pick.title}</T><Link onPress={() => setPick(null)}>{rt('plan.change')}</Link></Row><Row between><T>{rt('recipe.servings')}</T><Portions value={servings} onChange={setServings} /></Row></> : (
        <><Field label={rt('plan.free')}><Input value={free} onChangeText={setFree} placeholder={rt('plan.freePh')} onSubmitEditing={() => free.trim() && void save()} /></Field>{recipes.length > 0 && <RecipePicker recipes={recipes} onPick={(r) => { buzz.tap(); setPick(r); setServings(r.servings ?? 2); }} />}</>
      )}
    </Sheet>
  );
}

interface WeekDay { day: string; recipeId: string; title: string; why: string }
/** Woche mit KI vorschlagen: Wünsche, Vorschau, erst beim Übernehmen wird gespeichert. */
function AiWeek({ from, recipes, put, onClose, onDone }: { from: string; recipes: Recipe[]; put: (day: string, r: Recipe) => Promise<unknown>; onClose: () => void; onDone: () => void }) {
  const { r: rad } = useTheme();
  const [wishes, setWishes] = useState('');
  const [stage, setStage] = useState<'wishes' | 'working' | 'preview'>('wishes');
  const [days, setDays] = useState<WeekDay[]>([]);
  const [error, setError] = useState('');
  const [swap, setSwap] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const byId = useMemo(() => new Map(recipes.map((r) => [r.id, r])), [recipes]);
  const run = async () => {
    setStage('working'); setError('');
    try {
      const r = await post<{ days: WeekDay[] }>('/api/mealplan/ai-week', { from, wishes: wishes.trim() || undefined });
      const ok = r.days.filter((d) => byId.has(d.recipeId));
      setDays(ok);
      if (ok.length) setStage('preview'); else { setError(rt('week.none')); setStage('wishes'); }
    } catch (e) { const s = e instanceof ApiError ? e.status : 0; setError(rt(s === 503 || s === 429 ? 'week.busy' : s === 501 ? 'week.off' : 'week.fail')); setStage('wishes'); }
  };
  const apply = async () => { setSaving(true); try { for (const d of days) await put(d.day, byId.get(d.recipeId)!); toast(rt('week.applied', { n: days.length })); onDone(); } catch (e) { errorToast(e); setSaving(false); } };
  const footer = stage === 'wishes' ? <Button variant="primary" full onPress={run}>{rt('week.go')}</Button> : stage === 'working' ? undefined : swap ? <Button variant="quiet" onPress={() => setSwap(null)}>{rt('common.cancel')}</Button>
    : <Row between><Button variant="quiet" onPress={() => setStage('wishes')}>{rt('week.again')}</Button><Button variant="primary" busy={saving} disabled={!days.length} onPress={apply}>{rt('week.apply')}</Button></Row>;
  return (
    <Sheet open onClose={onClose} title={rt('week.title')} wide footer={footer}>
      {stage === 'wishes' && <><T size="sm" tone="ink2">{rt('week.lede')}</T><Field label={rt('week.wishes')}><Input value={wishes} onChangeText={setWishes} maxLength={300} placeholder={rt('week.wishesPh')} onSubmitEditing={run} /></Field>{!!error && <T tone="danger">{error}</T>}</>}
      {stage === 'working' && <Col gap={12} style={{ alignItems: 'center', paddingVertical: 32 }}><Spinner /><T tone="ink2">{rt('week.working')}</T></Col>}
      {stage === 'preview' && !swap && <><T size="sm" tone="ink2">{rt('week.preview')}</T>{days.map((d) => { const r = byId.get(d.recipeId)!; return <Row key={d.day} gap={12} top><RecipeImage src={r.image} title={r.title} recipe={r} style={{ width: 84, height: 64, borderRadius: rad.sm }} /><Col flex gap={2}><T size="sm" tone="ink2">{longDay(d.day)}</T><T serif w={500}>{r.title}</T>{!!d.why && <T size="sm" tone="ink2">{d.why}</T>}<Row gap={20}><Link size="sm" onPress={() => setSwap(d.day)}>{rt('week.swap')}</Link><Link size="sm" tone="ink2" onPress={() => setDays(days.filter((x) => x.day !== d.day))}>{rt('week.remove')}</Link></Row></Col></Row>; })}</>}
      {stage === 'preview' && swap && <><T size="sm" tone="ink2">{rt('week.pick', { d: longDay(swap) })}</T><RecipePicker recipes={recipes} onPick={(r) => { setDays(days.map((d) => (d.day === swap ? { day: d.day, recipeId: r.id, title: r.title, why: '' } : d))); setSwap(null); }} /></>}
    </Sheet>
  );
}
function WeekToList({ entries, lists, preset, from, to, onClose }: { entries: Entry[]; lists: ListSummary[]; preset: string | null; from: string; to: string; onClose: () => void }) {
  const [target, setTarget] = useState(lists.find((l) => l.id === preset)?.id ?? lists[0]?.id ?? '');
  const [sel, setSel] = useState(new Set(entries.filter((e) => e.day >= isoDay(new Date())).map((e) => e.id)));
  const [busy, setBusy] = useState(false);
  const add = async () => {
    setBusy(true);
    try { const r = await post<{ added: number }>('/api/mealplan/to-list', { listId: target, from, to, ids: [...sel] }); buzz.done(); toast(rt('toList.done', { n: r.added, list: lists.find((l) => l.id === target)?.name ?? '' })); void refreshList(target); onClose(); } catch (e) { errorToast(e); setBusy(false); }
  };
  return (
    <Sheet open onClose={onClose} title={rt('plan.toList')} footer={<Button variant="primary" full busy={busy} disabled={!sel.size} onPress={add}>{rt('toList.add', { n: sel.size })}</Button>}>
      <Field label={rt('toList.target')}><Select label={rt('toList.target')} value={target} onChange={setTarget} options={lists.map((l) => ({ value: l.id, label: l.name }))} /></Field>
      <Col>{entries.map((e) => <Check key={e.id} checked={sel.has(e.id)} label={e.title} onChange={() => { const s = new Set(sel); if (!s.delete(e.id)) s.add(e.id); setSel(s); }}><T>{e.title}</T><T size="sm" tone="ink2" num>{showDay(e.day, { weekday: 'long' })} · {rt('plan.servingsN', { n: e.servings })}</T></Check>)}</Col>
      <T size="sm" tone="ink2">{rt('plan.toListHint')}</T>
    </Sheet>
  );
}
function CalendarSheet({ onClose }: { onClose: () => void }) {
  const [url, setUrl] = useState('');
  const make = () => post<{ url: string }>('/api/mealplan/calendar', {}).then((r) => setUrl(r.url)).catch(errorToast);
  useEffect(() => { void make(); }, []);
  return (
    <Sheet open onClose={onClose} title={rt('plan.calendar')}>
      <T size="sm" tone="ink2">{rt('plan.calendarHint')}</T>
      {!url ? <Spinner /> : (
        <>
          <Button variant="primary" full icon="calendar" onPress={() => void Linking.openURL(url.replace(/^https?:/, 'webcal:')).catch(() => copyToast(url))}>{L('Im Kalender abonnieren', 'Subscribe in calendar')}</Button>
          <Col><Line lead="copy" title={rt('share.copy')} sub={url} onPress={() => void copyToast(url)} /><Line lead="undo" title={rt('plan.calendarNew')} onPress={() => void make()} /><Line lead="trash" tone="danger" title={rt('plan.calendarOff')} last onPress={async () => { try { await del('/api/mealplan/calendar'); onClose(); } catch (e) { errorToast(e); } }} /></Col>
        </>
      )}
    </Sheet>
  );
}
