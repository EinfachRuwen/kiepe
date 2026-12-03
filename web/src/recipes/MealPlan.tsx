// Essensplan: Woche mit Fotos, Planen per Suche, Vorschläge für freie Abende, Zutaten der Woche auf die Liste.
import { useEffect, useMemo, useState } from 'preact/hooks';
import { Button, Field, Glyph, IconButton, Segmented, Sheet, Spinner, copyText } from '../ui';
import { del, get, post } from '../api';
import { errorToast, refreshList, toast, useStore } from '../store';
import { rt } from './i18n';
import { useLibrary, type Recipe } from './data';
import { RecipeImage, Stepper, lang, mins } from './parts';
import { matchQuery, sortRecipes } from '../../../shared/recipe/search';
import { totalTime } from '../../../shared/recipe/model';

interface Entry { id: string; day: string; slot: Slot; recipeId: string | null; title: string; servings: number; note: string; image: string | null; minutes: number | null; by: string | null; makeAhead?: string | null }
type Slot = 'breakfast' | 'lunch' | 'dinner' | 'snack';
const SLOTS: Slot[] = ['breakfast', 'lunch', 'dinner', 'snack'];

function mondayOf(d: Date) { const x = new Date(d); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); x.setHours(12, 0, 0, 0); return x; }
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function MealPlan() {
  const lib = useLibrary();
  const lists = useStore((s) => s.lists.filter((l) => l.kind === 'shopping' && l.role !== 'viewer'));
  const me = useStore((s) => s.me);
  const [start, setStart] = useState(mondayOf(new Date()));
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [adding, setAdding] = useState<{ day: string; slot: Slot } | null>(null);
  const [toList, setToList] = useState(false);
  const [cal, setCal] = useState(false);
  const days = Array.from({ length: 7 }, (_, i) => { const d = new Date(start); d.setDate(d.getDate() + i); return d; });
  const from = iso(days[0]);
  const to = iso(days[6]);
  const load = () => get<{ entries: Entry[] }>(`/api/mealplan?from=${from}&to=${to}`).then((r) => setEntries(r.entries)).catch(errorToast);
  useEffect(() => { setEntries(null); void load(); }, [from]);
  const shift = (n: number) => { const d = new Date(start); d.setDate(d.getDate() + n * 7); setStart(d); };
  const today = iso(new Date());

  const suggest = async () => {
    if (!lib || !entries) return;
    const planned = new Set(entries.map((e) => e.recipeId));
    // für den Abend: keine Kuchen, Plätzchen, Desserts, Getränke oder Grundteige
    const notDinner = /(kuchen|torte|muffin|plätzchen|plaetzchen|keks|cookie|cake|dessert|nachtisch|likör|likoer|punsch|smoothie|marinade|dip\b|aioli|teig\b|teig$|grundrezept|brötchen|broetchen|brot\b|gebäck|gebaeck|spritzgebäck|kipferl|busserl|creme\b|mousse|eis\b|süß|suess|frühstück|fruehstueck)/i;
    const pool = lib.recipes.filter((r) => r.ingredients.length && r.steps.length && !planned.has(r.id) && !(r.lastCookedAt && Date.now() - r.lastCookedAt < 10 * 864e5) && !notDinner.test(`${r.title} ${r.tags.join(' ')}`));
    // Favoriten und gut bewertete etwas bevorzugen
    const weighted = pool.flatMap((r) => Array(1 + (r.favorite ? 2 : 0) + Math.max(0, r.rating - 2)).fill(r) as Recipe[]);
    const free = days.map(iso).filter((d) => d >= today && !entries.some((e) => e.day === d && e.slot === 'dinner'));
    if (!free.length || !weighted.length) { toast(rt('plan.nothingToSuggest')); return; }
    const used = new Set<string>();
    for (const day of free) {
      const choices = weighted.filter((r) => !used.has(r.id));
      if (!choices.length) break;
      const r = choices[Math.floor(Math.random() * choices.length)];
      used.add(r.id);
      await post('/api/mealplan', { day, slot: 'dinner', recipeId: r.id, servings: r.servings ?? 2 }).catch(errorToast);
    }
    toast(rt('plan.suggested', { n: used.size }));
    void load();
  };

  return (
    <div class="page r-plan">
      <header class="r-lib-head">
        <div class="r-lib-title"><h1>{rt('plan.title')}</h1>
          <span class="muted">{days[0].toLocaleDateString(lang(), { day: 'numeric', month: 'short' })} – {days[6].toLocaleDateString(lang(), { day: 'numeric', month: 'short', year: 'numeric' })}</span>
        </div>
        <div class="r-lib-actions">
          <IconButton icon="back" label={rt('plan.prevWeek')} onClick={() => shift(-1)} />
          <Button variant="quiet" onClick={() => setStart(mondayOf(new Date()))}>{rt('plan.today')}</Button>
          <IconButton icon="forward" label={rt('plan.nextWeek')} onClick={() => shift(1)} />
        </div>
      </header>
      <div class="row-actions">
        <Button icon="sparkles" onClick={suggest} disabled={!lib?.recipes.length}>{rt('plan.suggest')}</Button>
        <Button variant="primary" icon="basket" disabled={!entries?.some((e) => e.recipeId) || !lists.length} onClick={() => setToList(true)}>{rt('plan.toList')}</Button>
        <Button variant="quiet" icon="calendar" onClick={() => setCal(true)}>{rt('plan.calendar')}</Button>
      </div>
      {!entries ? <Spinner /> : (
        <ol class="r-week">
          {days.map((d) => {
            const day = iso(d);
            const es = entries.filter((e) => e.day === day);
            return (
              <li class={`r-day ${day === today ? 'is-today' : ''} ${day < today ? 'is-past' : ''}`}>
                <h2><span>{d.toLocaleDateString(lang(), { weekday: 'long' })}</span><small>{d.toLocaleDateString(lang(), { day: 'numeric', month: 'numeric' })}</small></h2>
                <ul class="r-meals">
                  {es.map((e) => (
                    <li class="r-meal">
                      {e.recipeId ? (
                        <a href={`/recipes/${e.recipeId}`} class="r-meal-link">
                          <RecipeImage src={e.image} title={e.title} recipe={lib?.recipes.find((x) => x.id === e.recipeId)} class="r-meal-img" />
                          <span><small>{rt(`slot.${e.slot}`)}{e.minutes ? ` · ${mins(e.minutes)}` : ''}{e.by ? ` · ${e.by}` : ''}</small><strong>{e.title}</strong><small>{rt('plan.servingsN', { n: e.servings })}</small>{e.makeAhead && <small class="r-prep-badge" title={e.makeAhead}>{rt('plan.prep')}: {e.makeAhead.slice(0, 60)}</small>}</span>
                        </a>
                      ) : <span class="r-meal-link r-meal-free"><span><small>{rt(`slot.${e.slot}`)}</small><strong>{e.title}</strong></span></span>}
                      <div class="r-meal-actions">
                        {e.recipeId && <a class="icon-btn" href={`/recipes/${e.recipeId}/cook?f=1`} aria-label={rt('cook.start')} title={rt('cook.start')}><Glyph name="pot" /></a>}
                        <IconButton icon="close" label={rt('common.remove')} onClick={async () => { await del(`/api/mealplan/${e.id}`).catch(errorToast); void load(); }} />
                      </div>
                    </li>
                  ))}
                </ul>
                <button type="button" class="r-day-add" onClick={() => setAdding({ day, slot: 'dinner' })}><Glyph name="plus" size={16} />{rt('plan.add')}</button>
              </li>
            );
          })}
        </ol>
      )}
      {adding && <AddMeal day={adding.day} recipes={lib?.recipes ?? []} onClose={() => setAdding(null)} onDone={() => { setAdding(null); void load(); }} />}
      {cal && <CalendarSheet onClose={() => setCal(false)} />}
      {toList && entries && <WeekToList entries={entries.filter((e) => e.recipeId)} lists={lists} defaultList={me?.default_list_id ?? null} from={from} to={to} onClose={() => setToList(false)} />}
    </div>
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
