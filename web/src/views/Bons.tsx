// Bon-Ablage: alle Kassenbons und Rechnungen an einem Ort (Foto/PDF als Original), durchsuchbar, mit Umtausch-/Garantiefrist,
// Ausgaben je Monat und Händler, CSV- und ZIP-Export. Lebensmittel-Bons zählen zusätzlich in Statistik und Preisen.
import { useEffect, useRef, useState } from 'preact/hooks';
import './stats.css';
import './bons.css';
import { errorToast, toast } from '../store';
import { getLang } from '../i18n';
import { api, del, get, patch, post } from '../api';
import { formatMoney } from '../lib/device';
import { makeZip } from '../lib/zip';
import { prepareImage } from '../recipes/image';
import { parseReceiptText, type ParsedReceipt } from '../../../shared/receipt-text';

const NON_FOOD = new Set(['dm', 'Rossmann', 'Müller', 'MediaMarkt', 'Saturn', 'IKEA', 'OBI', 'Bauhaus', 'Hornbach', 'toom']);
/** Text eines Bon-PDFs lesen (ohne KI); null, wenn das PDF keinen Text hat (eingescannt). */
async function readPdf(data: ArrayBuffer): Promise<ParsedReceipt | null> {
  const { pdfText } = await import('../lib/pdftext');
  const p = parseReceiptText(await pdfText(data));
  return p.lines.length || p.totalCents ? p : null;
}
import { Glyph, Sheet, Spinner, confirmDialog } from '../ui';

