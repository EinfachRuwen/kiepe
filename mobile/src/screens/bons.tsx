// Bon-Ablage: Kassenbons und Rechnungen mit Original, Fristen, Suche und Export. Texte: web/src/lib/bonsText.ts
import { useEffect, useMemo, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { Image } from 'expo-image';
import { zipSync } from 'fflate';
import { errorToast, toast } from '@web/store';
import { getLang } from '@web/i18n';
import { bt } from '@web/lib/bonsText';
import { formatMoney } from '@/platform/device';
import { parseReceiptText, type ParsedReceipt } from '@shared/receipt-text';
import { copyOf, api, del, download, get, patch, post, remote } from '@/platform/api';
import { readBytes, toDataUrl, type Upload } from '@/platform/files';
import { prepareImage } from '@/platform/image';
import { useTheme } from '@/theme';
import { L } from '@/features/text';
import { pickFiles, pickPhotos, takePhoto } from '@/features/pick';
import { takePendingFiles } from '@/features/drafts';
import { isPdf, pdfText } from '@/features/pdf';
import { shareDownload, shareFile } from '@/features/share';
import { Button, Check, Chip, Col, DateField, Empty, Field, Glyph, Header, IconButton, Input, Line, Link, Press, Row, Screen, SectionTitle, Segmented, Sheet, Spinner, T, buzz, confirm, isoDay, showDay } from '@/ui';
import { useAiEnabled } from './receipt';

const NON_FOOD = new Set(['dm', 'Rossmann', 'Müller', 'MediaMarkt', 'Saturn', 'IKEA', 'OBI', 'Bauhaus', 'Hornbach', 'toom']);
const money = (c: number | null | undefined) => formatMoney(c ?? 0, 'EUR', getLang());
const daysTo = (d: string) => Math.ceil((Date.parse(`${d}T23:59:59`) - Date.now()) / 864e5);
const euros = (s: string) => { const n = parseFloat(s.replace(/\s/g, '').replace(',', '.')); return Number.isFinite(n) ? Math.round(n * 100) : undefined; };
const cents = (c: number | null | undefined) => (c ? (c / 100).toFixed(2).replace('.', getLang() === 'en' ? '.' : ',') : '');
type Kind = 'groceries' | 'other';
interface Bon { id: string; date: string; merchant: string | null; totalCents: number; lines: number; kind: Kind; hasFile: boolean; returnUntil: string | null; warrantyUntil: string | null; note: string }
interface Full extends Bon { items: Array<{ name: string; quantity: string | number | null; priceCents: number }> }
type Filter = 'all' | Kind | 'warranty';
interface Form { merchant: string; date: string; total: string; kind: Kind; returnUntil: string; warrantyUntil: string; note: string }
const empty = (): Form => ({ merchant: '', date: isoDay(new Date()), total: '', kind: 'groceries', returnUntil: '', warrantyUntil: '', note: '' });
const formOf = (b: Bon): Form => ({ merchant: b.merchant ?? '', date: b.date, total: cents(b.totalCents), kind: b.kind, returnUntil: b.returnUntil ?? '', warrantyUntil: b.warrantyUntil ?? '', note: b.note });
const bodyOf = (f: Form) => ({ merchant: f.merchant.trim() || undefined, date: f.date || undefined, totalCents: euros(f.total), kind: f.kind, returnUntil: f.returnUntil || null, warrantyUntil: f.warrantyUntil || null, note: f.note });
async function readPdf(data: Uint8Array): Promise<ParsedReceipt | null> { const p = parseReceiptText(await pdfText(data)); return p.lines.length || p.totalCents ? p : null; }
async function fileData(f: Upload) { const x = isPdf(f) ? { ...f, type: 'application/pdf' } : await prepareImage(f, 2000); if (!x) throw new Error(L('Das Bild lässt sich nicht lesen.', 'The image cannot be read.')); return toDataUrl(x); }

const deadline = (b: Bon) => (b.returnUntil && daysTo(b.returnUntil) >= 0 ? bt('retDays', { n: daysTo(b.returnUntil) }) : b.warrantyUntil ? `${bt('warrUntil', { d: showDay(b.warrantyUntil, { day: 'numeric', month: 'numeric', year: 'numeric' }) })}${daysTo(b.warrantyUntil) < 0 ? ` · ${bt('expired')}` : ''}` : '');

function Fields({ f, set }: { f: Form; set: (p: Partial<Form>) => void }) {
  return (
    <Col gap={16}>
      <Field label={bt('merchant')}><Input value={f.merchant} maxLength={80} placeholder="Kaufland, dm, MediaMarkt …" onChangeText={(merchant) => set({ merchant })} /></Field>
      <Row gap={12} top><View style={{ flex: 1 }}><Field label={bt('date')}><DateField label={bt('date')} value={f.date} onChange={(d) => set({ date: d ?? '' })} /></Field></View><View style={{ flex: 1 }}><Field label={bt('total')}><Input value={f.total} keyboardType="decimal-pad" placeholder="0,00" onChangeText={(total) => set({ total })} /></Field></View></Row>
      <Field label={bt('kind')} hint={f.kind === 'groceries' ? bt('groceriesHint') : undefined}><Segmented label={bt('kind')} value={f.kind} onChange={(kind) => set({ kind })} options={[{ value: 'groceries', label: bt('groceries') }, { value: 'other', label: bt('other') }]} /></Field>
      <Field label={bt('returnUntil')}><DateField label={bt('returnUntil')} value={f.returnUntil} onChange={(d) => set({ returnUntil: d ?? '' })} /></Field>
      <Field label={bt('warrantyUntil')}><DateField label={bt('warrantyUntil')} value={f.warrantyUntil} onChange={(d) => set({ warrantyUntil: d ?? '' })} /></Field>
      {!f.warrantyUntil && !!f.date && <Link size="sm" onPress={() => set({ warrantyUntil: `${Number(f.date.slice(0, 4)) + 2}${f.date.slice(4)}` })}>{bt('w2')}</Link>}
      <Field label={bt('note')}><Input value={f.note} maxLength={500} onChangeText={(note) => set({ note })} /></Field>
    </Col>
  );
}
function AddSheet({ file, onClose, onSaved }: { file: Upload; onClose: () => void; onSaved: (id: string) => void }) {
  const { r } = useTheme();
  const ai = useAiEnabled();
  const pdf = isPdf(file);
  const [f, setF] = useState(empty);
  const [read, setRead] = useState(true);
  const [parsed, setParsed] = useState<ParsedReceipt | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (pdf) void readBytes(file.uri).then(readPdf).then((p) => { if (!p) return; setParsed(p); setF((c) => ({ ...c, merchant: c.merchant || p.merchant || '', date: p.date ?? c.date, total: c.total || cents(p.totalCents ?? p.lines.reduce((x, l) => x + l.priceCents, 0)), kind: p.merchant && NON_FOOD.has(p.merchant) ? 'other' : c.kind })); }).catch(() => undefined);
  }, [file]);
  const save = async () => {
    setBusy(true);
    try {
      const scan = read && ai && !pdf;
      // Kiepe-KI liest das Datum vom Bon; das vorausgefüllte „heute“ darf es nicht überschreiben
      const x = await post<{ id: string; duplicate: boolean }>('/api/receipts', { ...bodyOf(f), ...(scan && f.date === isoDay(new Date()) ? { date: undefined } : {}), returnUntil: f.returnUntil || undefined, warrantyUntil: f.warrantyUntil || undefined, file: await fileData(file), read: scan, lines: parsed?.lines.length ? parsed.lines : undefined });
      buzz.done(); toast(bt(x.duplicate ? 'dupe' : 'saved')); onSaved(x.id);
    } catch (e) { errorToast(e); setBusy(false); }
  };
  return (
    <Sheet open onClose={onClose} title={bt('add')} wide footer={<Button variant="primary" full busy={busy} onPress={save}>{bt('save')}</Button>}>
      {pdf ? <Row gap={12}><Glyph name="file" size={28} /><T style={{ flex: 1 }} lines={1}>{file.name ?? 'PDF'}</T></Row> : <Image source={{ uri: file.uri }} style={{ width: '100%', height: 220, borderRadius: r.md }} contentFit="contain" />}
      {ai && !pdf && <Check checked={read} label={bt('read')} onChange={() => setRead(!read)}><T>{bt('read')}</T></Check>}
      {parsed ? <T size="sm" tone="ink2">{bt('pdfRead', { n: parsed.lines.length })}</T> : (!ai || pdf) && <T size="sm" tone="ink2">{bt('readHint')}</T>}
      <Fields f={f} set={(p) => setF((c) => ({ ...c, ...p }))} />
    </Sheet>
  );
}
function Detail({ id, onClose, onChange }: { id: string; onClose: () => void; onChange: () => void }) {
  const { c, r } = useTheme();
  const [d, setD] = useState<Full | null>(null);
  const [f, setF] = useState<Form>(empty);
  const [busy, setBusy] = useState(false);
  const [noPic, setNoPic] = useState(false);
  const show = (x: Full) => { setD(x); setF(formOf(x)); };
  useEffect(() => { get<Full>(`/api/receipts/${id}`).then(show).catch((e) => { errorToast(e); onClose(); }); }, [id]);
  const act = async (fn: () => Promise<void>) => { setBusy(true); try { await fn(); } catch (e) { errorToast(e); } finally { setBusy(false); } };
  const attach = (x: Upload | null | undefined) => x && act(async () => { show(await api('PUT', `/api/receipts/${id}/file`, { file: await fileData(x) })); onChange(); toast(bt('saved')); });
  const fromPdf = () => act(async () => {
    const x = await download(`/api/receipts/${id}/file`);
    const p = x.type.includes('pdf') ? await readPdf(new Uint8Array(x.data)) : null;
    if (!p?.lines.length) { toast(bt('fromPdfNone')); return; }
    await api('PUT', `/api/receipts/${id}/lines`, { lines: p.lines });
    const meta = { merchant: d!.merchant ? undefined : p.merchant ?? undefined, totalCents: d!.totalCents ? undefined : p.totalCents ?? undefined };
    show(meta.merchant || meta.totalCents ? await patch(`/api/receipts/${id}`, meta) : await get(`/api/receipts/${id}`)); onChange();
  });
  const dirty = !!d && JSON.stringify(formOf(d)) !== JSON.stringify(f);
  return (
    <Sheet open onClose={onClose} title={d?.merchant ?? bt('title')} wide footer={dirty ? <Button variant="primary" full busy={busy} onPress={() => act(async () => { show(await patch(`/api/receipts/${id}`, bodyOf(f))); toast(bt('saved')); onChange(); })}>{bt('save')}</Button> : undefined}>
      {!d ? <Spinner /> : (
        <>
          {d.hasFile ? (
            <Press onPress={() => void shareDownload(`/api/receipts/${id}/file`, `${d.date}-${d.merchant ?? 'bon'}.${noPic ? 'pdf' : 'jpg'}`).catch(errorToast)} accessibilityLabel={bt('original')} style={{ gap: 8 }}>
              {!noPic && <Image source={remote(`/api/receipts/${id}/file`)} style={{ width: '100%', height: 260, borderRadius: r.md, backgroundColor: c.sunk }} contentFit="contain" onError={() => setNoPic(true)} />}
              <Row gap={8}><Glyph name="file" size={18} color={c.accent} /><T tone="accent">{bt('original')}</T></Row>
            </Press>
          ) : <Row gap={8} wrap><Button icon="camera" disabled={busy} onPress={() => void takePhoto().then(attach)}>{L('Foto', 'Photo')}</Button><Button icon="upload" disabled={busy} onPress={() => void pickFiles(['image/*', 'application/pdf']).then((x) => attach(x[0]))}>{bt('attach')}</Button></Row>}
          <View>
            <SectionTitle>{bt('items')}</SectionTitle>
            {d.items.length ? <>{d.items.map((l, i) => <Row key={i} between gap={12} style={{ minHeight: 36 }}><T style={{ flex: 1 }}>{l.quantity ? `${l.quantity}× ` : ''}{l.name}</T><T num>{money(l.priceCents)}</T></Row>)}<Row between style={{ minHeight: 40 }}><T /><T w={500} num>{money(d.totalCents)}</T></Row></> : <Col gap={8}><T size="sm" tone="ink2">{bt('noItems')}</T>{d.hasFile && noPic && <Button icon="scan" busy={busy} onPress={fromPdf}>{bt('fromPdf')}</Button>}</Col>}
          </View>
          <Fields f={f} set={(p) => setF((x) => ({ ...x, ...p }))} />
          <Button variant="danger" icon="trash" onPress={async () => { if (!(await confirm(bt('delAsk'), { danger: true }))) return; await act(async () => { await del(`/api/receipts/${id}`); toast(bt('deleted')); onChange(); onClose(); }); }}>{bt('del')}</Button>
        </>
      )}
    </Sheet>
  );
}
interface Sum { months: Array<{ month: string; cents: number }>; merchants: Array<{ merchant: string; cents: number; n: number }> }
function Summary({ rev }: { rev: number }) {
  const { c } = useTheme();
  const [s, setS] = useState<Sum | null>(null);
  useEffect(() => { get<Sum>('/api/receipts/summary?months=12').then(setS).catch(() => undefined); }, [rev]);
  if (!s?.months.length) return null;
  const cur = isoDay(new Date()).slice(0, 7);
  const sum = (m: Sum['months']) => m.reduce((x, y) => x + y.cents, 0);
  const max = Math.max(1, ...s.merchants.map((m) => m.cents));
  return (
    <Col gap={12}>
      <Row gap={32}><Col><T size="sm" tone="ink2">{bt('month')}</T><T size="xl" w={500} num>{money(sum(s.months.filter((m) => m.month === cur)))}</T></Col><Col><T size="sm" tone="ink2">{bt('year')}</T><T size="xl" w={500} num>{money(sum(s.months))}</T></Col></Row>
      {s.merchants.length > 1 && <View><SectionTitle>{bt('merchants')}</SectionTitle>{s.merchants.slice(0, 6).map((m) => <Row key={m.merchant} gap={12} style={{ minHeight: 40 }}><T style={{ width: 110 }} lines={1}>{m.merchant}</T><View style={{ flex: 1, height: 6, borderRadius: 3, backgroundColor: c.sunk }}><View style={{ height: 6, borderRadius: 3, backgroundColor: c.accent, width: `${(m.cents / max) * 100}%` }} /></View><T num style={{ minWidth: 76, textAlign: 'right' }}>{money(m.cents)}</T></Row>)}</View>}
    </Col>
  );
}
const PAGE = 50;
export default function Bons({ open: first }: { open?: string }) {
  const { c } = useTheme();
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [list, setList] = useState<Bon[] | null>(null);
  const [more, setMore] = useState(false);
  const [rev, setRev] = useState(0);
  const [file, setFile] = useState<Upload | null>(() => takePendingFiles()[0] ?? null);
  const [open, setOpen] = useState<string | null>(first ?? null);
  const [src, setSrc] = useState(false);
  const [zipping, setZipping] = useState(false);
  const url = (o: number) => `/api/receipts?limit=${PAGE}&offset=${o}${q.trim() ? `&q=${encodeURIComponent(q.trim())}` : ''}${filter !== 'all' ? `&kind=${filter}` : ''}`;
  useEffect(() => { const c = copyOf<{ receipts: Bon[] }>(url(0)); if (c) setList((l) => l ?? c.receipts); }, []);
  const load = (o = 0) => get<{ receipts: Bon[] }>(url(o)).then((r) => { setList((l) => (o ? [...(l ?? []), ...r.receipts] : r.receipts)); setMore(r.receipts.length === PAGE); }).catch(errorToast);
  useEffect(() => { const x = setTimeout(() => void load(), q ? 250 : 0); return () => clearTimeout(x); }, [q, filter, rev]);
  const groups = useMemo(() => { const g: Array<[string, Bon[]]> = []; for (const b of list ?? []) { const m = b.date.slice(0, 7); if (g.at(-1)?.[0] === m) g.at(-1)![1].push(b); else g.push([m, [b]]); } return g; }, [list]);
  const zip = async () => {
    setZipping(true);
    try {
      const all: Bon[] = [];
      for (let o = 0; ; o += 200) { const r = await get<{ receipts: Bon[] }>(`/api/receipts?limit=200&offset=${o}`); all.push(...r.receipts); if (r.receipts.length < 200) break; }
      const have = all.filter((b) => b.hasFile);
      if (!have.length) { toast(bt('zipNone')); return; }
      toast(bt('zipBusy', { n: have.length }));
      const files: Record<string, Uint8Array> = {};
      for (const b of have) {
        const f = await download(`/api/receipts/${b.id}/file`).catch(() => null); if (!f) continue;
        const ext = f.type.includes('pdf') ? 'pdf' : f.type.split(/[/;]/)[1].replace('jpeg', 'jpg');
        const base = `${b.date}_${(b.merchant ?? 'Bon').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '')}_${(b.totalCents / 100).toFixed(2)}`;
        files[`${base}.${ext}` in files ? `${base}_${b.id.slice(0, 4)}.${ext}` : `${base}.${ext}`] = new Uint8Array(f.data);
      }
      await shareFile(`kiepe-bons-${isoDay(new Date())}.zip`, zipSync(files, { level: 0 }), 'application/zip');
    } catch (e) { errorToast(e); } finally { setZipping(false); }
  };
  const from = (p: Promise<Upload | null | undefined>) => { setSrc(false); void p.then((f) => f && setFile(f)).catch(errorToast); };
  const searching = !!q.trim() || filter !== 'all';
  return (
    <Screen max={760} onRefresh={async () => { setRev((x) => x + 1); await load(); }}>
      <Header title={bt('title')} back="/" actions={<IconButton icon="plus" label={bt('add')} onPress={() => setSrc(true)} />} />
      <Col gap={20}>
        {!searching && <Summary rev={rev} />}
        <Input value={q} onChangeText={setQ} placeholder={bt('search')} accessibilityLabel={bt('search')} />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>{(['all', 'groceries', 'other', 'warranty'] as const).map((k) => <Chip key={k} on={filter === k} onPress={() => setFilter(k)}>{bt(k)}</Chip>)}</ScrollView>
        {!list ? <Spinner /> : !list.length ? (searching ? <T tone="ink2">{bt('none')}</T> : <Empty icon="receipt" title={bt('emptyT')} action={<Button variant="primary" onPress={() => setSrc(true)}>{bt('add')}</Button>}>{bt('empty')}</Empty>) : (
          <>
            {groups.map(([m, bons]) => (
              <View key={m}>
                <Row between style={{ paddingBottom: 4 }}><T size="lg" w={500}>{showDay(`${m}-15`, { month: 'long', year: 'numeric' })}</T><T tone="ink2" num>{money(bons.reduce((s, b) => s + b.totalCents, 0))}</T></Row>
                {bons.map((b) => <Line key={b.id} minHeight={64} lead={<T size="sm" tone="ink2" num style={{ width: 56 }}>{showDay(b.date, { day: 'numeric', month: 'short' })}</T>} title={b.merchant ?? '–'} lines={2} sub={[bt(b.kind), b.lines ? bt('lines', { n: b.lines }) : '', b.note, deadline(b)].filter(Boolean).join(' · ')} end={<Row gap={8}>{b.hasFile && <Glyph name="file" size={14} color={c.ink3} />}<T w={500} num>{money(b.totalCents)}</T></Row>} onPress={() => setOpen(b.id)} />)}
              </View>
            ))}
            {more && <Button onPress={() => void load(list.length)}>{bt('more')}</Button>}
            <Row gap={8} wrap><Button variant="quiet" icon="download" onPress={() => void shareDownload('/api/receipts/export.csv', 'kiepe-bons.csv').catch(errorToast)}>{bt('csv')}</Button><Button variant="quiet" icon="folder" busy={zipping} onPress={zip}>{bt('zip')}</Button></Row>
          </>
        )}
      </Col>
      {src && <Sheet open onClose={() => setSrc(false)} title={bt('add')}><Col><Line lead="camera" title={L('Fotografieren', 'Take a photo')} onPress={() => from(takePhoto())} /><Line lead="image" title={L('Foto wählen', 'Choose a photo')} onPress={() => from(pickPhotos().then((x) => x[0]))} /><Line lead="file" title={L('PDF oder Datei wählen', 'Choose a PDF or file')} last onPress={() => from(pickFiles(['application/pdf', 'image/*']).then((x) => x[0]))} /></Col></Sheet>}
      {file && <AddSheet file={file} onClose={() => setFile(null)} onSaved={(id) => { setFile(null); setRev((x) => x + 1); setOpen(id); }} />}
      {open && <Detail key={open} id={open} onClose={() => setOpen(null)} onChange={() => setRev((x) => x + 1)} />}
    </Screen>
  );
}
