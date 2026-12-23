import type { ComponentChildren } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { extraIcons, picIcons, iconStyle, allIcons, useStore, setState, catalogItem, itemIcon, itemIconKind } from './store';
import { useIngredientImage } from './lib/ingimg';
import { photoLookupName } from './lib/itemphoto';
import { GLYPHS } from './lib/glyphs';
import { t } from './i18n';
import { normalize } from '../../shared/normalize';

/** Icon aus dem Sprite. Zusatz-Icons liegen in einem zweiten, nachgeladenen Sprite. */
export function Icon({ name, size = 40, label }: { name: string | null | undefined; size?: number; label?: string }) {
  let key = name || 'basket';
  if (key.startsWith('ci_')) return <img class="icon" src={`/api/icons/${key}`} width={size} height={size} alt={label ?? ''} loading="lazy" decoding="async" draggable={false} />;
  const classic = picIcons[key];
  if (classic && iconStyle === 'klassisch') key = classic;
  else if (classic) return <img class="icon" src={`/i/${key}.webp`} width={size} height={size} alt={label ?? ''} loading="lazy" decoding="async" draggable={false} />;
  const file = extraIcons.has(key) ? '/icons-extra.svg' : '/icons.svg';
  return (
    <svg class="icon" width={size} height={size} aria-hidden={label ? undefined : 'true'} role={label ? 'img' : undefined} aria-label={label}>
      <use href={`${file}#${key}`} />
    </svg>
  );
}

/**
 * Bild eines Artikels: im Stil „Fotos“ das freigestellte Zutatenfoto (Katalogname), sonst oder ohne Treffer das Icon.
 * Von Hand gewählte Icons bleiben unverändert.
 */
export function ItemPic({ item, size = 72 }: { item: { name: string; icon: string | null; iconManual?: number | boolean | null; catalogId: string | null }; size?: number }) {
  const ingImg = useIngredientImage();
  const icon = itemIcon(item);
  const lookup = photoLookupName(iconStyle, itemIconKind(item), { name: item.name, catalogId: item.catalogId, catalogDe: catalogItem(item.catalogId)?.de, hasIcon: !!icon && icon !== 'basket' });
  const photo = lookup ? ingImg(lookup) : null;
  return photo
    ? <img class="icon ing-photo" src={photo} width={size} height={size} alt="" loading="lazy" decoding="async" draggable={false} />
    : <Icon name={icon} size={size} />;
}

/** Strich-Symbol (24 px, currentColor), Formen in lib/glyphs.ts. */
export function Glyph({ name, size = 20 }: { name: keyof typeof GLYPHS | string; size?: number }) {
  return (
    <svg class="glyph" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width={name === 'more' ? 3 : 1.5} stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d={GLYPHS[name] ?? ''} />
    </svg>
  );
}

export function Button({ variant = 'plain', icon, children, ...rest }: { variant?: 'primary' | 'plain' | 'quiet' | 'danger'; icon?: string; type?: string; disabled?: boolean; onClick?: (e: MouseEvent) => void; class?: string; children?: ComponentChildren; title?: string }) {
  return (
    <button type="button" {...(rest as any)} class={`btn btn-${variant} ${rest.class ?? ''}`}>
      {icon && <Glyph name={icon} />}
      {children && <span>{children}</span>}
    </button>
  );
}

export function IconButton({ icon, label, onClick, active, ...rest }: { icon: string; label: string; onClick?: (e: MouseEvent) => void; active?: boolean; class?: string; disabled?: boolean }) {
  return (
    <button type="button" class={`icon-btn ${active ? 'is-active' : ''} ${rest.class ?? ''}`} aria-label={label} title={label} onClick={onClick} disabled={rest.disabled}>
      <Glyph name={icon} />
    </button>
  );
}

/** Modaler Dialog: auf dem Handy als Blatt von unten, am Desktop zentriert. */
export function Sheet({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: string; children: ComponentChildren; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} class={`sheet ${wide ? 'sheet-wide' : ''}`} onClose={onClose} onClick={(e) => { if (e.target === ref.current) onClose(); }} aria-label={title}>
      {open && (
        <div class="sheet-inner">
          <header class="sheet-head">
            <h2>{title}</h2>
            <IconButton icon="close" label={t('common.close')} onClick={onClose} />
          </header>
          <div class="sheet-body">{children}</div>
        </div>
      )}
    </dialog>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ComponentChildren }) {
  return (
    <label class="field">
      <span class="field-label">{label}</span>
      {children}
      {hint && <span class="field-hint">{hint}</span>}
    </label>
  );
}

