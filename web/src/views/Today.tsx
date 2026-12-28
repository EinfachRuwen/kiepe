// „Heute“ (docs/konzept/KONZEPT.md §4): Datum, Gericht des Abends, Notiz und die Eingabeleiste für alles.
// Eine einzige Abfrage (/api/today), bedingt per ETag und höchstens einmal pro Minute; offline gilt der letzte Stand.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import { getIfChanged, post } from '../api';
import { Button, Glyph, IconButton, ItemPic, Sheet, relTime } from '../ui';
import { addItems, createList, entryToInput, errorToast, getMatcher, getState, refreshList, removeItem, toast, useStore, type AddInput } from '../store';
import { getLang, t } from '../i18n';
import { navigate } from '../router';
import { parseEntry, parseInput } from '../../../shared/parser';
import { normalize } from '../../../shared/normalize';
import type { Piece } from '../../../shared/today';
import { RecipeImage, lang as recipeLang, mins } from '../recipes/parts';
import { useLibrary, type Recipe } from '../recipes/data';
import { useIngredientId, usePantry } from '../recipes/pantry';
import { isCandidate, scoreRecipe } from '../../../shared/recipe/suggest';
import { rt } from '../recipes/i18n';
import { classifyOmni, omniPath } from '../lib/omni';
import { haveSet, missingIngredients } from '../lib/missing';
import { listen, speechSupported } from '../lib/device';
import { safeGet, safeSet } from '../lib/storage';
import { dismissHint } from '../lib/hints';
import { ix } from '../lib/introText';
import { Hint } from './Hint';
import { EmptyState } from './EmptyState';

interface TodayData {
  day: string;
  note: Piece[][];
  tonight: { title: string; recipeId: string | null; servings: number; minutes: number | null; image: string | null } | null;
  list: { id: string; name: string; open: number; done: number } | null;
  shopper: { name: string } | null;
  repurchase: string[];
}
interface Cache { at: number; day: string; etag: string | null; data: TodayData }
const KEY = 'kiepe.today';
const FRESH_MS = 60_000;

