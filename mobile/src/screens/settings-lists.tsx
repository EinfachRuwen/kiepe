// Einstellungen → Listen: Läden mit Laufweg, eigene Bilder, Gelerntes
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Image } from 'expo-image';
import { categoryName, errorToast, toast, useStore } from '@web/store';
import { t } from '@web/i18n';
import { STORE_TEMPLATES, templateForName, templateOrder } from '@shared/storeTemplates';
import { del, get, patch, post, remote } from '@/platform/api';
import { aiIconUpload } from '@/platform/aiimage';
import { prepareIcon, type IconUpload } from '@/platform/imageIcon';
import { pickPhotos } from '@/features/pick';
import { Button, Col, Field, Icon, IconButton, Input, Line, Row, SectionTitle, Select, Sheet, Switch, T, buzz, confirm } from '@/ui';
import { AiImageButton } from './ai-image';
import { NearStore } from './near-store';

interface Store { id: string; name: string; sectionOrder: string[]; learnedOrder?: string[]; learn?: boolean; observations?: number }
export function Stores() {
  const categories = useStore((s) => s.catalog.categories);
  const [stores, setStores] = useState<Store[]>([]);
  const [name, setName] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const load = () => get<{ stores: Store[] }>('/api/stores').then((r) => setStores(r.stores)).catch(errorToast);
  useEffect(() => { void load(); }, []);
  const change = (id: string, p: Partial<Store>) => setStores((x) => x.map((s) => (s.id === id ? { ...s, ...p } : s)));
  // Gezeigt wird, was gilt: die gelernte Reihenfolge, wenn Lernen an ist und es schon etwas gibt
  const orderOf = (s: Store) => { const own = s.learn && s.observations && s.learnedOrder?.length ? s.learnedOrder : s.sectionOrder; return [...new Set([...own.filter((c) => categories.some((x) => x.id === c)), ...categories.map((c) => c.id)])]; };
  const setOrder = (id: string, o: string[]) => { change(id, { sectionOrder: o, learnedOrder: o, observations: 0 }); return patch(`/api/stores/${id}`, { sectionOrder: o }); };
  const add = async () => {
    if (!name.trim()) return;
    const r = await post<{ id: string; template: string | null }>('/api/stores', { name: name.trim() }).catch(errorToast);
    if (!r) return;
    const tpl = STORE_TEMPLATES.find((x) => x.id === r.template); if (tpl) toast(t('store.templateApplied', { name: tpl.de }));
    setName(''); await load(); setOpen(r.id);
  };
  const s = stores.find((x) => x.id === open);
  const order = s ? orderOf(s) : [];
  const move = (i: number, d: number) => { const o = [...order]; [o[i], o[i + d]] = [o[i + d], o[i]]; buzz.tap(); void setOrder(s!.id, o).catch(errorToast); };
  return (
    <Col gap={12}>
      <SectionTitle>{t('settings.stores')}</SectionTitle>
      <T size="sm" tone="ink2">{t('settings.storesHint')}</T>
      {stores.length > 0 && <Col>{stores.map((x, i) => <Line key={x.id} lead="store" title={x.name} chevron last={i === stores.length - 1} onPress={() => setOpen(x.id)} />)}</Col>}
      <Row gap={8}><View style={{ flex: 1 }}><Input value={name} onChangeText={setName} maxLength={60} placeholder={t('settings.newStore')} accessibilityLabel={t('settings.newStore')} returnKeyType="done" onSubmitEditing={() => void add()} /></View><Button icon="plus" disabled={!name.trim()} onPress={add}>{t('common.add')}</Button></Row>
      {!!name.trim() && !!templateForName(name) && <T size="sm" tone="ink2">{t('store.templateDetected', { name: templateForName(name)!.de })}</T>}
      {s && (
        <Sheet open onClose={() => setOpen(null)} title={s.name}>
          <Switch label={t('store.learn')} hint={`${t('store.learnHint')} ${s.observations ? t('store.observations', { n: s.observations }) : t('store.notYet')}`} checked={s.learn !== false} onChange={(v) => { change(s.id, { learn: v }); void patch(`/api/stores/${s.id}`, { learn: v }).then(load, errorToast); }} />
          {!!s.observations && <Button variant="quiet" onPress={() => void del(`/api/stores/${s.id}/learned`).then(load, errorToast)}>{t('store.reset')}</Button>}
          <Field label={t('store.template')} hint={t('store.templateHint')}><Select label={t('store.template')} value="" placeholder={t('store.templatePick')} options={STORE_TEMPLATES.map((x) => ({ value: x.id as string, label: `${x.de} · ${x.hint}` }))} onChange={async (v) => {
            const tpl = STORE_TEMPLATES.find((x) => x.id === v); if (!tpl) return;
            try { await setOrder(s.id, templateOrder(tpl, categories.map((c) => c.id))); await del(`/api/stores/${s.id}/learned`).catch(() => undefined); toast(t('store.templateApplied', { name: tpl.de })); await load(); } catch (e) { errorToast(e); }
          }} /></Field>
          <Col>{order.map((c, i) => <Row key={c} gap={12} style={{ minHeight: 48 }}><Icon name={categories.find((x) => x.id === c)?.icon ?? 'basket'} size={28} /><T style={{ flex: 1 }}>{categoryName(c)}</T><IconButton icon="up" label={`${categoryName(c)}: ${t('common.up')}`} disabled={i === 0} onPress={() => move(i, -1)} /><IconButton icon="down" label={`${categoryName(c)}: ${t('common.down')}`} disabled={i === order.length - 1} onPress={() => move(i, 1)} /></Row>)}</Col>
          <NearStore store={s} />
          <Button variant="danger" icon="trash" onPress={async () => { if (!(await confirm(`${s.name}: ${t('common.delete')}?`, { danger: true }))) return; await del(`/api/stores/${s.id}`).catch(errorToast); setOpen(null); void load(); }}>{t('common.delete')}</Button>
        </Sheet>
      )}
    </Col>
  );
}

