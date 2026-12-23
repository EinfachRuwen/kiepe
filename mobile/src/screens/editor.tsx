import { useEffect, useMemo, useState } from 'react';
import { View, useWindowDimensions } from 'react-native';
import { errorToast, toast } from '@web/store';
import { rt } from '@web/recipes/i18n';
import { createRecipe, getPrefs, loadLibrary, patchLocal, uploadRecipeImage, useLibrary, type Recipe, type RecipeDetail } from '@web/recipes/data';
import { splitSteps } from '@web/recipes/splitSteps';
import { NUTRITION_KEYS, emptyRecipe, type RecipeData } from '@shared/recipe/model';
import { formatIngredient, parseIngredient } from '@shared/recipe/ingredient';
import { findTimers } from '@shared/recipe/steps';
import { nutritionLabels } from '@shared/recipe/export';
import { tagCounts } from '@shared/recipe/search';
import { del, get, patch } from '@/platform/api';
import type { Upload } from '@/platform/files';
import { useTheme } from '@/theme';
import { go } from '@/features/nav';
import { L } from '@/features/text';
import { pickPhotos, takePhoto } from '@/features/pick';
import { takeEditorDraft } from '@/features/drafts';
import { Button, Check, Chip, Col, Field, Glyph, IngPhoto, Input, Row, Screen, Header, SectionTitle, Select, Spinner, T, buzz, confirm, goBack } from '@/ui';
import { AiImageButton } from './ai-image';
import { RecipeImage } from './recipe-image';
import { lang } from './recipe-parts';

type Form = RecipeData & { ingText: string; stepText: string };
const toForm = (r: Partial<RecipeData>): Form => { const b = { ...emptyRecipe(), ...r } as RecipeData; return { ...b, ingText: b.ingredients.join('\n'), stepText: b.steps.join('\n\n') }; };
const lines = (s: string) => s.split('\n').map((l) => l.trim()).filter(Boolean);
const num = (v: string) => (v.trim() ? Math.max(0, Math.round(Number(v.replace(',', '.')))) || null : null);

