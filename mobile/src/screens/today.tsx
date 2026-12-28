import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { AppState, View } from 'react-native';
import { addItems, createList, entryToInput, errorToast, getMatcher, getState, refreshInvitations, refreshList, removeItem, subscribe, toast, useStore, type AddInput } from '@web/store';
import { getLang, t } from '@web/i18n';
import { rt } from '@web/recipes/i18n';
import { useLibrary, type Recipe } from '@web/recipes/data';
import { useIngredientId, usePantry } from '@web/recipes/pantry';
import { classifyOmni, omniPath } from '@web/lib/omni';
import { haveSet, missingIngredients } from '@web/lib/missing';
import { safeGet, safeSet } from '@web/lib/storage';
import { dismissHint } from '@web/lib/hints';
import { ix } from '@web/lib/introText';
import { isCandidate, scoreRecipe } from '@shared/recipe/suggest';
import { parseEntry, parseInput } from '@shared/parser';
import { normalize } from '@shared/normalize';
import type { Piece } from '@shared/today';
import { getIfChanged, post } from '@/platform/api';
import { onConnectivity } from '@/platform/online';
import { useTheme } from '@/theme';
import { go } from '@/features/nav';
import { profileOpen, todayDirty } from '@/features/signal';
import { speechSupported, useVoice } from '@/features/voice';
import { Button, Col, Empty, Glyph, IconButton, ItemPic, Line, Press, Row, Screen, SectionTitle, Sheet, T, relTime, useWide } from '@/ui';
import { Dock, DOCK_H, Suggest } from './dock';
import { Hint } from './hint';
import { Notices } from './notices';
import { RecipeImage } from './recipe-image';
import { mins } from './recipe-parts';

interface TodayData {
  day: string; note: Piece[][];
  tonight: { title: string; recipeId: string | null; servings: number; minutes: number | null; image: string | null } | null;
  list: { id: string; name: string; open: number; done: number } | null;
}
interface Cache { at: number; day: string; etag: string | null; data: TodayData }
const KEY = 'kiepe.today';
/** Datum des Geräts, nicht UTC (sonst wäre es abends schon „morgen“) */
export const localDay = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const readCache = (): Cache | null => { try { const c = JSON.parse(safeGet(KEY) ?? 'null') as Cache | null; return Array.isArray(c?.data?.note) ? c : null; } catch { return null; } }; // unvollständig gespeichert: verwerfen statt abstürzen

function useToday() {
  const [cache, setCache] = useState(readCache);
  const [offline, setOffline] = useState(false);
  const busy = useRef(false);
  const latest = useRef(cache);
  latest.current = cache;
  const load = async (force = false) => {
    const day = localDay();
    const c = latest.current;
    if (busy.current || (!force && c && c.day === day && Date.now() - c.at < 60_000)) return;
    busy.current = true;
    try {
      const res = await getIfChanged<TodayData>(`/api/today?day=${day}`, c && c.day === day ? c.etag : undefined);
      const next: Cache = res.changed ? { at: Date.now(), day, etag: res.etag, data: res.data } : { ...c!, at: Date.now() };
      safeSet(KEY, JSON.stringify(next));
      if (res.changed || !c || c.day !== day) setCache(next); else latest.current = next;
      setOffline(false);
    } catch { setOffline(true); } finally { busy.current = false; }
  };
  useEffect(() => {
    void load(true);
    const a = AppState.addEventListener('change', (s) => { if (s === 'active') void load(); });
    const off = onConnectivity((on: boolean) => { if (on) void load(); });
    const dirty = todayDirty.sub(() => { setTimeout(() => void load(true), 400); });
    // Hat sich die Liste geändert, gleich neu holen: Dann stimmt der Satz schon, wenn man herwechselt
    const open = () => { const id = latest.current?.data.list?.id; return id && getState().lists.find((l) => l.id === id)?.openCount; };
    let last = open(), wait: ReturnType<typeof setTimeout> | undefined;
    const list = subscribe(() => { const n = open(); if (n === last) return; last = n; clearTimeout(wait); wait = setTimeout(() => void load(true), 900); });
    return () => { a.remove(); off(); dirty(); list(); clearTimeout(wait); };
  }, []);
  // Beim Herwechseln kurz nachfragen; unverändert kostet das fast nichts
  useFocusEffect(useCallback(() => { void load(true); }, []));
  // War die Kiepe nicht erreichbar, von selbst weiter versuchen
  useEffect(() => {
    if (!offline) return;
    const i = setInterval(() => { if (AppState.currentState === 'active') void load(true); }, 15_000);
    return () => clearInterval(i);
  }, [offline]);
  return { data: cache?.data ?? null, offline, reload: () => load(true) };
}

