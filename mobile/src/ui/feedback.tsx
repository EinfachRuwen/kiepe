import { Alert, Platform, Pressable, View, useWindowDimensions } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import Animated, { FadeInDown, FadeOutDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { setState, toast, useStore } from '@web/store';
import { getLang, t } from '@web/i18n';
import { useSyncExternalStore } from 'react';
import { D2, NAV_H, useTheme } from '@/theme';
import { T } from './text';
import { L } from '@/features/text';

/** Höhe, die eine angedockte Leiste über der Navigation belegt: Hinweise rücken darüber. */
let dock = 0;
const dockSubs = new Set<() => void>();
export function setDock(h: number) { if (h !== dock) { dock = h; dockSubs.forEach((f) => f()); } }

export function Toasts() {
  const toasts = useStore((s) => s.toasts);
  const lift = useSyncExternalStore((f) => { dockSubs.add(f); return () => { dockSubs.delete(f); }; }, () => dock, () => dock);
  const { c, r } = useTheme();
  const inset = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  return (
    <View pointerEvents="box-none" accessibilityLiveRegion="polite" style={{ position: 'absolute', zIndex: 60, left: 0, right: 0, bottom: inset.bottom + (width >= 1024 ? 24 : NAV_H + 12) + lift, alignItems: 'center', gap: 8, paddingHorizontal: 16 }}>
      {toasts.map((x) => (
        <Animated.View key={x.id} entering={FadeInDown.duration(D2)} exiting={FadeOutDown.duration(120)} accessibilityRole="alert"
          style={{ width: '100%', maxWidth: 440, flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: c.toastBg, borderRadius: r.md, paddingLeft: 16, paddingRight: 8, minHeight: 48, shadowColor: '#000', shadowOpacity: 0.18, shadowRadius: 16, shadowOffset: { width: 0, height: 6 }, elevation: 6 }}>
          <T size="sm" color={c.toastInk} style={{ flex: 1, paddingVertical: 12 }}>{x.text}</T>
          {x.action && <Pressable accessibilityRole="button" onPress={() => { x.action!.run(); setState({ toasts: [] }); }} style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 10 }}><T size="sm" w={500} color={c.toastAction}>{x.action.label}</T></Pressable>}
        </Animated.View>
      ))}
    </View>
  );
}

/** Rückfrage vor Endgültigem, mit den Bordmitteln des Systems. */
export function confirm(text: string, opts: { ok?: string; danger?: boolean; title?: string } = {}): Promise<boolean> {
  if (Platform.OS === 'web') return Promise.resolve(window.confirm(text));
  return new Promise((done) => Alert.alert(opts.title ?? text, opts.title ? text : undefined, [
    { text: t('common.cancel'), style: 'cancel', onPress: () => done(false) },
    { text: opts.ok ?? 'OK', style: opts.danger ? 'destructive' : 'default', onPress: () => done(true) },
  ], { cancelable: true, onDismiss: () => done(false) }));
}
export async function copyText(text: string): Promise<boolean> { try { return (await Clipboard.setStringAsync(text)) !== false; } catch { return false; } }
export async function copyToast(text: string) { toast(await copyText(text) ? L('Kopiert', 'Copied') : t('common.error')); }

const UNITS = [[60, 'second', 1], [3600, 'minute', 60], [86400, 'hour', 3600], [Infinity, 'day', 86400]] as const;
const DE = { second: ['Sekunde', 'Sekunden'], minute: ['Minute', 'Minuten'], hour: ['Stunde', 'Stunden'], day: ['Tag', 'Tagen'] };
/** Ohne Intl.RelativeTimeFormat, das es auf manchen Geräten nicht gibt. */
export function relTime(ts: number): string {
  const s = Math.max(0, (Date.now() - ts) / 1000);
  const de = getLang() !== 'en';
  if (s < 45) return de ? 'gerade eben' : 'just now';
  const [, unit, div] = UNITS.find(([max]) => s < max)!;
  const n = Math.max(1, Math.round(s / div));
  if (unit === 'day' && n === 1) return de ? 'gestern' : 'yesterday';
  return de ? `vor ${n} ${DE[unit][n === 1 ? 0 : 1]}` : `${n} ${unit}${n === 1 ? '' : 's'} ago`;
}
