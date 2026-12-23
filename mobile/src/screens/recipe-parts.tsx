import { useMemo, useState, type ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { getLang } from '@web/i18n';
import { rt } from '@web/recipes/i18n';
import { getLibrary } from '@web/recipes/data';
import { annotateStep, formatClock, formatMinutes, timerLabel as labelFrom } from '@shared/recipe/steps';
import { formatIngredient, type Ingredient } from '@shared/recipe/ingredient';
import { convertMeasure, formatMeasure, type UnitSystem } from '@shared/recipe/units';
import { totalTime } from '@shared/recipe/model';
import { fold } from '@shared/recipe/search';
import { startTimer } from '@/platform/timers';
import { useTheme } from '@/theme';
import { Col, Glyph, Row, T, buzz, type Size } from '@/ui';
import { go } from '@/features/nav';

export const lang = (): 'de' | 'en' => (getLang() === 'en' ? 'en' : 'de');
export const mins = (m: number | null | undefined) => formatMinutes(m, lang()).replace(/\.(?=\s|$)/g, '');

/** „[[Pizzateig]]“ wird zum Link auf das Rezept mit diesem Titel. */
export function linked(text: string): ReactNode {
  if (!text.includes('[[')) return text;
  return text.split(/\[\[([^\]]+)\]\]/g).map((p, i) => {
    if (i % 2 === 0) return p;
    const all = getLibrary()?.recipes ?? [];
    const r = all.find((x) => fold(x.title) === fold(p)) ?? all.find((x) => fold(x.title).startsWith(fold(p)));
    return r ? <T key={i} inherit tone="accent" style={{ textDecorationLine: 'underline' }} onPress={() => go(`/recipes/${r.id}`)}>{p}</T> : p;
  });
}

export function Stars({ value, onChange, size = 18 }: { value: number; onChange?: (v: number) => void; size?: number }) {
  const { c } = useTheme();
  if (!onChange && !value) return null;
  const star = (i: number) => <Glyph name="star" size={size} color={i <= value ? c.accent : c.rule} />;
  if (!onChange) return <Row gap={2} accessibilityRole="image" accessibilityLabel={rt('rating.label', { n: value })}>{[1, 2, 3, 4, 5].map((i) => <View key={i}>{star(i)}</View>)}</Row>;
  return (
    <Row accessibilityRole="radiogroup" accessibilityLabel={rt('rating.title')} style={{ marginLeft: -10 }}>
      {[1, 2, 3, 4, 5].map((i) => <Pressable key={i} accessibilityRole="radio" accessibilityState={{ checked: value === i }} accessibilityLabel={rt('rating.label', { n: i })} onPress={() => { buzz.tap(); onChange(value === i ? 0 : i); }} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>{star(i)}</Pressable>)}
    </Row>
  );
}

export function TimeFacts({ r }: { r: { prepMin: number | null; cookMin: number | null; totalMin: number | null } }) {
  const total = totalTime(r);
  const parts: Array<[string, number]> = [];
  if (r.prepMin) parts.push([rt('time.prep'), r.prepMin]);
  if (r.cookMin) parts.push([rt('time.cook'), r.cookMin]);
  if (total && (parts.length !== 1 || total !== parts[0][1])) parts.push([rt('time.total'), total]);
  if (!parts.length) return null;
  return <Row gap={24} wrap>{parts.map(([k, v]) => <Col key={k}><T size="xs" tone="ink3">{k}</T><T w={500} num>{mins(v)}</T></Col>)}</Row>;
}

/** Schritt mit antippbaren Zeiten (Timer), Temperaturen, Mengen und Zutaten. */
export function StepText({ text, ingredients, factor, system, timerLabel, recipeId, step, size = 'md', serif }: { text: string; ingredients: Ingredient[]; factor: number; system: UnitSystem; timerLabel: string; recipeId?: string; step?: number; size?: Size; serif?: boolean }) {
  const { c } = useTheme();
  const segs = useMemo(() => annotateStep(text, ingredients), [text, ingredients]);
  const [flip, setFlip] = useState<Record<number, boolean>>({});
  const [peek, setPeek] = useState<number | null>(null);
  const toggle = (i: number) => { buzz.tap(); setFlip({ ...flip, [i]: !flip[i] }); };
  const w = serif ? 500 : 400;
  let pos = 0;
  const line = { textDecorationLine: 'underline', textDecorationStyle: 'dotted', textDecorationColor: c.ink3 } as const;
  const shown = peek !== null && segs[peek]?.k === 'ing' ? ingredients[(segs[peek] as { index: number }).index] : null;
  const f = shown ? formatIngredient(shown, { factor, system, lang: lang() }) : null;
  return (
    <Col gap={8}>
      <T size={size} serif={serif} w={w as 400}>
        {segs.map((s, i) => {
          pos += s.text.length;
          const at = pos;
          if (s.k === 'text') return linked(s.text);
          if (s.k === 'timer') {
            const label = `${labelFrom(text, at, step ? rt('cook.step', { n: step }) : rt('timer.title'))} · ${timerLabel}`;
            return <T key={i} size={size} serif={serif} w={500} tone="accent" accessibilityRole="button" accessibilityLabel={`${s.text}, ${rt('timer.startFor', { t: formatClock(s.seconds) })}`} onPress={() => { buzz.light(); startTimer(s.seconds, label, { recipeId, step }); }} style={{ textDecorationLine: 'underline' }}>{s.text}</T>;
          }
          if (s.k === 'temp') {
            const to = s.from === 'C' ? 'F' : 'C';
            const v = to === 'C' ? `${s.c}${s.cMax ? `–${s.cMax}` : ''} °C` : `${s.f}${s.fMax ? `–${s.fMax}` : ''} °F`;
            return <T key={i} size={size} serif={serif} w={w as 400} style={line} onPress={() => toggle(i)}>{flip[i] ? v : s.text}</T>;
          }
          if (s.k === 'qty') {
            const target: UnitSystem = system !== 'original' ? system : ['cup', 'oz', 'lb', 'floz', 'pint', 'quart'].includes(s.measure.unit ?? '') ? 'metric' : 'us';
            const scaled = { ...s.measure, amount: s.measure.amount * factor, amountMax: s.measure.amountMax === undefined ? undefined : s.measure.amountMax * factor };
            const show = flip[i] ? formatMeasure(convertMeasure(scaled, target), lang()) : factor !== 1 || system !== 'original' ? formatMeasure(convertMeasure(scaled, system), lang()) : s.text;
            return <T key={i} size={size} serif={serif} w={w as 400} style={line} onPress={() => toggle(i)}>{show}</T>;
          }
          return <T key={i} size={size} serif={serif} w={w as 400} style={line} onPress={() => { buzz.tap(); setPeek(peek === i ? null : i); }}>{s.text}</T>;
        })}
      </T>
      {f && <Row gap={6} style={{ alignSelf: 'flex-start', backgroundColor: c.sunk, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8 }}>{!!f.quantity && <T w={500} num>{f.quantity}</T>}<T style={{ flexShrink: 1 }}>{f.name}{!!f.note && <T tone="ink2">, {f.note}</T>}</T></Row>}
    </Col>
  );
}
