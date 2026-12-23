// Rezepte holen: Link, Text, Foto oder PDF, Dateien anderer Apps.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Keyboard, Pressable, ScrollView, View } from 'react-native';
import { Image } from 'expo-image';
import * as Clipboard from 'expo-clipboard';
import { errorToast, toast } from '@web/store';
import { rt } from '@web/recipes/i18n';
import { aiAvailable, createRecipe, loadLibrary, uploadRecipeImage, useLibrary } from '@web/recipes/data';
import { accountInitials, originalText, splitSource } from '@web/recipes/importview';
import { parseIngredient } from '@shared/recipe/ingredient';
import { parseRecipeText } from '@shared/recipe/textimport';
import { importFiles, type FileLike } from '@shared/recipe/files';
import { inMemory } from '@shared/recipe/zip';
import { totalTime, type ImportedRecipe } from '@shared/recipe/model';
import { ApiError, post } from '@/platform/api';
import { readBytes, toDataUrl, writeDataUrl, type Upload } from '@/platform/files';
import { prepareImage } from '@/platform/image';
import { useTheme } from '@/theme';
import { go } from '@/features/nav';
import { L } from '@/features/text';
import { pickFiles, pickPhotos, takePhoto } from '@/features/pick';
import { isPdf, readOsta } from '@/features/pdf';
import { setEditorDraft, setPendingFiles, takePendingFiles } from '@/features/drafts';
import { Button, Check, Col, Field, Glyph, Header, IconButton, IngPhoto, Input, Link, Row, Screen, SectionTitle, Segmented, Select, Spinner, Switch, T, buzz, ingredientKey } from '@/ui';
import { RecipeImage } from './recipe-image';
import { mins } from './recipe-parts';

type Tab = 'link' | 'text' | 'files' | 'scan';
const toEditor = (r: ImportedRecipe, image: Upload | string | null) => { setEditorDraft({ data: r, image }); go('/recipes/new'); };
const count = (x: string[]) => x.filter((l) => !l.startsWith('#')).length;

export default function Import({ url, tab: first, text }: { url?: string; tab?: string; text?: string }) {
  const [tab, setTab] = useState<Tab>((['files', 'text', 'scan', 'link'] as const).find((x) => x === first) ?? (text && !url ? 'text' : 'link'));
  return (
    <Screen room="book" max={720}>
      <Header title={rt('import.title')} back="/recipes" actions={<IconButton icon="edit" label={rt('import.blank')} onPress={() => go('/recipes/new')} />} />
      <Segmented label={rt('import.title')} value={tab} onChange={setTab} options={[{ value: 'link', label: rt('import.tabLink') }, { value: 'text', label: rt('import.tabText') }, { value: 'scan', label: rt('ai.tab') }, { value: 'files', label: rt('import.tabFiles') }]} />
      <Col gap={20} style={{ paddingTop: 20 }}>
        {tab === 'link' && <LinkImport initial={url ?? ''} />}
        {tab === 'text' && <TextImport initial={text ?? ''} />}
        {tab === 'files' && <FileImport />}
        {tab === 'scan' && <ScanImport onOsta={(f) => { setPendingFiles(f); setTab('files'); }} />}
      </Col>
      <Tips />
    </Screen>
  );
}

