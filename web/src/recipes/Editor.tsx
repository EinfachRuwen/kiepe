// Rezept bearbeiten oder neu anlegen. Zutaten und Schritte als Text (eine Zeile pro Eintrag, „# …“ = Abschnitt),
// mit Live-Vorschau, wie Kiepe die Zeilen versteht.
import { useIngredientImage, IngImg } from '../lib/ingimg';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { Button, Field, Glyph, IconButton, Spinner } from '../ui';
import { navigate } from '../router';
import { api, del, get, patch } from '../api';
import { errorToast, toast } from '../store';
import { rt } from './i18n';
import { createRecipe, loadLibrary, patchLocal, uploadRecipeImage, useLibrary, type Recipe, type RecipeDetail } from './data';
import { RecipeImage, TagChip, lang } from './parts';
import { emptyRecipe, NUTRITION_KEYS, type RecipeData } from '../../../shared/recipe/model';
import { formatIngredient, parseIngredient } from '../../../shared/recipe/ingredient';
import { nutritionLabels } from '../../../shared/recipe/export';
import { tagCounts } from '../../../shared/recipe/search';
import { findTimers } from '../../../shared/recipe/steps';
import { AiImageButton } from '../views/AiImageButton';

/** Entwurf aus dem Import (Link/Text), wird beim Öffnen des Editors übernommen. */
export let editorDraft: { data: Partial<RecipeData>; image: string | null } | null = null;
export const setEditorDraft = (d: typeof editorDraft) => { editorDraft = d; };

type Form = RecipeData & { ingText: string; stepText: string };
const toForm = (r: Partial<RecipeData>): Form => {
  const base = { ...emptyRecipe(), ...r } as RecipeData;
  return { ...base, ingText: base.ingredients.join('\n'), stepText: base.steps.join('\n\n') };
};
const lines = (s: string) => s.split('\n').map((l) => l.trim()).filter(Boolean);

