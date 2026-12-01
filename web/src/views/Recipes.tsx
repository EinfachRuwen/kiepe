import { useEffect, useMemo, useState } from 'preact/hooks';
import { errorToast, getMatcher, refreshList, toast, useStore } from '../store';
import { t, getLang } from '../i18n';
import { Button, Empty, Field, Icon, IconButton, Sheet, Spinner, confirmDialog } from '../ui';
import { del, get, patch, post } from '../api';
import { navigate } from '../router';
import { parseEntry, scaleEntry } from '../../../shared/parser';
import { safeHttpUrl } from '../../../shared/safe-url';

export interface Recipe { id: string; title: string; servings: number; ingredients: string[]; instructions: string; sourceUrl: string | null; imageUrl: string | null; tags: string[] }

export function Recipes() {
  const [recipes, setRecipes] = useState<Recipe[] | null>(null);
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [edit, setEdit] = useState<Partial<Recipe> | null>(null);
  const [q, setQ] = useState('');
  const load = () => get<{ recipes: Recipe[] }>('/api/recipes').then((r) => setRecipes(r.recipes)).catch(errorToast);
  useEffect(() => { void load(); }, []);

  const importUrl = async (e: Event) => {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await post<{ recipe: any }>('/api/recipes/import', { url });
      setEdit({ ...r.recipe });
      setUrl('');
    } catch (err) { errorToast(err); } finally { setBusy(false); }
  };
  const shown = (recipes ?? []).filter((r) => !q || r.title.toLowerCase().includes(q.toLowerCase()) || r.tags.some((x) => x.toLowerCase().includes(q.toLowerCase())));

  return (
    <div class="page">
      <header class="page-head"><h1>{t('recipes.title')}</h1><Button icon="plus" onClick={() => setEdit({ title: '', servings: 2, ingredients: [], instructions: '', tags: [] })}>{t('recipes.new')}</Button></header>
      <form class="import-row" onSubmit={importUrl}>
        <input class="input grow" type="url" required placeholder={t('recipes.url')} aria-label={t('recipes.url')} value={url} onInput={(e) => setUrl((e.target as HTMLInputElement).value)} />
        <Button variant="primary" type="submit" disabled={busy}>{busy ? t('recipes.importing') : t('recipes.import')}</Button>
      </form>
      {recipes && recipes.length > 6 && <input class="input" type="search" placeholder={t('common.search')} value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)} />}
      {!recipes ? <Spinner /> : !recipes.length ? <Empty icon="fork-and-knife-with-plate" title={t('recipes.title')}>{t('recipes.empty')}</Empty> : (
        <ul class="recipe-list">
          {shown.map((r) => (
            <li key={r.id}>
              <a href={`/recipes/${r.id}`} class="recipe-row">
                {r.imageUrl ? <img src={r.imageUrl} alt="" loading="lazy" referrerpolicy="no-referrer" /> : <span class="recipe-ph"><Icon name="fork-and-knife-with-plate" size={32} /></span>}
                <span class="grow"><strong>{r.title}</strong><small>{r.servings} {t('recipes.servings')} · {r.ingredients.length} {t('recipes.ingredients')}</small></span>
              </a>
            </li>
          ))}
        </ul>
      )}
      {edit && <RecipeEditor recipe={edit} onClose={() => setEdit(null)} onSaved={(id) => { setEdit(null); void load(); navigate(`/recipes/${id}`); }} />}
    </div>
  );
}

