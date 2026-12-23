import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { FlatList, View, useWindowDimensions } from 'react-native';
import { allIcons } from '@web/store';
import { getLang, t } from '@web/i18n';
import { normalize } from '@shared/normalize';
import { get } from '@/platform/api';
import { useTheme } from '@/theme';
import { Col, Row, T } from './text';
import { Button, IconButton, Input, Line, Press } from './controls';
import { Glyph, Icon } from './icon';
import { Sheet } from './sheet';

/** Auswahl aus einer Liste: Feld öffnet ein Blatt (statt des Aufklappmenüs im Browser). */
export function Select<V extends string>({ value, options, onChange, label, placeholder }: { value: V; options: Array<{ value: V; label: string; lead?: ReactNode }>; onChange: (v: V) => void; label: string; placeholder?: string }) {
  const [open, setOpen] = useState(false);
  const { c, r } = useTheme();
  const cur = options.find((o) => o.value === value);
  return (
    <>
      <Press onPress={() => setOpen(true)} accessibilityLabel={`${label}: ${cur?.label ?? ''}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, paddingHorizontal: 12, backgroundColor: c.sunk, borderRadius: r.sm, borderWidth: 1, borderColor: c.rule }}>
        <T lines={1} style={{ flex: 1 }} tone={cur ? 'ink' : 'ink3'}>{cur?.label ?? placeholder ?? ''}</T><Glyph name="chevron" size={18} />
      </Press>
      <Sheet open={open} onClose={() => setOpen(false)} title={label}>
        <Col>{options.map((o, i) => <Line key={o.value} lead={o.lead} title={o.label} current={o.value === value} last={i === options.length - 1} onPress={() => { setOpen(false); onChange(o.value); }} />)}</Col>
      </Sheet>
    </>
  );
}

/** Kleine Wahlmöglichkeit in einer Reihe (Mengen, Sorten, Tags). */
export function Chip({ children, on, onPress, color, label }: { children: ReactNode; on?: boolean; onPress?: () => void; color?: string; label?: string }) {
  const { c, r } = useTheme();
  const body = (
    <Row gap={6} style={{ minHeight: 36, paddingHorizontal: 12, borderRadius: r.sm, borderWidth: 1, borderColor: on ? c.accent : c.rule, backgroundColor: on ? c.accentSoft : 'transparent' }}>
      {color && <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: color }} />}
      <T size="sm" w={on ? 500 : 400} tone={on ? 'accent' : 'ink'}>{children}</T>
    </Row>
  );
  return onPress ? <Press onPress={onPress} accessibilityLabel={label} accessibilityState={{ selected: on }} hitSlop={4}>{body}</Press> : body;
}

const pad = (n: number) => String(n).padStart(2, '0');
export const isoDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const parseDay = (s: string) => new Date(`${s}T12:00:00`);
export const showDay = (s: string, o: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) => parseDay(s).toLocaleDateString(getLang() === 'en' ? 'en-GB' : 'de-DE', o);

/** Monatsblatt, Woche ab Montag */
export function Calendar({ value, onPick, min, max }: { value: string; onPick: (d: string) => void; min?: string; max?: string }) {
  const { c } = useTheme();
  const [m, setM] = useState(() => { const d = value ? parseDay(value) : new Date(); return new Date(d.getFullYear(), d.getMonth(), 1, 12); });
  const today = isoDay(new Date());
  const lead = (m.getDay() + 6) % 7;
  const n = new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate();
  const cells = [...Array(lead).fill(0), ...Array.from({ length: n }, (_, i) => i + 1)];
  while (cells.length % 7) cells.push(0);
  const step = (d: number) => setM(new Date(m.getFullYear(), m.getMonth() + d, 1, 12));
  return (
    <Col gap={4}>
      <Row between>
        <IconButton icon="back" label={getLang() === 'en' ? 'Previous month' : 'Voriger Monat'} onPress={() => step(-1)} />
        <T w={500}>{m.toLocaleDateString(getLang() === 'en' ? 'en-GB' : 'de-DE', { month: 'long', year: 'numeric' })}</T>
        <IconButton icon="forward" label={getLang() === 'en' ? 'Next month' : 'Nächster Monat'} onPress={() => step(1)} />
      </Row>
      <Row>{(getLang() === 'en' ? ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'] : ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So']).map((d) => <T key={d} size="xs" tone="ink3" center style={{ flex: 1 }}>{d}</T>)}</Row>
      {Array.from({ length: cells.length / 7 }, (_, w) => (
        <Row key={w}>{cells.slice(w * 7, w * 7 + 7).map((d, i) => {
          if (!d) return <View key={i} style={{ flex: 1, height: 44 }} />;
          const iso = `${m.getFullYear()}-${pad(m.getMonth() + 1)}-${pad(d)}`;
          const on = iso === value;
          const off = (!!min && iso < min) || (!!max && iso > max);
          return (
            <Press key={i} disabled={off} onPress={() => onPick(iso)} accessibilityLabel={showDay(iso)} accessibilityState={{ selected: on }} style={{ flex: 1, height: 44, alignItems: 'center', justifyContent: 'center', opacity: off ? 0.35 : 1 }}>
              <View style={{ width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? c.accent : 'transparent', borderWidth: iso === today && !on ? 1 : 0, borderColor: c.accent }}><T num w={on || iso === today ? 500 : 400} tone={on ? 'accentInk' : 'ink'}>{d}</T></View>
            </Press>
          );
        })}</Row>
      ))}
    </Col>
  );
}
export function DateField({ value, onChange, label, min, max, clearable = true }: { value: string; onChange: (v: string) => void; label: string; min?: string; max?: string; clearable?: boolean }) {
  const [open, setOpen] = useState(false);
  const { c, r } = useTheme();
  return (
    <>
      <Press onPress={() => setOpen(true)} accessibilityLabel={`${label}: ${value ? showDay(value) : t('common.optional')}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, paddingHorizontal: 12, backgroundColor: c.sunk, borderRadius: r.sm, borderWidth: 1, borderColor: c.rule }}>
        <T lines={1} style={{ flex: 1 }} tone={value ? 'ink' : 'ink3'} num>{value ? showDay(value, { day: 'numeric', month: 'short', year: 'numeric' }) : '–'}</T><Glyph name="calendar" size={18} />
      </Press>
      <Sheet open={open} onClose={() => setOpen(false)} title={label}>
        <Calendar value={value} min={min} max={max} onPick={(d) => { onChange(d); setOpen(false); }} />
        {clearable && !!value && <Button variant="quiet" onPress={() => { onChange(''); setOpen(false); }}>{t('common.remove')}</Button>}
      </Sheet>
    </>
  );
}