export default function Editor({ id }: { id?: string }) {
  const lib = useLibrary();
  const { c, r: rad } = useTheme();
  const wide = useWindowDimensions().width >= 900;
  const [form, setForm] = useState<Form | null>(null);
  const [orig, setOrig] = useState<Recipe | null>(null);
  const [image, setImage] = useState<{ preview: string | null; src: Upload | string | null; removed: boolean }>({ preview: null, src: null, removed: false });
  const [book, setBook] = useState('');
  const [folderIds, setFolderIds] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [more, setMore] = useState(false);
  const [parsed, setParsed] = useState(false);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    if (id) {
      get<RecipeDetail>(`/api/recipes/${id}`).then(({ recipe: x }) => {
        setOrig(x); setForm(toForm(x)); setFolderIds(x.folderIds); setBook(x.cookbookId);
        setImage({ preview: x.image, src: null, removed: false });
        setMore(!!(x.notes || x.sourceUrl || Object.keys(x.nutrition).length));
      }).catch((e) => { errorToast(e); goBack(`/recipes/${id}`); });
      return;
    }
    const d = takeEditorDraft();
    setForm(toForm(d?.data ?? {}));
    if (d) setDirty(true);
    if (d?.image) setImage({ preview: typeof d.image === 'string' ? d.image : d.image.uri, src: d.image, removed: false });
    setMore(!!(d?.data.notes || d?.data.sourceUrl));
  }, [id]);
  const books = lib?.cookbooks.filter((b) => b.role !== 'viewer') ?? [];
  useEffect(() => { if (!id && !book && books.length) setBook(books.find((b) => b.id === getPrefs().book)?.id ?? books[0].id); }, [lib]);
  const ings = useMemo(() => (form ? lines(form.ingText).map(parseIngredient) : []), [form?.ingText]);
  const steps = useMemo(() => (form ? splitSteps(form.stepText).filter((s) => !s.startsWith('#')).length : 0), [form?.stepText]);
  const timers = useMemo(() => (form ? findTimers(form.stepText).length : 0), [form?.stepText]);
  if (!form) return <Screen room="book"><Spinner center /></Screen>;
  const set = (p: Partial<Form>) => { setDirty(true); setForm((f) => ({ ...f!, ...p })); };
  const pick = (src: Upload | null | undefined) => { if (src) { setDirty(true); setImage({ preview: src.uri, src, removed: false }); } };
  const shown = image.preview && !image.removed;
  const folders = (lib?.folders ?? []).filter((f) => f.cookbookId === book && !f.rule);
  const close = async () => { if (!dirty || (await confirm(L('Änderungen verwerfen?', 'Discard changes?'), { ok: L('Verwerfen', 'Discard'), danger: true }))) goBack(id ? `/recipes/${id}` : '/recipes'); };

  const save = async () => {
    if (!form.title.trim() || saving) return;
    setSaving(true);
    const { ingText, stepText, imageUrl: _i, ...rest } = form;
    const data: Partial<RecipeData> = {
      title: rest.title.trim(), description: rest.description, servings: rest.servings, yieldText: rest.yieldText, prepMin: rest.prepMin, cookMin: rest.cookMin, totalMin: rest.totalMin,
      ingredients: lines(ingText), steps: splitSteps(stepText), notes: rest.notes, nutrition: rest.nutrition, tags: rest.tags,
      sourceUrl: rest.sourceUrl || null, sourceName: rest.sourceName, author: rest.author, rating: rest.rating, favorite: rest.favorite,
      imageUrl: typeof image.src === 'string' && image.src.startsWith('http') ? image.src : orig?.imageUrl ?? null,
    };
    try {
      if (orig) {
        await patch(`/api/recipes/${orig.id}`, { ...data, imageUrl: image.removed ? null : data.imageUrl, folderIds });
        if (image.removed && !image.src && orig.image) await del(`/api/recipes/${orig.id}/image`);
        if (image.src && !(await uploadRecipeImage(orig.id, image.src as any).catch(() => null))) toast(rt('editor.imageFailed'));
        patchLocal(orig.id, data as Partial<Recipe>);
        await loadLibrary(true).catch(() => undefined);
        goBack(`/recipes/${orig.id}`);
      } else {
        const r = await createRecipe({ ...data, cookbookId: book || null, folderIds }, image.src as any);
        go(`/recipes/${r.id}`, true);
      }
      buzz.done();
    } catch (e) { errorToast(e); } finally { setSaving(false); }
  };
  const fact = (label: string, k: 'servings' | 'prepMin' | 'cookMin' | 'totalMin') => <View style={{ flexGrow: 1, flexBasis: 130 }}><Field label={label}><Input keyboardType="number-pad" value={form[k] ? String(form[k]) : ''} placeholder={k === 'servings' ? '' : 'min'} onChangeText={(v) => set({ [k]: num(v) })} maxLength={4} /></Field></View>;

  const side = (
    <Col gap={20}>
      <Col gap={10}>
        {shown ? <RecipeImage src={image.preview} title={form.title || '?'} style={{ width: '100%', aspectRatio: 1.4, borderRadius: rad.img }} eager /> : <Col gap={8} style={{ aspectRatio: 1.8, borderRadius: rad.img, backgroundColor: c.sunk, alignItems: 'center', justifyContent: 'center' }}><Glyph name="image" size={32} color={c.ink3} /><T size="sm" tone="ink2">{rt('editor.noImage')}</T></Col>}
        <Row gap={8} wrap>
          <Button icon="image" onPress={() => void pickPhotos().then((f) => pick(f[0])).catch(errorToast)}>{rt(shown ? 'editor.replaceImage' : 'editor.addImage')}</Button>
          <Button icon="camera" onPress={() => void takePhoto().then(pick)}>{L('Foto', 'Photo')}</Button>
          {shown && <Button variant="quiet" icon="trash" onPress={() => { setDirty(true); setImage({ preview: null, src: null, removed: true }); }}>{rt('common.remove')}</Button>}
        </Row>
        <AiImageButton kind="recipe" subject={form.title} details={lines(form.ingText).filter((l) => !l.startsWith('#')).slice(0, 12).join(', ')} onImage={pick} />
      </Col>
      {!orig && books.length > 1 && <Field label={rt('books.one')}><Select label={rt('books.one')} value={book} onChange={(v) => { setBook(v); setFolderIds([]); }} options={books.map((b) => ({ value: b.id, label: b.name }))} /></Field>}
      <TagEditor value={form.tags} suggestions={tagCounts((lib?.recipes ?? []).filter((r) => r.cookbookId === book)).map((x) => x.name)} onChange={(tags) => set({ tags })} />
      {folders.length > 0 && <Field label={rt('folder.title')}><Col>{folders.map((f) => <Check key={f.id} checked={folderIds.includes(f.id)} label={f.name} onChange={() => { setDirty(true); setFolderIds(folderIds.includes(f.id) ? folderIds.filter((x) => x !== f.id) : [...folderIds, f.id]); }}><T>{f.name}</T></Check>)}</Col></Field>}
    </Col>
  );
  const main = (
    <Col gap={20}>
      <Field label={rt('editor.title')}><Input value={form.title} onChangeText={(title) => set({ title })} maxLength={200} placeholder={rt('editor.titlePh')} autoFocus={!id && !form.title} /></Field>
      <Field label={rt('editor.description')}><Input multiline value={form.description} onChangeText={(description) => set({ description })} maxLength={2000} style={{ minHeight: 72 }} /></Field>
      <Row gap={12} wrap top>{fact(rt('recipe.servings'), 'servings')}{fact(rt('time.prep'), 'prepMin')}{fact(rt('time.cook'), 'cookMin')}{fact(rt('time.total'), 'totalMin')}</Row>
      {!form.servings && <Field label={rt('editor.yield')} hint={rt('editor.yieldHint')}><Input value={form.yieldText} onChangeText={(yieldText) => set({ yieldText })} maxLength={60} /></Field>}
      <Field label={rt('recipe.ingredients')} hint={rt('editor.ingHint')}><Input multiline value={form.ingText} onChangeText={(ingText) => set({ ingText })} autoCorrect={false} style={{ minHeight: 180 }} /></Field>
      {ings.length > 0 && (
        <View>
          <SectionTitle open={parsed} onToggle={() => setParsed(!parsed)}>{rt('editor.understood', { n: ings.filter((i) => !i.section).length })}</SectionTitle>
          {parsed && ings.map((g, i) => { if (g.section) return <T key={i} w={500} style={{ paddingTop: 12 }}>{g.section}</T>; const f = formatIngredient(g, { lang: lang() }); return <Row key={i} gap={12} style={{ minHeight: 48 }}><IngPhoto name={g.name} size={36} /><T w={500} num style={{ width: 76 }}>{f.quantity || '–'}</T><Col flex><T>{f.name}</T>{!!f.note && <T size="sm" tone="ink2">{f.note}</T>}</Col></Row>; })}
        </View>
      )}
      <Field label={rt('recipe.steps')} hint={rt('editor.stepHint')}><Input multiline value={form.stepText} onChangeText={(stepText) => set({ stepText })} style={{ minHeight: 240 }} /></Field>
      <T size="sm" tone="ink2" num>{rt('editor.stepsUnderstood', { n: steps })}{timers ? ` · ${rt('editor.timersFound', { n: timers })}` : ''}</T>
      <SectionTitle open={more} onToggle={() => setMore(!more)}>{rt('editor.more')}</SectionTitle>
      {more && (
        <Col gap={20}>
          <Field label={rt('recipe.notes')}><Input multiline value={form.notes} onChangeText={(notes) => set({ notes })} style={{ minHeight: 110 }} /></Field>
          <Field label={rt('editor.sourceUrl')}><Input value={form.sourceUrl ?? ''} onChangeText={(v) => set({ sourceUrl: v || null })} keyboardType="url" autoCapitalize="none" autoCorrect={false} /></Field>
          <Field label={rt('editor.sourceName')}><Input value={form.sourceName} onChangeText={(sourceName) => set({ sourceName })} maxLength={120} /></Field>
          <Col gap={2}><T w={500}>{rt('recipe.nutrition')}</T><T size="sm" tone="ink2">{rt('recipe.perServing')}</T></Col>
          <Row gap={12} wrap top>{NUTRITION_KEYS.map((k) => <View key={k} style={{ flexGrow: 1, flexBasis: 140 }}><Field label={nutritionLabels(lang())[k]}><Input value={form.nutrition[k] ?? ''} onChangeText={(v) => set({ nutrition: { ...form.nutrition, [k]: v } })} maxLength={40} /></Field></View>)}</Row>
        </Col>
      )}
    </Col>
  );
  return (
    <Screen room="book" max={wide ? 1120 : 720}>
      <Header title={rt(orig ? 'editor.edit' : 'editor.new')} back={() => void close()} actions={<Button variant="primary" busy={saving} disabled={!form.title.trim()} onPress={save}>{rt('common.save')}</Button>} />
      {wide ? <Row gap={48} top><View style={{ flex: 1 }}>{main}</View><View style={{ width: 340 }}>{side}</View></Row> : <Col gap={28}>{side}{main}</Col>}
    </Screen>
  );
}
function TagEditor({ value, suggestions, onChange }: { value: string[]; suggestions: string[]; onChange: (t: string[]) => void }) {
  const [q, setQ] = useState('');
  const add = (t: string) => { const v = t.trim().replace(/^#/, ''); setQ(''); if (v && !value.some((x) => x.toLowerCase() === v.toLowerCase())) onChange([...value, v.slice(0, 40)]); };
  const sugg = suggestions.filter((s) => !value.includes(s) && (!q || s.toLowerCase().includes(q.toLowerCase()))).slice(0, 10);
  return (
    <Field label={rt('editor.tags')}>
      <Col gap={8}>
        {value.length > 0 && <Row wrap gap={8}>{value.map((x) => <Chip key={x} on label={`${x}, ${rt('common.remove')}`} onPress={() => onChange(value.filter((y) => y !== x))}>{x} ×</Chip>)}</Row>}
        <Input value={q} onChangeText={(v) => (/[,\n]$/.test(v) ? add(v.slice(0, -1)) : setQ(v))} placeholder={rt('editor.tagPh')} accessibilityLabel={rt('editor.tags')} onSubmitEditing={() => add(q)} onBlur={() => q && add(q)} submitBehavior="submit" autoCapitalize="none" />
        {sugg.length > 0 && <Row wrap gap={8}>{sugg.map((s) => <Chip key={s} onPress={() => add(s)}>{s}</Chip>)}</Row>}
      </Col>
    </Field>
  );
}