function LinkImport({ initial }: { initial: string }) {
  const [url, setUrl] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<{ recipe: ImportedRecipe; existingId: string | null } | null>(null);
  const [err, setErr] = useState<{ code: string; message: string } | null>(null);
  const [img, setImg] = useState(0);
  const [saving, setSaving] = useState(false);
  const load = async (raw = url) => {
    const u = raw.trim();
    if (!/^https?:\/\//i.test(u)) { setErr({ code: 'bad_url', message: rt('import.badUrl') }); return; }
    Keyboard.dismiss();
    setBusy(true); setErr(null); setRes(null); setImg(0);
    try { setRes(await post('/api/recipes/import', { url: u })); buzz.light(); }
    catch (e) { setErr(e instanceof ApiError ? { code: e.code, message: e.message } : { code: 'net', message: rt('import.offline') }); }
    finally { setBusy(false); }
  };
  useEffect(() => { if (initial) { setUrl(initial); void load(initial); } }, [initial]);
  const r = res?.recipe;
  const image = r?.images[img] ?? null;
  const save = async () => {
    if (!r) return;
    setSaving(true);
    try { const s = await createRecipe({ ...r, imageUrl: image }, image); buzz.done(); toast(rt('import.saved')); go(`/recipes/${s.id}`, true); } catch (e) { errorToast(e); } finally { setSaving(false); }
  };
  const paste = async () => { const x = (await Clipboard.getStringAsync().catch(() => '')).trim(); const u = x.match(/https?:\/\/\S+/)?.[0]; if (u) { setUrl(u); void load(u); } else toast(rt('import.noUrlInClipboard')); };
  const blocked = err?.code === 'blocked' || err?.code === 'social_blocked';
  return (
    <>
      <Col gap={12}>
        <Input value={url} onChangeText={setUrl} placeholder={rt('import.urlPh')} accessibilityLabel={rt('import.urlLabel')} keyboardType="url" autoCapitalize="none" autoCorrect={false} returnKeyType="go" onSubmitEditing={() => void load()} />
        <Row gap={8}><Button variant={r ? 'plain' : 'primary'} busy={busy} disabled={!url.trim()} onPress={() => void load()}>{rt('import.load')}</Button>{!url && <Button icon="paste" onPress={() => void paste()}>{L('Einfügen', 'Paste')}</Button>}</Row>
      </Col>
      {busy && <Row gap={12}><Spinner /><T tone="ink2">{rt('import.reading')}</T></Row>}
      {err && <Col gap={4} accessibilityRole="alert"><T w={500}>{rt(blocked ? 'import.blocked' : err.code === 'no_recipe' ? 'import.noRecipe' : 'import.failed')}</T><T tone="ink2">{err.message}</T>{(blocked || err.code === 'no_recipe') && <T tone="ink2">{rt('import.useText')}</T>}</Col>}
      {r && <Result r={r} image={image} idx={img} setIdx={setImg} existing={res.existingId} saving={saving} onSave={save} onEdit={() => toEditor(r, image)} />}
    </>
  );
}
/** Ehrlich zeigen, was erkannt wurde und was fehlt. */
function Result({ r, image, idx, setIdx, existing, saving, onSave, onEdit }: { r: ImportedRecipe; image: string | null; idx: number; setIdx: (n: number) => void; existing: string | null; saving: boolean; onSave: () => void; onEdit: () => void }) {
  const { c, r: rad } = useTheme();
  const [orig, setOrig] = useState(false);
  const { platform, account } = splitSource(r.sourceName, r.sourceUrl);
  const who = account || r.author;
  const ings = r.ingredients.filter((x) => !x.startsWith('#'));
  const steps = count(r.steps);
  const time = totalTime(r);
  const text = originalText(r.notes);
  const pics = useMemo(() => { const s = new Map<string, string>(); for (const l of ings) { const g = parseIngredient(l); const k = g.section ? null : ingredientKey(g.name); if (k && !s.has(k)) s.set(k, g.name); } return [...s.values()].slice(0, 12); }, [r]);
  const rows: Array<[string, string, boolean]> = [
    [rt('imp.ingredients'), ings.length ? rt('imp.recognized', { n: ings.length }) : rt('imp.noneRecognized'), !ings.length],
    [rt('imp.steps'), steps ? rt('imp.recognized', { n: steps }) : rt('imp.noneRecognized'), !steps],
    [rt('imp.servings'), r.servings ? String(r.servings) : r.yieldText || rt('imp.notGiven'), !r.servings && !r.yieldText],
    [rt('imp.time'), time ? mins(time) : rt('imp.notGiven'), !time],
  ];
  const note = (x: ReactNode) => <T size="sm" tone="ink2">{x}</T>;
  return (
    <Col gap={16}>
      <Col gap={4}>
        <T size="sm" tone="ink2">{platform ? rt('imp.from', { p: platform }) : rt('imp.web')}</T>
        <T size="2xl" serif w={500}>{r.title}</T>
        {!!who && <Row gap={8}>{!!accountInitials(who) && <View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: c.sunk, alignItems: 'center', justifyContent: 'center' }}><T size="xs" w={500}>{accountInitials(who)}</T></View>}<T size="sm" tone="ink2">{who}</T></Row>}
      </Col>
      <RecipeImage src={image} title={r.title} recipe={{ ingredients: r.ingredients }} eager style={{ width: '100%', aspectRatio: 1.4, borderRadius: rad.img }} />
      {r.images.length > 1 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }} accessibilityRole="radiogroup" accessibilityLabel={rt('import.pickImage')}>
          {r.images.map((src, i) => <Pressable key={src} onPress={() => setIdx(i)} accessibilityRole="radio" accessibilityState={{ checked: i === idx }} style={{ borderWidth: 2, borderColor: i === idx ? c.accent : 'transparent', borderRadius: 12, padding: 2 }}><Image source={{ uri: src }} style={{ width: 72, height: 56, borderRadius: 8, backgroundColor: c.sunk }} contentFit="cover" /></Pressable>)}
          <Button variant={idx === -1 ? 'plain' : 'quiet'} onPress={() => setIdx(-1)}>{rt('import.noImage')}</Button>
        </ScrollView>
      )}
      {r.warnings.includes('social_truncated') && <Col gap={2}><T w={500} tone="danger">{rt('import.truncatedTitle')}</T>{note(rt('import.truncated'))}</Col>}
      {r.warnings.includes('no_recipe_in_caption') && !r.warnings.includes('social_truncated') && note(rt('import.noRecipeInCaption'))}
      {r.warnings.includes('ai_rejected') && note(rt('import.aiRejected'))}
      {r.warnings.includes('ai_budget') && note(rt('import.aiBudget'))}
      {existing && <Row gap={8} wrap>{note(rt('import.exists'))}<Link size="sm" onPress={() => go(`/recipes/${existing}`)}>{rt('import.open')}</Link></Row>}
      <View accessibilityLabel={rt('imp.table')}>{rows.map(([k, v, miss]) => <Row key={k} between style={{ minHeight: 44, borderBottomWidth: 1, borderBottomColor: c.rule }}><T>{k}</T><T tone={miss ? 'ink3' : 'ink'} w={miss ? 400 : 500} num>{v}</T></Row>)}</View>
      {pics.length > 0 && <Row wrap gap={8} accessibilityLabel={rt('imp.recognizedIngs')}>{pics.map((n) => <IngPhoto key={n} name={n} size={40} />)}</Row>}
      {!!text && <View><SectionTitle open={orig} onToggle={() => setOrig(!orig)}>{rt('imp.original')}</SectionTitle>{orig && <T size="sm" tone="ink2" selectable>{text}</T>}</View>}
      <Row between gap={12}><Link onPress={onEdit}>{rt('imp.edit')}</Link><Button variant="primary" busy={saving} onPress={onSave}>{rt('import.save')}</Button></Row>
    </Col>
  );
}

