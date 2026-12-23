import { forwardRef, useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, Platform, Pressable, TextInput, View, type PressableProps, type StyleProp, type TextInputProps, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import { t } from '@web/i18n';
import { D1, D2, EASE, useTheme } from '@/theme';
import { Col, Row, T, type TProps } from './text';
import { Glyph, Icon, IngPhoto } from './icon';
import { buzz } from './haptics';

const APress = Animated.createAnimatedComponent(Pressable);

/** Antippbare Fläche: gibt beim Drücken minimal nach (DESIGN.md §6). */
export function Press({ style, children, dim, onPressIn, onPressOut, ...rest }: Omit<PressableProps, 'style' | 'children'> & { style?: StyleProp<ViewStyle>; children?: ReactNode; dim?: boolean }) {
  const p = useSharedValue(0);
  const still = useReducedMotion();
  const a = useAnimatedStyle(() => ({ transform: [{ scale: still ? 1 : 1 - p.value * 0.02 }], opacity: 1 - p.value * (dim === false ? 0 : 0.35) }));
  return (
    <APress
      accessibilityRole="button" {...rest}
      onPressIn={(e) => { p.value = withTiming(1, { duration: 60 }); onPressIn?.(e); }}
      onPressOut={(e) => { p.value = withTiming(0, { duration: D2, easing: EASE }); onPressOut?.(e); }}
      style={[a, style]}
    >{children}</APress>
  );
}

export function Button({ variant = 'plain', icon, children, onPress, disabled, busy, full, style, label }: {
  variant?: 'primary' | 'plain' | 'quiet' | 'danger'; icon?: string; children?: ReactNode; onPress?: () => void; disabled?: boolean; busy?: boolean; full?: boolean; style?: StyleProp<ViewStyle>; label?: string;
}) {
  const { c, r } = useTheme();
  const off = disabled || busy;
  const fg = off ? c.ink3 : variant === 'primary' ? c.accentInk : variant === 'danger' ? c.danger : variant === 'quiet' ? c.ink2 : c.accent;
  return (
    <Press
      onPress={onPress} disabled={off} accessibilityLabel={label} accessibilityState={{ disabled: !!off, busy: !!busy }}
      style={[{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: variant === 'primary' ? 48 : 44, paddingHorizontal: variant === 'primary' ? 24 : 12, borderRadius: r.sm },
        variant === 'primary' && { backgroundColor: off ? c.sunk : c.accent }, full && { alignSelf: 'stretch' }, style]}
    >
      {busy ? <ActivityIndicator size="small" color={fg} /> : icon ? <Glyph name={icon} color={fg} /> : null}
      {children != null && children !== false && <T w={500} color={fg} center style={{ flexShrink: 1 }}>{children}</T>}
    </Press>
  );
}

export function IconButton({ icon, label, onPress, active, disabled, size = 22, color, style, onLongPress }: { icon: string; label: string; onPress?: () => void; onLongPress?: () => void; active?: boolean; disabled?: boolean; size?: number; color?: string; style?: StyleProp<ViewStyle> }) {
  const { c, r } = useTheme();
  return (
    <Press onPress={onPress} onLongPress={onLongPress} disabled={disabled} accessibilityLabel={label} accessibilityState={{ selected: active, disabled }} hitSlop={2}
      style={[{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: r.sm, opacity: disabled ? 0.35 : 1 }, style]}>
      <Glyph name={icon} size={size} color={color ?? (active ? c.accent : c.ink2)} />
    </Press>
  );
}

/** Textlink im Fließtext oder für sich. */
export function Link({ children, onPress, tone = 'accent', ...rest }: TProps & { onPress?: () => void }) {
  return <T {...rest} tone={tone} onPress={onPress} accessibilityRole="link" suppressHighlighting style={[{ textDecorationLine: 'underline' }, rest.style]}>{children}</T>;
}

export const Input = forwardRef<TextInput, TextInputProps & { style?: any; bare?: boolean }>(function Input({ style, bare, multiline, onFocus, onBlur, ...rest }, ref) {
  const { c, r, font, scale } = useTheme();
  const [focus, setFocus] = useState(false);
  return (
    <TextInput
      ref={ref as any} placeholderTextColor={c.ink3} selectionColor={c.accent} multiline={multiline} maxFontSizeMultiplier={1.4} textAlignVertical={multiline ? 'top' : 'center'} {...rest}
      onFocus={(e) => { setFocus(true); onFocus?.(e); }} onBlur={(e) => { setFocus(false); onBlur?.(e); }}
      style={[{ color: c.ink, fontFamily: font(400), fontSize: 16 * scale, minHeight: 44 }, Platform.OS === 'web' && ({ outlineStyle: 'none' } as any),
        !bare && { backgroundColor: c.sunk, borderRadius: r.sm, borderWidth: focus ? 2 : 1, borderColor: focus ? c.accent : c.rule, paddingHorizontal: focus ? 11 : 12, paddingVertical: multiline ? 10 : 0 },
        multiline && { minHeight: 96 }, rest.editable === false && { opacity: 0.6 }, style]}
    />
  );
});

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children?: ReactNode }) {
  return <Col gap={6}><T size="sm" w={500} tone="ink2">{label}</T>{children}{!!hint && <T size="sm" tone="ink3">{hint}</T>}</Col>;
}

