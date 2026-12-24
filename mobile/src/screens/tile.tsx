import { memo, useEffect, useState, type ReactNode } from 'react';
import { Platform, View, type LayoutRectangle, type TextStyle } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { FadeOut, LinearTransition, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { itemLabel, useStore } from '@web/store';
import { t } from '@web/i18n';
import { st } from '@web/lib/shopText';
import { splitSpec } from '@shared/specs';
import type { ListLayout } from '@web/lib/prefs';
import { D2, D3, EASE, useTheme } from '@/theme';
import { Col, Glyph, ItemPic, Press, Row, T, buzz, type TProps } from '@/ui';

/** Federstrich: Eine 2-px-Linie zeichnet sich in 220 ms von links durch den Namen, auch über mehrere Zeilen. */
export function StrikeText({ done, children, ...rest }: TProps & { done: boolean; children: string }) {
  const { c } = useTheme();
  const still = useReducedMotion();
  const [lines, setLines] = useState<LayoutRectangle[]>([]);
  const p = useSharedValue(done ? 1 : 0);
  useEffect(() => { p.value = still ? (done ? 1 : 0) : withTiming(done ? 1 : 0, { duration: D2, easing: EASE }); }, [done, still]);
  const native = Platform.OS !== 'web';
  return (
    <View>
      <T {...rest} strike={!native && done} onTextLayout={native ? (e) => { const l = e.nativeEvent.lines; setLines(l.map(({ x, y, width, height }) => ({ x, y, width, height }))); } : undefined}>{children}</T>
      {native && lines.map((l, i) => <Stroke key={i} p={p} i={i} n={lines.length} l={l} color={c.ink2} />)}
    </View>
  );
}
function Stroke({ p, i, n, l, color }: { p: { value: number }; i: number; n: number; l: LayoutRectangle; color: string }) {
  const a = useAnimatedStyle(() => ({ width: Math.min(1, Math.max(0, p.value * n - i)) * l.width }));
  return <Animated.View pointerEvents="none" style={[{ position: 'absolute', left: l.x, top: l.y + l.height * 0.52, height: 2, borderRadius: 1, backgroundColor: color }, a]} />;
}

export type TileState = 'on' | 'off' | 'pantry' | 'done';
export interface TileItem { icon: string | null; iconManual?: number | boolean | null; name: string; spec?: string; catalogId: string | null; photoId?: string | null }
interface TileProps { item: TileItem; state: TileState; layout?: ListLayout; /** bekommt den Artikel zurück, damit alle Kacheln dieselbe Funktion teilen */ onTap: (i: any) => void; onEdit?: (i: any) => void; disabled?: boolean; stock?: number; highlight?: boolean; listed?: boolean; swipe?: boolean; grip?: ReactNode; width?: `${number}%`; still?: boolean }

const flat = (a: object, b: object) => { const x = a as Record<string, unknown>, y = b as Record<string, unknown>, k = Object.keys(x); return k.length === Object.keys(y).length && k.every((n) => Object.is(x[n], y[n])); };
/** Nur neu zeichnen, wenn sich am Artikel oder an der Darstellung etwas geändert hat. */
const unchanged = (a: TileProps, b: TileProps) => flat({ ...a, item: 0 }, { ...b, item: 0 }) && flat(a.item, b.item);

export const Tile = memo(function Tile({ item, state, layout = 'raster', onTap: tap, onEdit: edit, disabled, stock, highlight, listed, swipe, grip, width = '33.333%', still }: TileProps) {
  const { c, r } = useTheme();
  useStore((s) => s.catalog); // Sprache und Katalog bestimmen den Namen
  const onTap = () => tap(item);
  const onEdit = edit && (() => edit(item));
  const extra = stock === undefined ? null : <T size="xs" w={stock < 2 ? 500 : 400} tone={stock === 0 ? 'danger' : stock === 1 ? 'accent' : 'ink2'}>{t(`stock.${stock}` as 'stock.0')}</T>;
  const done = state === 'done';
  const label = itemLabel({ catalogId: item.catalogId, name: item.name });
  const rows = layout === 'zeilen';
  const fade = useSharedValue(done ? 0.45 : 1);
  useEffect(() => { fade.value = withTiming(done ? 0.45 : 1, { duration: D2, easing: EASE }); }, [done]);
  const pic = useAnimatedStyle(() => ({ opacity: fade.value }));
  const press = { onPress: onTap, onLongPress: onEdit && (() => { buzz.firm(); onEdit(); }), delayLongPress: 380, disabled, accessibilityLabel: [label, item.spec].filter(Boolean).join(', '), accessibilityState: { checked: done }, accessibilityHint: onEdit ? st('swipe.details') : undefined } as const;
  const mark = highlight ? { borderWidth: 2, borderColor: c.accent, borderRadius: r.sm } : undefined;
  if (rows) {
    const parts = splitSpec(item.spec ?? '');
    const body = (
      <Press {...press} style={[{ backgroundColor: c.paper }, mark]}>
        <Row gap={12} style={{ minHeight: 56, paddingLeft: grip ? 28 : 0 }}>
          <Animated.View style={pic}><ItemPic item={item} size={40} /></Animated.View>
          <Col flex>
            <View style={{ alignSelf: 'flex-start', maxWidth: '100%' }}><StrikeText done={done} lines={1} tone={done ? 'ink3' : listed ? 'accent' : 'ink'} w={listed ? 500 : 400}>{label}</StrikeText></View>
            {(parts.rest.length > 0 || !!extra) && <Row gap={6}>{parts.rest.length > 0 && <T size="sm" tone={done ? 'ink3' : 'ink2'} lines={1} style={{ flexShrink: 1 }}>{parts.rest.join(' · ')}</T>}{extra}</Row>}
          </Col>
          {item.photoId && <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: c.ink3 }} />}
          {!!parts.qty && <T num tone={done ? 'ink3' : 'ink'}>{parts.qty}</T>}
        </Row>
      </Press>
    );
    return (
      <Animated.View layout={still ? undefined : LinearTransition.duration(D3).easing(EASE)} exiting={still ? undefined : FadeOut.duration(D2)} style={{ borderBottomWidth: 1, borderBottomColor: c.rule, width: '100%' }}>
        {swipe && !disabled ? <SwipeRow onRight={onTap} onLeft={onEdit}>{body}</SwipeRow> : body}{grip}
      </Animated.View>
    );
  }
  return (
    <Animated.View layout={still ? undefined : LinearTransition.duration(D3).easing(EASE)} exiting={still ? undefined : FadeOut.duration(D2)} style={{ width }}>
      <Press {...press} style={[{ alignItems: 'center', paddingTop: 6, paddingBottom: 10, paddingHorizontal: 4 }, mark]}>
        <Animated.View style={pic}><ItemPic item={item} size={72} /></Animated.View>
        <View style={{ marginTop: 6 }}><StrikeText done={done} size="sm" center lines={2} w={listed ? 500 : 400} tone={done ? 'ink3' : listed ? 'accent' : 'ink'} style={{ textAlign: 'center' } as TextStyle}>{label}</StrikeText></View>
        {!!item.spec && <T size="xs" tone={done ? 'ink3' : 'ink2'} num lines={1} center>{item.spec}</T>}
        {extra}
        {item.photoId && <View style={{ position: 'absolute', top: 8, right: 14, width: 6, height: 6, borderRadius: 3, backgroundColor: c.ink3 }} />}
      </Press>
      {grip}
    </Animated.View>
  );
}, unchanged);