function TextImport({ initial }: { initial: string }) {
  const [text, setText] = useState(initial);
  const p = useMemo(() => (text.trim().length > 10 ? parseRecipeText(text) : null), [text]);
  return (
    <>
      <Field label={rt('import.textLabel')} hint={rt('import.textHint')}><Input multiline value={text} onChangeText={setText} placeholder={rt('import.textPh')} style={{ minHeight: 240 }} /></Field>
      {!text && <Button icon="paste" onPress={() => void Clipboard.getStringAsync().then((x) => x && setText(x)).catch(() => undefined)}>{L('Einfügen', 'Paste')}</Button>}
      {p && <Col gap={12}><T><T inherit w={500}>{p.title}</T> · {rt('import.counts', { i: count(p.ingredients), s: count(p.steps) })}{p.servings ? ` · ${p.servings} ${rt('recipe.servingsShort')}` : ''}</T><Button variant="primary" disabled={!p.ingredients.length && !p.steps.length} onPress={() => toEditor(p, p.images[0] ?? null)}>{rt('import.continue')}</Button></Col>}
    </>
  );
}

interface FileRow { r: ImportedRecipe; on: boolean; key: number }
interface Stat { done: number; total: number; phase: string; created: number; skipped: number; images: number }
const fileLike = async (u: Upload): Promise<FileLike> => ({ ...inMemory(await readBytes(u.uri)), name: u.name ?? u.uri.split('/').pop() ?? 'datei' });
function FileImport() {
  const lib = useLibrary();
  const { c } = useTheme();
  const books = lib?.cookbooks.filter((b) => b.role !== 'viewer') ?? [];
  const [rows, setRows] = useState<FileRow[] | null>(null);
  const [reading, setReading] = useState<number | null>(null);
  const [skipped, setSkipped] = useState<string[]>([]);
  const [book, setBook] = useState('');
  const [dups, setDups] = useState<'skip' | 'update' | 'copy'>('skip');
  const [refetch, setRefetch] = useState(true);
  const [stat, setStat] = useState<Stat | null>(null);
  const [showSkipped, setShowSkipped] = useState(false);
  useEffect(() => { const f = takePendingFiles(); if (f.length) void read(f); }, []);
  useEffect(() => { if (!book && books.length) setBook(books[0].id); }, [lib]);

  const read = async (files: Upload[]) => {
    setReading(0); setRows(null); setSkipped([]);
    try {
      const res = await importFiles(await Promise.all(files.filter((f) => !isPdf(f)).map(fileLike)), setReading);
      let other = 0;
      for (const f of files.filter(isPdf)) {
        try { const r = await readOsta(f); if (r) { res.recipes.push(r); setReading(res.recipes.length); } else { other++; res.skipped.push(f.name ?? 'PDF'); } } catch { res.skipped.push(f.name ?? 'PDF'); }
      }
      if (other) toast(rt('import.pdfNotOsta', { n: other }));
      setSkipped(res.skipped);
      if (res.recipes.length) setRows(res.recipes.map((r, key) => ({ r, key, on: !r.warnings.includes('blocked_page') && !(r.warnings.includes('empty') && !r.sourceUrl) })));
      else toast(rt('import.nothingFound'));
    } catch (e) { errorToast(e); } finally { setReading(null); }
  };
  const run = async () => {
    if (!rows) return;
    const todo = rows.filter((x) => x.on);
    const s: Stat = { done: 0, total: todo.length, phase: rt('import.phaseSave'), created: 0, skipped: 0, images: 0 };
    setStat({ ...s });
    type Res = { results: Array<{ index: number; id: string; status: string }> };
    try {
      for (let i = 0; i < todo.length; i += 10) {
        const chunk = todo.slice(i, i + 10);
        const ready: ImportedRecipe[] = [];
        for (const { r } of chunk) {
          // Leere Webimporte (die Seite hatte damals blockiert) nach Möglichkeit neu holen
          if (refetch && r.sourceUrl && (r.warnings.includes('empty_web') || r.warnings.includes('blocked_page'))) {
            try { const f = (await post<{ recipe: ImportedRecipe }>('/api/recipes/import', { url: r.sourceUrl })).recipe; ready.push({ ...f, sourceUid: r.sourceUid, tags: [...new Set([...r.tags, ...f.tags])], tagColors: r.tagColors, folders: r.folders }); continue; } catch { /* bleibt leer */ }
          }
          ready.push(r);
        }
        const body = ready.map(({ images, warnings: _w, imageUrl, ...r }) => ({
          ...r, title: r.title || rt('import.untitled'), servings: r.servings && r.servings > 0 ? Math.min(999, r.servings) : null,
          ingredients: r.ingredients.slice(0, 300), steps: r.steps.slice(0, 200), tags: r.tags.slice(0, 30), folders: r.folders.slice(0, 20),
          imageUrl: imageUrl && /^https?:/.test(imageUrl) ? imageUrl : images.find((x) => /^https?:/.test(x)) ?? null,
        }));
        const send = (recipes: typeof body) => post<Res>('/api/recipes/bulk', { cookbookId: book || null, duplicates: dups, recipes });
        let res: Res;
        try { res = await send(body); } catch (e) {
          // ein ungültiges Rezept hält nicht den ganzen Import auf: einzeln senden
          if (!(e instanceof ApiError) || e.status !== 400) throw e;
          res = { results: [] };
          for (const [k, one] of body.entries()) { try { res.results.push(...(await send([one])).results.map((x) => ({ ...x, index: k }))); } catch { s.skipped++; } }
        }
        setStat({ ...s, phase: rt('import.phaseImages') });
        for (const x of res.results) {
          if (x.status === 'skipped') { s.skipped++; continue; }
          s.created++;
          const img = ready[x.index].images[0];
          if (img && (await uploadRecipeImage(x.id, img).catch(() => null))) s.images++;
        }
        s.done += chunk.length;
        setStat({ ...s });
      }
      await loadLibrary(true);
      buzz.done();
      setStat({ ...s, phase: 'done' });
    } catch (e) { errorToast(e); setStat(null); }
  };

  if (stat?.phase === 'done') return <Col gap={16}><T size="xl" serif w={500}>{rt('import.doneTitle')}</T><T tone="ink2">{rt('import.doneBody', { c: stat.created, s: stat.skipped, i: stat.images })}</T><Row gap={8} wrap><Button variant="primary" onPress={() => go('/recipes')}>{rt('import.toLibrary')}</Button><Button onPress={() => { setStat(null); setRows(null); }}>{rt('import.more')}</Button></Row></Col>;
  if (stat) return <Col gap={12} accessibilityLiveRegion="polite"><T num><T inherit w={500}>{stat.done} / {stat.total}</T> · {stat.phase}</T><View style={{ height: 6, borderRadius: 3, backgroundColor: c.sunk, overflow: 'hidden' }}><View style={{ height: 6, backgroundColor: c.accent, width: `${stat.total ? (stat.done / stat.total) * 100 : 100}%` }} /></View><T size="sm" tone="ink2">{rt('import.keepOpen')}</T></Col>;
  if (!rows) return reading !== null ? <Row gap={12}><Spinner /><T tone="ink2">{rt('import.readingFiles', { n: reading })}</T></Row> : (
    <Col gap={12}>
      <Glyph name="upload" size={32} color={c.ink3} />
      <T tone="ink2">{rt('import.formats')}</T><T size="sm" tone="ink2">{rt('import.ostaHint')}</T>
      <Button variant="primary" onPress={() => void pickFiles(['*/*'], true).then((f) => { if (f.length) void read(f); }).catch(errorToast)}>{rt('import.chooseFiles')}</Button>
      {skipped.length > 0 && <T size="sm" tone="ink3">{rt('import.skippedFiles', { n: skipped.length })}</T>}
    </Col>
  );
  const on = rows.filter((x) => x.on).length;
  return (
    <>
      {books.length > 1 && <Field label={rt('books.one')}><Select label={rt('books.one')} value={book} onChange={setBook} options={books.map((b) => ({ value: b.id, label: b.name }))} /></Field>}
      <Field label={rt('import.dups')}><Segmented label={rt('import.dups')} value={dups} onChange={setDups} options={[{ value: 'skip', label: rt('import.dupSkip') }, { value: 'update', label: rt('import.dupUpdate') }, { value: 'copy', label: rt('import.dupCopy') }]} /></Field>
      {rows.some((x) => x.r.warnings.includes('empty_web') || x.r.warnings.includes('blocked_page')) && <Switch checked={refetch} onChange={setRefetch} label={rt('import.refetch')} hint={rt('import.refetchHint')} />}
      <Row between wrap gap={12}><T w={500} num>{rt('import.found', { n: rows.length })}</T><Link size="sm" onPress={() => setRows(rows.map((x) => ({ ...x, on: on < rows.length })))}>{rt(on < rows.length ? 'lib.selectAll' : 'lib.selectNone')}</Link></Row>
      <Button variant="primary" full disabled={!on} onPress={run}>{rt('import.importN', { n: on })}</Button>
      <Col>{rows.map((x) => <Check key={x.key} checked={x.on} label={x.r.title} onChange={() => setRows(rows.map((y) => (y.key === x.key ? { ...y, on: !y.on } : y)))}><Row gap={12} style={{ paddingVertical: 6 }}><Thumb src={x.r.images[0]} title={x.r.title} /><Col flex><T lines={2}>{x.r.title}</T><T size="sm" tone="ink2" num lines={2}>{[rt('import.counts', { i: count(x.r.ingredients), s: count(x.r.steps) }), x.r.sourceName, x.r.tags.slice(0, 3).join(', '), ...x.r.warnings.map((w) => rt(`warn.${w}` as 'warn.empty'))].filter(Boolean).join(' · ')}</T></Col></Row></Check>)}</Col>
      {skipped.length > 0 && <View><SectionTitle open={showSkipped} onToggle={() => setShowSkipped(!showSkipped)}>{rt('import.skippedFiles', { n: skipped.length })}</SectionTitle>{showSkipped && skipped.slice(0, 50).map((s) => <T key={s} size="sm" tone="ink2">{s}</T>)}</View>}
    </>
  );
}
/** Eingebettete Bilder erst als Datei ablegen: lange data:-Adressen bremsen die Liste. */
function Thumb({ src, title }: { src?: string; title: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => { if (!src) return; try { setUrl(src.startsWith('data:') ? writeDataUrl(src, `v-${Math.random().toString(36).slice(2)}`).uri : src); } catch { /* ohne Bild */ } }, [src]);
  return <RecipeImage src={url} title={title} style={{ width: 56, height: 44, borderRadius: 8 }} />;
}