const de = {
  title: 'Bons', add: 'Bon hinzufügen', search: 'Suchen: Händler, Artikel, Notiz …', all: 'Alle', groceries: 'Lebensmittel', other: 'Sonstiges', warranty: 'Mit Frist',
  emptyT: 'Noch keine Bons', empty: 'Fotografiere einen Kassenbon oder lade ein PDF hoch. Lebensmittel-Bons zählen auch in Statistik und Preisen, alles andere landet nur hier, mit Umtausch- und Garantiefrist.',
  none: 'Nichts gefunden.', more: 'Mehr laden', lines: '{n} Positionen', month: 'Dieser Monat', year: '12 Monate', merchants: 'Nach Händler',
  merchant: 'Händler', date: 'Datum', total: 'Betrag (€)', kind: 'Art', returnUntil: 'Umtausch bis', warrantyUntil: 'Garantie bis', note: 'Notiz',
  read: 'Mit Kiepe-KI lesen (Positionen, Händler, Datum)', readHint: 'Ohne KI: nur ablegen. Positionen kann später ein KI-Assistent über MCP eintragen.',
  save: 'Speichern', saved: 'Bon gespeichert', dupe: 'Diesen Bon gibt es schon', del: 'Bon löschen', delAsk: 'Diesen Bon samt Original löschen? Bei Lebensmitteln verschwinden auch Preise und Einkauf aus der Statistik.',
  deleted: 'Bon gelöscht', original: 'Original öffnen', items: 'Positionen', noItems: 'Keine Positionen erfasst.', csv: 'CSV exportieren', zip: 'Originale als ZIP',
  zipNone: 'Keine Originale vorhanden', zipBusy: 'Packe {n} Dateien …', tooBig: 'Die Datei ist zu groß (höchstens {mb} MB).', retDays: 'Umtausch noch {n} Tage', warrUntil: 'Garantie bis {d}',
  expired: 'abgelaufen', attach: 'Foto oder PDF anhängen', pdfRead: 'Aus dem PDF gelesen: {n} Positionen (ohne KI).', fromPdf: 'Positionen aus dem PDF lesen', fromPdfNone: 'Im PDF steht kein lesbarer Text (eingescannt?).', pdf: 'PDF', w2: '+2 Jahre', groceriesHint: 'zählt in Statistik und Preisen',
};
const en: typeof de = {
  title: 'Receipts', add: 'Add receipt', search: 'Search: store, item, note …', all: 'All', groceries: 'Groceries', other: 'Other', warranty: 'With deadline',
  emptyT: 'No receipts yet', empty: 'Photograph a receipt or upload a PDF. Grocery receipts also count in statistics and prices; everything else lives here, with return and warranty deadlines.',
  none: 'Nothing found.', more: 'Load more', lines: '{n} lines', month: 'This month', year: '12 months', merchants: 'By store',
  merchant: 'Store', date: 'Date', total: 'Amount (€)', kind: 'Type', returnUntil: 'Return until', warrantyUntil: 'Warranty until', note: 'Note',
  read: 'Read with Kiepe AI (lines, store, date)', readHint: 'Without AI: just file it. An AI assistant can add the lines later via MCP.',
  save: 'Save', saved: 'Receipt saved', dupe: 'This receipt already exists', del: 'Delete receipt', delAsk: 'Delete this receipt and its original? For groceries, prices and the trip leave the statistics too.',
  deleted: 'Receipt deleted', original: 'Open original', items: 'Lines', noItems: 'No lines recorded.', csv: 'Export CSV', zip: 'Originals as ZIP',
  zipNone: 'No originals stored', zipBusy: 'Packing {n} files …', tooBig: 'File too large (max {mb} MB).', retDays: 'Return: {n} days left', warrUntil: 'Warranty until {d}',
  expired: 'expired', attach: 'Attach photo or PDF', pdfRead: 'Read from the PDF: {n} lines (no AI).', fromPdf: 'Read lines from the PDF', fromPdfNone: 'The PDF has no readable text (scanned?).', pdf: 'PDF', w2: '+2 years', groceriesHint: 'counts in statistics and prices',
};
type K = keyof typeof de;
const bt = (k: K, v?: Record<string, string | number>) => { let s: string = (getLang() === 'en' ? en : de)[k]; for (const [a, b] of Object.entries(v ?? {})) s = s.replaceAll(`{${a}}`, String(b)); return s; };
const money = (c: number | null | undefined) => formatMoney(c ?? 0, 'EUR', getLang());
const today = () => new Date().toISOString().slice(0, 10);
const dateShort = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString(getLang(), { day: 'numeric', month: 'short' });
const monthName = (m: string) => new Date(`${m}-15T12:00:00`).toLocaleDateString(getLang(), { month: 'long', year: 'numeric' });
const daysTo = (d: string) => Math.ceil((Date.parse(`${d}T23:59:59`) - Date.now()) / 864e5);
const toDataUrl = (b: Blob) => new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = rej; r.readAsDataURL(b); });
const plus2y = (d: string) => `${Number(d.slice(0, 4)) + 2}${d.slice(4)}`;
const euros = (s: string) => { const n = parseFloat(s.replace(/\s/g, '').replace(',', '.')); return Number.isFinite(n) ? Math.round(n * 100) : undefined; };
const centsText = (c: number | null | undefined) => (c ? (c / 100).toFixed(2).replace('.', getLang() === 'en' ? '.' : ',') : '');

type Bon = { id: string; date: string; merchant: string | null; store: string | null; totalCents: number; lines: number; kind: 'groceries' | 'other'; hasFile: boolean; returnUntil: string | null; warrantyUntil: string | null; note: string };
type Filter = 'all' | 'groceries' | 'other' | 'warranty';

function Deadline({ b }: { b: Bon }) {
  if (b.returnUntil && daysTo(b.returnUntil) >= 0) return <span class="bn-tag is-due">{bt('retDays', { n: daysTo(b.returnUntil) })}</span>;
  if (b.warrantyUntil) return <span class={`bn-tag${daysTo(b.warrantyUntil) < 0 ? '' : ' is-warr'}`}>{daysTo(b.warrantyUntil) < 0 ? `${bt('warrUntil', { d: dateShort(b.warrantyUntil) })} · ${bt('expired')}` : bt('warrUntil', { d: new Date(`${b.warrantyUntil}T12:00:00`).toLocaleDateString(getLang()) })}</span>;
  return null;
}

