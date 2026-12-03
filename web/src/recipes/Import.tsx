// Rezepte holen: per Link (mit Foto), aus eingefügtem Text oder aus Dateien (ZIP-Exporte anderer Apps, JSON, Markdown).
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Button, Field, Glyph, IconButton, Segmented, Spinner, Switch } from '../ui';
import { navigate } from '../router';
import { post, ApiError } from '../api';
import { errorToast, toast } from '../store';
import { rt } from './i18n';
import { aiAvailable, createRecipe, loadLibrary, uploadRecipeImage, useLibrary } from './data';
import { prepareImage } from './image';
import { RecipeImage, lang, mins } from './parts';
import { accountInitials, originalText, splitSource } from './importview';
import { IngImg, useIngredientImage } from '../lib/ingimg';
import { parseIngredient } from '../../../shared/recipe/ingredient';
import { setEditorDraft } from './Editor';
import { setPendingFiles, takePendingFiles } from './Library';
import { parseRecipeText } from '../../../shared/recipe/textimport';
import { importFiles, ACCEPT_FILES } from '../../../shared/recipe/files';
import { totalTime, type ImportedRecipe } from '../../../shared/recipe/model';
import { copyText } from '../ui';

const isPdf = (f: File) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);

type Tab = 'link' | 'text' | 'files' | 'scan';

export function RecipeImport() {
  const params = new URLSearchParams(location.search);
  const sharedUrl = params.get('url') ?? params.get('text')?.match(/https?:\/\/\S+/)?.[0] ?? '';
  const [tab, setTab] = useState<Tab>((['files', 'text', 'scan'] as const).find((x) => x === params.get('tab')) ?? 'link');
  return (
    <div class="page r-import r-room r-room-book">
      <header class="r-editor-head">
        <IconButton icon="back" label={rt('common.back')} onClick={() => navigate('/recipes')} />
        <h1 class="grow">{rt('import.title')}</h1>
        <Button variant="quiet" icon="edit" onClick={() => navigate('/recipes/new')}>{rt('import.blank')}</Button>
      </header>
      <Segmented label={rt('import.title')} value={tab} onChange={setTab} options={[{ value: 'link', label: rt('import.tabLink') }, { value: 'text', label: rt('import.tabText') }, { value: 'scan', label: rt('ai.tab') }, { value: 'files', label: rt('import.tabFiles') }]} />
      {tab === 'link' && <LinkImport initial={sharedUrl} />}
      {tab === 'text' && <TextImport />}
      {tab === 'files' && <FileImport />}
      {tab === 'scan' && <ScanImport onOsta={(f) => { setPendingFiles(f); setTab('files'); }} />}
      <ImportTips />
    </div>
  );
}