function RecipeEditor({ recipe, onClose, onSaved }: { recipe: Partial<Recipe>; onClose: () => void; onSaved: (id: string) => void }) {
  const [title, setTitle] = useState(recipe.title ?? '');
  const [servings, setServings] = useState(recipe.servings ?? 2);
  const [ingredients, setIngredients] = useState((recipe.ingredients ?? []).join('\n'));
  const [instructions, setInstructions] = useState(recipe.instructions ?? '');
  const save = async () => {
    const body = { title, servings, ingredients: ingredients.split('\n').map((s) => s.trim()).filter(Boolean), instructions, sourceUrl: recipe.sourceUrl ?? null, imageUrl: recipe.imageUrl ?? null, tags: recipe.tags ?? [] };
    try {
      if (recipe.id) { await patch(`/api/recipes/${recipe.id}`, body); onSaved(recipe.id); }
      else { const r = await post<{ recipe: Recipe }>('/api/recipes', body); onSaved(r.recipe.id); }
    } catch (e) { errorToast(e); }
  };
  return (
    <Sheet open onClose={onClose} title={recipe.id ? t('common.edit') : t('recipes.new')} wide>
      <div class="form">
        <Field label={t('recipes.titleField')}><input class="input" value={title} onInput={(e) => setTitle((e.target as HTMLInputElement).value)} /></Field>
        <Field label={t('recipes.servings')}><input class="input input-sm" type="number" min={1} max={99} value={servings} onInput={(e) => setServings(Number((e.target as HTMLInputElement).value) || 1)} /></Field>
        <Field label={t('recipes.ingredients')} hint={t('recipes.ingredientsHint')}><textarea class="input" rows={8} value={ingredients} onInput={(e) => setIngredients((e.target as HTMLTextAreaElement).value)} /></Field>
        <Field label={t('recipes.instructions')}><textarea class="input" rows={6} value={instructions} onInput={(e) => setInstructions((e.target as HTMLTextAreaElement).value)} /></Field>
        <div class="sheet-actions"><Button variant="primary" disabled={!title.trim()} onClick={save}>{t('common.save')}</Button></div>
      </div>
    </Sheet>
  );
}