/** Datum des Geräts als YYYY-MM-DD (nicht UTC, sonst wäre es abends schon „morgen“). */
export function localDay(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function readCache(): Cache | null {
  try { const c = JSON.parse(safeGet(KEY) ?? 'null') as Cache | null; return c && Array.isArray(c.data?.note) ? c : null; } catch { return null; } // unvollständig gespeichert: verwerfen statt abstürzen
}

function useToday() {
  const [cache, setCache] = useState<Cache | null>(readCache);
  const [offline, setOffline] = useState(false);
  const busy = useRef(false);
  const latest = useRef(cache);
  latest.current = cache;
  const load = async (force = false) => {
    const day = localDay();
    const c = latest.current;
    if (busy.current || (!force && c && c.day === day && Date.now() - c.at < FRESH_MS)) return;
    busy.current = true;
    try {
      const res = await getIfChanged<TodayData>(`/api/today?day=${day}`, c && c.day === day ? c.etag : undefined);
      const next: Cache = res.changed ? { at: Date.now(), day, etag: res.etag, data: res.data } : { ...c!, at: Date.now() };
      safeSet(KEY, JSON.stringify(next));
      setCache(next); setOffline(false);
    } catch { setOffline(true); } finally { busy.current = false; }
  };
  useEffect(() => {
    // beim Öffnen immer frisch fragen (mit ETag: unverändert = 304), nur das Nachladen im Hintergrund ist gedrosselt
    void load(true);
    const f = () => { if (document.visibilityState === 'visible') void load(); };
    const dirty = () => { setTimeout(() => void load(true), 400); };
    document.addEventListener('visibilitychange', f);
    window.addEventListener('online', f);
    window.addEventListener('kiepe:today-dirty', dirty);
    return () => { document.removeEventListener('visibilitychange', f); window.removeEventListener('online', f); window.removeEventListener('kiepe:today-dirty', dirty); };
  }, []);
  return { data: cache && cache.day === localDay() ? cache.data : cache?.data ?? null, offline, reload: () => load(true) };
}

const dateLine = () => {
  const l = getLang();
  return new Intl.DateTimeFormat(l === 'en' ? 'en-GB' : 'de-DE', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date());
};

const namesToInputs = (names: string[]) => names.map((n) => entryToInput(parseEntry(n, getMatcher())));

/** Eine Zutat bzw. mehrere auf die Standardliste legen; Rückmeldung als Hinweis mit „Rückgängig“. */
async function addToDefaultRaw(listId: string, listName: string, inputs: AddInput[]) {
  const before = new Set((getState().details[listId]?.items ?? []).map((i) => i.id));
  const { already } = await addItems(listId, inputs);
  const wanted = new Set(inputs.map((i) => normalize(i.name)));
  const created = (getState().details[listId]?.items ?? []).filter((i) => !before.has(i.id) && wanted.has(normalize(i.name)));
  if (!created.length) { if (already.length) toast(t('add.already', { name: already[0].name })); return; }
  const text = created.length === 1 ? t('omni.addedOne', { name: created[0].name, list: listName }) : t('omni.addedMany', { n: created.length, list: listName });
  toast(text, { label: t('undo.button'), run: () => { for (const c of created) void removeItem(listId, c.id, { record: false }).catch(errorToast); } });
}
async function addToDefault(listId: string, listName: string, inputs: AddInput[]) {
  await addToDefaultRaw(listId, listName, inputs);
  // Notiz und „es fehlt“ sofort neu berechnen lassen
  window.dispatchEvent(new Event('kiepe:today-dirty'));
}

function Note({ note, listId, listName }: { note: Piece[][]; listId: string | null; listName: string }) {
  const go = (p: Piece) => {
    const k = p.link!;
    if (k.kind === 'add' && k.value && listId) void addToDefault(listId, listName, namesToInputs([k.value])).catch(errorToast);
    else if (k.kind === 'list' && (k.id ?? listId)) navigate(`/lists/${k.id ?? listId}`);
    else if (k.kind === 'shop' && (k.id ?? listId)) navigate(`/lists/${k.id ?? listId}/shop`);
    else if (k.kind === 'recipe' && k.id) navigate(`/recipes/${k.id}`);
    else if (k.kind === 'plan') navigate('/plan');
  };
  return (
    <p class="today-note">
      {note.map((sentence, i) => (
        <span key={i}>{i > 0 && ' '}{sentence.map((p, j) => p.link
          ? (p.link.kind === 'add'
            ? <button type="button" class="link" key={j} onClick={() => go(p)}>{p.text}</button>
            : <a class="link" key={j} href={p.link.kind === 'list' ? `/lists/${p.link.id ?? listId}` : p.link.kind === 'shop' ? `/lists/${p.link.id ?? listId}/shop` : p.link.kind === 'recipe' ? `/recipes/${p.link.id}` : '/plan'}>{p.text}</a>)
          : <span key={j}>{p.text}</span>)}</span>
      ))}
    </p>
  );
}

function Tonight({ data, recipe, listId, listName }: { data: NonNullable<TodayData['tonight']>; recipe: Recipe | undefined; listId: string | null; listName: string }) {
  const inPantry = usePantry();
  const items = useStore((s) => s.details);
  const lists = useStore((s) => s.lists);
  const [sheet, setSheet] = useState(false);
  const missing = useMemo(() => {
    if (!recipe) return [];
    const open: Array<{ name: string; catalogId: string | null }> = [];
    for (const l of lists) if (l.kind !== 'pantry') for (const it of items[l.id]?.items ?? []) if (it.status === 'open') open.push({ name: it.name, catalogId: it.catalogId });
    const m = getMatcher();
    return missingIngredients(recipe.ingredients, haveSet(open), { inPantry, catalogId: (n) => parseEntry(n, m).item?.id ?? null });
  }, [recipe?.id, recipe?.ingredients, items, lists, inPantry]);
  const add = (names: string[]) => { if (listId) void addToDefault(listId, listName, namesToInputs(names)).catch(errorToast); };
  const meta: ComponentChildren[] = [];
  if (data.minutes) meta.push(mins(data.minutes));
  meta.push(t('today.for', { n: data.servings }));
  let fehlt: ComponentChildren = null;
  if (missing.length === 1) fehlt = <>{t('today.missing1', { a: '\u0000' }).split('\u0000')[0]}<button type="button" class="link" onClick={() => add([missing[0].name])}>{missing[0].name}</button></>;
  else if (missing.length === 2) {
    const [pre, mid, post_] = t('today.missing2', { a: '\u0000', b: '\u0001' }).split(/[\u0000\u0001]/);
    fehlt = <>{pre}<button type="button" class="link" onClick={() => add([missing[0].name])}>{missing[0].name}</button>{mid}<button type="button" class="link" onClick={() => add([missing[1].name])}>{missing[1].name}</button>{post_}</>;
  } else if (missing.length > 2) fehlt = <button type="button" class="link" onClick={() => setSheet(true)}>{t('today.missingN', { n: missing.length })}</button>;
  return (
    <section class="today-hero" aria-label={data.title}>
      <a class="today-media" href={data.recipeId ? `/recipes/${data.recipeId}` : undefined} tabIndex={-1} aria-hidden="true">
        <RecipeImage src={data.image ?? recipe?.image} title={data.title} recipe={recipe ? { id: recipe.id, title: recipe.title, ingredients: recipe.ingredients } : undefined} eager />
      </a>
      <div class="today-body">
        <h1 class="today-dish">{data.title}</h1>
        <p class="today-meta">{meta.map((m, i) => <span key={i}>{i > 0 && ' · '}{m}</span>)}{fehlt && <> · {fehlt}</>}</p>
        {data.recipeId && (
          <div class="today-actions">
            <Button variant="primary" onClick={() => navigate(`/recipes/${data.recipeId}/cook`)}>{t('today.cook')}</Button>
            <a class="btn" href={`/recipes/${data.recipeId}`}>{t('today.toRecipe')}</a>
          </div>
        )}
      </div>
      <Sheet open={sheet} onClose={() => setSheet(false)} title={t('today.missingTitle')}>
        <ul class="today-missing">
          {missing.map((m) => (
            <li key={m.name}><ItemPic item={{ name: m.name, icon: getMatcher().guessIcon(m.name), catalogId: null }} size={40} /><span class="grow">{m.name}</span></li>
          ))}
        </ul>
        <div class="sheet-actions"><Button variant="primary" onClick={() => { add(missing.map((m) => m.name)); setSheet(false); }}>{t('today.allToList')}</Button></div>
      </Sheet>
    </section>
  );
}

function Suggestions({ recipes, onPlanned }: { recipes: Recipe[]; onPlanned: () => void }) {
  const inPantry = usePantry();
  const idOf = useIngredientId();
  const ready = idOf('Zwiebel') !== null;
  const picks = useMemo(() => {
    // Punktzahl aus suggest.ts: lange nicht gekocht, Saison, Vorrat, Zeit unter der Woche, Bewertung
    const ctx = { day: localDay(), now: Date.now(), planned: [], has: inPantry, month: new Date().getMonth() + 1, idOf };
    const scored = recipes.filter(isCandidate).map((r) => ({ r, s: scoreRecipe(r, ctx) })).sort((a, b) => b.s - a.s || (a.r.lastCookedAt ?? 0) - (b.r.lastCookedAt ?? 0) || b.r.createdAt - a.r.createdAt);
    const top = scored.slice(0, 3).map((x) => x.r);
    // nichts Abendtaugliches: wie bisher die am längsten nicht gekochten
    return top.length ? top : [...recipes].sort((a, b) => (a.lastCookedAt ?? 0) - (b.lastCookedAt ?? 0) || b.createdAt - a.createdAt).slice(0, 3);
  }, [recipes, ready, inPantry]);
  const [busy, setBusy] = useState('');
  const plan = async (r: Recipe) => {
    setBusy(r.id);
    try {
      await post('/api/mealplan', { day: localDay(), slot: 'dinner', recipeId: r.id, servings: r.servings ?? 2 });
      toast(t('today.planned', { t: r.title }));
      onPlanned();
    } catch (e) { errorToast(e); } finally { setBusy(''); }
  };
  if (!picks.length) return null;
  const sub = (r: Recipe) => [r.totalMin ? mins(r.totalMin) : '', r.lastCookedAt ? t('today.last', { when: relTime(r.lastCookedAt, recipeLang()) }) : t('today.never')].filter(Boolean).join(' · ');
  const [first, ...rest] = picks;
  // Wie der Abend mit Plan: ein Gericht groß, darunter zwei leise Alternativen
  return (
    <>
      <section class="today-hero" aria-label={first.title}>
        <a class="today-media" href={`/recipes/${first.id}`} tabIndex={-1} aria-hidden="true">
          <RecipeImage src={first.image} title={first.title} recipe={{ id: first.id, title: first.title, ingredients: first.ingredients }} eager />
        </a>
        <div class="today-body">
          <p class="today-kicker">{t('today.idea')}</p>
          <h1 class="today-dish">{first.title}</h1>
          <p class="today-meta">{sub(first)}</p>
          <div class="today-actions">
            <Button variant="primary" disabled={busy === first.id} onClick={() => plan(first)}>{t('today.planFirst')}</Button>
            <a class="btn" href={`/recipes/${first.id}`}>{t('today.toRecipe')}</a>
          </div>
        </div>
      </section>
      {rest.length > 0 && (
        <section class="today-suggest" aria-label={t('today.orElse')}>
          <h2 class="today-h">{t('today.orElse')}</h2>
          <ul>
            {rest.map((r) => (
              <li key={r.id}>
                <a class="today-row" href={`/recipes/${r.id}`}>
                  <span class="today-thumb"><RecipeImage src={r.image} title={r.title} recipe={{ id: r.id, title: r.title, ingredients: r.ingredients }} /></span>
                  <span class="today-row-text">
                    <span class="today-row-title">{r.title}</span>
                    <span class="today-row-sub">{sub(r)}</span>
                  </span>
                </a>
                <button type="button" class="today-row-act" disabled={busy === r.id} onClick={() => plan(r)}>{t('today.planIt')}</button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

/** Eingabeleiste für alles: Link, Frage oder Artikel. */
export function OmniBar({ listId, listName, onNeedList }: { listId: string | null; listName: string; onNeedList?: () => Promise<string | null> }) {
  const [text, setText] = useState('');
  const [listening, setListening] = useState(false);
  const matcher = getMatcher();
  const kind = classifyOmni(text);
  const submit = async (raw = text) => {
    const o = classifyOmni(raw);
    if (!o) return;
    const path = omniPath(o);
    dismissHint('today.omni');
    if (path) { setText(''); navigate(path); return; }
    setText('');
    try {
      let id = listId; let name = listName;
      if (!id && onNeedList) { id = await onNeedList(); name = t('omni.listName'); }
      if (!id) return;
      await addToDefault(id, name, parseInput(o.value, matcher).map(entryToInput));
    } catch (e) { errorToast(e); }
  };
  const startVoice = () => {
    if (listening) return;
    setListening(true);
    let finalText = '';
    listen(getLang(), (tx, fin) => { setText(tx); if (fin) finalText = tx; }, () => { setListening(false); if (finalText) void submit(finalText); });
  };
  return (
    <div class="addbar addbar-bottom">
      <div class="addbar-row">
        <Glyph name="plus" />
        <input class="addbar-input" value={text} placeholder={listening ? t('add.listening') : t('omni.placeholder')} aria-label={t('omni.placeholder')}
          enterkeyhint="done" autocomplete="off" onInput={(e) => setText((e.target as HTMLInputElement).value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); void submit(); } }} />
        {speechSupported() && <IconButton icon="mic" label={t('add.voice')} active={listening} onClick={startVoice} />}
      </div>
      {kind && (
        <div class="suggest" role="status">
          {kind.kind === 'items'
            ? <div class="suggest-preview">{parseInput(kind.value, matcher).map((p, i) => (
              <div class="suggest-item" key={i}>
                <ItemPic item={{ name: p.name, icon: p.item?.i ?? p.hint?.i ?? matcher.guessIcon(p.name), catalogId: p.item?.id ?? null }} size={40} />
                <span class="suggest-name">{p.name}{p.spec && <em>{p.spec}</em>}</span><span />
              </div>))}</div>
            : <button type="button" class="suggest-item" onMouseDown={(e) => e.preventDefault()} onClick={() => void submit()}>
              <span class="suggest-glyph"><Glyph name={kind.kind === 'url' ? 'link' : 'search'} /></span>
              <span class="suggest-name">{kind.kind === 'url' ? t('omni.url') : kind.kind === 'cook' ? rt('omni.cook') : t('omni.question', { q: kind.value })}</span><span />
            </button>}
        </div>
      )}
    </div>
  );
}

export function Today({ onProfile }: { onProfile: () => void }) {
  const { data, offline, reload } = useToday();
  const lib = useLibrary();
  const lists = useStore((s) => s.lists);
  const me = useStore((s) => s.me);
  const listId = data?.list?.id ?? me?.default_list_id ?? lists.find((l) => l.kind === 'shopping')?.id ?? null;
  const listName = data?.list?.name ?? lists.find((l) => l.id === listId)?.name ?? t('omni.listName');
  // Artikel der Standardliste für „es fehlt“ (kommt bedingt vom Server, ist meist schon im Speicher)
  useEffect(() => { if (listId) void refreshList(listId, { poll: true }); }, [listId]);
  const recipe = data?.tonight?.recipeId ? lib?.recipes.find((r) => r.id === data.tonight!.recipeId) : undefined;
  const empty = !!lib && lib.recipes.length === 0;
  const newList = async () => { const id = await createList(t('omni.listName'), 'shopping'); return id; };
  return (
    <div class="today">
      <header class="today-head">
        <p class="today-date">{dateLine()}{offline && <span class="today-offline"> · {t('today.offline')}</span>}</p>
        <IconButton icon="user" label={t('nav.profile')} onClick={onProfile} />
      </header>
      {data?.tonight
        ? <Tonight data={data.tonight} recipe={recipe} listId={listId} listName={listName} />
        : lib && !empty ? <Suggestions recipes={lib.recipes} onPlanned={() => void reload()} />
        : empty ? <EmptyState photo="basil" title={ix('empty.today.h')}>{ix('empty.today.b')}</EmptyState> : null}
      {data && data.note.length > 0 && <Note note={data.note} listId={listId} listName={listName} />}
      <Hint id="today.omni" text={ix('hint.today')} active={!empty} />
      <OmniBar listId={listId} listName={listName} onNeedList={newList} />
    </div>
  );
}
