import { View, useWindowDimensions } from 'react-native';
import { Tabs, useNavigation } from 'expo-router';
import { memo, useEffect, useMemo, useState, type ComponentProps, type ReactNode } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { t } from '@web/i18n';
import { StoreGate, useStore, type Gate } from '@web/store';
import { NAV_H, useTheme } from '@/theme';
import { Glyph, Press, T, buzz } from '@/ui';
import { useStable } from '@/features/stable';
import { profileOpen } from '@/features/signal';
import { TimerDock } from '@/screens/timer-dock';

const ICONS: Record<string, string> = { index: 'home', lists: 'basket', recipes: 'book', plan: 'calendar' };
const label = (n: string) => (n === 'index' ? t('nav.today') : n === 'lists' ? t('nav.shop') : n === 'recipes' ? t('nav.recipes') : t('nav.planTab'));

/** Ein Eintrag der Leiste. Beim Wechsel zeichnen nur der alte und der neue neu. */
const Item = memo(function Item({ name, on, wide, onPress }: { name: string; on: boolean; wide: boolean; onPress: (name: string) => void }) {
  const { c, r } = useTheme();
  useStore((s) => s.me?.lang);
  return (
      <Press accessibilityRole="tab" accessibilityState={{ selected: on }} accessibilityLabel={label(name)} onPress={() => onPress(name)}
        style={wide ? { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44, paddingHorizontal: 12, borderRadius: r.sm, backgroundColor: on ? c.sunk : 'transparent' } : { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 3, minHeight: NAV_H }}>
        <Glyph name={ICONS[name]} size={wide ? 20 : 23} color={on ? c.accent : c.ink3} />
        <T size={wide ? 'md' : 'xs'} w={on ? 500 : 400} color={on ? (wide ? c.ink : c.accent) : wide ? c.ink : c.ink3} allowFontScaling={wide} style={!wide && { fontSize: 11.5, lineHeight: 15 }}>{label(name)}</T>
      </Press>
  );
});

type BarProps = Parameters<NonNullable<ComponentProps<typeof Tabs>['tabBar']>>[0];
function Bar({ state, emitter, navigateToTab }: BarProps) {
  const { c, design } = useTheme();
  const inset = useSafeAreaInsets();
  const wide = useWindowDimensions().width >= 1024;
  const instance = useStore((s) => s.instance);
  const me = useStore((s) => s.me);
  const press = useStable((name: string) => {
    const i = state.routes.findIndex((x) => x.name === name), route = state.routes[i];
    const e = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
    if (state.index !== i && !e.defaultPrevented) { buzz.tap(); navigateToTab(route.key); }
  });
  const items = state.routes.map((route, i) => <Item key={route.key} name={route.name} on={state.index === i} wide={wide} onPress={press} />);
  if (wide) {
    return (
      <View style={{ width: 232, paddingTop: inset.top + 20, paddingBottom: inset.bottom + 16, paddingHorizontal: 12, gap: 4, backgroundColor: c.paper, borderRightWidth: 1, borderRightColor: c.rule }}>
        <T size="lg" w={500} lines={1} style={{ paddingHorizontal: 12, paddingBottom: 16 }}>{instance?.name ?? 'Kiepe'}</T>
        {items}
        <View style={{ flex: 1 }} />
        <Press onPress={() => profileOpen.set(true)} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44, paddingHorizontal: 12 }}><Glyph name="user" /><T lines={1} style={{ flex: 1 }}>{me?.name ?? t('nav.profile')}</T></Press>
      </View>
    );
  }
  return (
    <View accessibilityRole="tablist" style={{ flexDirection: 'row', paddingBottom: inset.bottom, paddingHorizontal: 8, backgroundColor: design === 'apple' ? c.raised : c.paper, borderTopWidth: 1, borderTopColor: c.rule }}>{items}</View>
  );
}

/** Verdeckte Reiter rechnen nicht mit: Sie holen Änderungen nach, sobald man sie wieder öffnet. */
function Quiet({ children }: { children: ReactNode }) {
  const nav = useNavigation();
  const gate = useMemo<Gate>(() => ({ active: () => nav.isFocused(), onActive: (f) => nav.addListener('focus' as never, f as never) }), [nav]);
  return <StoreGate.Provider value={gate}>{children}</StoreGate.Provider>;
}
const TABS = ['index', 'lists', 'recipes', 'plan'];
/** Kurz nach dem Start die übrigen Reiter vorbereiten, einen nach dem anderen: Dann ist auch der erste Wechsel sofort da. */
function useWarm() {
  const [n, setN] = useState(0);
  useEffect(() => { if (n >= TABS.length) return; const id = setTimeout(() => setN(n + 1), n ? 500 : 1500); return () => clearTimeout(id); }, [n]);
  return n;
}

export default function TabsLayout() {
  const warm = useWarm();
  const { c } = useTheme();
  const wide = useWindowDimensions().width >= 1024;
  return (
    <View style={{ flex: 1 }}>
      <Tabs tabBar={(p) => <Bar {...p} />} backBehavior="initialRoute" screenOptions={{ headerShown: false, tabBarPosition: wide ? 'left' : 'bottom', sceneStyle: { backgroundColor: c.paper }, lazy: true }} screenLayout={({ children }) => <Quiet>{children}</Quiet>}>
        {TABS.map((name, i) => <Tabs.Screen key={name} name={name} options={{ lazy: i >= warm }} />)}
      </Tabs>
      <TimerDock />
    </View>
  );
}