// ---------- Link ----------
function LinkImport({ initial }: { initial: string }) {
  const lib = useLibrary();
  const [url, setUrl] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<{ recipe: ImportedRecipe; existingId: string | null } | null>(null);
  const [err, setErr] = useState<{ code: string; message: string } | null>(null);
  const [imgIdx, setImgIdx] = useState(0);
  const [saving, setSaving] = useState(false);
  const started = useRef(false);
  const load = async (u = url) => {
    if (!/^https?:\/\//i.test(u.trim())) { setErr({ code: 'bad_url', message: rt('import.badUrl') }); return; }
    setBusy(true); setErr(null); setRes(null); setImgIdx(0);
    try { setRes(await post('/api/recipes/import', { url: u.trim() })); }
    catch (e) { setErr(e instanceof ApiError ? { code: e.code, message: e.message } : { code: 'net', message: rt('import.offline') }); }
    finally { setBusy(false); }
  };
  useEffect(() => { if (initial && !started.current) { started.current = true; void load(initial); } }, []);
  const r = res?.recipe;
  const image = r?.images[imgIdx] ?? null;
  const save = async (edit: boolean) => {
    if (!r) return;
    if (edit) { setEditorDraft({ data: r, image }); navigate('/recipes/new'); return; }
    setSaving(true);
    try {
      const saved = await createRecipe({ ...r, imageUrl: image }, image);
      toast(rt('import.saved'));
      navigate(`/recipes/${saved.id}`, true);
    } catch (e) { errorToast(e); } finally { setSaving(false); }
  };
  void lib;
  return (
    <section class="r-imp-sec">
      <form class="r-url-form" onSubmit={(e) => { e.preventDefault(); void load(); }}>
        <label class="r-search r-url">
          <Glyph name="link" size={18} />
          <input type="url" inputMode="url" required value={url} placeholder={rt('import.urlPh')} aria-label={rt('import.urlLabel')} onInput={(e) => setUrl((e.target as HTMLInputElement).value)} />
        </label>
        <Button variant="primary" type="submit" disabled={busy}>{busy ? rt('import.loading') : rt('import.load')}</Button>
      </form>
      {!url && navigator.clipboard?.readText && <button type="button" class="link" onClick={async () => { try { const t = (await navigator.clipboard.readText()).trim(); if (/^https?:\/\//.test(t)) { setUrl(t); void load(t); } else toast(rt('import.noUrlInClipboard')); } catch { toast(rt('import.clipboardDenied')); } }}>{rt('import.pasteFromClipboard')}</button>}
      {busy && <div class="r-imp-loading"><Spinner /><p>{rt('import.reading')}</p></div>}
      {err && (
        <div class="r-imp-error" role="alert">
          <p><strong>{err.code === 'blocked' || err.code === 'social_blocked' ? rt('import.blocked') : err.code === 'no_recipe' ? rt('import.noRecipe') : rt('import.failed')}</strong></p>
          <p>{err.message}</p>
          {(err.code === 'blocked' || err.code === 'social_blocked' || err.code === 'no_recipe') && <p>{rt('import.useText')}</p>}
        </div>
      )}
      {r && (
        <Result r={r} image={image} imgIdx={imgIdx} setImgIdx={setImgIdx} existingId={res?.existingId ?? null} saving={saving} onSave={save} />
      )}
    </section>
  );
}

/** Ergebnis eines Link-Imports: ehrlich zeigen, was erkannt wurde und was fehlt (KONZEPT §11). */
function Result({ r, image, imgIdx, setImgIdx, existingId, saving, onSave }: { r: ImportedRecipe; image: string | null; imgIdx: number; setImgIdx: (n: number) => void; existingId: string | null; saving: boolean; onSave: (edit: boolean) => void }) {
  const img = useIngredientImage();
  const { platform, account } = splitSource(r.sourceName, r.sourceUrl);
  const ings = r.ingredients.filter((x) => !x.startsWith('#'));
  const steps = r.steps.filter((x) => !x.startsWith('#'));
  const time = totalTime(r);
  const orig = originalText(r.notes);
  const pics = (() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const l of ings) { const g = parseIngredient(l); const u = g.section ? null : img(g.name); if (u && !seen.has(u)) { seen.add(u); out.push(u); } }
    return out.slice(0, 12);
  })();
  const rows: Array<{ k: string; v: string; miss: boolean }> = [
    { k: rt('imp.ingredients'), v: ings.length ? rt('imp.recognized', { n: ings.length }) : rt('imp.noneRecognized'), miss: !ings.length },
    { k: rt('imp.steps'), v: steps.length ? rt('imp.recognized', { n: steps.length }) : rt('imp.noneRecognized'), miss: !steps.length },
    { k: rt('imp.servings'), v: r.servings ? String(r.servings) : r.yieldText || rt('imp.notGiven'), miss: !r.servings && !r.yieldText },
    { k: rt('imp.time'), v: time ? mins(time) : rt('imp.notGiven'), miss: !time },
  ];
  return (
    <article class="r-result">
      <header class="r-res-head">
        <p class="r-res-from">{platform ? rt('imp.from', { p: platform }) : rt('imp.web')}</p>
        <h2 class="r-res-title">{r.title}</h2>
        {(account || r.author) && <p class="r-res-src">{accountInitials(account || r.author) && <span class="r-res-av" aria-hidden="true">{accountInitials(account || r.author)}</span>}<span>{account || r.author}</span></p>}
      </header>
      <div class="r-res-media">
        <RecipeImage src={image} title={r.title} recipe={{ ingredients: r.ingredients }} eager />
        {r.images.length > 1 && (
          <div class="r-preview-pick" role="radiogroup" aria-label={rt('import.pickImage')}>
            {r.images.map((src, i) => <button type="button" role="radio" aria-checked={i === imgIdx} class={i === imgIdx ? 'is-on' : ''} onClick={() => setImgIdx(i)}><img src={src} alt="" referrerpolicy="no-referrer" loading="lazy" /></button>)}
            <button type="button" role="radio" aria-checked={imgIdx === -1} class={imgIdx === -1 ? 'is-on' : ''} onClick={() => setImgIdx(-1)}>{rt('import.noImage')}</button>
          </div>
        )}
      </div>
      {r.warnings.includes('social_truncated') && <div class="r-warn-box" role="alert"><strong>{rt('import.truncatedTitle')}</strong>{rt('import.truncated')}</div>}
      {r.warnings.includes('no_recipe_in_caption') && !r.warnings.includes('social_truncated') && <p class="r-res-note">{rt('import.noRecipeInCaption')}</p>}
      {r.warnings.includes('ai_rejected') && <p class="r-res-note">{rt('import.aiRejected')}</p>}
      {r.warnings.includes('ai_budget') && <p class="r-res-note">{rt('import.aiBudget')}</p>}
      {existingId && <p class="r-res-note">{rt('import.exists')} <a href={`/recipes/${existingId}`}>{rt('import.open')}</a></p>}
      <ul class="r-found" aria-label={rt('imp.table')}>
        {rows.map((x) => <li class={x.miss ? 'is-missing' : ''}><span>{x.k}</span><span class="r-found-v">{x.v}</span></li>)}
      </ul>
      {pics.length > 0 && <div class="r-ingrow" role="img" aria-label={rt('imp.recognizedIngs')}>{pics.map((u) => <IngImg src={u} size={40} />)}</div>}
      {orig && <details class="r-orig"><summary>{rt('imp.original')}</summary><blockquote>{orig}</blockquote></details>}
      <div class="r-res-foot">
        <button type="button" class="link" disabled={saving} onClick={() => onSave(true)}>{rt('imp.edit')}</button>
        <Button variant="primary" disabled={saving} onClick={() => onSave(false)}>{saving ? rt('common.saving') : rt('import.save')}</Button>
      </div>
    </article>
  );
}

// ---------- Text ----------
function TextImport() {
  const [text, setText] = useState('');
  const parsed = useMemo(() => (text.trim().length > 10 ? parseRecipeText(text) : null), [text]);
  return (
    <section class="r-imp-sec r-text-imp">
      <Field label={rt('import.textLabel')} hint={rt('import.textHint')}>
        <textarea class="input" rows={14} value={text} onInput={(e) => setText((e.target as HTMLTextAreaElement).value)} placeholder={rt('import.textPh')} />
      </Field>
      {parsed && (
        <div class="r-text-result">
          <p><strong>{parsed.title}</strong> · {rt('import.counts', { i: parsed.ingredients.filter((x) => !x.startsWith('#')).length, s: parsed.steps.filter((x) => !x.startsWith('#')).length })}{parsed.servings ? ` · ${parsed.servings} ${rt('recipe.servingsShort')}` : ''}</p>
          <Button variant="primary" icon="edit" disabled={!parsed.ingredients.length && !parsed.steps.length} onClick={() => { setEditorDraft({ data: parsed, image: parsed.images[0] ?? null }); navigate('/recipes/new'); }}>{rt('import.continue')}</Button>
        </div>
      )}
    </section>
  );
}

// ---------- Dateien ----------
interface Row { r: ImportedRecipe; on: boolean; key: number }
function FileImport() {
  const lib = useLibrary();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [reading, setReading] = useState<number | null>(null);
  const [skipped, setSkipped] = useState<string[]>([]);
  const [book, setBook] = useState('');
  const [dups, setDups] = useState<'skip' | 'update' | 'copy'>('skip');
  const [refetch, setRefetch] = useState(true);
  const [progress, setProgress] = useState<{ done: number; total: number; phase: string; created: number; skipped: number; images: number } | null>(null);
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { const f = takePendingFiles(); if (f.length) void read(f); }, []);
  useEffect(() => { if (!book && lib?.cookbooks.length) setBook(lib.cookbooks.find((b) => b.role !== 'viewer')?.id ?? ''); }, [lib]);

  const read = async (files: File[]) => {
    setReading(0); setRows(null); setSkipped([]);
    try {
      const pdfs = files.filter(isPdf);
      const res = await importFiles(files.filter((f) => !isPdf(f)), (n) => setReading(n));
      // Osta-PDFs: lokal im Browser lesen (ohne KI); pdf.js wird erst jetzt geladen
      if (pdfs.length) {
        const { readOstaPdf } = await import('./ostapdf');
        let notOsta = 0;
        for (const f of pdfs) {
          try {
            const r = await readOstaPdf(f);
            if (r) { res.recipes.push(r); setReading(res.recipes.length); } else { notOsta++; res.skipped.push(f.name); }
          } catch { res.skipped.push(f.name); }
        }
        if (notOsta) toast(rt('import.pdfNotOsta', { n: notOsta }));
      }
      setRows(res.recipes.map((r, key) => ({ r, key, on: !r.warnings.includes('blocked_page') && !(r.warnings.includes('empty') && !r.sourceUrl) })));
      setSkipped(res.skipped);
      if (!res.recipes.length) toast(rt('import.nothingFound'));
    } catch (e) { errorToast(e); } finally { setReading(null); }
  };

  const run = async () => {
    if (!rows) return;
    const todo = rows.filter((x) => x.on);
    const stat = { done: 0, total: todo.length, phase: rt('import.phaseSave'), created: 0, skipped: 0, images: 0 };
    setProgress({ ...stat });
    try {
      for (let i = 0; i < todo.length; i += 10) {
        const chunk = todo.slice(i, i + 10);
        // Leere Webimporte (z. B. weil die Seite damals blockiert hat) nach Möglichkeit neu von der Webseite holen
        const prepared: ImportedRecipe[] = [];
        for (const { r } of chunk) {
          if (refetch && r.sourceUrl && (r.warnings.includes('empty_web') || r.warnings.includes('blocked_page'))) {
            try { const fresh = await post<{ recipe: ImportedRecipe }>('/api/recipes/import', { url: r.sourceUrl }); prepared.push({ ...fresh.recipe, sourceUid: r.sourceUid, tags: [...new Set([...r.tags, ...fresh.recipe.tags])], tagColors: r.tagColors, folders: r.folders }); continue; } catch { /* bleibt leer */ }
          }
          prepared.push(r);
        }
        const payload = prepared.map(({ images: _i, warnings: _w, imageUrl, ...r }) => ({
          ...r, title: r.title || rt('import.untitled'), servings: r.servings && r.servings > 0 ? Math.min(999, r.servings) : null,
          ingredients: r.ingredients.slice(0, 300), steps: r.steps.slice(0, 200), tags: r.tags.slice(0, 30), folders: r.folders.slice(0, 20),
          imageUrl: imageUrl && /^https?:/.test(imageUrl) ? imageUrl : (_i.find((x) => /^https?:/.test(x)) ?? null),
        }));
        const send = (recipes: typeof payload) => post<{ results: Array<{ index: number; id: string; status: string }> }>('/api/recipes/bulk', { cookbookId: book || null, duplicates: dups, recipes });
        let res: { results: Array<{ index: number; id: string; status: string }> };
        try { res = await send(payload); } catch (e) {
          // ein ungültiges Rezept soll nicht den ganzen Import stoppen: einzeln senden, Fehlerhafte überspringen
          if (!(e instanceof ApiError) || e.status !== 400) throw e;
          res = { results: [] };
          for (const [i, one] of payload.entries()) {
            try { const r1 = await send([one]); res.results.push(...r1.results.map((x) => ({ ...x, index: i }))); } catch { stat.skipped++; }
          }
        }
        stat.phase = rt('import.phaseImages');
        for (const x of res.results) {
          if (x.status === 'skipped') { stat.skipped++; continue; }
          stat.created++;
          const img = prepared[x.index].images[0];
          if (img) { try { if (await uploadRecipeImage(x.id, img)) stat.images++; } catch { /* Bild ist optional */ } }
        }
        stat.done += chunk.length;
        stat.phase = rt('import.phaseSave');
        setProgress({ ...stat });
      }
      await loadLibrary(true);
      setProgress({ ...stat, phase: 'done' });
    } catch (e) { errorToast(e); setProgress(null); }
  };

  if (progress) {
    const pct = progress.total ? Math.round((progress.done / progress.total) * 100) : 100;
    return (
      <section class="r-imp-sec r-imp-progress" aria-live="polite">
        {progress.phase === 'done' ? (
          <>
            <h2>{rt('import.doneTitle')}</h2>
            <p>{rt('import.doneBody', { c: progress.created, s: progress.skipped, i: progress.images })}</p>
            <div class="row-actions"><Button variant="primary" onClick={() => navigate('/recipes')}>{rt('import.toLibrary')}</Button><Button onClick={() => { setProgress(null); setRows(null); }}>{rt('import.more')}</Button></div>
          </>
        ) : (
          <>
            <p><strong>{progress.done} / {progress.total}</strong> · {progress.phase}</p>
            <div class="r-bar"><span style={{ width: `${pct}%` }} /></div>
            <p class="hint">{rt('import.keepOpen')}</p>
          </>
        )}
      </section>
    );
  }

  return (
    <section class="r-imp-sec">
      {!rows && (
        <div class={`r-drop ${over ? 'is-over' : ''}`} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); const f = [...(e.dataTransfer?.files ?? [])]; if (f.length) void read(f); }}>
          {reading !== null ? (<><Spinner /><p>{rt('import.readingFiles', { n: reading })}</p></>) : (
            <>
              <Glyph name="upload" size={34} />
              <p><strong>{rt('import.dropTitle')}</strong></p>
              <p class="muted">{rt('import.formats')}</p>
              <p class="muted">{rt('import.ostaHint')}</p>
              <Button variant="primary" onClick={() => input.current?.click()}>{rt('import.chooseFiles')}</Button>
              <input ref={input} type="file" multiple accept={`${ACCEPT_FILES},.pdf`} hidden onChange={(e) => { const f = [...((e.target as HTMLInputElement).files ?? [])]; if (f.length) void read(f); }} />
            </>
          )}
        </div>
      )}
      {rows && (
        <>
          <div class="r-imp-opts">
            {(lib?.cookbooks.filter((b) => b.role !== 'viewer').length ?? 0) > 1 && <Field label={rt('books.one')}><select class="input" value={book} onChange={(e) => setBook((e.target as HTMLSelectElement).value)}>{lib!.cookbooks.filter((b) => b.role !== 'viewer').map((b) => <option value={b.id}>{b.name}</option>)}</select></Field>}
            <Field label={rt('import.dups')}>
              <Segmented label={rt('import.dups')} value={dups} onChange={setDups} options={[{ value: 'skip', label: rt('import.dupSkip') }, { value: 'update', label: rt('import.dupUpdate') }, { value: 'copy', label: rt('import.dupCopy') }]} />
            </Field>
            {rows.some((x) => x.r.warnings.includes('empty_web') || x.r.warnings.includes('blocked_page')) && <Switch checked={refetch} onChange={setRefetch} label={rt('import.refetch')} hint={rt('import.refetchHint')} />}
          </div>
          <div class="r-imp-head">
            <strong>{rt('import.found', { n: rows.length })}</strong>
            <button type="button" class="link" onClick={() => setRows(rows.map((x) => ({ ...x, on: true })))}>{rt('lib.selectAll')}</button>
            <button type="button" class="link" onClick={() => setRows(rows.map((x) => ({ ...x, on: false })))}>{rt('lib.selectNone')}</button>
            <span class="grow" />
            <Button variant="primary" icon="download" disabled={!rows.some((x) => x.on)} onClick={run}>{rt('import.importN', { n: rows.filter((x) => x.on).length })}</Button>
          </div>
          <ul class="r-imp-list">
            {rows.map((x) => (
              <li class={x.on ? '' : 'is-off'}>
                <label>
                  <input type="checkbox" checked={x.on} onChange={() => setRows(rows.map((y) => (y.key === x.key ? { ...y, on: !y.on } : y)))} />
                  <Thumb src={x.r.images[0]} title={x.r.title} />
                  <span class="grow">
                    <strong>{x.r.title}</strong>
                    <small>{[rt('import.counts', { i: x.r.ingredients.filter((l) => !l.startsWith('#')).length, s: x.r.steps.filter((l) => !l.startsWith('#')).length }), x.r.sourceName, x.r.tags.slice(0, 3).join(', ')].filter(Boolean).join(' · ')}</small>
                  </span>
                  {x.r.warnings.map((w) => <span class={`r-badge ${w === 'blocked_page' ? 'is-warn' : ''}`}>{rt(`warn.${w}` as 'warn.empty')}</span>)}
                </label>
              </li>
            ))}
          </ul>
          {skipped.length > 0 && <details class="hint"><summary>{rt('import.skippedFiles', { n: skipped.length })}</summary><ul>{skipped.slice(0, 50).map((s) => <li>{s}</li>)}</ul></details>}
        </>
      )}
    </section>
  );
}

