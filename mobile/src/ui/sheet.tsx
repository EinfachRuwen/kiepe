import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { BackHandler, Keyboard, Platform, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import { usePanGesture, GestureDetector } from 'react-native-gesture-handler';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { t } from '@web/i18n';
import { D2, D3, EASE, Room, useRoom, useTheme, type RoomName } from '@/theme';
import { Row, T } from './text';
import { IconButton } from './controls';

/**
 * Blätter liegen in einem gemeinsamen Halter ganz oben in der App (SheetHost). So lassen sie sich stapeln,
 * Hinweise bleiben darüber sichtbar, und die Zurück-Taste schließt immer das oberste.
 */
const Closing = createContext(false);
interface Entry { id: string; open: boolean; node: ReactNode; close: () => void }
let entries: Entry[] = [];
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
const put = (e: Entry) => { entries = entries.some((x) => x.id === e.id) ? entries.map((x) => (x.id === e.id ? e : x)) : [...entries, e]; emit(); };
const drop = (id: string) => { if (entries.some((x) => x.id === id)) { entries = entries.filter((x) => x.id !== id); emit(); } };

export interface SheetProps { open: boolean; onClose: () => void; title: string; children?: ReactNode; wide?: boolean; footer?: ReactNode; full?: boolean; room?: RoomName; plain?: boolean }

export function Sheet(p: SheetProps) {
  const id = useId();
  const inherited = useRoom();
  const seen = useRef(false);
  // Ohne Abhängigkeiten: jede Änderung im aufrufenden Bildschirm soll im Blatt ankommen
  useEffect(() => {
    if (p.open) { seen.current = true; put({ id, open: true, close: p.onClose, node: <Room name={p.room ?? inherited}><SheetView {...p} gone={() => drop(id)} /></Room> }); }
    else if (seen.current) {
      seen.current = false;
      const last = entries.find((e) => e.id === id);
      if (last) put({ ...last, open: false });
    }
  });
  useEffect(() => () => { const last = entries.find((e) => e.id === id); if (last) put({ ...last, open: false }); }, [id]);
  return null;
}

export function SheetHost() {
  const list = useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => entries, () => entries);
  return <>{list.map((e) => <Closing.Provider key={e.id} value={!e.open}>{e.node}</Closing.Provider>)}</>;
}
export const sheetOpen = () => entries.some((e) => e.open);
/** Ein Link, Widget oder eine Mitteilung öffnet eine Seite: Offene Blätter würden sie verdecken. */
export const closeSheets = () => entries.filter((e) => e.open).reverse().forEach((e) => e.close());

function SheetView({ onClose, title, children, wide, footer, full, plain, gone }: SheetProps & { gone: () => void }) {
  const closing = useContext(Closing);
  const { c, r } = useTheme();
  const inset = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const dialog = width >= 720;
  const p = useSharedValue(0);
  const drag = useSharedValue(0);
  const [h, setH] = useState(0);
  const close = useRef(onClose);
  close.current = onClose;
  const ask = useCallback(() => { Keyboard.dismiss(); close.current(); }, []);

  useEffect(() => {
    if (closing) {
      p.value = withTiming(0, { duration: D2, easing: EASE });
      const id = setTimeout(gone, D2 + 40); // auch ohne Animationsende verlässlich weg
      return () => clearTimeout(id);
    }
    drag.value = 0;
    p.value = withTiming(1, { duration: D3, easing: EASE });
  }, [closing]);
  useEffect(() => {
    if (closing) return;
    if (Platform.OS === 'web') {
      const f = (e: any) => { if (e.key === 'Escape') { e.stopPropagation(); ask(); } };
      window.addEventListener('keydown', f, true);
      return () => window.removeEventListener('keydown', f, true);
    }
    const s = BackHandler.addEventListener('hardwareBackPress', () => { ask(); return true; });
    return () => s.remove();
  }, [closing]);

  const pan = usePanGesture({
    activeOffsetY: 8, failOffsetX: [-24, 24],
    onUpdate: (e) => { 'worklet'; drag.value = Math.max(0, e.translationY); },
    onDeactivate: (e) => {
      'worklet';
      if (e.translationY > 110 || e.velocityY > 900) scheduleOnRN(ask);
      else drag.value = withTiming(0, { duration: D2, easing: EASE });
    },
  });
  const veil = useAnimatedStyle(() => ({ opacity: p.value }));
  const travel = h || height;
  const panel = useAnimatedStyle(() => dialog
    ? { opacity: p.value, transform: [{ translateY: (1 - p.value) * 24 + drag.value }] }
    : { transform: [{ translateY: (1 - p.value) * travel + drag.value }] });
  const maxHeight = (height - inset.top) * (full ? 1 : 0.92);

  return (
    <View style={[StyleSheet.absoluteFill, { zIndex: 40, justifyContent: dialog ? 'center' : 'flex-end', alignItems: 'center' }]} pointerEvents={closing ? 'none' : 'auto'} accessibilityViewIsModal>
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: c.scrim }, veil]}><Pressable style={{ flex: 1 }} onPress={ask} accessibilityLabel={t('common.close')} /></Animated.View>
      <Animated.View onLayout={(e) => setH(e.nativeEvent.layout.height)}
        style={[{ width: '100%', maxWidth: wide ? 760 : 560, maxHeight, backgroundColor: c.raised, borderTopLeftRadius: r.lg, borderTopRightRadius: r.lg, overflow: 'hidden' }, full && !dialog && { height: maxHeight }, dialog && { borderRadius: r.lg, maxHeight: height * 0.88 }, panel]}>
        <GestureDetector gesture={pan}>
          <View collapsable={false} style={{ borderBottomWidth: 1, borderBottomColor: c.rule }}>
            {!dialog && <View style={{ alignSelf: 'center', width: 36, height: 4, borderRadius: 2, backgroundColor: c.rule, marginTop: 8 }} />}
            <Row between style={{ paddingLeft: 20, paddingRight: 8, paddingBottom: 4, paddingTop: dialog ? 8 : 0 }}>
              <T w={500} lines={2} accessibilityRole="header" style={{ flex: 1 }}>{title}</T>
              <IconButton icon="close" label={t('common.close')} onPress={ask} />
            </Row>
          </View>
        </GestureDetector>
        {plain ? <View style={{ flexShrink: 1 }}>{children}</View> : (
          <KeyboardAwareScrollView bottomOffset={24} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive" style={{ flexShrink: 1 }} contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 16, paddingBottom: footer ? 16 : 20 + (dialog ? 0 : inset.bottom), gap: 16 }}>
            {children}
          </KeyboardAwareScrollView>
        )}
        {footer && <View style={{ paddingHorizontal: 20, paddingTop: 12, paddingBottom: 12 + (dialog ? 0 : inset.bottom), borderTopWidth: 1, borderTopColor: c.rule }}>{footer}</View>}
      </Animated.View>
    </View>
  );
}