export function RecipeDetail({ id }: { id: string }) {
  const lists = useStore((s) => s.lists.filter((l) => l.kind === 'shopping' && l.role !== 'viewer'));
  const me = useStore((s) => s.me);
  const [r, setR] = useState<Recipe | null>(null);
  const [servings, setServings] = useState(2);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [target, setTarget] = useState('');
  const [edit, setEdit] = useState(false);
  const [planDay, setPlanDay] = useState('');
  const load = () => get<{ recipe: Recipe }>(`/api/recipes/${id}`).then((x) => { setR(x.recipe); setServings(x.recipe.servings); setSelected(new Set(x.recipe.ingredients.map((_, i) => i))); }).catch(errorToast);
  useEffect(() => { void load(); }, [id]);
  useEffect(() => { if (!target && lists.length) setTarget(me?.default_list_id && lists.some((l) => l.id === me.default_list_id) ? me.default_list_id : lists[0].id); }, [lists.length]);
  const parsed = useMemo(() => (r ? r.ingredients.map((x) => parseEntry(x, getMatcher())) : []), [r]);
  if (!r) return <div class="page"><Spinner /></div>;
  const factor = servings / (r.servings || 1);

  return (
    <div class="page recipe">
      <header class="page-head">
        <IconButton icon="back" label={t('common.back')} onClick={() => navigate('/recipes')} />
        <h1 class="grow">{r.title}</h1>
        <IconButton icon="gear" label={t('common.edit')} onClick={() => setEdit(true)} />
        <IconButton icon="trash" label={t('common.delete')} onClick={async () => { if (confirmDialog(`${r.title}: ${t('common.delete')}?`)) { await del(`/api/recipes/${id}`); navigate('/recipes'); } }} />
      </header>
      {r.imageUrl && <img class="recipe-hero" src={r.imageUrl} alt="" referrerpolicy="no-referrer" />}
      <div class="recipe-cols">
        <section>
          <div class="servings">
            <span>{t('recipes.servings')}</span>
            <IconButton icon="down" label="−" onClick={() => setServings(Math.max(1, servings - 1))} />
            <strong>{servings}</strong>
            <IconButton icon="up" label="+" onClick={() => setServings(servings + 1)} />
          </div>
          <ul class="ingredients">
            {parsed.map((p, i) => (
              <li key={i}>
                <label>
                  <input type="checkbox" checked={selected.has(i)} onChange={() => { const s = new Set(selected); s.has(i) ? s.delete(i) : s.add(i); setSelected(s); }} />
                  <Icon name={p.item?.i ?? p.hint?.i ?? getMatcher().guessIcon(p.name)} size={28} />
                  <span>{p.quantity && <strong>{scaleEntry(p, factor)} </strong>}{p.item ? p.name : r.ingredients[i].replace(p.quantity ?? '', '').trim() || p.name}{p.note && p.item ? ` · ${p.note}` : ''}</span>
                </label>
              </li>
            ))}
          </ul>
          <div class="row-actions">
            <button type="button" class="link" onClick={() => setSelected(new Set(r.ingredients.map((_, i) => i)))}>{t('recipes.selectAll')}</button>
            <button type="button" class="link" onClick={() => setSelected(new Set())}>{t('recipes.selectNone')}</button>
          </div>
          {lists.length > 0 && (
            <div class="row-actions">
              <select class="input" value={target} onChange={(e) => setTarget((e.target as HTMLSelectElement).value)} aria-label={t('nav.lists')}>
                {lists.map((l) => <option value={l.id}>{l.name}</option>)}
              </select>
              <Button variant="primary" disabled={!selected.size} onClick={async () => {
                try {
                  const res = await post<{ added: number }>(`/api/recipes/${id}/to-list`, { listId: target, servings, only: [...selected] });
                  toast(t('recipes.added', { n: res.added, list: lists.find((l) => l.id === target)?.name ?? '' }));
                  void refreshList(target);
                } catch (e) { errorToast(e); }
              }}>{t('recipes.toList')}</Button>
            </div>
          )}
          <div class="row-actions">
            <input class="input" type="date" value={planDay} aria-label={t('recipes.plan')} onInput={(e) => setPlanDay((e.target as HTMLInputElement).value)} />
            <Button disabled={!planDay} onClick={async () => { await post('/api/mealplan', { day: planDay, recipeId: id, servings }).catch(errorToast); toast(t('common.saved')); }}>{t('recipes.plan')}</Button>
          </div>
        </section>
        <section class="instructions">
          {r.instructions.split('\n').filter(Boolean).map((p, i) => <p key={i}><span class="step">{i + 1}</span>{p}</p>)}
          {safeHttpUrl(r.sourceUrl) && <p class="muted">{t('recipes.source')}: <a href={safeHttpUrl(r.sourceUrl)!} target="_blank" rel="noopener noreferrer">{new URL(r.sourceUrl!).hostname}</a></p>}
        </section>
      </div>
      {edit && <RecipeEditor recipe={r} onClose={() => setEdit(false)} onSaved={() => { setEdit(false); void load(); }} />}
    </div>
  );
}