/** Vorschaubild aus data:-URL ohne riesige DOM-Strings (Objekt-URL). */
function Thumb({ src, title }: { src?: string; title: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!src) return;
    if (!src.startsWith('data:')) { setUrl(src); return; }
    let u: string | null = null;
    fetch(src).then((r) => r.blob()).then((b) => { u = URL.createObjectURL(b); setUrl(u); }).catch(() => undefined);
    return () => { if (u) URL.revokeObjectURL(u); };
  }, [src]);
  return <RecipeImage src={url} title={title} class="r-thumb" />;
}

function ImportTips() {
  const bookmarklet = `javascript:location.href='${location.origin}/recipes/import?url='+encodeURIComponent(location.href)`;
  return (
    <details class="r-tips">
      <summary>{rt('tips.title')}</summary>
      <dl>
        <dt>{rt('tips.desktop')}</dt>
        <dd>{rt('tips.desktopBody')} <a class="r-bookmarklet" href={bookmarklet} onClick={(e) => e.preventDefault()}>{rt('tips.bookmarklet')}</a></dd>
        <dt>{rt('tips.android')}</dt>
        <dd>{rt('tips.androidBody')}</dd>
        <dt>{rt('tips.ios')}</dt>
        <dd>{rt('tips.iosBody')} <button type="button" class="link" onClick={async () => toast((await copyText(`${location.origin}/recipes/import?url=`)) ? rt('share.copied') : rt('share.copyFailed'))}>{rt('tips.copyBase')}</button></dd>
        <dt>{rt('tips.ai')}</dt>
        <dd>{rt('tips.aiBody')}</dd>
      </dl>
    </details>
  );
}

