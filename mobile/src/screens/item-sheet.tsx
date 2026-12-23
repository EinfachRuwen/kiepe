import { useMemo, useState } from 'react';
import { Image } from 'expo-image';
import { categoryName, errorToast, getMatcher, itemIcon, itemIconKind, learn, realCatalogId, removeItem, updateItem, useStore, type Item } from '@web/store';
import { runIconReset } from '@web/lib/iconreset';
import { pricesOf, useKnownPrices } from '@web/lib/prices';
import { getLang, t } from '@web/i18n';
import { rt } from '@web/recipes/i18n';
import { applyQty, hasOpt, hasQty, suggestSpecs, toggleOpt } from '@shared/specs';
import { stepSpec } from '@shared/quantity';
import { api, remote } from '@/platform/api';
import { aiIconUpload } from '@/platform/aiimage';
import { formatMoney, parseMoney } from '@/platform/device';
import type { Upload } from '@/platform/files';
import { prepareImage } from '@/platform/image';
import { pickPhotos, takePhoto } from '@/features/pick';
import { go } from '@/features/nav';
import { L } from '@/features/text';
import { Button, Chip, Col, DateField, Field, Glyph, Icon, IconPicker, Input, Line, Link, Press, Row, Segmented, Select, Sheet, Stepper, T } from '@/ui';
import { AiImageButton } from './ai-image';