const toInputs = (names: string[]) => names.map((n) => entryToInput(parseEntry(n, getMatcher())));
/** Auf die Standardliste legen, mit „Rückgängig“; danach „Heute“ neu rechnen lassen. */
async function addToDefault(listId: string, list: string, inputs: AddInput[]) {
  const before = new Set((getState().details[listId]?.items ?? []).map((i) => i.id));
  const { already } = await addItems(listId, inputs);
  const wanted = new Set(inputs.map((i) => normalize(i.name)));
  const made = (getState().details[listId]?.items ?? []).filter((i) => !before.has(i.id) && wanted.has(normalize(i.name)));
  if (made.length) toast(made.length === 1 ? t('omni.addedOne', { name: made[0].name, list }) : t('omni.addedMany', { n: made.length, list }), { label: t('undo.button'), run: () => { for (const c of made) void removeItem(listId, c.id, { record: false }).catch(errorToast); } });
  else if (already.length) toast(t('add.already', { name: already[0].name }));
  todayDirty.set(todayDirty.get() + 1);
}
const A = ({ children, onPress }: { children: string; onPress: () => void }) => <T inherit tone="accent" accessibilityRole="link" suppressHighlighting onPress={onPress}>{children}</T>;

function Note({ note, listId, listName }: { note: Piece[][]; listId: string | null; listName: string }) {
  const open = (p: Piece) => {
    const k = p.link!;
    const id = k.id ?? listId;
    if (k.kind === 'add' && k.value && listId) void addToDefault(listId, listName, toInputs([k.value])).catch(errorToast);
    else if (k.kind === 'list' && id) go(`/lists/${id}`);
    else if (k.kind === 'shop' && id) go(`/lists/${id}/shop`);
    else if (k.kind === 'recipe' && k.id) go(`/recipes/${k.id}`);
    else if (k.kind === 'plan') go('/plan');
  };
  return <T size="lg" style={{ marginBottom: 24 }}>{note.map((s, i) => <T key={i} size="lg">{i > 0 && ' '}{s.map((p, j) => (p.link ? <T key={j} size="lg" tone="accent" accessibilityRole="link" suppressHighlighting onPress={() => open(p)}>{p.text}</T> : p.text))}</T>)}</T>;
}

function Hero({ title, kicker, image, recipe, meta, children, onOpen }: { title: string; kicker?: string; image: string | null | undefined; recipe?: Recipe; meta: React.ReactNode; children?: React.ReactNode; onOpen?: () => void }) {
  const { r } = useTheme();
  const wide = useWide();
  return (
    <View style={[{ gap: 16, marginBottom: 24 }, wide && { flexDirection: 'row', gap: 32, alignItems: 'center' }]}>
      <Press onPress={onOpen} disabled={!onOpen} accessibilityLabel={title} style={[{ borderRadius: r.lg, overflow: 'hidden', aspectRatio: 4 / 3 }, wide && { flex: 1.2 }]}><RecipeImage src={image} title={title} recipe={recipe} style={{ width: '100%', height: '100%' }} /></Press>
      <Col gap={6} style={wide ? { flex: 1 } : undefined}>
        {!!kicker && <T size="sm" w={500} tone="ink2">{kicker}</T>}
        <T size="2xl" serif w={500} accessibilityRole="header" onPress={onOpen} suppressHighlighting>{title}</T>
        <T tone="ink2" num>{meta}</T>
        {children}
      </Col>
    </View>
  );
}