export { lang };

// ---------- Foto/PDF mit KI ----------
const toDataUrl = (b: Blob) => new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = rej; r.readAsDataURL(b); });

function ScanImport({ onOsta }: { onOsta: (files: File[]) => void }) {
  const [ai, setAi] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { void aiAvailable().then(setAi); }, []);
  const run = async (files: File[]) => {
    setBusy(true);
    try {
      const pdf = files.find((f) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name));
      let body: { images?: string[]; pdf?: string } = {};
      let cover: string | null = null;
      if (pdf) {
        // Osta-PDFs liest Kiepe selbst (ohne KI, auch viele auf einmal): weiter zum Datei-Import
        try { const { readOstaPdf } = await import('./ostapdf'); if (await readOstaPdf(pdf)) { onOsta(files.filter(isPdf)); return; } } catch { /* normales PDF */ }
        if (pdf.size > 10_000_000) { toast(rt('ai.tooBig')); return; }
        body = { pdf: await toDataUrl(pdf) };
      } else {
        const images: string[] = [];
        for (const f of files.filter((x) => x.type.startsWith('image/')).slice(0, 4)) { const small = await prepareImage(f, 1600); if (small) images.push(await toDataUrl(small)); }
        if (!images.length) return;
        body = { images };
        cover = images[0];
      }
      const res = await post<{ recipe: ImportedRecipe }>('/api/recipes/scan', body);
      setEditorDraft({ data: res.recipe, image: cover });
      navigate('/recipes/new');
    } catch (e) { errorToast(e); } finally { setBusy(false); }
  };
  if (ai === null) return <Spinner />;
  if (!ai) return <p class="r-note-box">{rt('ai.off')}</p>;
  return (
    <section class="r-imp-sec">
      <div class="r-drop" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); const f = [...(e.dataTransfer?.files ?? [])]; if (f.length) void run(f); }}>
        {busy ? <><Spinner /><p>{rt('ai.reading')}</p></> : (
          <>
            <Glyph name="camera" size={34} />
            <p>{rt('ai.hint')}</p>
            <Button variant="primary" icon="camera" onClick={() => input.current?.click()}>{rt('ai.pick')}</Button>
            <input ref={input} type="file" accept="image/*,application/pdf" multiple hidden onChange={(e) => { const f = [...((e.target as HTMLInputElement).files ?? [])]; if (f.length) void run(f); }} />
          </>
        )}
      </div>
    </section>
  );
}