/** Alle Icons (eigene zuerst) mit Suche, als eigenes Blatt. */
export function IconPicker({ open, onClose, value, onPick, query = '', footer }: { open: boolean; onClose: () => void; value: string | null; onPick: (k: string) => void; query?: string; footer?: ReactNode }) {
  const [q, setQ] = useState(query);
  const [mine, setMine] = useState<Array<{ id: string; label: string }>>([]);
  const { c, r } = useTheme();
  const { height, width } = useWindowDimensions();
  useEffect(() => { if (open) { setQ(query); void get<{ icons: Array<{ id: string; label: string }> }>('/api/icons').then((x) => setMine(x.icons ?? [])).catch(() => undefined); } }, [open]);
  const data = useMemo(() => {
    const n = normalize(q);
    const all = allIcons();
    const hits = n ? all.filter((k) => k.includes(n.replace(/ /g, '-'))) : all;
    return [...mine.filter((m) => !n || normalize(m.label).includes(n)).map((m) => m.id), ...new Set(hits)];
  }, [q, mine]);
  const cols = Math.max(4, Math.floor((Math.min(width, 560) - 40) / 64));
  return (
    <Sheet open={open} onClose={onClose} title={t('item.icon')} plain footer={footer}>
      <View style={{ height: height * 0.6 }}>
        <View style={{ paddingHorizontal: 20, paddingVertical: 12 }}><Input value={q} onChangeText={setQ} placeholder={t('item.searchIcon')} autoCorrect={false} clearButtonMode="while-editing" /></View>
        <FlatList data={data} key={cols} numColumns={cols} keyExtractor={(k) => k} keyboardShouldPersistTaps="handled" initialNumToRender={40} windowSize={5} contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 20 }}
          renderItem={({ item: k }) => (
            <Press onPress={() => onPick(k)} accessibilityLabel={k} style={{ flex: 1 / cols, height: 60, alignItems: 'center', justifyContent: 'center', borderRadius: r.sm, borderWidth: k === value ? 2 : 0, borderColor: c.accent }}><Icon name={k} size={40} /></Press>
          )}
          ListEmptyComponent={<T tone="ink2" center>{t('list.noResults', { q })}</T>} />
      </View>
    </Sheet>
  );
}