/** Felder für Anlegen und Bearbeiten. */
type Form = { merchant: string; date: string; total: string; kind: 'groceries' | 'other'; returnUntil: string; warrantyUntil: string; note: string };
const emptyForm = (): Form => ({ merchant: '', date: today(), total: '', kind: 'groceries', returnUntil: '', warrantyUntil: '', note: '' });
const formOf = (b: Bon): Form => ({ merchant: b.merchant ?? '', date: b.date, total: centsText(b.totalCents), kind: b.kind, returnUntil: b.returnUntil ?? '', warrantyUntil: b.warrantyUntil ?? '', note: b.note });

function Fields({ f, set }: { f: Form; set: (p: Partial<Form>) => void }) {
  const inp = (k: keyof Form) => (e: Event) => set({ [k]: (e.target as HTMLInputElement).value } as Partial<Form>);
  return (
    <div class="bn-fields">
      <label class="field"><span class="field-label">{bt('merchant')}</span><input class="input" maxLength={80} value={f.merchant} onInput={inp('merchant')} placeholder="Kaufland, dm, MediaMarkt …" /></label>
      <div class="bn-row2">
        <label class="field"><span class="field-label">{bt('date')}</span><input class="input" type="date" value={f.date} onInput={inp('date')} /></label>
        <label class="field"><span class="field-label">{bt('total')}</span><input class="input" inputMode="decimal" value={f.total} onInput={inp('total')} placeholder="0,00" /></label>
      </div>
      <div class="field"><span class="field-label">{bt('kind')}</span>
        <div class="st-seg" role="radiogroup">
          {(['groceries', 'other'] as const).map((k) => <button type="button" key={k} role="radio" aria-checked={f.kind === k} class={f.kind === k ? 'is-on' : ''} onClick={() => set({ kind: k })}>{bt(k)}</button>)}
        </div>
        {f.kind === 'groceries' && <small class="field-hint">{bt('groceriesHint')}</small>}
      </div>
      <div class="bn-row2">
        <label class="field"><span class="field-label">{bt('returnUntil')}</span><input class="input" type="date" value={f.returnUntil} onInput={inp('returnUntil')} /></label>
        <label class="field"><span class="field-label">{bt('warrantyUntil')}</span>
          <span class="bn-inline"><input class="input" type="date" value={f.warrantyUntil} onInput={inp('warrantyUntil')} />
            {!f.warrantyUntil && f.date && <button type="button" class="btn btn-quiet" onClick={() => set({ warrantyUntil: plus2y(f.date) })}>{bt('w2')}</button>}</span>
        </label>
      </div>
      <label class="field"><span class="field-label">{bt('note')}</span><input class="input" maxLength={500} value={f.note} onInput={inp('note')} /></label>
    </div>
  );
}
const bodyOf = (f: Form) => ({
  merchant: f.merchant.trim() || undefined, date: f.date || undefined, totalCents: euros(f.total), kind: f.kind,
  returnUntil: f.returnUntil || null, warrantyUntil: f.warrantyUntil || null, note: f.note,
});