export function RecipeEditor({ id }: { id?: string }) {
  const lib = useLibrary();
  const [form, setForm] = useState<Form | null>(null);
  const [orig, setOrig] = useState<Recipe | null>(null);
  const [image, setImage] = useState<{ preview: string | null; src: Blob | string | null; removed: boolean }>({ preview: null, src: null, removed: false });
  const [book, setBook] = useState<string>('');
  const [folderIds, setFolderIds] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [showMore, setShowMore] = useState(false);

  useEffect(() => {
    if (id) {
      get<RecipeDetail>(`/api/recipes/${id}`).then((d) => {
        setOrig(d.recipe);
        setForm(toForm(d.recipe));
        setFolderIds(d.recipe.folderIds);
        setBook(d.recipe.cookbookId);
        setImage({ preview: d.recipe.image, src: null, removed: false });
        setShowMore(!!(d.recipe.notes || d.recipe.sourceUrl || Object.keys(d.recipe.nutrition).length));
      }).catch(errorToast);
    } else {
      const d = editorDraft;
      editorDraft = null;
      setForm(toForm(d?.data ?? {}));
      if (d?.image) setImage({ preview: d.image, src: d.image, removed: false });
      setShowMore(!!(d?.data.notes || d?.data.sourceUrl));
    }
  }, [id]);
  useEffect(() => {
    if (!book && lib?.cookbooks.length) {
      const pref = (() => { try { return JSON.parse(localStorage.getItem('kiepe.recipePrefs') ?? '{}').book; } catch { return null; } })();
      const writable = lib.cookbooks.filter((b) => b.role !== 'viewer');
      setBook(writable.find((b) => b.id === pref)?.id ?? writable[0]?.id ?? '');
    }
  }, [lib]);

  const img = useIngredientImage();
  const ingPreview = useMemo(() => (form ? lines(form.ingText).map(parseIngredient) : []), [form?.ingText]);
  const stepCount = useMemo(() => (form ? splitSteps(form.stepText).filter((s) => !s.startsWith('#')).length : 0), [form?.stepText]);
  const timers = useMemo(() => (form ? findTimers(form.stepText).length : 0), [form?.stepText]);
  if (!form) return <div class="page"><Spinner /></div>;
  const set = (p: Partial<Form>) => setForm({ ...form, ...p });
  const num = (v: string) => (v.trim() ? Math.max(0, Math.round(Number(v.replace(',', '.')))) || null : null);
  const allTags = tagCounts((lib?.recipes ?? []).filter((r) => r.cookbookId === book));
  const folders = (lib?.folders ?? []).filter((f) => f.cookbookId === book && !f.rule);

  const save = async (e?: Event) => {
    e?.preventDefault();
    if (!form.title.trim()) return;
    setSaving(true);
    const data: Partial<RecipeData> = {
      title: form.title.trim(), description: form.description, servings: form.servings, yieldText: form.yieldText, prepMin: form.prepMin, cookMin: form.cookMin, totalMin: form.totalMin,
      ingredients: lines(form.ingText), steps: splitSteps(form.stepText), notes: form.notes, nutrition: form.nutrition, tags: form.tags,
      sourceUrl: form.sourceUrl || null, sourceName: form.sourceName, author: form.author, rating: form.rating, favorite: form.favorite,
      imageUrl: typeof image.src === 'string' && image.src.startsWith('http') ? image.src : orig?.imageUrl ?? null,
    };
    try {
      if (orig) {
        await patch(`/api/recipes/${orig.id}`, { ...data, imageUrl: image.removed ? null : data.imageUrl, folderIds });
        if (image.removed && !image.src && orig.image) await del(`/api/recipes/${orig.id}/image`);
        if (image.src) await uploadRecipeImage(orig.id, image.src).catch(() => toast(rt('editor.imageFailed')));
        patchLocal(orig.id, data as Partial<Recipe>);
        await loadLibrary(true);
        navigate(`/recipes/${orig.id}`, true);
      } else {
        const r = await createRecipe({ ...data, cookbookId: book || null, folderIds }, image.src);
        navigate(`/recipes/${r.id}`, true);
      }
    } catch (err) { errorToast(err); } finally { setSaving(false); }
  };

  const pickFile = (f: File | undefined) => { if (f) setImage({ preview: URL.createObjectURL(f), src: f, removed: false }); };

  return (
    <form class="page r-editor" onSubmit={save} onPaste={(e) => { const f = [...(e.clipboardData?.files ?? [])].find((x) => x.type.startsWith('image/')); if (f) { e.preventDefault(); pickFile(f); } }}>
      <header class="r-editor-head">
        <IconButton icon="back" label={rt('common.cancel')} onClick={() => history.back()} />
        <h1 class="grow">{orig ? rt('editor.edit') : rt('editor.new')}</h1>
        <Button variant="primary" type="submit" disabled={saving || !form.title.trim()}>{saving ? rt('common.saving') : rt('common.save')}</Button>
      </header>

      <div class="r-editor-grid">
        <div class="r-editor-main">
          <Field label={rt('editor.title')}><input class="input r-input-title" required maxLength={200} value={form.title} onInput={(e) => set({ title: (e.target as HTMLInputElement).value })} placeholder={rt('editor.titlePh')} /></Field>
          <Field label={rt('editor.description')}><textarea class="input" rows={2} maxLength={2000} value={form.description} onInput={(e) => set({ description: (e.target as HTMLTextAreaElement).value })} /></Field>

          <div class="r-editor-facts">
            <Field label={rt('recipe.servings')}><input class="input" inputMode="numeric" value={form.servings ?? ''} onInput={(e) => set({ servings: num((e.target as HTMLInputElement).value) })} /></Field>
            <Field label={rt('time.prep')}><input class="input" inputMode="numeric" placeholder="min" value={form.prepMin ?? ''} onInput={(e) => set({ prepMin: num((e.target as HTMLInputElement).value) })} /></Field>
            <Field label={rt('time.cook')}><input class="input" inputMode="numeric" placeholder="min" value={form.cookMin ?? ''} onInput={(e) => set({ cookMin: num((e.target as HTMLInputElement).value) })} /></Field>
            <Field label={rt('time.total')}><input class="input" inputMode="numeric" placeholder="min" value={form.totalMin ?? ''} onInput={(e) => set({ totalMin: num((e.target as HTMLInputElement).value) })} /></Field>
          </div>
          {!form.servings && <Field label={rt('editor.yield')} hint={rt('editor.yieldHint')}><input class="input" maxLength={60} value={form.yieldText} onInput={(e) => set({ yieldText: (e.target as HTMLInputElement).value })} /></Field>}

          <Field label={rt('recipe.ingredients')} hint={rt('editor.ingHint')}>
            <textarea class="input r-mono-area" rows={Math.min(18, Math.max(6, lines(form.ingText).length + 2))} value={form.ingText} onInput={(e) => set({ ingText: (e.target as HTMLTextAreaElement).value })} spellcheck={false} />
          </Field>
          {ingPreview.length > 0 && (
            <details class="r-parse" open={ingPreview.length < 25}>
              <summary>{rt('editor.understood', { n: ingPreview.filter((i) => !i.section).length })}</summary>
              <ul>{ingPreview.map((g) => (g.section ? <li class="r-parse-sec">{g.section}</li> : <li>{(() => { const f = formatIngredient(g, { lang: lang() }); return <><IngImg src={img(g.name)} size={36} /><span class="r-parse-q">{f.quantity || '–'}</span><span>{f.name}</span>{f.note && <em>{f.note}</em>}</>; })()}</li>))}</ul>
            </details>
          )}

          <Field label={rt('recipe.steps')} hint={rt('editor.stepHint')}>
            <textarea class="input" rows={Math.min(22, Math.max(8, form.stepText.split('\n').length + 2))} value={form.stepText} onInput={(e) => set({ stepText: (e.target as HTMLTextAreaElement).value })} />
          </Field>
          <p class="hint">{rt('editor.stepsUnderstood', { n: stepCount })}{timers ? ` · ${rt('editor.timersFound', { n: timers })}` : ''}</p>

          <button type="button" class="link r-more-toggle" aria-expanded={showMore} onClick={() => setShowMore(!showMore)}><Glyph name="chevron" size={16} />{rt('editor.more')}</button>
          {showMore && (
            <div class="form">
              <Field label={rt('recipe.notes')}><textarea class="input" rows={4} value={form.notes} onInput={(e) => set({ notes: (e.target as HTMLTextAreaElement).value })} /></Field>
              <div class="grid-2">
                <Field label={rt('editor.sourceUrl')}><input class="input" type="url" value={form.sourceUrl ?? ''} onInput={(e) => set({ sourceUrl: (e.target as HTMLInputElement).value || null })} /></Field>
                <Field label={rt('editor.sourceName')}><input class="input" maxLength={120} value={form.sourceName} onInput={(e) => set({ sourceName: (e.target as HTMLInputElement).value })} /></Field>
              </div>
              <fieldset class="r-nutri-edit">
                <legend>{rt('recipe.nutrition')} <small class="muted">{rt('recipe.perServing')}</small></legend>
                {NUTRITION_KEYS.map((k) => <Field label={nutritionLabels(lang())[k]}><input class="input" maxLength={40} value={form.nutrition[k] ?? ''} onInput={(e) => set({ nutrition: { ...form.nutrition, [k]: (e.target as HTMLInputElement).value } })} /></Field>)}
              </fieldset>
            </div>
          )}
        </div>

        <aside class="r-editor-side">
          <div class="r-editor-image">
            {image.preview && !image.removed ? <RecipeImage src={image.preview} title={form.title || '?'} eager /> : <div class="r-editor-noimg"><Glyph name="image" size={32} /><span>{rt('editor.noImage')}</span></div>}
            <div class="row-actions">
              <label class="btn btn-plain file-btn"><Glyph name="upload" /><span>{image.preview && !image.removed ? rt('editor.replaceImage') : rt('editor.addImage')}</span><input type="file" accept="image/*" onChange={(e) => pickFile((e.target as HTMLInputElement).files?.[0])} /></label>
              {image.preview && !image.removed && <Button variant="quiet" icon="trash" onClick={() => setImage({ preview: null, src: null, removed: true })}>{rt('common.remove')}</Button>}
            </div>
            <AiImageButton kind="recipe" subject={form.title} details={form.ingText.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#')).slice(0, 12).join(', ')}
              onImage={({ blob }) => setImage({ preview: URL.createObjectURL(blob), src: blob, removed: false })} />
            <p class="hint">{rt('editor.imageHint')}</p>
          </div>
          {!orig && (lib?.cookbooks.filter((b) => b.role !== 'viewer').length ?? 0) > 1 && (
            <Field label={rt('books.one')}><select class="input" value={book} onChange={(e) => { setBook((e.target as HTMLSelectElement).value); setFolderIds([]); }}>{lib!.cookbooks.filter((b) => b.role !== 'viewer').map((b) => <option value={b.id}>{b.name}</option>)}</select></Field>
          )}
          <TagEditor value={form.tags} suggestions={allTags.map((t) => t.name)} onChange={(tags) => set({ tags })} />
          {folders.length > 0 && (
            <fieldset class="r-folder-pick">
              <legend>{rt('folder.title')}</legend>
              {folders.map((f) => <label class="check"><input type="checkbox" checked={folderIds.includes(f.id)} onChange={() => setFolderIds(folderIds.includes(f.id) ? folderIds.filter((x) => x !== f.id) : [...folderIds, f.id])} />{f.name}</label>)}
            </fieldset>
          )}
        </aside>
      </div>
    </form>
  );
}

/** Schritte: Absätze trennen; ohne Leerzeilen ist jede Zeile ein Schritt. Nummern am Anfang fallen weg. */
export function splitSteps(text: string): string[] {
  const t = text.replace(/\r\n?/g, '\n').trim();
  if (!t) return [];
  const parts = /\n\s*\n/.test(t) ? t.split(/\n\s*\n/) : t.split('\n');
  return parts.flatMap((p) => {
    // Abschnittsüberschrift am Anfang eines Absatzes abtrennen
    const ls = p.split('\n').map((l) => l.trim()).filter(Boolean);
    const out: string[] = [];
    let buf: string[] = [];
    for (const l of ls) {
      if (/^#{1,6}\s/.test(l)) { if (buf.length) out.push(buf.join(' ')); buf = []; out.push(`# ${l.replace(/^#+\s*/, '')}`); }
      else buf.push(l.replace(/^(?:schritt\s*)?\d{1,2}[.)]\s+/i, ''));
    }
    if (buf.length) out.push(buf.join(' '));
    return out;
  });
}

function TagEditor({ value, suggestions, onChange }: { value: string[]; suggestions: string[]; onChange: (t: string[]) => void }) {
  const [q, setQ] = useState('');
  const add = (t: string) => { const v = t.trim().replace(/^#/, ''); if (v && !value.some((x) => x.toLowerCase() === v.toLowerCase())) onChange([...value, v.slice(0, 40)]); setQ(''); };
  const sugg = suggestions.filter((s) => !value.includes(s) && (!q || s.toLowerCase().includes(q.toLowerCase()))).slice(0, 10);
  return (
    <div class="field">
      <span class="field-label">{rt('editor.tags')}</span>
      <div class="r-tag-input">
        {value.map((t) => <span class="r-tag is-removable">{t}<button type="button" aria-label={rt('common.remove')} onClick={() => onChange(value.filter((x) => x !== t))}><Glyph name="close" size={12} /></button></span>)}
        <input value={q} placeholder={rt('editor.tagPh')} aria-label={rt('editor.tags')} onInput={(e) => setQ((e.target as HTMLInputElement).value)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); add(q); } else if (e.key === 'Backspace' && !q && value.length) onChange(value.slice(0, -1)); }} onBlur={() => q && add(q)} />
      </div>
      {sugg.length > 0 && <div class="r-tagbar">{sugg.map((s) => <TagChip name={s} onClick={() => add(s)} />)}</div>}
    </div>
  );
}

export { api };
