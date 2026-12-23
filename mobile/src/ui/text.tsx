import type { ReactNode } from 'react';
import { Text, View, type StyleProp, type TextProps, type TextStyle, type ViewProps, type ViewStyle } from 'react-native';
import { useTheme, type Weight } from '@/theme';

/** Schriftgrade aus DESIGN.md §3: Größe / Zeilenhöhe */
export const SIZES = { xs: [12, 16], sm: [14, 20], md: [16, 24], lg: [20, 28], xl: [26, 32], '2xl': [34, 40], '3xl': [48, 52] } as const;
export type Size = keyof typeof SIZES;
export type Tone = 'ink' | 'ink2' | 'ink3' | 'accent' | 'danger' | 'accentInk' | 'toastInk';

export interface TProps extends Omit<TextProps, 'style'> {
  size?: Size; w?: Weight; tone?: Tone; serif?: boolean; italic?: boolean; center?: boolean; right?: boolean; lines?: number; num?: boolean; strike?: boolean; color?: string; /** Teil eines anderen Texts: erbt Schrift und Größe */ inherit?: boolean;
  style?: StyleProp<TextStyle>; children?: ReactNode;
}
export function T({ size = 'md', w = 400, tone = 'ink', serif, italic, center, right, lines, num, strike, color, inherit, style, ...rest }: TProps) {
  const th = useTheme();
  if (inherit) return <Text {...rest} style={[{ color: color ?? th.c[tone] }, style]} />;
  const [fs, lh] = SIZES[size];
  // iOS nimmt knappe Zeilenhöhen oben weg und schneidet dann große Buchstaben ab (Vollkorn, Ä/Ö/Ü): Platz zum Zeichnen geben, Layout bleibt gleich
  const air = Math.ceil(Math.max(0, fs * (serif ? 1.32 : 1.2) - lh) * th.scale * 1.4);
  return (
    <Text
      numberOfLines={lines} maxFontSizeMultiplier={1.4} {...rest}
      style={[{
        fontFamily: th.font(w, serif, italic), fontSize: fs * th.scale, lineHeight: lh * th.scale, color: color ?? th.c[tone],
        letterSpacing: fs >= 26 && !serif ? -0.4 : 0,
      }, th.design === 'apple' && { fontWeight: String(w) as '400', fontStyle: italic ? 'italic' : 'normal' }, center && { textAlign: 'center' }, right && { textAlign: 'right' }, air > 0 && { paddingTop: air, marginTop: -air }, num && { fontVariant: ['lining-nums'] }, strike && { textDecorationLine: 'line-through' }, style]}
    />
  );
}

interface Box extends ViewProps { gap?: number; pad?: number; flex?: boolean; style?: StyleProp<ViewStyle> }
export function Row({ gap = 0, pad, flex, style, ...r }: Box & { wrap?: boolean; between?: boolean; top?: boolean }) {
  const { wrap, between, top, ...rest } = r;
  return <View {...rest} style={[{ flexDirection: 'row', alignItems: top ? 'flex-start' : 'center', gap, padding: pad }, wrap && { flexWrap: 'wrap' }, between && { justifyContent: 'space-between' }, flex && { flex: 1, minWidth: 0 }, style]} />;
}
export function Col({ gap = 0, pad, flex, style, ...rest }: Box) {
  return <View {...rest} style={[{ gap, padding: pad }, flex && { flex: 1, minWidth: 0 }, style]} />;
}
export function Rule({ style }: { style?: StyleProp<ViewStyle> }) { const { c } = useTheme(); return <View style={[{ height: 1, backgroundColor: c.rule }, style]} />; }
