// Auswahl des Designs mit kleiner Vorschau je Design (Farben, Form, Schrift im Kleinen).
import { DESIGNS, getA11y, setA11y, setDesign, useDesign, type Design, type TextSize } from '../designs';
import { Field, Segmented, Switch } from '../ui';
import { t } from '../i18n';

const PREVIEW: Record<Design, { bg: string; card: string; ink: string; on: string; onInk: string; r: number; font: string; bar: string }> = {
  kiepe: { bg: '#f3efe6', card: '#fbf9f4', ink: '#221c15', on: '#2f6b4f', onInk: '#fff', r: 7, font: "'Schibsted Grotesk', sans-serif", bar: '#c9a46a' },
  apple: { bg: '#f2f2f7', card: '#ffffff', ink: '#000', on: '#007aff', onInk: '#fff', r: 9, font: '-apple-system, BlinkMacSystemFont, system-ui, sans-serif', bar: 'rgb(255 255 255 / 0.8)' },
  klar: { bg: '#f5f5f3', card: '#fcfcfb', ink: '#141414', on: '#141414', onInk: '#fcfcfb', r: 1, font: "'Schibsted Grotesk', sans-serif", bar: '#141414' },
  markt: { bg: '#fff6e5', card: '#fffcf6', ink: '#2b1d14', on: '#f4c7a8', onInk: '#5a2a10', r: 12, font: "'Vollkorn', Georgia, serif", bar: '#c33a1f' },
};
const MARKT_TILES = ['#f4c7a8', '#cfe6b8', '#f6e3a1'];

export function DesignPicker() {
  const current = useDesign();
  // Mit nur einem Design gibt es nichts zu wählen: der Hinweis genügt
  if (DESIGNS.length < 2) return <p class="hint">{t('design.revising')}</p>;
  return (
    <>
    <div class="design-picker" role="radiogroup" aria-label={t('settings.design')}>
      {DESIGNS.map((d) => {
        const p = PREVIEW[d];
        return (
          <button type="button" role="radio" aria-checked={current === d} class={`design-opt ${current === d ? 'is-on' : ''}`} onClick={() => setDesign(d)}>
            <span class="design-prev" aria-hidden="true" style={{ background: p.bg, color: p.ink, fontFamily: p.font, borderRadius: `${p.r + 4}px` }}>
              <span class="design-prev-title">Einkauf</span>
              <span class="design-prev-tiles">
                {[0, 1, 2].map((i) => <span style={{ background: d === 'markt' ? MARKT_TILES[i] : i < 2 ? p.on : p.card, color: i < 2 ? p.onInk : p.ink, borderRadius: `${p.r}px`, boxShadow: d === 'apple' && i < 2 ? `inset 0 0 0 2px ${p.on}` : d === 'klar' ? `inset 0 0 0 1px ${p.ink}` : 'none', ...(d === 'apple' && i < 2 ? { background: p.card } : {}) }} />)}
              </span>
              <span class="design-prev-bar" style={{ background: p.bar, borderRadius: d === 'apple' ? '999px' : d === 'markt' ? '8px 8px 0 0' : '0', height: d === 'klar' ? '2px' : undefined }} />
            </span>
            <span class="design-name">{t(`design.${d}` as 'design.kiepe')}</span>
            <span class="design-desc">{t(`design.${d}.hint` as 'design.kiepe.hint')}</span>
          </button>
        );
      })}
    </div>
    <p class="hint">{t('design.revising')}</p>
    </>
  );
}

/** Schriftgröße und hoher Kontrast für dieses Gerät. */
export function A11yOptions() {
  useDesign();
  const a = getA11y();
  return (
    <>
      <Field label={t('a11y.size')}>
        <Segmented label={t('a11y.size')} value={a.size} onChange={(v) => setA11y({ size: v as TextSize })} options={[{ value: 'm', label: 'A' }, { value: 'l', label: 'A+' }, { value: 'xl', label: 'A++' }, { value: 'xxl', label: 'A+++' }]} />
      </Field>
      <Switch checked={a.contrast} onChange={(v) => setA11y({ contrast: v })} label={t('a11y.contrast')} hint={t('a11y.contrastHint')} />
    </>
  );
}