function Tonight({ data, recipe, listId, listName }: { data: NonNullable<TodayData['tonight']>; recipe: Recipe | undefined; listId: string | null; listName: string }) {
  const inPantry = usePantry();
  const details = useStore((s) => s.details);
  const lists = useStore((s) => s.lists);
  const [sheet, setSheet] = useState(false);
  const missing = useMemo(() => {
    if (!recipe) return [];
    const open: Array<{ name: string; catalogId: string | null }> = [];
    for (const l of lists) if (l.kind !== 'pantry') for (const it of details[l.id]?.items ?? []) if (it.status === 'open') open.push({ name: it.name, catalogId: it.catalogId });
    const m = getMatcher();
    return missingIngredients(recipe.ingredients, haveSet(open), { inPantry, catalogId: (n) => parseEntry(n, m).item?.id ?? null });
  }, [recipe?.id, recipe?.ingredients, details, lists, inPantry]);
  const add = (names: string[]) => { if (listId) void addToDefault(listId, listName, toInputs(names)).catch(errorToast); };
  let lack: React.ReactNode = null;
  if (missing.length === 1) lack = <>{t('today.missing1', { a: '\u0000' }).split('\u0000')[0]}<A onPress={() => add([missing[0].name])}>{missing[0].name}</A></>;
  else if (missing.length === 2) {
    const [pre, mid, end] = t('today.missing2', { a: '\u0000', b: '\u0001' }).split(/[\u0000\u0001]/);
    lack = <>{pre}<A onPress={() => add([missing[0].name])}>{missing[0].name}</A>{mid}<A onPress={() => add([missing[1].name])}>{missing[1].name}</A>{end}</>;
  } else if (missing.length > 2) lack = <A onPress={() => setSheet(true)}>{t('today.missingN', { n: missing.length })}</A>;
  const open = data.recipeId ? () => go(`/recipes/${data.recipeId}`) : undefined;
  return (
    <>
      <Hero title={data.title} image={data.image ?? recipe?.image} recipe={recipe} onOpen={open} meta={<>{[data.minutes ? mins(data.minutes) : '', t('today.for', { n: data.servings })].filter(Boolean).join(' · ')}{lack && <> · {lack}</>}</>}>
        {data.recipeId && <Row gap={8} style={{ marginTop: 10 }}><Button variant="primary" onPress={() => go(`/recipes/${data.recipeId}/cook`)}>{t('today.cook')}</Button><Button onPress={open}>{t('today.toRecipe')}</Button></Row>}
      </Hero>
      <Sheet open={sheet} onClose={() => setSheet(false)} title={t('today.missingTitle')} footer={<Button variant="primary" full onPress={() => { add(missing.map((m) => m.name)); setSheet(false); }}>{t('today.allToList')}</Button>}>
        <Col>{missing.map((m) => <Line key={m.name} lead={<ItemPic item={{ name: m.name, icon: getMatcher().guessIcon(m.name), catalogId: null }} size={40} />} title={m.name} />)}</Col>
      </Sheet>
    </>
  );
}

function Suggestions({ recipes, onPlanned }: { recipes: Recipe[]; onPlanned: () => void }) {
  const inPantry = usePantry();
  const idOf = useIngredientId();
  const ready = idOf('Zwiebel') !== null;
  const { r: rad } = useTheme();
  const picks = useMemo(() => {
    const ctx = { day: localDay(), now: Date.now(), planned: [], has: inPantry, month: new Date().getMonth() + 1, idOf };
    const top = recipes.filter(isCandidate).map((r) => ({ r, s: scoreRecipe(r, ctx) })).sort((a, b) => b.s - a.s || (a.r.lastCookedAt ?? 0) - (b.r.lastCookedAt ?? 0) || b.r.createdAt - a.r.createdAt).slice(0, 3).map((x) => x.r);
    return top.length ? top : [...recipes].sort((a, b) => (a.lastCookedAt ?? 0) - (b.lastCookedAt ?? 0) || b.createdAt - a.createdAt).slice(0, 3);
  }, [recipes, ready, inPantry]);
  const [busy, setBusy] = useState('');
  const plan = async (r: Recipe) => {
    setBusy(r.id);
    try { await post('/api/mealplan', { day: localDay(), slot: 'dinner', recipeId: r.id, servings: r.servings ?? 2 }); toast(t('today.planned', { t: r.title })); onPlanned(); } catch (e) { errorToast(e); } finally { setBusy(''); }
  };
  if (!picks.length) return null;
  const sub = (r: Recipe) => [r.totalMin ? mins(r.totalMin) : '', r.lastCookedAt ? t('today.last', { when: relTime(r.lastCookedAt) }) : t('today.never')].filter(Boolean).join(' · ');
  const [first, ...rest] = picks;
  return (
    <>
      <Hero title={first.title} kicker={t('today.idea')} image={first.image} recipe={first} meta={sub(first)} onOpen={() => go(`/recipes/${first.id}`)}>
        <Row gap={8} style={{ marginTop: 10 }}><Button variant="primary" busy={busy === first.id} onPress={() => plan(first)}>{t('today.planFirst')}</Button><Button onPress={() => go(`/recipes/${first.id}`)}>{t('today.toRecipe')}</Button></Row>
      </Hero>
      {rest.length > 0 && (
        <Col style={{ marginBottom: 24 }}>
          <SectionTitle>{t('today.orElse')}</SectionTitle>
          {rest.map((r, i) => <Line key={r.id} minHeight={80} lines={2} last={i === rest.length - 1} lead={<RecipeImage src={r.image} title={r.title} recipe={r} style={{ width: 88, height: 64, borderRadius: rad.sm }} />} title={r.title} sub={sub(r)} onPress={() => go(`/recipes/${r.id}`)} end={<Button busy={busy === r.id} onPress={() => plan(r)}>{t('today.planIt')}</Button>} />)}
        </Col>
      )}
    </>
  );
}