let aiOn: boolean | null = null;
function AddSheet({ file, onClose, onSaved }: { file: File | null; onClose: () => void; onSaved: (id: string) => void }) {
  const [f, setF] = useState<Form>(emptyForm);
  const [read, setRead] = useState(false);
  const [ai, setAi] = useState(aiOn === true);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);
  const [parsed, setParsed] = useState<ParsedReceipt | null>(null);
  const isPdf = file?.type === 'application/pdf';
  useEffect(() => {
    if (!file) return;
    setF(emptyForm()); setPreview(null); setParsed(null);
    if (isPdf) void file.arrayBuffer().then(readPdf).then((p) => {
      if (!p) return;
      setParsed(p);
      setF((cur) => ({ ...cur, merchant: cur.merchant || p.merchant || '', date: p.date ?? cur.date, total: cur.total || centsText(p.totalCents ?? p.lines.reduce((x, l) => x + l.priceCents, 0)), kind: p.merchant && NON_FOOD.has(p.merchant) ? 'other' : cur.kind }));
    }).catch(() => undefined);
    if (aiOn === null) void get<{ enabled: boolean }>('/api/ai').then((r) => { aiOn = !!r.enabled; setAi(aiOn); setRead(aiOn); }).catch(() => { aiOn = false; });
    else setRead(aiOn);
    if (!isPdf) { const u = URL.createObjectURL(file); setPreview(u); return () => URL.revokeObjectURL(u); }
  }, [file]);
  const save = async () => {
    if (!file) return;
    setBusy(true);
    try {
      const blob = isPdf ? file : await prepareImage(file, 2000);
      if (!blob) throw new Error('?');
      const ai1 = read && ai && !isPdf;
      // Kiepe-KI liest das Datum vom Bon; das vorausgefüllte „heute“ darf es nicht überschreiben (nachgetragene Bons)
      const r = await post<{ id: string; duplicate: boolean }>('/api/receipts', { ...bodyOf(f), ...(ai1 && f.date === today() ? { date: undefined } : {}), returnUntil: f.returnUntil || undefined, warrantyUntil: f.warrantyUntil || undefined, file: await toDataUrl(blob), read: read && ai && !isPdf, ...(parsed ? { lines: parsed.lines } : {}) });
      toast(r.duplicate ? bt('dupe') : bt('saved'));
      onSaved(r.id);
    } catch (e) { errorToast(e); } finally { setBusy(false); }
  };
  return (
    <Sheet open={!!file} onClose={onClose} title={bt('add')}>
      <div class="bn-add">
        {preview ? <img class="bn-preview" src={preview} alt="" /> : <div class="bn-pdf"><Glyph name="file" size={28} /><span>{file?.name}</span></div>}
        {ai && !isPdf && (
          <label class="bn-check"><input type="checkbox" checked={read} onChange={(e) => setRead((e.target as HTMLInputElement).checked)} /><span>{bt('read')}</span></label>
        )}
        {parsed ? <p class="field-hint">{bt('pdfRead', { n: parsed.lines.length })}</p> : (!ai || isPdf) && <p class="field-hint">{bt('readHint')}</p>}
        <Fields f={f} set={(p) => setF({ ...f, ...p })} />
        <button type="button" class="btn btn-primary" disabled={busy} onClick={save}>{busy ? <Spinner /> : bt('save')}</button>
      </div>
    </Sheet>
  );
}

