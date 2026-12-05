// Teilen: Text, PDF, Drucken, Markdown, Kiepe-Datei und öffentlicher Link (mit QR-Code).
import { useEffect, useMemo, useState } from 'preact/hooks';
import qrcode from 'qrcode-generator';
import { Button, Glyph, Sheet, Spinner, copyText, confirmDialog } from '../ui';
import { api, del, get, post } from '../api';
import { errorToast, toast, useStore } from '../store';
import { PersonPicker } from '../views/InvitePeople';
import { t } from '../i18n';
import { rt } from './i18n';
import { lang } from './parts';
import { getLibrary, loadLibrary, type Library, type Recipe } from './data';
import { recipeToMarkdown, recipeToText } from '../../../shared/recipe/export';
import type { RecipeData } from '../../../shared/recipe/model';
import type { UnitSystem } from '../../../shared/recipe/units';

export function slug(s: string): string {
  return s.normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/ß/g, 'ss').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 60) || 'rezept';
}

export function downloadBlob(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/** Datei teilen (Handy) oder herunterladen (Desktop). */
async function shareOrDownload(name: string, blob: Blob, title: string) {
  const file = new File([blob], name, { type: blob.type });
  const nav = navigator as Navigator & { canShare?: (d: unknown) => boolean };
  if (nav.canShare?.({ files: [file] }) && matchMedia('(pointer: coarse)').matches) {
    try { await nav.share({ files: [file], title }); return; } catch (e) { if ((e as Error).name === 'AbortError') return; }
  }
  downloadBlob(name, blob);
}

const absImage = (r: { image: string | null }) => (r.image && r.image.startsWith('/') ? location.origin + r.image : r.image);

type Printable = RecipeData & { id?: string; image: string | null };

/** US-Papierformat (Letter) für US-Einheiten bzw. US-/kanadische Browsersprache, sonst A4. */
const paperFor = (system?: UnitSystem): 'a4' | 'letter' => (system === 'us' || /^en-(US|CA)\b/i.test(navigator.language) ? 'letter' : 'a4');

export async function makePdf(recipes: Printable[], opts: { servings?: number | null; system?: UnitSystem; bookTitle?: string; links?: Record<string, string>; link?: string | null } = {}): Promise<Blob> {
  const { recipePdf } = await import('./pdf');
  const instance = (document.title || 'Kiepe').split(' · ').pop();
  return recipePdf(recipes.map((r) => {
    const pub = (r.id && opts.links?.[r.id]) || (recipes.length === 1 ? opts.link : null) || null;
    return { ...r, image: r.image, link: pub || r.sourceUrl, linkPublic: !!pub };
  }), { servings: recipes.length === 1 ? opts.servings : null, system: opts.system, lang: lang(), bookTitle: opts.bookTitle, instance, paper: paperFor(opts.system) });
}

/** Browser, in denen ein PDF im versteckten iframe nicht zuverlässig druckt: iOS, Android und Safari am Mac. */
function needsTab(): boolean {
  const ua = navigator.userAgent;
  if (/iPad|iPhone|iPod|Android/.test(ua)) return true;
  if (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) return true; // iPadOS
  return /Safari\//.test(ua) && !/Chrome|Chromium|CriOS|FxiOS|Edg|OPR|Firefox/.test(ua);
}

/**
 * Genau diese PDF drucken: Blob in ein verstecktes iframe laden und dessen Druckdialog öffnen.
 * Wo das nicht geht (iOS, Safari), öffnet sich die PDF in einem neuen Tab – dort Teilen → Drucken.
 * `tab` ist ein beim Tippen schon geöffnetes leeres Fenster, damit der Popup-Blocker nach dem Erzeugen nicht zuschlägt.
 */
export function printBlob(blob: Blob, name: string, tab?: Window | null): Promise<void> {
  const url = URL.createObjectURL(blob);
  const openTab = () => {
    if (tab && !tab.closed) tab.location.href = url;
    else if (!window.open(url, '_blank')) downloadBlob(name, blob);
    setTimeout(() => URL.revokeObjectURL(url), 10 * 60_000);
  };
  if (needsTab()) { openTab(); return Promise.resolve(); }
  tab?.close();
  return new Promise((resolve) => {
    const frame = document.createElement('iframe');
    frame.setAttribute('aria-hidden', 'true');
    frame.tabIndex = -1;
    frame.style.cssText = 'position:fixed;right:0;bottom:0;width:1px;height:1px;border:0;opacity:0;pointer-events:none';
    let done = false;
    const cleanup = () => setTimeout(() => { frame.remove(); URL.revokeObjectURL(url); }, 120_000);
    const finish = (ok: boolean) => { if (done) return; done = true; if (ok) cleanup(); else { frame.remove(); openTab(); } resolve(); };
    frame.onload = () => setTimeout(() => {
      try { frame.contentWindow!.focus(); frame.contentWindow!.print(); finish(true); } catch { finish(false); }
    }, 350);
    setTimeout(() => finish(false), 8000); // lädt nicht: Rückfall Tab
    frame.src = url;
    document.body.appendChild(frame);
  });
}

/** PDF des Rezepts erzeugen und drucken. */
export async function printRecipe(r: Printable, opts: { servings?: number | null; system?: UnitSystem; link?: string | null } = {}) {
  // Fenster sofort öffnen (nur wo ein Tab gebraucht wird), sonst blockiert der Browser es nach dem asynchronen Erzeugen
  const tab = needsTab() ? window.open('', '_blank') : null;
  if (tab) { try { tab.document.title = r.title; tab.document.body.style.cssText = 'font:16px system-ui;padding:2rem;color:#555'; tab.document.body.textContent = rt('share.pdfMaking'); } catch { /* fremder Ursprung */ } }
  toast(rt('share.pdfMaking'));
  try {
    const blob = await makePdf([r], { servings: opts.servings, system: opts.system, link: opts.link });
    await printBlob(blob, `${slug(r.title)}.pdf`, tab);
  } catch (e) { tab?.close(); errorToast(e); }
}

/** Sammelexport aus der Bibliothek. */
export async function exportRecipes(recipes: Recipe[], kind: 'pdf' | 'markdown' | 'json', lib: Library) {
  if (!recipes.length) return;
  const books = new Set(recipes.map((r) => r.cookbookId));
  const bookTitle = books.size === 1 ? lib.cookbooks.find((b) => b.id === [...books][0])?.name : undefined;
  const base = recipes.length === 1 ? slug(recipes[0].title) : slug(bookTitle ?? rt('lib.title'));
  if (kind === 'pdf') {
    toast(rt('share.pdfMaking'));
    await shareOrDownload(`${base}.pdf`, await makePdf(recipes, { bookTitle }), bookTitle ?? recipes[0].title);
  } else if (kind === 'markdown') {
    const md = recipes.map((r) => recipeToMarkdown(r, { lang: lang(), image: absImage(r) })).join('\n\n---\n\n');
    downloadBlob(`${base}.md`, new Blob([md], { type: 'text/markdown;charset=utf-8' }));
  } else {
    downloadBlob(`${base}.kiepe.json`, recipesJson(recipes, lib));
  }
}

/** Kiepe-Datei (JSON) für andere Installationen. */
function recipesJson(recipes: Recipe[], lib: Pick<Library, 'folders'>): Blob {
  const data = { format: 'kiepe-recipes', version: 1, exportedAt: new Date().toISOString(), recipes: recipes.map(({ id, cookbookId: _c, createdBy: _b, image, hasOwnImage: _h, folderIds, ...r }) => ({ ...r, uid: id, imageUrl: absImage({ image }), folders: lib.folders.filter((f) => folderIds.includes(f.id)).map((f) => f.name) })) };
  return new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
}

/** Handy/Tablet: Teilen-Menü statt Download (ein Download landet in der Home-Bildschirm-App in einer Vorschau ohne Zurück). */
const touch = () => matchMedia('(pointer: coarse)').matches;
type ShareNav = Navigator & { canShare?: (d: unknown) => boolean };

/**
 * Datei über das Teilen-Menü weitergeben – muss direkt im Tippen aufgerufen werden (kein await davor), sonst
 * verweigert iOS das Teilen. false: Teilen geht hier nicht (dann herunterladen).
 */
function shareFileNow(file: File, title: string): Promise<boolean> | false {
  const nav = navigator as ShareNav;
  if (!touch() || !nav.canShare?.({ files: [file] })) return false;
  return nav.share({ files: [file], title }).then(() => true, (e) => { if ((e as Error).name !== 'AbortError') errorToast(e); return true; });
}

export function ShareSheet({ r, factor, servings, system, canEdit, shareUrl, onChanged, onClose }: { r: Recipe; factor: number; servings: number | null; system: UnitSystem; canEdit: boolean; shareUrl: string | null; onChanged: () => void; onClose: () => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [url, setUrl] = useState(shareUrl);
  const [kiepeUrl, setKiepeUrl] = useState<string | null>(null);
  const [pdf, setPdf] = useState<{ file: File; print: boolean } | null>(null);
  const opts = { servings: r.servings ? servings : undefined, system, lang: lang(), link: url };
  const text = useMemo(() => recipeToText(r, opts), [r, servings, system, url]);
  const scaledNote = factor !== 1 ? rt('share.scaledNote', { n: servings ?? `${Math.round(factor * 100) / 100}×` }) : null;
  // Kiepe-Link vorab holen: iOS teilt nur direkt aus dem Tippen heraus, nicht nach dem Warten auf den Server
  useEffect(() => { void get<{ url: string }>(`/api/recipes/${r.id}/link`).then((x) => setKiepeUrl(x.url)).catch(() => undefined); }, [r.id]);
  useEffect(() => setPdf(null), [servings, system, url]);

  const run = async (key: string, fn: () => Promise<void>) => { setBusy(key); try { await fn(); } catch (e) { errorToast(e); } finally { setBusy(null); } };
  const shareText = () => run('text', async () => {
    if (navigator.share && touch()) { try { await navigator.share({ title: r.title, text }); return; } catch (e) { if ((e as Error).name === 'AbortError') return; } }
    toast((await copyText(text)) ? rt('share.copied') : rt('share.copyFailed'));
  });
  const shareKiepe = () => {
    if (!kiepeUrl) return;
    if (navigator.share && touch()) { void navigator.share({ title: r.title, text: r.title, url: kiepeUrl }).catch((e) => { if ((e as Error).name !== 'AbortError') errorToast(e); }); return; }
    void copyText(kiepeUrl).then((ok) => toast(ok ? rt('share.copied') : rt('share.copyFailed')));
  };
  /** PDF: am Handy erst erzeugen, dann mit dem nächsten Tippen teilen; am Computer gleich herunterladen bzw. drucken. */
  const makeOrSharePdf = (print: boolean) => {
    if (pdf) { const shared = shareFileNow(pdf.file, r.title); if (shared === false) downloadBlob(pdf.file.name, pdf.file); return; }
    if (print && !touch()) { onClose(); void printRecipe(r, { servings: r.servings ? servings : null, system, link: url }); return; }
    void run(print ? 'print' : 'pdf', async () => {
      const blob = await makePdf([r], { servings: r.servings ? servings : null, system, link: url });
      const file = new File([blob], `${slug(r.title)}.pdf`, { type: 'application/pdf' });
      const nav = navigator as ShareNav;
      if (touch() && nav.canShare?.({ files: [file] })) setPdf({ file, print });
      else downloadBlob(file.name, blob);
    });
  };
  const md = () => run('md', async () => {
    const m = recipeToMarkdown(r, { ...opts, image: absImage(r) });
    if (await copyText(m)) toast(rt('share.mdCopied')); else if (!touch()) downloadBlob(`${slug(r.title)}.md`, new Blob([m], { type: 'text/markdown;charset=utf-8' })); else toast(rt('share.copyFailed'));
  });
  const file = () => {
    const f = new File([recipesJson([r], { folders: [] })], `${slug(r.title)}.kiepe.json`, { type: 'application/json' });
    if (shareFileNow(f, r.title) === false) downloadBlob(f.name, f);
  };
  const link = () => run('link', async () => { const res = await post<{ url: string }>(`/api/recipes/${r.id}/share`, {}); setUrl(res.url); onChanged(); });
  const pdfRow = (print: boolean) => {
    const ready = pdf && pdf.print === print;
    return (
      <li><button type="button" class={ready ? 'is-ready' : ''} onClick={() => makeOrSharePdf(print)} disabled={!!busy || (!!pdf && !ready)}>
        <Glyph name={print ? 'printer' : 'file'} />
        <span><strong>{ready ? rt('share.pdfReady') : print ? rt('share.print') : rt('share.pdf')}</strong><small>{ready ? (print ? rt('share.printMobile') : rt('share.pdfReadyHint')) : print ? (touch() ? rt('share.printMobile') : rt('share.printHint')) : rt('share.pdfHint')}</small></span>
        {busy === (print ? 'print' : 'pdf') ? <Spinner /> : ready ? <Glyph name="share" /> : null}
      </button></li>
    );
  };

  return (
    <Sheet open onClose={onClose} title={rt('share.title')}>
      {scaledNote && <p class="hint">{scaledNote}</p>}
      <ul class="r-share">
        <li><button type="button" onClick={shareKiepe} disabled={!kiepeUrl}><Glyph name="link" /><span><strong>{rt('share.kiepeLink')}</strong><small>{rt('share.kiepeLinkHint')}</small></span>{!kiepeUrl && <Spinner />}</button></li>
        <li><button type="button" onClick={shareText} disabled={!!busy}><Glyph name="copy" /><span><strong>{rt('share.text')}</strong><small>{rt('share.textHint')}</small></span>{busy === 'text' && <Spinner />}</button></li>
        {pdfRow(false)}
        {pdfRow(true)}
        <li><button type="button" onClick={md} disabled={!!busy}><Glyph name="download" /><span><strong>Markdown</strong><small>{rt('share.mdHint')}</small></span></button></li>
        <li><button type="button" onClick={file} disabled={!!busy}><Glyph name="book" /><span><strong>{rt('share.file')}</strong><small>{rt('share.fileHint')}</small></span></button></li>
      </ul>
      <PeopleShare r={r} />
      <section class="r-publink">
        <h3><Glyph name="globe" size={18} />{rt('share.public')}</h3>
        {url ? (
          <>
            <p class="hint">{rt('share.publicOn')}</p>
            <div class="r-publink-row">
              <input class="input" readOnly value={url} onFocus={(e) => (e.target as HTMLInputElement).select()} aria-label={rt('share.public')} />
              <Button icon="copy" onClick={async () => toast((await copyText(url)) ? rt('share.copied') : rt('share.copyFailed'))}>{rt('share.copy')}</Button>
            </div>
            <Qr text={url} />
            {canEdit && <button type="button" class="link danger" onClick={async () => { if (!confirmDialog(rt('share.revokeConfirm'))) return; await del(`/api/recipes/${r.id}/share`).catch(errorToast); setUrl(null); onChanged(); }}>{rt('share.revoke')}</button>}
          </>
        ) : (
          <>
            <p class="hint">{rt('share.publicHint')}</p>
            {canEdit ? <Button icon="link" onClick={link} disabled={!!busy}>{rt('share.makeLink')}</Button> : <p class="muted">{rt('share.viewerNoLink')}</p>}
          </>
        )}
      </section>
    </Sheet>
  );
}

export function Qr({ text, size = 168 }: { text: string; size?: number }) {
  const svg = useMemo(() => {
    const qr = qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    const n = qr.getModuleCount();
    let d = '';
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c} ${r}h1v1h-1z`;
    return { d, n };
  }, [text]);
  return (
    <svg class="r-qr" width={size} height={size} viewBox={`-2 -2 ${svg.n + 4} ${svg.n + 4}`} role="img" aria-label={rt('share.qr')}>
      <rect x="-2" y="-2" width={svg.n + 4} height={svg.n + 4} fill="#fbf9f4" />
      <path d={svg.d} fill="#221c15" shape-rendering="crispEdges" />
    </svg>
  );
}

/** Mit bestimmten Personen teilen: Rezept liegt live zusätzlich in gemeinsamen Kochbüchern (z. B. „Mit Mama“), keine Kopie. */
function PeopleShare({ r }: { r: Recipe }) {
  const lib = getLibrary();
  const books = (lib?.cookbooks ?? []).filter((b) => b.id !== r.cookbookId && b.role !== 'viewer');
  const [sel, setSel] = useState<Set<string>>(new Set(r.sharedIn ?? []));
  const [busy, setBusy] = useState(false);
  const toggle = async (id: string) => {
    const next = new Set(sel);
    next.has(id) ? next.delete(id) : next.add(id);
    setSel(next);
    try { await api('PUT', `/api/recipes/${r.id}/shares`, { cookbookIds: [...next] }); void loadLibrary(true); } catch (e) { setSel(sel); errorToast(e); }
  };
  return (
    <section class="r-publink">
      <h3><Glyph name="users" size={18} />{rt('people.title')}</h3>
      <p class="hint">{rt('people.hint')}</p>
      {books.length > 0 && (
        <ul class="r-tolist">
          {books.map((b) => <li><label><input type="checkbox" checked={sel.has(b.id)} onChange={() => toggle(b.id)} /><span>{b.name}</span>{b.memberCount > 1 && <em class="muted">{rt('people.members', { n: b.memberCount })}</em>}</label></li>)}
        </ul>
      )}
      <h4>{t('share.withPerson')}</h4>
      <p class="hint">{t('share.withPersonHint')}</p>
      <PersonPicker busy={busy} onPick={async (p) => {
        setBusy(true);
        try {
          const res = await post<{ cookbookId: string; cookbookName: string; created: boolean; invited: boolean; mailed: boolean | string; name: string | null }>(`/api/recipes/${r.id}/share-person`, p);
          setSel(new Set([...sel, res.cookbookId]));
          toast(t(res.invited ? 'share.withPersonInvited' : 'share.withPersonDone', { b: res.cookbookName, n: res.name ?? p.email ?? '' }));
          void loadLibrary(true);
        } catch (e) { errorToast(e); } finally { setBusy(false); }
      }} />
    </section>
  );
}
