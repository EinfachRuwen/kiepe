import { useMemo, useState } from 'preact/hooks';
import { categoryName, realCatalogId, errorToast, getMatcher, itemIcon, itemIconKind, learn, removeItem, updateItem, useStore, type Item } from '../store';
import { runIconReset } from '../lib/iconreset';
import { t, getLang } from '../i18n';
import { Button, Field, Icon, IconButton, IconPicker, Sheet } from '../ui';
import { formatMoney, parseMoney, shrinkImage } from '../lib/device';
import { pricesOf, useKnownPrices } from '../lib/prices';
import { api } from '../api';
import { applyQty, hasOpt, hasQty, suggestSpecs, toggleOpt } from '../../../shared/specs';
import { stepSpec } from '../../../shared/quantity';
import { AiImageButton } from './AiImageButton';
import { aiIconUpload } from '../lib/aiimage';
import { navigate } from '../router';
import { rt } from '../recipes/i18n';

export function ItemSheet({ listId, item, kind, onClose }: { listId: string; item: Item; kind: string; onClose: () => void }) {
  const categories = useStore((s) => s.catalog.categories);
  const [name, setName] = useState(item.name);
  const [spec, setSpec] = useState(item.spec);
  const [icon, setIcon] = useState(itemIcon(item) ?? 'basket');
  const [iconChoice, setIconChoice] = useState<'manual' | 'auto' | null>(null); // null: Icon nicht angefasst, bleibt wie es ist
  const [category, setCategory] = useState(item.category ?? 'other');
  const [price, setPrice] = useState(item.priceCents ? formatMoney(item.priceCents, 'EUR', getLang()).replace(/[^\d,.]/g, '') : '');
  const paid = pricesOf(useKnownPrices(), item);
  const [due, setDue] = useState(item.dueDate ?? '');
  const [recur, setRecur] = useState(item.recurDays ? String(item.recurDays) : '');
  const [stock, setStock] = useState(item.stock ?? 2);
  const [photoId, setPhotoId] = useState(item.photoId);
  const [catalogId, setCatalogId] = useState(item.catalogId);
  const [pickIcon, setPickIcon] = useState(false);
  const [rematch, setRematch] = useState('');
  const [busy, setBusy] = useState(false);
  const sug = useMemo(() => suggestSpecs(name || item.name, category), [name, category]);
  const matches = useMemo(() => (rematch ? getMatcher().search(rematch, 8) : []), [rematch]);

  const save = async () => {
    setBusy(true);
    try {
      const changes: Partial<Item> = {
        name: name.trim() || item.name, spec, category,
        ...(iconChoice ? { icon, iconManual: iconChoice === 'manual' } : {}), priceCents: price ? parseMoney(price) : null,
        dueDate: due || null, recurDays: recur ? Math.max(1, parseInt(recur, 10)) : null, photoId, catalogId,
        ...(kind === 'pantry' ? { stock } : {}),
      };
      await updateItem(listId, item.id, changes);
      // eigene Zuordnung merken: Icon/Bereich für freie Artikel oder neue Katalogzuordnung
      if (catalogId && catalogId !== item.catalogId) await learn(item.name, { catalogId });
      else if (!catalogId && (iconChoice === 'manual' || category !== item.category || name !== item.name)) await learn(item.name, { name: changes.name, icon, category });
      onClose();
    } catch (e) { errorToast(e); } finally { setBusy(false); }
  };

  const upload = async (file: File) => {
    try {
      const blob = await shrinkImage(file);
      const r = await api<{ id: string }>('POST', '/api/photos', blob, { headers: { 'content-type': blob.type } });
      setPhotoId(r.id);
    } catch (e) { errorToast(e); }
  };

  /** KI-Icon: freistellen, als eigenes Icon für diesen Artikelnamen speichern und gleich auswählen. */
  const aiIcon = async ({ blob }: { blob: Blob }) => {
    const label = (name.trim() || item.name).slice(0, 60);
    const up = await aiIconUpload(blob);
    const r = await api<{ id: string }>('POST', '/api/icons', { label, forName: label, base64: up.base64, mime: up.mime, ai: true });
    setIcon(r.id); setIconChoice('manual'); setPickIcon(false);
  };
  const aiPhoto = async ({ blob }: { blob: Blob }) => {
    const small = await shrinkImage(new File([blob], 'ki-foto.jpg', { type: blob.type }));
    const r = await api<{ id: string }>('POST', '/api/photos', small, { headers: { 'content-type': small.type } });
    setPhotoId(r.id);
  };

  return (
    <Sheet open onClose={onClose} title={item.name}>
      <div class="item-sheet">
        <div class="item-sheet-top">
          <button type="button" class="icon-choose" onClick={() => setPickIcon(!pickIcon)} aria-label={t('item.icon')}><Icon name={icon} size={56} /></button>
          <div class="grow">
            <Field label={t('item.name')}><input class="input" value={name} onInput={(e) => setName((e.target as HTMLInputElement).value)} /></Field>
            <Field label={t('item.spec')} hint={t('item.specHint')}><input class="input" value={spec} placeholder={t('item.specHint')} onInput={(e) => setSpec((e.target as HTMLInputElement).value)} /></Field>
          </div>
        </div>
        <p class="item-cook"><a class="link" href={`/recipes?uses=${encodeURIComponent(name.trim() || item.name)}`} onClick={(e) => { e.preventDefault(); const n = name.trim() || item.name; onClose(); navigate(`/recipes?uses=${encodeURIComponent(n)}`); }}>{rt('item.cookWith')}</a></p>
        <div class="qty-step" role="group" aria-label={t('item.qty')}>
          <IconButton icon="minus" label={t('item.less', { name: item.name })} disabled={stepSpec(spec, -1) === spec.trim()} onClick={() => setSpec(stepSpec(spec, -1))} />
          <output aria-live="polite">{spec || '–'}</output>
          <IconButton icon="plus" label={t('item.moreQty', { name: item.name })} onClick={() => setSpec(stepSpec(spec, 1))} />
        </div>
        <div class="spec-sug" aria-label={t('item.specSuggest')}>
          <div class="spec-sug-label">{t('item.specQty')}</div>
          <div class="spec-sug-row">
            {sug.qty.map((q) => <button type="button" class={`spec-chip ${hasQty(spec, q) ? 'is-on' : ''}`} aria-pressed={hasQty(spec, q)} onClick={() => setSpec(applyQty(spec, q))}>{q}</button>)}
          </div>
          <div class="spec-sug-label">{t('item.specOpts')}</div>
          <div class="spec-sug-row">
            {sug.opts.map((o) => <button type="button" class={`spec-chip ${hasOpt(spec, o) ? 'is-on' : ''}`} aria-pressed={hasOpt(spec, o)} onClick={() => setSpec(toggleOpt(spec, o))}>{o}</button>)}
          </div>
          {spec && <button type="button" class="spec-clear" onClick={() => setSpec('')}>{t('item.specClear')}</button>}
        </div>
        {pickIcon && <IconPicker value={icon} query={name} onPick={(k) => { setIcon(k); setIconChoice('manual'); setPickIcon(false); }} />}
        {pickIcon && <div class="ai-img-row"><AiImageButton kind="icon" subject={name || item.name} label={t('aiimg.icon')} onImage={aiIcon} /></div>}
        {kind === 'pantry' && (
          <Field label={t('item.stock')}>
            <div class="segmented">
              {[0, 1, 2, 3].map((s) => <button type="button" aria-pressed={stock === s} class={stock === s ? 'is-on' : ''} onClick={() => setStock(s)}>{t(`stock.${s}` as any)}</button>)}
            </div>
          </Field>
        )}
        <div class="grid-2">
          <Field label={t('item.category')}>
            <select class="input" value={category} onChange={(e) => setCategory((e.target as HTMLSelectElement).value)}>
              {categories.map((c) => <option value={c.id}>{categoryName(c.id)}</option>)}
            </select>
          </Field>
          <Field label={t('item.price')}>
            <input class="input" inputMode="decimal" value={price} placeholder={paid[0] ? formatMoney(paid[0].c, 'EUR', getLang()).replace(/[^\d,.]/g, '') : '0,00'} onInput={(e) => setPrice((e.target as HTMLInputElement).value)} />
            {paid.length > 0 && (
              <small class="paid-hint">
                {getLang() === 'en' ? 'Paid: ' : 'Bezahlt: '}
                {paid.map((p, i) => <span key={i}>{i ? ' · ' : ''}{formatMoney(p.c, 'EUR', getLang())}{p.s ? ` ${getLang() === 'en' ? 'at' : 'bei'} ${p.s}` : ''}{p.p && p.p.toLowerCase() !== item.name.toLowerCase() ? ` (${p.p})` : ''}{i === 0 && paid.length > 1 && paid.some((x) => x.s) ? (getLang() === 'en' ? ' (cheapest)' : ' (am günstigsten)') : ''}</span>)}
              </small>
            )}
          </Field>
          <Field label={t('item.due')}><input class="input" type="date" value={due} onInput={(e) => setDue((e.target as HTMLInputElement).value)} /></Field>
          <Field label={t('item.recur')}><input class="input" inputMode="numeric" value={recur} placeholder="7" onInput={(e) => setRecur((e.target as HTMLInputElement).value.replace(/\D/g, ''))} /></Field>
        </div>
        <Field label={t('item.photo')}>
          {photoId ? (
            <div class="photo-row">
              <img class="item-photo" src={`/api/photos/${photoId}`} alt={item.name} loading="lazy" />
              <Button variant="quiet" icon="trash" onClick={() => setPhotoId(null)}>{t('item.removePhoto')}</Button>
            </div>
          ) : (
            <div class="row-actions">
              <label class="btn btn-plain file-btn">
                <span>{t('item.addPhoto')}</span>
                <input type="file" accept="image/*" capture="environment" onChange={(e) => { const f = (e.target as HTMLInputElement).files?.[0]; if (f) void upload(f); }} />
              </label>
              <AiImageButton kind="photo" subject={[name || item.name, spec].filter(Boolean).join(', ')} onImage={aiPhoto} />
            </div>
          )}
        </Field>
        <details class="rematch">
          <summary>{t('item.recognize')}{catalogId && <> · {t('item.matchedAs')} <strong>{getMatcher().get(catalogId)?.de ?? catalogId}</strong></>}</summary>
          <input class="input" type="search" placeholder={t('common.search')} value={rematch} onInput={(e) => setRematch((e.target as HTMLInputElement).value)} />
          <div class="rematch-list">
            {matches.map((m) => (
              <button type="button" class={`suggest-item ${m.item.id === catalogId ? 'is-active' : ''}`} onClick={() => { setCatalogId(realCatalogId(m.item.id)); setIcon(m.item.i); setIconChoice('auto'); setCategory(m.item.c); }}>
                <Icon name={m.item.i} size={28} /><span>{m.item.de}</span><small>{categoryName(m.item.c)}</small>
              </button>
            ))}
          </div>
          <p class="field-hint">{t('item.learn')}</p>
        </details>
        {itemIconKind(item) !== 'auto' && (
          <p class="field-hint"><Button variant="quiet" onClick={async () => { try { await runIconReset({ itemIds: [item.id], includeUncertain: true, includeManual: true }); onClose(); } catch (e) { errorToast(e); } }}>{t('iconreset.item')}</Button> {t('iconreset.itemHint')}</p>
        )}
        <div class="sheet-actions split">
          <Button variant="danger" icon="trash" onClick={async () => { await removeItem(listId, item.id).catch(errorToast); onClose(); }}>{t('item.delete')}</Button>
          <Button variant="primary" disabled={busy} onClick={save}>{t('item.save')}</Button>
        </div>
      </div>
    </Sheet>
  );
}