function DetailSheet({ id, onClose, onChange }: { id: string | null; onClose: () => void; onChange: () => void }) {
  const [d, setD] = useState<any>(null);
  const [f, setF] = useState<Form | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { setD(null); setF(null); if (id) get(`/api/receipts/${id}`).then((r) => { setD(r); setF(formOf(r)); }).catch((e) => { errorToast(e); onClose(); }); }, [id]);
  const dirty = d && f && JSON.stringify(formOf(d)) !== JSON.stringify(f);
  const save = async () => {
    if (!id || !f) return;
    setBusy(true);
    try { const r = await patch(`/api/receipts/${id}`, bodyOf(f)); setD(r); setF(formOf(r)); toast(bt('saved')); onChange(); } catch (e) { errorToast(e); } finally { setBusy(false); }
  };
  const attach = async (file: File | undefined) => {
    if (!id || !file) return;
    setBusy(true);
    try {
      const blob = file.type === 'application/pdf' ? file : await prepareImage(file, 2000);
      if (!blob) throw new Error('?');
      const r = await api('PUT', `/api/receipts/${id}/file`, { file: await toDataUrl(blob) });
      setD(r); onChange(); toast(bt('saved'));
    } catch (e) { errorToast(e); } finally { setBusy(false); }
  };
  const fromPdf = async () => {
    if (!id) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/receipts/${id}/file`, { credentials: 'same-origin' });
      const p = (res.headers.get('content-type') ?? '').includes('pdf') ? await readPdf(await res.arrayBuffer()) : null;
      if (!p?.lines.length) { toast(bt('fromPdfNone')); return; }
      await api('PUT', `/api/receipts/${id}/lines`, { lines: p.lines });
      const meta = { merchant: d.merchant ? undefined : p.merchant ?? undefined, totalCents: d.totalCents ? undefined : p.totalCents ?? undefined };
      const r = meta.merchant || meta.totalCents ? await patch(`/api/receipts/${id}`, meta) : await get(`/api/receipts/${id}`);
      setD(r); setF(formOf(r)); onChange();
    } catch (e) { errorToast(e); } finally { setBusy(false); }
  };
  const remove = async () => {
    if (!id || !confirmDialog(bt('delAsk'))) return;
    try { await del(`/api/receipts/${id}`); toast(bt('deleted')); onChange(); onClose(); } catch (e) { errorToast(e); }
  };
  return (
    <Sheet open={!!id} onClose={onClose} title={d ? (d.merchant ?? bt('title')) : bt('title')} wide>
      {!d || !f ? <Spinner /> : (
        <div class="bn-detail">
          {!d.hasFile && (
            <label class="btn bn-attach"><Glyph name="upload" size={18} />{bt('attach')}
              <input type="file" accept="image/*,application/pdf" hidden disabled={busy} onChange={(e) => { const i = e.target as HTMLInputElement; void attach(i.files?.[0]); i.value = ''; }} /></label>
          )}
          {d.hasFile && (
            <a class="bn-original" href={`/api/receipts/${d.id}/file`} target="_blank" rel="noopener">
              <img src={`/api/receipts/${d.id}/file`} alt="" loading="lazy" onError={(e) => { (e.target as HTMLImageElement).hidden = true; }} />
              <span><Glyph name="file" size={18} />{bt('original')}</span>
            </a>
          )}
          <Fields f={f} set={(p) => setF({ ...f, ...p })} />
          {dirty && <button type="button" class="btn btn-primary" disabled={busy} onClick={save}>{bt('save')}</button>}
          <section>
            <h3>{bt('items')}</h3>
            {d.items.length ? (
              <ul class="bn-items">{d.items.map((l: any, i: number) => <li key={i}><span>{l.quantity ? `${l.quantity}× ` : ''}{l.name}</span><span>{money(l.priceCents)}</span></li>)}
                <li class="bn-sum"><span /><strong>{money(d.totalCents)}</strong></li></ul>
            ) : <><p class="field-hint">{bt('noItems')}</p>{d.hasFile && <button type="button" class="btn" disabled={busy} onClick={fromPdf}><Glyph name="scan" size={18} />{bt('fromPdf')}</button>}</>}
          </section>
          <button type="button" class="btn btn-danger" onClick={remove}><Glyph name="trash" size={18} />{bt('del')}</button>
        </div>
      )}
    </Sheet>
  );
}

function Summary({ rev }: { rev: number }) {
  const [s, setS] = useState<any>(null);
  useEffect(() => { get('/api/receipts/summary?months=12').then(setS).catch(() => undefined); }, [rev]);
  if (!s || !s.months.length) return null;
  const cur = new Date().toISOString().slice(0, 7);
  const month = s.months.filter((m: any) => m.month === cur).reduce((x: number, m: any) => x + m.cents, 0);
  const year = s.months.reduce((x: number, m: any) => x + m.cents, 0);
  const max = Math.max(1, ...s.merchants.map((m: any) => m.cents));
  return (
    <div class="bn-summary">
      <div class="st-kpis bn-kpis">
        <div class="st-kpi"><span class="st-kpi-label">{bt('month')}</span><strong>{money(month)}</strong></div>
        <div class="st-kpi"><span class="st-kpi-label">{bt('year')}</span><strong>{money(year)}</strong></div>
      </div>
      {s.merchants.length > 1 && (
        <section class="st-card">
          <h2>{bt('merchants')}</h2>
          <ul class="bn-merchants">
            {s.merchants.slice(0, 6).map((m: any) => (
              <li key={m.merchant}><span class="grow">{m.merchant}<small>{m.n}×</small></span><span class="bn-mbar"><span style={{ width: `${(m.cents / max) * 100}%` }} /></span><strong>{money(m.cents)}</strong></li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

export function Bons() {
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [list, setList] = useState<Bon[] | null>(null);
  const [more, setMore] = useState(false);
  const [rev, setRev] = useState(0);
  const [file, setFile] = useState<File | null>(null);
  const [open, setOpen] = useState<string | null>(() => new URLSearchParams(location.search).get('open'));
  const [zipping, setZipping] = useState(false);
  const pick = useRef<HTMLInputElement>(null);
  // Geteilt aus einer anderen App (Android: Teilen → Kiepe): der Service Worker hat die Datei zwischengelegt
  useEffect(() => {
    if (new URLSearchParams(location.search).get('shared') !== '1' || !('caches' in window)) return;
    void caches.open('share-bon').then(async (c) => {
      const res = await c.match('/__shared-bon');
      if (!res) return;
      await c.delete('/__shared-bon');
      const name = decodeURIComponent(res.headers.get('x-name') ?? 'bon');
      setFile(new File([await res.blob()], name, { type: res.headers.get('content-type') ?? '' }));
      history.replaceState(null, '', '/bons');
    });
  }, []);
  const cam = useRef<HTMLInputElement>(null);
  const PAGE = 50;
  const url = (offset: number) => `/api/receipts?limit=${PAGE}&offset=${offset}${q.trim() ? `&q=${encodeURIComponent(q.trim())}` : ''}${filter !== 'all' ? `&kind=${filter}` : ''}`;
  useEffect(() => {
    const t = setTimeout(() => { get<{ receipts: Bon[] }>(url(0)).then((r) => { setList(r.receipts); setMore(r.receipts.length === PAGE); }).catch(errorToast); }, q ? 250 : 0);
    return () => clearTimeout(t);
  }, [q, filter, rev]);
  const loadMore = () => list && get<{ receipts: Bon[] }>(url(list.length)).then((r) => { setList([...list, ...r.receipts]); setMore(r.receipts.length === PAGE); }).catch(errorToast);

  const zip = async () => {
    setZipping(true);
    try {
      const all: Bon[] = [];
      for (let off = 0; ; off += 200) { const r = await get<{ receipts: Bon[] }>(`/api/receipts?limit=200&offset=${off}`); all.push(...r.receipts); if (r.receipts.length < 200) break; }
      const withFile = all.filter((b) => b.hasFile);
      if (!withFile.length) { toast(bt('zipNone')); return; }
      toast(bt('zipBusy', { n: withFile.length }));
      const files: Array<{ name: string; data: Uint8Array<ArrayBuffer>; date: Date }> = [];
      const used = new Set<string>();
      for (const b of withFile) {
        const res = await fetch(`/api/receipts/${b.id}/file`, { credentials: 'same-origin' });
        if (!res.ok) continue;
        const ext = (res.headers.get('content-type') ?? '').includes('pdf') ? 'pdf' : (res.headers.get('content-type') ?? 'image/jpeg').split('/')[1].replace('jpeg', 'jpg');
        let name = `${b.date}_${(b.merchant ?? 'Bon').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '')}_${(b.totalCents / 100).toFixed(2)}`;
        if (used.has(name)) name += `_${b.id.slice(0, 4)}`;
        used.add(name);
        files.push({ name: `${name}.${ext}`, data: new Uint8Array(await res.arrayBuffer()), date: new Date(`${b.date}T12:00:00`) });
      }
      const a = document.createElement('a');
      a.href = URL.createObjectURL(makeZip(files)); a.download = `kiepe-bons-${today()}.zip`; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
    } catch (e) { errorToast(e); } finally { setZipping(false); }
  };

  const onPick = (e: Event) => { const i = e.target as HTMLInputElement; const f = i.files?.[0]; i.value = ''; if (f) setFile(f); };
  const groups: Array<[string, Bon[]]> = [];
  for (const b of list ?? []) { const m = b.date.slice(0, 7); const g = groups[groups.length - 1]; if (g && g[0] === m) g[1].push(b); else groups.push([m, [b]]); }
  const searching = !!q.trim() || filter !== 'all';

  return (
    <div class="page bn-page">
      <header class="page-head st-head">
        <h1>{bt('title')}</h1>
        <button type="button" class="btn" onClick={() => cam.current?.click()} aria-label={bt('add')}><Glyph name="camera" size={20} /></button>
        <button type="button" class="btn btn-primary bn-addbtn" onClick={() => pick.current?.click()}><Glyph name="upload" size={20} />{bt('add')}</button>
        <input ref={cam} type="file" accept="image/*" capture="environment" hidden onChange={onPick} />
        <input ref={pick} type="file" accept="image/*,application/pdf" hidden onChange={onPick} />
      </header>
      {!searching && <Summary rev={rev} />}
      <div class="bn-tools">
        <label class="bn-search"><Glyph name="search" size={18} /><input class="input" type="search" value={q} placeholder={bt('search')} onInput={(e) => setQ((e.target as HTMLInputElement).value)} /></label>
        <div class="st-seg" role="group" aria-label={bt('kind')}>
          {(['all', 'groceries', 'other', 'warranty'] as const).map((k) => <button type="button" key={k} aria-pressed={filter === k} class={filter === k ? 'is-on' : ''} onClick={() => setFilter(k)}>{bt(k)}</button>)}
        </div>
      </div>
      {!list ? <Spinner /> : !list.length ? (
        searching ? <p class="bn-none">{bt('none')}</p> : <div class="st-empty"><h2>{bt('emptyT')}</h2><p>{bt('empty')}</p></div>
      ) : (
        <>
          {groups.map(([m, bons]) => (
            <section class="bn-month" key={m}>
              <h2><span>{monthName(m)}</span><span>{money(bons.reduce((s, b) => s + b.totalCents, 0))}</span></h2>
              <ul class="st-receipts">
                {bons.map((b) => (
                  <li key={b.id}>
                    <button type="button" class="st-receipt" onClick={() => setOpen(b.id)}>
                      <span class="st-receipt-date">{dateShort(b.date)}</span>
                      <span class="grow">{b.merchant ?? '—'}
                        <small>{b.kind === 'other' ? bt('other') : bt('groceries')}{b.lines ? ` · ${bt('lines', { n: b.lines })}` : ''}{b.hasFile ? ' · ' : ''}{b.hasFile && <Glyph name="file" size={12} />}{b.note ? ` · ${b.note}` : ''}</small>
                        <Deadline b={b} />
                      </span>
                      <strong>{money(b.totalCents)}</strong>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
          {more && <button type="button" class="btn bn-more" onClick={loadMore}>{bt('more')}</button>}
          <div class="bn-export">
            <a class="btn btn-quiet" href="/api/receipts/export.csv" download><Glyph name="download" size={18} />{bt('csv')}</a>
            <button type="button" class="btn btn-quiet" disabled={zipping} onClick={zip}><Glyph name="folder" size={18} />{bt('zip')}</button>
          </div>
        </>
      )}
      <AddSheet file={file} onClose={() => setFile(null)} onSaved={(id) => { setFile(null); setRev(rev + 1); setOpen(id); }} />
      <DetailSheet id={open} onClose={() => { setOpen(null); if (location.search) history.replaceState(null, '', '/bons'); }} onChange={() => setRev(rev + 1)} />
    </div>
  );
}