export function Switch({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string }) {
  return (
    <label class="switch-row">
      <span>
        <span class="switch-label">{label}</span>
        {hint && <span class="field-hint">{hint}</span>}
      </span>
      <input type="checkbox" role="switch" class="switch" checked={checked} onChange={(e) => onChange((e.target as HTMLInputElement).checked)} />
    </label>
  );
}

export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: Array<{ value: T; label: string }>; onChange: (v: T) => void; label: string }) {
  return (
    <div class="segmented" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button type="button" role="radio" aria-checked={o.value === value} class={o.value === value ? 'is-on' : ''} onClick={() => onChange(o.value)}>{o.label}</button>
      ))}
    </div>
  );
}

export function Empty({ icon, title, children }: { icon: string; title: string; children?: ComponentChildren }) {
  return (
    <div class="empty">
      <Icon name={icon} size={64} />
      <h3>{title}</h3>
      {children && <div class="empty-body">{children}</div>}
    </div>
  );
}

export function Toasts() {
  const toasts = useStore((s) => s.toasts);
  return (
    <div class="toasts" role="status" aria-live="polite">
      {toasts.map((x) => (
        <div class="toast" key={x.id}>
          <span>{x.text}</span>
          {x.action && <button type="button" onClick={() => { x.action!.run(); setState({ toasts: [] }); }}>{x.action.label}</button>}
        </div>
      ))}
    </div>
  );
}

export function IconPicker({ value, onPick, query: initial = '' }: { value: string | null; onPick: (k: string) => void; query?: string }) {
  const [q, setQ] = useState(initial);
  const [mine, setMine] = useState<Array<{ id: string; label: string }>>([]);
  useEffect(() => { fetch('/api/icons', { headers: { accept: 'application/json' }, credentials: 'same-origin' }).then((r) => (r.ok ? r.json() : { icons: [] })).then((r) => setMine(r.icons ?? [])).catch(() => undefined); }, []);
  const list = useMemo(() => {
    const n = normalize(q).replace(/ /g, '-');
    const all = allIcons();
    const hits = n ? all.filter((k) => k.includes(n)) : all;
    return hits.slice(0, 240);
  }, [q]);
  return (
    <div class="icon-picker">
      <input class="input" type="search" placeholder={t('item.searchIcon')} value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)} />
      <div class="icon-grid" role="listbox">
        {mine.filter((m) => !q || normalize(m.label).includes(normalize(q))).map((m) => (
          <button type="button" role="option" aria-selected={m.id === value} class={m.id === value ? 'is-on' : ''} title={m.label} onClick={() => onPick(m.id)}>
            <Icon name={m.id} size={32} />
          </button>
        ))}
        {list.map((k) => (
          <button type="button" role="option" aria-selected={k === value} class={k === value ? 'is-on' : ''} title={k} onClick={() => onPick(k)}>
            <Icon name={k} size={32} />
          </button>
        ))}
      </div>
    </div>
  );
}

export function Spinner() {
  // Dauert das Laden ungewöhnlich lange, einen Ausweg zeigen statt endlos zu kreisen
  const [slow, setSlow] = useState(false);
  useEffect(() => { const id = setTimeout(() => setSlow(true), 12000); return () => clearTimeout(id); }, []);
  return (
    <>
      <span class="spinner" role="progressbar" aria-label={t('common.loading')} />
      {slow && <span class="spinner-slow">{t('spinner.slow')} <button type="button" class="link" onClick={() => location.reload()}>{t('crash.reload')}</button></span>}
    </>
  );
}

export async function copyText(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}

export function confirmDialog(text: string): boolean {
  return window.confirm(text);
}

export function relTime(ts: number, lang: string): string {
  const diff = (Date.now() - ts) / 1000;
  const rtf = new Intl.RelativeTimeFormat(lang, { numeric: 'auto' });
  if (diff < 60) return rtf.format(-Math.round(diff), 'second');
  if (diff < 3600) return rtf.format(-Math.round(diff / 60), 'minute');
  if (diff < 86400) return rtf.format(-Math.round(diff / 3600), 'hour');
  return rtf.format(-Math.round(diff / 86400), 'day');
}
