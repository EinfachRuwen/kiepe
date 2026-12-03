// Kleine Bausteine der Rezept-Oberfläche.
import type { ComponentChildren } from 'preact';
import { useMemo, useState } from 'preact/hooks';
import { Glyph } from '../ui';
import { getLang } from '../i18n';
import { rt } from './i18n';
import { annotateStep, formatClock, formatMinutes, timerLabel as labelFrom } from '../../../shared/recipe/steps';
import { formatIngredient, type Ingredient } from '../../../shared/recipe/ingredient';
import { convertMeasure, formatMeasure, type UnitSystem } from '../../../shared/recipe/units';
import { startTimer } from './timers';
import { totalTime } from '../../../shared/recipe/model';
import { getLibrary } from './data';
import { fold } from '../../../shared/recipe/search';
import { Mise, type MiseSource } from './mise';

/** „[[Pizzateig]]“ wird zum Link auf das Rezept mit diesem Titel (falls vorhanden). */
export function LinkedText({ text }: { text: string }) {
  if (!text.includes('[[')) return <>{text}</>;
  const parts = text.split(/\[\[([^\]]+)\]\]/g);
  return <>{parts.map((p, i) => {
    if (i % 2 === 0) return p;
    const r = getLibrary()?.recipes.find((x) => fold(x.title) === fold(p)) ?? getLibrary()?.recipes.find((x) => fold(x.title).startsWith(fold(p)));
    return r ? <a class="r-link-recipe" href={`/recipes/${r.id}`}>{p}</a> : p;
  })}</>;
}

export const lang = (): 'de' | 'en' => (getLang() === 'en' ? 'en' : 'de');
export const mins = (m: number | null | undefined) => formatMinutes(m, lang()).replace(/\.(?=\s|$)/g, '');

/**
 * Rezeptfoto; ohne Foto das Mise-en-place-Bild aus den Zutaten (`recipe`), sonst eine ruhige Fläche mit dem Anfangsbuchstaben.
 */
export function RecipeImage({ src, title, recipe, class: cls = '', eager }: { src: string | null | undefined; title: string; recipe?: MiseSource; class?: string; eager?: boolean }) {
  const [broken, setBroken] = useState(false);
  if (src && !broken) {
    return <img class={`r-img ${cls}`} src={src} alt="" loading={eager ? 'eager' : 'lazy'} decoding="async" referrerpolicy="no-referrer" onError={() => setBroken(true)} />;
  }
  if (recipe) return <Mise recipe={{ ...recipe, title: recipe.title ?? title }} class={cls} />;
  const letter = (title.trim().match(/[\p{L}\p{N}]/u)?.[0] ?? '·').toUpperCase();
  return <span class={`r-img r-mise r-mise-empty ${cls}`} style={{ '--mise-h': 82 } as any} aria-hidden="true"><span>{letter}</span></span>;
}

export function Stars({ value, onChange, size = 18 }: { value: number; onChange?: (v: number) => void; size?: number }) {
  if (!onChange) {
    if (!value) return null;
    return <span class="stars" role="img" aria-label={rt('rating.label', { n: value })}>{[1, 2, 3, 4, 5].map((i) => <span class={i <= value ? 'on' : ''}><Glyph name="star" size={size} /></span>)}</span>;
  }
  return (
    <span class="stars stars-edit" role="radiogroup" aria-label={rt('rating.title')}>
      {[1, 2, 3, 4, 5].map((i) => (
        <button type="button" role="radio" aria-checked={value === i} aria-label={rt('rating.label', { n: i })} class={i <= value ? 'on' : ''} onClick={() => onChange(value === i ? 0 : i)}>
          <Glyph name="star" size={size} />
        </button>
      ))}
    </span>
  );
}

export function Stepper({ value, onChange, min = 1, max = 999, label }: { value: number; onChange: (v: number) => void; min?: number; max?: number; label: string }) {
  return (
    <span class="r-stepper" role="group" aria-label={label}>
      <button type="button" aria-label={`${label} −`} disabled={value <= min} onClick={() => onChange(Math.max(min, value > 12 ? value - 2 : value - 1))}><Glyph name="minus" size={18} /></button>
      <output aria-live="polite">{value}</output>
      <button type="button" aria-label={`${label} +`} disabled={value >= max} onClick={() => onChange(Math.min(max, value >= 12 ? value + 2 : value + 1))}><Glyph name="plus" size={18} /></button>
    </span>
  );
}