function ScanImport({ onOsta }: { onOsta: (f: Upload[]) => void }) {
  const { c } = useTheme();
  const [ai, setAi] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const live = useRef(true);
  useEffect(() => { void aiAvailable().then(setAi); return () => { live.current = false; }; }, []);
  const run = async (files: Upload[]) => {
    if (!files.length) return;
    setBusy(true);
    try {
      const pdf = files.find(isPdf);
      let body: { images?: string[]; pdf?: string }; let cover: Upload | null = null;
      if (pdf) {
        try { if (await readOsta(pdf)) { onOsta(files.filter(isPdf)); return; } } catch { /* gewöhnliches PDF */ }
        const data = await toDataUrl({ ...pdf, type: 'application/pdf' });
        if (data.length > 13_400_000) { toast(rt('ai.tooBig')); return; }
        body = { pdf: data };
      } else {
        const small = (await Promise.all(files.slice(0, 4).map((f) => prepareImage(f, 1600)))).filter((x): x is Upload => !!x);
        if (!small.length) return;
        cover = small[0];
        body = { images: await Promise.all(small.map(toDataUrl)) };
      }
      const r = await post<{ recipe: ImportedRecipe }>('/api/recipes/scan', body);
      if (live.current) toEditor(r.recipe, cover);
    } catch (e) { errorToast(e); } finally { setBusy(false); }
  };
  if (ai === null) return <Spinner />;
  if (!ai) return <T tone="ink2">{rt('ai.off')}</T>;
  if (busy) return <Row gap={12}><Spinner /><T tone="ink2">{rt('ai.reading')}</T></Row>;
  return (
    <Col gap={12}>
      <Glyph name="camera" size={32} color={c.ink3} /><T tone="ink2">{rt('ai.hint')}</T>
      <Button variant="primary" full icon="camera" onPress={() => void takePhoto().then((f) => f && run([f])).catch(errorToast)}>{L('Fotografieren', 'Take a photo')}</Button>
      <Row gap={8} wrap><Button icon="image" onPress={() => void pickPhotos(true).then(run).catch(errorToast)}>{L('Fotos wählen', 'Choose photos')}</Button><Button icon="file" onPress={() => void pickFiles(['application/pdf', 'image/*'], true).then(run).catch(errorToast)}>{L('PDF wählen', 'Choose PDF')}</Button></Row>
    </Col>
  );
}
function Tips() {
  const [open, setOpen] = useState(false);
  return (
    <View style={{ paddingTop: 24 }}>
      <SectionTitle open={open} onToggle={() => setOpen(!open)}>{rt('tips.title')}</SectionTitle>
      {open && <Col gap={16}>
        <Col gap={2}><T w={500}>{L('Aus jeder App', 'From any app')}</T><T size="sm" tone="ink2">{L('Im Browser, bei Instagram, TikTok oder Pinterest auf Teilen tippen und Kiepe wählen. Das Rezept öffnet sich hier.', 'In your browser, Instagram, TikTok or Pinterest tap Share and choose Kiepe. The recipe opens here.')}</T></Col>
        <Col gap={2}><T w={500}>{rt('tips.ai')}</T><T size="sm" tone="ink2">{rt('tips.aiBody')}</T></Col>
      </Col>}
    </View>
  );
}
