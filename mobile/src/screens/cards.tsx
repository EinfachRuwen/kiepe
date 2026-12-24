import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { errorToast } from '@web/store';
import { t } from '@web/i18n';
import { renderCode } from '@web/lib/barcode';
import { copyOf, del, get, post } from '@/platform/api';
import { useTheme } from '@/theme';
import { ScanSheet } from '@/features/scan';
import { L } from '@/features/text';
import { Button, Col, Empty, Field, Header, IconButton, Input, Press, Row, Screen, Segmented, Sheet, Spinner, T, confirm, useWide } from '@/ui';
import { ColorPick } from './books';
import { Code } from './code';
import { useBright } from './shop';

interface Card { id: string; name: string; code: string; format: 'ean13' | 'code128' | 'qr'; color: string; note: string }
const COLORS = ['#2f6b4f', '#b23a2e', '#1f4e8c', '#c9861a', '#6b3f86', '#222222', '#0f7a7a', '#d35400'];
/** Weiße oder dunkle Schrift, je nachdem was auf der Kartenfarbe besser lesbar ist */
const inkOn = (hex: string) => { const n = parseInt(hex.slice(1), 16); const f = (v: number) => { const x = v / 255; return x <= 0.04 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }; const y = 0.2126 * f(n >> 16) + 0.7152 * f((n >> 8) & 255) + 0.0722 * f(n & 255); return y > 0.22 ? '#1f1a15' : '#ffffff'; };

export default function Cards({ open }: { open?: string }) {
  const wide = useWide();
  const { r } = useTheme();
  const [cards, setCards] = useState<Card[] | null>(() => copyOf<{ cards: Card[] }>('/api/cards')?.cards ?? null);
  const [show, setShow] = useState<Card | null>(null);
  const [add, setAdd] = useState(false);
  const load = () => get<{ cards: Card[] }>('/api/cards').then((x) => { setCards(x.cards); return x.cards; }).catch((e) => { errorToast(e); return [] as Card[]; });
  useEffect(() => { void load().then((x) => { const c = open && x.find((y) => y.id === open); if (c) setShow(c); }); }, []);
  return (
    <Screen onRefresh={load} max={960}>
      <Header title={t('cards.title')} back="/" actions={<IconButton icon="plus" label={t('cards.add')} onPress={() => setAdd(true)} />} />
      {!cards ? <Spinner center /> : !cards.length ? <Empty icon="card" title={t('cards.title')} action={<Button variant="primary" onPress={() => setAdd(true)}>{t('cards.add')}</Button>}>{t('cards.empty')}</Empty> : (
        <Row wrap gap={12}>{cards.map((c) => { const ink = inkOn(c.color); return <Press key={c.id} onPress={() => setShow(c)} accessibilityLabel={c.name} style={{ width: wide ? '32%' : '48%', aspectRatio: 1.586, borderRadius: r.md, backgroundColor: c.color, padding: 16, justifyContent: 'space-between' }}><T size="lg" w={500} color={ink} lines={2}>{c.name}</T><T size="sm" color={ink} lines={1} num>{c.note || c.code}</T></Press>; })}</Row>
      )}
      {show && <Show card={show} onClose={() => setShow(null)} onDelete={async () => { if (!(await confirm(`${show.name}: ${t('common.delete')}?`, { danger: true }))) return; try { await del(`/api/cards/${show.id}`); setShow(null); void load(); } catch (e) { errorToast(e); } }} />}
      {add && <CardForm onClose={() => setAdd(false)} onSaved={() => { setAdd(false); void load(); }} />}
    </Screen>
  );
}
function Show({ card, onClose, onDelete }: { card: Card; onClose: () => void; onDelete: () => void }) {
  useBright(true);
  return (
    <Sheet open onClose={onClose} title={card.name} footer={<Button variant="danger" icon="trash" onPress={onDelete}>{t('common.delete')}</Button>}>
      <Col gap={16} style={{ alignItems: 'center', paddingVertical: 12 }}><Code kind={card.format} value={card.code} size={280} /><T size="lg" num selectable center>{card.code}</T>{!!card.note && <T tone="ink2" center>{card.note}</T>}</Col>
    </Sheet>
  );
}
function CardForm({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({ name: '', code: '', format: 'code128' as Card['format'], color: COLORS[0], note: '' });
  const [scan, setScan] = useState(false);
  const [busy, setBusy] = useState(false);
  const ok = !!f.code && !!renderCode(f.format, f.code);
  const save = async () => { setBusy(true); try { await post('/api/cards', { ...f, name: f.name.trim() }); onSaved(); } catch (e) { errorToast(e); setBusy(false); } };
  return (
    <>
      <Sheet open onClose={onClose} title={t('cards.add')} footer={<Button variant="primary" full busy={busy} disabled={!f.name.trim() || !ok} onPress={save}>{t('common.save')}</Button>}>
        <Button icon="scan" full variant={f.code ? 'plain' : 'primary'} onPress={() => setScan(true)}>{t('cards.scan')}</Button>
        <Field label={t('cards.name')}><Input value={f.name} onChangeText={(name) => setF({ ...f, name })} maxLength={60} /></Field>
        <Field label={t('cards.code')}><Input value={f.code} onChangeText={(v) => setF({ ...f, code: v.trim() })} autoCapitalize="none" autoCorrect={false} /></Field>
        <Field label={t('cards.format')}><Segmented label={t('cards.format')} value={f.format} onChange={(format) => setF({ ...f, format })} options={[{ value: 'code128', label: 'Code 128' }, { value: 'ean13', label: 'EAN-13' }, { value: 'qr', label: 'QR' }]} /></Field>
        <Field label={t('cards.color')}><ColorPick value={f.color} onChange={(color) => setF({ ...f, color })} /></Field>
        <Field label={t('cards.note')}><Input value={f.note} onChangeText={(note) => setF({ ...f, note })} maxLength={120} /></Field>
        {!!f.code && (ok ? <View style={{ alignItems: 'center' }}><Code kind={f.format} value={f.code} size={180} /></View> : <T size="sm" tone="danger">{L('Der Code passt nicht zum Format.', 'The code does not fit this format.')}</T>)}
      </Sheet>
      {scan && <ScanSheet onClose={() => setScan(false)} onCode={(code, k) => { setScan(false); setF({ ...f, code, format: /qr/i.test(k) ? 'qr' : /ean[-_]?13/i.test(k) ? 'ean13' : 'code128' }); }} />}
    </>
  );
}
