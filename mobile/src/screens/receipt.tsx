import { useEffect, useMemo, useState } from 'react';
import { errorToast, getMatcher, refreshList, toast, useStore, type ListDetail } from '@web/store';
import { getLang } from '@web/i18n';
import { refreshKnownPrices } from '@web/lib/prices';
import { normalize } from '@shared/normalize';
import { get, post } from '@/platform/api';
import { formatMoney } from '@/platform/device';
import { toDataUrl, type Upload } from '@/platform/files';
import { prepareImage } from '@/platform/image';
import { pickPhotos, takePhoto } from '@/features/pick';
import { L } from '@/features/text';
import { Button, Check, Col, Input, Line, Press, Row, Select, Sheet, Spinner, T, buzz, showDay } from '@/ui';

let aiOn: boolean | null = null;
/** Ohne Workers AI bleiben die Einstiege versteckt. */
export function useAiEnabled(): boolean {
  const [on, setOn] = useState(aiOn === true);
  useEffect(() => { if (aiOn === null) void get<{ enabled: boolean }>('/api/ai').then((r) => { aiOn = !!r.enabled; setOn(aiOn); }).catch(() => undefined); }, []);
  return on;
}
interface Match { itemId?: string; name: string; confidence: number }
interface Pos { text: string; priceCents: number; quantity?: number | null; match: Match | null; on: boolean; picked?: boolean }
interface Leftovers { items: Array<{ id: string; name: string }>; products: Array<{ id: string; name: string; priceCents: number }> }
interface Read { lines: Array<Omit<Pos, 'on'>>; total: number; store: string; date: string | null }
const UNSURE = 0.8;
const money = (c: number) => formatMoney(c, 'EUR', getLang());