// ---------- Essensplan ----------
function mondayOf(d: Date) {
  const x = new Date(d);
  const day = (x.getDay() + 6) % 7;
  x.setDate(x.getDate() - day);
  x.setHours(12, 0, 0, 0);
  return x;
}
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function MealPlan() {
  const lists = useStore((s) => s.lists.filter((l) => l.kind === 'shopping' && l.role !== 'viewer'));
  const [start, setStart] = useState(mondayOf(new Date()));
  const [entries, setEntries] = useState<any[]>([]);
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [adding, setAdding] = useState<string | null>(null);
  const [form, setForm] = useState({ recipeId: '', title: '', slot: 'dinner', servings: 2 });
  const [target, setTarget] = useState('');
  const days = Array.from({ length: 7 }, (_, i) => { const d = new Date(start); d.setDate(d.getDate() + i); return d; });
  const from = iso(days[0]), to = iso(days[6]);
  const load = () => get(`/api/mealplan?from=${from}&to=${to}`).then((r) => setEntries(r.entries)).catch(errorToast);
  useEffect(() => { void load(); }, [from]);
  useEffect(() => { get('/api/recipes').then((r) => setRecipes(r.recipes)).catch(() => undefined); }, []);
  useEffect(() => { if (!target && lists[0]) setTarget(lists[0].id); }, [lists.length]);
  const shift = (n: number) => { const d = new Date(start); d.setDate(d.getDate() + n * 7); setStart(d); };

  return (
    <div class="page">
      <header class="page-head">
        <h1 class="grow">{t('plan.title')}</h1>
        <IconButton icon="back" label="←" onClick={() => shift(-1)} />
        <span class="muted">{days[0].toLocaleDateString(getLang(), { day: 'numeric', month: 'short' })} – {days[6].toLocaleDateString(getLang(), { day: 'numeric', month: 'short' })}</span>
        <IconButton icon="back" class="flip" label="→" onClick={() => shift(1)} />
      </header>
      <ol class="week">
        {days.map((d) => {
          const day = iso(d);
          const es = entries.filter((e) => e.day === day);
          return (
            <li key={day} class={day === iso(new Date()) ? 'is-today' : ''}>
              <h3>{d.toLocaleDateString(getLang(), { weekday: 'long', day: 'numeric', month: 'numeric' })}</h3>
              {es.length ? es.map((e) => (
                <div class="meal" key={e.id}>
                  <small>{t(`plan.slot.${e.slot}` as any)}</small>
                  {e.recipeId ? <a href={`/recipes/${e.recipeId}`}>{e.title}</a> : <span>{e.title}</span>}
                  <span class="muted">{e.servings}×</span>
                  <IconButton icon="close" label={t('common.remove')} onClick={async () => { await del(`/api/mealplan/${e.id}`); void load(); }} />
                </div>
              )) : <p class="muted">{t('plan.empty')}</p>}
              <button type="button" class="link" onClick={() => setAdding(day)}>+ {t('plan.add')}</button>
            </li>
          );
        })}
      </ol>
      {lists.length > 0 && (
        <div class="row-actions">
          <select class="input" value={target} onChange={(e) => setTarget((e.target as HTMLSelectElement).value)}>{lists.map((l) => <option value={l.id}>{l.name}</option>)}</select>
          <Button variant="primary" onClick={async () => {
            const r = await post<{ added: number }>('/api/mealplan/to-list', { listId: target, from, to }).catch(errorToast);
            if (r) { toast(t('recipes.added', { n: r.added, list: lists.find((l) => l.id === target)?.name ?? '' })); void refreshList(target); }
          }}>{t('plan.toList')}</Button>
        </div>
      )}
      <Sheet open={!!adding} onClose={() => setAdding(null)} title={t('plan.add')}>
        <div class="form">
          <Field label={t('recipes.title')}>
            <select class="input" value={form.recipeId} onChange={(e) => setForm({ ...form, recipeId: (e.target as HTMLSelectElement).value })}>
              <option value="">–</option>
              {recipes.map((r) => <option value={r.id}>{r.title}</option>)}
            </select>
          </Field>
          <Field label={t('plan.free')}><input class="input" value={form.title} onInput={(e) => setForm({ ...form, title: (e.target as HTMLInputElement).value })} /></Field>
          <div class="grid-2">
            <Field label="">
              <select class="input" value={form.slot} onChange={(e) => setForm({ ...form, slot: (e.target as HTMLSelectElement).value })}>
                {['breakfast', 'lunch', 'dinner', 'snack'].map((s) => <option value={s}>{t(`plan.slot.${s}` as any)}</option>)}
              </select>
            </Field>
            <Field label={t('recipes.servings')}><input class="input" type="number" min={1} value={form.servings} onInput={(e) => setForm({ ...form, servings: Number((e.target as HTMLInputElement).value) || 1 })} /></Field>
          </div>
          <div class="sheet-actions">
            <Button variant="primary" disabled={!form.recipeId && !form.title.trim()} onClick={async () => {
              await post('/api/mealplan', { day: adding, slot: form.slot, recipeId: form.recipeId || null, title: form.title || undefined, servings: form.servings }).catch(errorToast);
              setAdding(null); setForm({ recipeId: '', title: '', slot: 'dinner', servings: 2 }); void load();
            }}>{t('common.add')}</Button>
          </div>
        </div>
      </Sheet>
    </div>
  );
}