/** Wischen: nach rechts abhaken, nach links Details. Erst ab einem Drittel der Breite gilt es. */
export function SwipeRow({ children, onRight, onLeft }: { children: ReactNode; onRight?: () => void; onLeft?: () => void }) {
  const { c } = useTheme();
  const x = useSharedValue(0);
  const w = useSharedValue(320);
  const past = useSharedValue(false);
  const tick = () => buzz.tap();
  const right = () => onRight?.();
  const left = () => onLeft?.();
  const pan = usePanGesture({
    activeOffsetX: onLeft ? [-14, 14] : 14, failOffsetY: [-10, 10],
    onUpdate: (e) => {
      'worklet';
      const lim = w.value * 0.6;
      x.value = Math.max(onLeft ? -lim : 0, Math.min(lim, e.translationX));
      const over = Math.abs(x.value) > w.value * 0.35;
      if (over !== past.value) { past.value = over; if (over) scheduleOnRN(tick); }
    },
    onDeactivate: () => {
      'worklet';
      if (past.value) scheduleOnRN(x.value > 0 ? right : left);
      past.value = false;
      x.value = withTiming(0, { duration: D2, easing: EASE });
    },
  });
  const move = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));
  const bgR = useAnimatedStyle(() => ({ opacity: x.value > 0 ? 1 : 0 }));
  const bgL = useAnimatedStyle(() => ({ opacity: x.value < 0 ? 1 : 0 }));
  const bg = { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16 } as const;
  return (
    <View onLayout={(e) => { w.value = e.nativeEvent.layout.width; }} style={{ overflow: 'hidden' }}>
      <Animated.View style={[bg, { backgroundColor: c.accent }, bgR]}><Glyph name="check" color={c.accentInk} /><T w={500} tone="accentInk">{st('swipe.check')}</T></Animated.View>
      <Animated.View style={[bg, { backgroundColor: c.sunk, justifyContent: 'flex-end' }, bgL]}><T w={500}>{st('swipe.details')}</T><Glyph name="more" color={c.ink} /></Animated.View>
      <GestureDetector gesture={pan}><Animated.View collapsable={false} style={move}>{children}</Animated.View></GestureDetector>
    </View>
  );
}