/** Kassenbon: Foto → Positionen → Zuordnung prüfen → übernehmen. */
export function ReceiptSheet({ open, listId, onClose }: { open: boolean; listId: string; onClose: () => void }) {
  const detail = useStore((s) => s.details[listId]);
  const [phase, setPhase] = useState<'pick' | 'busy' | 'review' | 'pair'>('pick');
  const [rest, setRest] = useState<Leftovers | null>(null);
  const [read, setRead] = useState<Read | null>(null);
  const [lines, setLines] = useState<Pos[]>([]);
  const [edit, setEdit] = useState(-1);
  const [busy, setBusy] = useState(false);
  const [photo, setPhoto] = useState<string | null>(null);
  useEffect(() => { if (open) { setPhase('pick'); setRead(null); setLines([]); setEdit(-1); setRest(null); } }, [open]);
  const scan = async (file: Upload | null | undefined) => {
    if (!file) return;
    setPhase('busy');
    try {
      const small = await prepareImage(file, 1800);
      if (!small) throw new Error(L('Das Foto konnte nicht gelesen werden.', 'The photo could not be read.'));
      const image = await toDataUrl(small);
      setPhoto(image);
      const r = await post<Read>(`/api/lists/${listId}/receipt`, { image, ...(detail?.list.store ? { storeId: detail.list.store.id } : {}) });
      setRead(r); setLines(r.lines.map((l) => ({ ...l, on: !!l.match }))); setPhase('review');
    } catch (e) { errorToast(e); setPhase('pick'); }
  };
  const sum = lines.reduce((s, l) => s + (l.on ? l.priceCents : 0), 0);
  const set = (i: number, p: Partial<Pos>) => setLines(lines.map((l, j) => (j === i ? { ...l, ...p } : l)));
  const apply = async () => {
    setBusy(true);
    try {
      // raw/product: der Bon-Text bleibt das Produkt; ein selbst gewählter Katalog-Artikel ist das eigene Wort dafür
      const r = await post<{ checked: number; saved: number; duplicate?: boolean; leftovers?: Leftovers }>(`/api/lists/${listId}/receipt/apply`, {
        lines: lines.filter((l) => l.on).map((l) => ({ ...(l.match?.itemId ? { itemId: l.match.itemId } : {}), name: l.match?.name ?? l.text, priceCents: l.priceCents, check: true, ...(l.quantity ? { quantity: l.quantity } : {}), raw: l.text, product: l.text, ...(l.picked && l.match && !l.match.itemId ? { article: l.match.name } : {}) })),
        ...(detail?.list.store ? { storeId: detail.list.store.id } : {}), ...(read?.date ? { date: read.date } : {}), ...(photo ? { file: photo } : {}),
      });
      await refreshList(listId).catch(() => undefined);
      refreshKnownPrices(); buzz.done();
      toast(r.duplicate ? L('Diesen Bon gibt es schon, er wurde nicht doppelt gezählt.', 'This receipt was already added and was not counted twice.') : L(`${r.checked} abgehakt, ${r.saved} Preise gespeichert`, `${r.checked} checked off, ${r.saved} prices saved`));
      if (!r.duplicate && r.leftovers?.items.length && r.leftovers.products.length) { setRest(r.leftovers); setPhase('pair'); } else onClose();
    } catch (e) { errorToast(e); } finally { setBusy(false); }
  };
  return (
    <Sheet open={open} onClose={onClose} title={L('Kassenbon', 'Receipt')} wide footer={phase === 'review' ? <Row between><Button variant="quiet" onPress={() => setPhase('pick')}>{L('Anderes Foto', 'Other photo')}</Button><Button variant="primary" busy={busy} disabled={!lines.some((l) => l.on)} onPress={apply}>{L('Übernehmen', 'Apply')}</Button></Row> : undefined}>
      {phase === 'pick' && (
        <>
          <T tone="ink2">{L('Foto vom Bon: Kiepe liest die Positionen, hakt Gekauftes ab und merkt sich die Preise.', 'Photo of the receipt: Kiepe reads the lines, checks off what you bought and remembers the prices.')}</T>
          <Button variant="primary" icon="camera" onPress={async () => scan(await takePhoto())}>{L('Foto aufnehmen', 'Take photo')}</Button>
          <Button onPress={async () => scan((await pickPhotos())[0])}>{L('Aus Fotos wählen', 'Choose from photos')}</Button>
        </>
      )}
      {phase === 'busy' && <Col style={{ paddingVertical: 24 }}><Spinner /><T tone="ink2" center>{L('Bon wird gelesen …', 'Reading receipt …')}</T></Col>}
      {phase === 'review' && read && (
        <>
          {(read.store || read.date) && <Row between><T w={500}>{read.store}</T><T tone="ink2">{read.date ? showDay(read.date) : ''}</T></Row>}
          <Col>
            {lines.map((l, i) => {
              const unsure = !!l.match && l.match.confidence < UNSURE;
              return (
                <Col key={i}>
                  <Line lead={<Check checked={l.on} onChange={(on) => set(i, { on })} label={`${L('Position übernehmen', 'Include line')}: ${l.text}`} />} title={l.match?.name ?? l.text} tone={l.on ? 'ink' : 'ink2'} sub={l.match ? `${l.text}${unsure ? ` · ${L('unsicher', 'unsure')}` : ''}` : L('nicht zugeordnet', 'not matched')} end={<T num tone={l.on ? 'ink' : 'ink3'}>{money(l.priceCents)}</T>} onPress={() => setEdit(edit === i ? -1 : i)} />
                  {edit === i && <MatchEditor detail={detail} onPick={(m) => { set(i, { match: m, on: !!m, picked: true }); setEdit(-1); }} />}
                </Col>
              );
            })}
          </Col>
          <Row between><T>{L('Summe', 'Total')}{!!read.total && <T size="sm" tone="ink2"> · {L(`laut Bon ${money(read.total)}`, `on receipt ${money(read.total)}`)}</T>}</T><T size="lg" w={600} num>{money(sum)}</T></Row>
        </>
      )}
      {phase === 'pair' && rest && <Pairing listId={listId} rest={rest} onDone={onClose} />}
    </Sheet>
  );
}
/** Nach dem Bon: offene Einträge und Produkte ohne Wort einander zuordnen. */
function Pairing({ listId, rest, onDone }: { listId: string; rest: Leftovers; onDone: () => void }) {
  const guess = (p: { name: string }) => {
    const pn = normalize(p.name);
    const hit = rest.items.filter((i) => { const n = normalize(i.name); return n.length >= 3 && (pn.includes(n) || n.includes(pn)); });
    return hit.length === 1 ? hit[0].id : '';
  };
  const [pick, setPick] = useState<Record<string, string>>(() => Object.fromEntries(rest.products.map((p) => [p.id, guess(p)])));
  const [busy, setBusy] = useState(false);
  const pairs = Object.entries(pick).filter(([, itemId]) => itemId).map(([productId, itemId]) => ({ productId, itemId }));
  const save = async () => {
    setBusy(true);
    try {
      const r = await post<{ checked: number }>(`/api/lists/${listId}/pairs`, { pairs });
      await refreshList(listId).catch(() => undefined);
      refreshKnownPrices();
      toast(L(`${r.checked} abgehakt und gemerkt`, `${r.checked} checked off and remembered`));
      onDone();
    } catch (e) { errorToast(e); setBusy(false); }
  };
  return (
    <Col gap={16}>
      <Col gap={4}><T size="lg" w={500}>{L('Gehört das zusammen?', 'Does this belong together?')}</T><T tone="ink2">{L('Diese Einträge sind noch offen, diese Produkte vom Bon hatten keinen. Was davon ist dasselbe? Kiepe merkt es sich für die nächsten Bons.', 'These items are still open and these products from the receipt had none. Which are the same? Kiepe remembers it for the next receipts.')}</T></Col>
      {rest.products.map((p) => <Col gap={6} key={p.id}><Row between><T w={500} style={{ flex: 1 }}>{p.name}</T><T num tone="ink2">{money(p.priceCents)}</T></Row><Select label={p.name} value={pick[p.id] ?? ''} onChange={(v) => setPick({ ...pick, [p.id]: v })} options={[{ value: '', label: L('nichts davon', 'none of these') }, ...rest.items.map((i) => ({ value: i.id, label: i.name }))]} /></Col>)}
      <Row between><Button variant="quiet" onPress={onDone}>{L('Überspringen', 'Skip')}</Button><Button variant="primary" busy={busy} disabled={!pairs.length} onPress={save}>{L('Merken und abhaken', 'Remember and check off')}</Button></Row>
    </Col>
  );
}
function MatchEditor({ detail, onPick }: { detail: ListDetail | undefined; onPick: (m: Match | null) => void }) {
  const [q, setQ] = useState('');
  const items = detail?.items ?? [];
  const results = useMemo(() => {
    const n = normalize(q);
    const own = items.filter((i) => !n || normalize(i.name).includes(n)).sort((a, b) => Number(b.status === 'open') - Number(a.status === 'open')).slice(0, 6).map((i) => ({ key: `i${i.id}`, m: { itemId: i.id, name: i.name, confidence: 1 } as Match, hint: L('auf der Liste', 'on the list') }));
    const cat = n ? getMatcher().search(q, 4).filter((r) => !own.some((o) => normalize(o.m.name) === normalize(r.item.de))).map((r) => ({ key: `c${r.item.id}`, m: { name: r.item.de, confidence: 1 } as Match, hint: '' })) : [];
    return [...own, ...cat];
  }, [q, items.length]);
  return (
    <Col gap={4} style={{ paddingVertical: 12, paddingLeft: 36 }}>
      <Input value={q} onChangeText={setQ} placeholder={L('Artikel suchen', 'Search items')} autoCorrect={false} />
      {results.map((r) => <Line key={r.key} minHeight={44} title={r.m.name} end={r.hint} onPress={() => onPick(r.m)} />)}
      <Press onPress={() => onPick(null)} style={{ minHeight: 44, justifyContent: 'center' }}><T tone="accent">{L('Nur Preis speichern', 'Save price only')}</T></Press>
    </Col>
  );
}