/** Eingabeleiste für alles: Link, Frage oder Artikel. */
function OmniBar({ listId, listName, onNeedList }: { listId: string | null; listName: string; onNeedList: () => Promise<string | null> }) {
  const [text, setText] = useState('');
  const [listening, voice] = useVoice();
  const matcher = getMatcher();
  const kind = classifyOmni(text);
  const submit = async (raw = text) => {
    const o = classifyOmni(raw);
    if (!o) return;
    dismissHint('today.omni');
    setText('');
    const path = omniPath(o);
    if (path) { go(path); return; }
    try {
      const id = listId ?? (await onNeedList());
      if (id) await addToDefault(id, listId ? listName : t('omni.listName'), parseInput(o.value, matcher).map(entryToInput));
    } catch (e) { errorToast(e); }
  };
  return (
    <Dock value={text} onChangeText={setText} onSubmitEditing={() => void submit()} placeholder={listening ? t('add.listening') : t('omni.placeholder')} accessibilityLabel={t('omni.placeholder')}
      actions={text ? <IconButton icon="up" active label={t('common.add')} onPress={() => void submit()} /> : speechSupported() ? <IconButton icon="mic" label={t('add.voice')} active={listening} onPress={() => voice(getLang(), setText, (x) => void submit(x))} /> : null}>
      {kind && (kind.kind === 'items'
        ? parseInput(kind.value, matcher).map((p, i, all) => <Suggest key={i} last={i === all.length - 1} lead={<ItemPic item={{ name: p.name, icon: p.item?.i ?? p.hint?.i ?? matcher.guessIcon(p.name), catalogId: p.item?.id ?? null }} size={40} />} title={p.name} spec={p.spec} />)
        : <Suggest last lead={<View style={{ width: 40, alignItems: 'center' }}><Glyph name={kind.kind === 'url' ? 'link' : 'search'} /></View>} title={kind.kind === 'url' ? t('omni.url') : kind.kind === 'cook' ? rt('omni.cook') : t('omni.question', { q: kind.value })} onPress={() => void submit()} />)}
    </Dock>
  );
}

export default function Today() {
  const { data, offline, reload } = useToday();
  const lib = useLibrary();
  const lists = useStore((s) => s.lists);
  const me = useStore((s) => s.me);
  const listId = data?.list?.id ?? me?.default_list_id ?? lists.find((l) => l.kind === 'shopping')?.id ?? null;
  const listName = data?.list?.name ?? lists.find((l) => l.id === listId)?.name ?? t('omni.listName');
  useEffect(() => { if (listId) void refreshList(listId, { poll: true }); }, [listId]);
  const recipe = data?.tonight?.recipeId ? lib?.recipes.find((r) => r.id === data.tonight!.recipeId) : undefined;
  const empty = !!lib && lib.recipes.length === 0;
  const date = new Date().toLocaleDateString(getLang() === 'en' ? 'en-GB' : 'de-DE', { weekday: 'long', day: 'numeric', month: 'long' });
  return (
    <Screen tabs bottom={DOCK_H + 16} max={1000} onRefresh={async () => { await Promise.all([reload(), refreshInvitations()]); }} footer={<OmniBar listId={listId} listName={listName} onNeedList={() => createList(t('omni.listName'), 'shopping')} />}>
      <Row between style={{ minHeight: 44, marginBottom: 8 }}>
        <T tone="ink2">{date}{offline && ` · ${t('today.offline')}`}</T>
        <IconButton icon="user" label={t('nav.profile')} onPress={() => profileOpen.set(true)} style={{ marginRight: -10 }} />
      </Row>
      <Notices />
      {data?.tonight ? <Tonight data={data.tonight} recipe={recipe} listId={listId} listName={listName} />
        : lib && !empty ? <Suggestions recipes={lib.recipes} onPlanned={() => void reload()} />
        : empty ? <Empty photo="basil" title={ix('empty.today.h')}>{ix('empty.today.b')}</Empty> : null}
      {data && data.note.length > 0 && <Note note={data.note} listId={listId} listName={listName} />}
      <Hint id="today.omni" text={ix('hint.today')} active={!empty} />
    </Screen>
  );
}