export function ItemSheet({ listId, item, kind, onClose }: { listId: string; item: Item; kind: string; onClose: () => void }) {
  const categories = useStore((s) => s.catalog.categories);
  const [name, setName] = useState(item.name);
  const [spec, setSpec] = useState(item.spec ?? '');
  const [icon, setIcon] = useState(itemIcon(item) ?? 'basket');
  const [iconChoice, setIconChoice] = useState<'manual' | 'auto' | null>(null); // null: nicht angefasst
  const [category, setCategory] = useState(item.category ?? 'other');
  const plain = (c: number) => formatMoney(c, 'EUR', getLang()).replace(/[^\d,.]/g, '');
  const [price, setPrice] = useState(item.priceCents ? plain(item.priceCents) : '');
  const paid = pricesOf(useKnownPrices(), item);
  const [due, setDue] = useState(item.dueDate ?? '');
  const [recur, setRecur] = useState(item.recurDays ? String(item.recurDays) : '');
  const [stock, setStock] = useState(item.stock ?? 2);
  const [photoId, setPhotoId] = useState(item.photoId);
  const [catalogId, setCatalogId] = useState(item.catalogId);
  const [pickIcon, setPickIcon] = useState(false);
  const [match, setMatch] = useState(false);
  const [rematch, setRematch] = useState('');
  const [busy, setBusy] = useState(false);
  const sug = useMemo(() => suggestSpecs(name || item.name, category), [name, category]);
  const matches = useMemo(() => (rematch ? getMatcher().search(rematch, 8) : []), [rematch]);
  const title = name.trim() || item.name;

  const save = async () => {
    setBusy(true);
    try {
      const changes: Partial<Item> = {
        name: title, spec: spec.trim(), category, ...(iconChoice ? { icon, iconManual: iconChoice === 'manual' } : {}), priceCents: price ? parseMoney(price) : null,
        dueDate: due || null, recurDays: recur ? Math.max(1, parseInt(recur, 10)) : null, photoId, catalogId, ...(kind === 'pantry' ? { stock } : {}),
      };
      await updateItem(listId, item.id, changes);
      if (catalogId && catalogId !== item.catalogId) await learn(item.name, { catalogId });
      else if (!catalogId && (iconChoice === 'manual' || category !== item.category || name !== item.name)) await learn(item.name, { name: changes.name, icon, category });
      onClose();
    } catch (e) { errorToast(e); } finally { setBusy(false); }
  };
  const upload = async (file: Upload | null | undefined) => {
    if (!file) return;
    setBusy(true);
    try {
      const small = await prepareImage(file, 1280);
      if (!small) throw new Error(L('Das Bild lässt sich nicht lesen.', 'The image can’t be read.'));
      setPhotoId((await api<{ id: string }>('POST', '/api/photos', small)).id);
    } catch (e) { errorToast(e); } finally { setBusy(false); }
  };
  const aiIcon = async (img: Upload) => {
    const label = title.slice(0, 60);
    const up = await aiIconUpload(img);
    const r = await api<{ id: string }>('POST', '/api/icons', { label, forName: label, base64: up.base64, mime: up.mime, ai: true });
    setIcon(r.id); setIconChoice('manual'); setPickIcon(false);
  };
  return (
    <Sheet open onClose={onClose} title={item.name} footer={(
      <Row between gap={8}>
        <Button variant="danger" icon="trash" onPress={async () => { onClose(); await removeItem(listId, item.id).catch(errorToast); }}>{t('item.delete')}</Button>
        <Button variant="primary" busy={busy} onPress={save}>{t('item.save')}</Button>
      </Row>
    )}>
      <Row gap={16} top>
        <Press onPress={() => setPickIcon(true)} accessibilityLabel={t('item.icon')} style={{ paddingTop: 22 }}><Icon name={icon} size={64} /></Press>
        <Col flex gap={12}>
          <Field label={t('item.name')}><Input value={name} onChangeText={setName} maxLength={120} /></Field>
        </Col>
      </Row>
      <Field label={t('item.spec')}>
        <Row gap={4}><Input value={spec} onChangeText={setSpec} placeholder={t('item.specHint')} style={{ flex: 1 }} /><Stepper label={t('item.qty')} value="" minus={stepSpec(spec, -1) !== spec.trim()} onStep={(d) => setSpec(stepSpec(spec, d))} /></Row>
      </Field>
      {sug.qty.length > 0 && <Row wrap gap={8}>{sug.qty.map((q) => <Chip key={q} on={hasQty(spec, q)} onPress={() => setSpec(applyQty(spec, q))}>{q}</Chip>)}</Row>}
      {sug.opts.length > 0 && <Row wrap gap={8}>{sug.opts.map((o) => <Chip key={o} on={hasOpt(spec, o)} onPress={() => setSpec(toggleOpt(spec, o))}>{o}</Chip>)}</Row>}
      {kind === 'pantry' && <Field label={t('item.stock')}><Segmented label={t('item.stock')} value={String(stock)} onChange={(v) => setStock(Number(v))} options={[0, 1, 2, 3].map((s) => ({ value: String(s), label: t(`stock.${s}` as 'stock.0') }))} /></Field>}
      <Link onPress={() => { onClose(); go(`/recipes?uses=${encodeURIComponent(title)}`); }}>{rt('item.cookWith')}</Link>
      <Row gap={12} top>
        <Col flex><Field label={t('item.category')}><Select label={t('item.category')} value={category} onChange={setCategory} options={categories.map((c) => ({ value: c.id as string, label: categoryName(c.id), lead: <Icon name={c.icon} size={32} /> }))} /></Field></Col>
        <Col flex><Field label={t('item.price')}><Input value={price} onChangeText={setPrice} keyboardType="decimal-pad" placeholder={paid[0] ? plain(paid[0].c) : '0,00'} /></Field></Col>
      </Row>
      {paid.length > 0 && <T size="sm" tone="ink2" num>{L('Bezahlt: ', 'Paid: ')}{paid.map((p, i) => `${i ? ' · ' : ''}${formatMoney(p.c, 'EUR', getLang())}${p.s ? ` ${L('bei', 'at')} ${p.s}` : ''}${p.p && p.p.toLowerCase() !== item.name.toLowerCase() ? ` (${p.p})` : ''}`).join('')}</T>}
      <Row gap={12} top>
        <Col flex><Field label={t('item.due')}><DateField label={t('item.due')} value={due} onChange={setDue} /></Field></Col>
        <Col flex><Field label={t('item.recur')}><Input value={recur} onChangeText={(v) => setRecur(v.replace(/\D/g, ''))} keyboardType="number-pad" placeholder="7" /></Field></Col>
      </Row>
      <Field label={t('item.photo')}>
        {photoId ? (
          <Col gap={8}><Image source={{ ...remote(`/api/photos/${photoId}`), cacheKey: `photo-${photoId}` }} style={{ width: '100%', height: 200, borderRadius: 12 }} contentFit="cover" accessibilityLabel={item.name} /><Button variant="quiet" icon="trash" onPress={() => setPhotoId(null)}>{t('item.removePhoto')}</Button></Col>
        ) : (
          <Row wrap gap={4}>
            <Button icon="camera" onPress={async () => upload(await takePhoto())}>{L('Aufnehmen', 'Take photo')}</Button>
            <Button icon="image" onPress={async () => upload((await pickPhotos())[0])}>{L('Aus Fotos', 'From photos')}</Button>
            <AiImageButton kind="photo" subject={[title, spec].filter(Boolean).join(', ')} onImage={upload} />
          </Row>
        )}
      </Field>
      <Col>
        <Line lead="search" title={t('item.recognize')} sub={catalogId ? `${t('item.matchedAs')} ${getMatcher().get(catalogId)?.de ?? catalogId}` : undefined} end={<Glyph name={match ? 'up' : 'chevron'} size={18} />} last onPress={() => setMatch(!match)} />
        {match && (
          <Col gap={8}>
            <Input value={rematch} onChangeText={setRematch} placeholder={t('common.search')} autoCorrect={false} />
            <Col>{matches.map((m) => <Line key={m.item.id} lead={<Icon name={m.item.i} size={32} />} title={m.item.de} end={categoryName(m.item.c)} current={m.item.id === catalogId} onPress={() => { setCatalogId(realCatalogId(m.item.id)); setIcon(m.item.i); setIconChoice('auto'); setCategory(m.item.c); }} />)}</Col>
            <T size="sm" tone="ink3">{t('item.learn')}</T>
          </Col>
        )}
      </Col>
      {itemIconKind(item) !== 'auto' && <Col><Button variant="quiet" onPress={async () => { try { await runIconReset({ itemIds: [item.id], includeUncertain: true, includeManual: true }); onClose(); } catch (e) { errorToast(e); } }}>{t('iconreset.item')}</Button><T size="sm" tone="ink3" center>{t('iconreset.itemHint')}</T></Col>}
      <IconPicker open={pickIcon} onClose={() => setPickIcon(false)} value={icon} onPick={(k) => { setIcon(k); setIconChoice('manual'); setPickIcon(false); }} footer={<AiImageButton kind="icon" subject={title} label={t('aiimg.icon')} onImage={aiIcon} />} />
    </Sheet>
  );
}
