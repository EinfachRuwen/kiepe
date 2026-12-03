import type { ComponentChildren } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { extraIcons, picIcons, iconStyle, allIcons, useStore, setState, catalogItem, itemIcon, itemIconKind } from './store';
import { useIngredientImage } from './lib/ingimg';
import { photoLookupName } from './lib/itemphoto';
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

/** Einfache Strich-Symbole für die Oberfläche (eigene, 24px, currentColor). */
const GLYPHS: Record<string, string> = {
  plus: 'M12 5v14M5 12h14',
  home: 'M4 11l8-7 8 7M6 9.5V20h12V9.5M10 20v-6h4v6',
  close: 'M6 6l12 12M18 6 6 18',
  mic: 'M12 3a3 3 0 0 1 3 3v6a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM5 11a7 7 0 0 0 14 0M12 18v3',
  scan: 'M4 7V5a1 1 0 0 1 1-1h2M17 4h2a1 1 0 0 1 1 1v2M20 17v2a1 1 0 0 1-1 1h-2M7 20H5a1 1 0 0 1-1-1v-2M7 8v8M10 8v8M13 8v8M16.5 8v8',
  paste: 'M9 4h6v3H9zM7 5H6a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1h-1M9 12h6M9 16h4',
  bell: 'M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15zM10 20a2 2 0 0 0 4 0',
  share: 'M12 15V3M8 7l4-4 4 4M7 10H6a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-9a1 1 0 0 0-1-1h-1',
  gear: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1A2 2 0 1 1 4.3 17l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1A2 2 0 1 1 7 4.3l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1A2 2 0 1 1 19.7 7l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
  history: 'M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 7v5l3 2',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  up: 'M12 19V5M6 11l6-6 6 6',
  down: 'M12 5v14M6 13l6 6 6-6',
  back: 'M15 6l-6 6 6 6',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
  book: 'M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2zM4 21a2 2 0 0 1 2-2h13',
  calendar: 'M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM4 10h16M8 3v4M16 3v4',
  card: 'M3 7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM3 10h18M7 15h4',
  chart: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  shield: 'M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6z',
  camera: 'M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1zM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
  trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
  copy: 'M8 8h11v11H8zM5 16V5h11',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4',
  download: 'M12 4v11M7 10l5 5 5-5M5 20h14',
  upload: 'M12 20V9M7 14l5-5 5 5M5 4h14',
  undo: 'M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11',
  chevron: 'M6 9l6 6 6-6',
  qr: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 14h2v2h-2zM14 18h2v2h-2zM18 18h2v2h-2z',
  store: 'M4 9l1.5-5h13L20 9M4 9a2.5 2.5 0 0 0 5 0 2.5 2.5 0 0 0 6 0 2.5 2.5 0 0 0 5 0M5 12v8h14v-8M10 20v-5h4v5',
  key: 'M14 10a4 4 0 1 0-3.9 4L11 15v2h2v2h2v-2.5l3-3M8.5 10h.01',
  keyboard: 'M3 7h18a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1zM6 11h.01M10 11h.01M14 11h.01M18 11h.01M7 14.5h10',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c0-4 4-6 8-6s8 2 8 6',
  users: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20c0-3.5 3-5.5 6.5-5.5s6.5 2 6.5 5.5M16 4.5a3.5 3.5 0 0 1 0 6.5M18 14.8c2.2.6 3.5 2.4 3.5 5.2',
  heart: 'M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7a4.3 4.3 0 0 1 7.5 2.8C19.5 15.4 12 20 12 20z',
  star: 'M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.8l-5.2 2.8 1-5.8-4.3-4.1 5.9-.9z',
  clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2',
  timer: 'M12 21a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM12 9v4l2.5 1.5M10 2h4M19 5l1.5-1.5',
  play: 'M7 5v14l12-7z',
  pause: 'M8 5v14M16 5v14',
  minus: 'M5 12h14',
  link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
  file: 'M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8zM14 3v5h5M9 13h6M9 17h6',
  printer: 'M7 9V3h10v6M7 17H5a1 1 0 0 1-1-1v-6a1 1 0 0 1 1-1h14a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-2M7 14h10v7H7z',
  folder: 'M3 6a1 1 0 0 1 1-1h5l2 2h9a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z',
  tag: 'M3 12V4a1 1 0 0 1 1-1h8l9 9-9 9zM8 8h.01',
  pot: 'M4 10h16v6a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4zM2 10h20M9 6c0-1 1-1.5 1-2.5M14 6c0-1 1-1.5 1-2.5',
  edit: 'M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4',
  image: 'M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM3 16l5-5 4 4 3-3 6 6M15.5 9.5h.01',
  volume: 'M4 9h4l5-4v14l-5-4H4zM16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12',
  sort: 'M7 4v16M4 17l3 3 3-3M17 20V4M14 7l3-3 3 3',
  grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  rows: 'M4 6h16M4 12h16M4 18h16',
  forward: 'M9 6l6 6-6 6',
  scale: 'M12 3v18M5 7h14M5 7l-3 7a3.5 3.5 0 0 0 6 0zM19 7l-3 7a3.5 3.5 0 0 0 6 0z',
  globe: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM3 12h18M12 3c2.5 2.5 3.8 5.5 3.8 9s-1.3 6.5-3.8 9c-2.5-2.5-3.8-5.5-3.8-9S9.5 5.5 12 3z',
  move: 'M5 12h14M15 8l4 4-4 4M4 5v14',
  thermo: 'M10 14V5a2 2 0 1 1 4 0v9a4 4 0 1 1-4 0zM12 11v6',
  basket: 'M3 10h18l-2 10H5zM8 10l4-6 4 6',
  sparkles: 'M12 3l1.8 4.2L18 9l-4.2 1.8L12 15l-1.8-4.2L6 9l4.2-1.8z',
};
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