interface MyIcon { id: string; label: string; forItem: string | null; bytes: number }
export function CustomIcons() {
  const [icons, setIcons] = useState<MyIcon[]>([]);
  const [name, setName] = useState('');
  const [prep, setPrep] = useState<IconUpload | null>(null);
  const [ai, setAi] = useState(false);
  const [busy, setBusy] = useState(false);
  const load = () => get<{ icons: MyIcon[] }>('/api/icons').then((r) => setIcons(r.icons)).catch(() => undefined);
  useEffect(() => { void load(); }, []);
  const save = async () => {
    if (!prep || !name.trim()) return;
    setBusy(true);
    try { await post('/api/icons', { label: name.trim(), forName: name.trim(), svg: prep.svg, base64: prep.base64, mime: prep.mime, ai: ai || undefined }); setPrep(null); setName(''); toast(t('icons.saved')); void load(); } catch (e) { errorToast(e); } finally { setBusy(false); }
  };
  return (
    <Col gap={12}>
      <SectionTitle>{t('icons.title')}</SectionTitle>
      <T size="sm" tone="ink2">{t('icons.hint')}</T>
      <Input value={name} maxLength={60} onChangeText={setName} placeholder={t('icons.forItem')} accessibilityLabel={t('icons.forItem')} />
      {prep ? <Row gap={12}><Image source={{ uri: prep.preview }} style={{ width: 64, height: 64 }} contentFit="contain" /><Button variant="primary" busy={busy} disabled={!name.trim()} onPress={save}>{t('icons.add')}</Button><IconButton icon="close" label={t('common.cancel')} onPress={() => setPrep(null)} /></Row> : (
        <Row gap={8} wrap><Button icon="image" onPress={async () => { try { const [f] = await pickPhotos(); if (f) { setPrep(await prepareIcon(f)); setAi(false); } } catch (e) { errorToast(e); } }}>{t('item.photo')}</Button><AiImageButton kind="icon" subject={name} label={t('aiimg.icon')} onImage={async (u) => { setPrep(await aiIconUpload(u)); setAi(true); }} /></Row>
      )}
      <Col>{icons.map((i) => <Line key={i.id} lead={<Image source={remote(`/api/icons/${i.id}`)} style={{ width: 36, height: 36 }} contentFit="contain" />} title={i.label} sub={`${Math.max(1, Math.round(i.bytes / 1000))} KB`} end={<IconButton icon="trash" label={`${i.label}: ${t('common.delete')}`} onPress={async () => { if (await confirm(t('icons.confirmDelete'), { danger: true })) { await del(`/api/icons/${i.id}`).catch(errorToast); void load(); } }} />} />)}</Col>
    </Col>
  );
}
export function Learned() {
  const [terms, setTerms] = useState<Array<{ term: string; catalog_id: string | null; name: string | null }>>([]);
  const load = () => get('/api/learned').then((r) => setTerms(r.terms)).catch(() => undefined);
  useEffect(() => { void load(); }, []);
  if (!terms.length) return null;
  return <Col gap={8}><SectionTitle>{t('settings.learned')}</SectionTitle><T size="sm" tone="ink2">{t('settings.learnedHint')}</T><Col>{terms.slice(0, 50).map((x) => <Line key={x.term} title={`„${x.term}“ → ${x.catalog_id ?? x.name ?? '–'}`} end={<IconButton icon="close" label={t('common.remove')} onPress={() => void del(`/api/learned/${encodeURIComponent(x.term)}`).then(load, errorToast)} />} />)}</Col></Col>;
}