export function TimeFacts({ r, compact }: { r: { prepMin: number | null; cookMin: number | null; totalMin: number | null }; compact?: boolean }) {
  const total = totalTime(r);
  if (compact) return total ? <span class="r-fact"><Glyph name="clock" size={15} />{mins(total)}</span> : null;
  const parts: Array<[string, number]> = [];
  if (r.prepMin) parts.push([rt('time.prep'), r.prepMin]);
  if (r.cookMin) parts.push([rt('time.cook'), r.cookMin]);
  if (total && (parts.length !== 1 || total !== parts[0][1])) parts.push([rt('time.total'), total]);
  if (!parts.length) return null;
  return (
    <dl class="r-times">
      {parts.map(([k, v]) => <div><dt>{k}</dt><dd>{mins(v)}</dd></div>)}
    </dl>
  );
}

export function TagChip({ name, color, onClick, active }: { name: string; color?: string; onClick?: () => void; active?: boolean }) {
  const style = color ? ({ '--tag': color } as any) : undefined;
  const cls = `r-tag ${color ? 'has-color' : ''} ${active ? 'is-on' : ''}`;
  return onClick ? <button type="button" class={cls} style={style} aria-pressed={active} onClick={onClick}>{name}</button> : <span class={cls} style={style}>{name}</span>;
}

/** Schritt mit antippbaren Zeiten (Timer), Temperaturen (°C/°F), Mengen (umrechnen) und Zutaten (Menge zeigen). */
export function StepText({ text, ingredients, factor, system, timerLabel, recipeId, step, large }: {
  text: string; ingredients: Ingredient[]; factor: number; system: UnitSystem; timerLabel: string; recipeId?: string; step?: number; large?: boolean;
}) {
  const segs = useMemo(() => annotateStep(text, ingredients), [text, ingredients]);
  const [flip, setFlip] = useState<Record<number, boolean>>({});
  const [peek, setPeek] = useState<number | null>(null);
  const toggle = (i: number) => setFlip({ ...flip, [i]: !flip[i] });
  let pos = 0;
  const out: ComponentChildren[] = segs.map((s, i) => {
    pos += s.text.length;
    if (s.k === 'text') return <LinkedText text={s.text} />;
    if (s.k === 'timer') {
      // timerLabel ist der Rezepttitel; der Name kommt aus dem Text nach der Zeitangabe
      const full = `${labelFrom(text, pos, step ? rt('cook.step', { n: step }) : rt('timer.title'))} · ${timerLabel}`;
      const label = s.secondsMax ? `${formatClock(s.seconds)}–${formatClock(s.secondsMax)}` : formatClock(s.seconds);
      return (
        <button type="button" class="r-token r-timer" title={rt('timer.start')} onClick={() => startTimer(s.seconds, full, { recipeId, step })}>
          <Glyph name="timer" size={large ? 20 : 16} /><span>{s.text}</span><span class="sr-only">{rt('timer.startFor', { t: label })}</span>
        </button>
      );
    }
    if (s.k === 'temp') {
      const show = flip[i] ? (s.from === 'C' ? 'F' : 'C') : s.from;
      const v = show === 'C' ? `${s.c}${s.cMax ? `–${s.cMax}` : ''} °C` : `${s.f}${s.fMax ? `–${s.fMax}` : ''} °F`;
      return <button type="button" class={`r-token r-temp ${flip[i] ? 'is-converted' : ''}`} title={rt('convert.temp')} onClick={() => toggle(i)}>{flip[i] ? v : s.text}</button>;
    }
    if (s.k === 'qty') {
      const target: UnitSystem = system !== 'original' ? system : ['cup', 'oz', 'lb', 'floz', 'pint', 'quart'].includes(s.measure.unit ?? '') ? 'metric' : 'us';
      const scaled = { ...s.measure, amount: s.measure.amount * factor, amountMax: s.measure.amountMax === undefined ? undefined : s.measure.amountMax * factor };
      const shown = flip[i] ? formatMeasure(convertMeasure(scaled, target), lang()) : factor !== 1 || system !== 'original' ? formatMeasure(convertMeasure(scaled, system), lang()) : s.text;
      return <button type="button" class={`r-token r-qty ${flip[i] ? 'is-converted' : ''}`} title={rt('convert.qty')} onClick={() => toggle(i)}>{shown}</button>;
    }
    const ing = ingredients[s.index];
    const f = ing ? formatIngredient(ing, { factor, system, lang: lang() }) : null;
    return (
      <span class="r-ing-wrap">
        <button type="button" class="r-token r-mention" aria-expanded={peek === i} onClick={() => setPeek(peek === i ? null : i)}>{s.text}</button>
        {peek === i && f && <span class="r-peek" role="status">{f.quantity ? <strong>{f.quantity}</strong> : null} {f.name}{f.note ? <em>, {f.note}</em> : null}</span>}
      </span>
    );
  });
  return <>{out}</>;
}

export function Section({ title, children, aside, id }: { title: string; children: ComponentChildren; aside?: ComponentChildren; id?: string }) {
  return (
    <section class="r-sec" id={id} aria-label={title}>
      <header class="r-sec-head"><h2>{title}</h2>{aside}</header>
      {children}
    </section>
  );
}