export function Switch({ checked, onChange, label, hint, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: ReactNode; disabled?: boolean }) {
  const { c } = useTheme();
  const p = useSharedValue(checked ? 1 : 0);
  useEffect(() => { p.value = withTiming(checked ? 1 : 0, { duration: D1, easing: EASE }); }, [checked]);
  const knob = useAnimatedStyle(() => ({ transform: [{ translateX: p.value * 20 }] }));
  return (
    <Pressable onPress={() => { buzz.tap(); onChange(!checked); }} disabled={disabled} accessibilityRole="switch" accessibilityState={{ checked, disabled }} accessibilityLabel={label}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 16, paddingVertical: 8, opacity: disabled ? 0.5 : 1 }}>
      <Col flex><T w={500}>{label}</T>{!!hint && <T size="sm" tone="ink2">{hint}</T>}</Col>
      <View style={{ width: 48, height: 28, borderRadius: 14, padding: 3, backgroundColor: checked ? c.accent : c.ink3 }}>
        <Animated.View style={[{ width: 22, height: 22, borderRadius: 11, backgroundColor: checked ? c.accentInk : c.raised }, knob]} />
      </View>
    </Pressable>
  );
}

export function Segmented<V extends string>({ value, options, onChange, label }: { value: V; options: Array<{ value: V; label: string }>; onChange: (v: V) => void; label: string }) {
  const { c, r } = useTheme();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={{ flexDirection: 'row', flexWrap: 'wrap', alignSelf: 'flex-start', maxWidth: '100%', backgroundColor: c.sunk, borderRadius: r.sm, padding: 3, gap: 2 }}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable key={o.value} accessibilityRole="radio" accessibilityState={{ checked: on }} onPress={() => { if (!on) { buzz.tap(); onChange(o.value); } }}
            style={{ minHeight: 38, paddingHorizontal: 12, justifyContent: 'center', borderRadius: Math.max(0, r.sm - 3), backgroundColor: on ? c.raised : 'transparent', borderWidth: 1, borderColor: on ? c.rule : 'transparent' }}>
            <T size="sm" w={on ? 500 : 400} tone={on ? 'ink' : 'ink2'}>{o.label}</T>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Check({ checked, onChange, children, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; children?: ReactNode; label?: string; disabled?: boolean }) {
  const { c } = useTheme();
  return (
    <Pressable onPress={() => { buzz.tap(); onChange(!checked); }} disabled={disabled} accessibilityRole="checkbox" accessibilityState={{ checked, disabled }} accessibilityLabel={label} hitSlop={8}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44, opacity: disabled ? 0.5 : 1 }}>
      <View style={{ width: 24, height: 24, borderRadius: 7, borderWidth: checked ? 0 : 1.5, borderColor: c.ink3, backgroundColor: checked ? c.accent : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
        {checked && <Glyph name="check" size={18} color={c.accentInk} />}
      </View>
      {typeof children === 'string' ? <T style={{ flexShrink: 1 }}>{children}</T> : children}
    </Pressable>
  );
}

/** Zeile mit Haarlinie: Bild | Text | Zusatz. Der Baustein für Vorschläge, Menüs und Einstellungen. */
export function Line({ lead, title, sub, end, onPress, onLongPress, last, current, chevron, tone, disabled, minHeight = 56, lines = 1, label }: {
  lead?: ReactNode; title: ReactNode; sub?: ReactNode; end?: ReactNode; onPress?: () => void; onLongPress?: () => void; last?: boolean; current?: boolean; chevron?: boolean; tone?: 'ink' | 'danger' | 'accent' | 'ink2'; disabled?: boolean; minHeight?: number; lines?: number; label?: string;
}) {
  const { c } = useTheme();
  const body = (
    <Row gap={12} style={{ minHeight, paddingVertical: 6, borderBottomWidth: last ? 0 : 1, borderBottomColor: c.rule }}>
      {typeof lead === 'string' ? <Glyph name={lead} size={22} color={tone === 'danger' ? c.danger : current ? c.accent : c.ink2} /> : lead}
      <Col flex>
        {typeof title === 'string' ? <T w={current ? 500 : 400} tone={tone ?? 'ink'} lines={lines}>{title}</T> : title}
        {typeof sub === 'string' ? (sub ? <T size="sm" tone="ink2" lines={2}>{sub}</T> : null) : sub}
      </Col>
      {typeof end === 'string' || typeof end === 'number' ? <T size="sm" tone="ink3" num>{end}</T> : end}
      {chevron && <Glyph name="forward" size={18} color={c.ink3} />}
      {current && <Glyph name="check" size={20} color={c.accent} />}
    </Row>
  );
  return onPress || onLongPress ? <Press onPress={onPress} onLongPress={onLongPress} disabled={disabled} accessibilityLabel={label} style={disabled ? { opacity: 0.5 } : undefined}>{body}</Press> : body;
}

/** Abschnittstitel mit Haarlinie und Anzahl rechts */
export function SectionTitle({ children, n, open, onToggle, style }: { children: ReactNode; n?: ReactNode; open?: boolean; onToggle?: () => void; style?: StyleProp<ViewStyle> }) {
  const { c } = useTheme();
  const body = (
    <Row gap={12} style={[{ minHeight: onToggle ? 44 : 28 }, style]}>
      <T size="sm" w={500} tone="ink2" accessibilityRole="header">{children}</T>
      <View style={{ flex: 1, height: 1, backgroundColor: c.rule }} />
      {n !== undefined && <T size="sm" tone="ink3" num>{n}</T>}
      {onToggle && <Glyph name="chevron" size={18} color={c.ink3} style={{ transform: [{ rotate: open ? '180deg' : '0deg' }] }} />}
    </Row>
  );
  return onToggle ? <Press onPress={onToggle} accessibilityState={{ expanded: open }}>{body}</Press> : body;
}

export function Spinner({ center }: { center?: boolean }) {
  const { c } = useTheme();
  const [slow, setSlow] = useState(false);
  useEffect(() => { const id = setTimeout(() => setSlow(true), 12000); return () => clearTimeout(id); }, []);
  return <Col gap={12} style={[{ alignItems: 'center', padding: 24 }, center && { flex: 1, justifyContent: 'center' }]}><ActivityIndicator color={c.accent} accessibilityLabel={t('common.loading')} />{slow && <T size="sm" tone="ink2" center>{t('spinner.slow')}</T>}</Col>;
}

/** Leerer Zustand: ein Foto, ein Satz, eine Aktion */
export function Empty({ photo, icon, title, children, action }: { photo?: string; icon?: string; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <Col gap={12} style={{ alignItems: 'center', paddingVertical: 40, paddingHorizontal: 20 }}>
      {photo ? <IngPhoto id={photo} size={120} /> : icon ? <Icon name={icon} size={64} /> : null}
      <T size="lg" w={500} center accessibilityRole="header">{title}</T>
      {typeof children === 'string' ? <T tone="ink2" center style={{ maxWidth: 420 }}>{children}</T> : children}
      {action && <View style={{ marginTop: 8 }}>{action}</View>}
    </Col>
  );
}

export function Banner({ children, tone }: { children: ReactNode; tone?: 'danger' }) {
  const { c, r } = useTheme();
  return <View style={{ backgroundColor: c.sunk, borderRadius: r.sm, paddingHorizontal: 12, paddingVertical: 10 }}>{typeof children === 'string' ? <T size="sm" tone={tone ?? 'ink'}>{children}</T> : children}</View>;
}
export function Avatar({ name, size = 36 }: { name: string; size?: number }) {
  const { c } = useTheme();
  return <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: c.sunk, alignItems: 'center', justifyContent: 'center' }}><T size="sm" w={500}>{(name.trim()[0] ?? '?').toUpperCase()}</T></View>;
}
/** Mengenwähler − Wert + */
export function Stepper({ value, onStep, label, minus = true }: { value: ReactNode; onStep: (d: -1 | 1) => void; label: string; minus?: boolean }) {
  return (
    <Row gap={4} accessibilityLabel={label}>
      <IconButton icon="minus" label={`${label} −`} onPress={() => { buzz.tap(); onStep(-1); }} disabled={!minus} />
      <T w={500} center num style={{ minWidth: 40 }}>{value}</T>
      <IconButton icon="plus" label={`${label} +`} onPress={() => { buzz.tap(); onStep(1); }} />
    </Row>
  );
}
