import { View, useWindowDimensions } from 'react-native';
import { Tabs } from 'expo-router';
import type { ComponentProps } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { t } from '@web/i18n';
import { useStore } from '@web/store';
import { NAV_H, useTheme } from '@/theme';
import { Glyph, Press, T, buzz } from '@/ui';
import { profileOpen } from '@/features/signal';
import { TimerDock } from '@/screens/timer-dock';

const ICONS: Record<string, string> = { index: 'home', lists: 'basket', recipes: 'book', plan: 'calendar' };
const label = (n: string) => (n === 'index' ? t('nav.today') : n === 'lists' ? t('nav.shop') : n === 'recipes' ? t('nav.recipes') : t('nav.planTab'));

type BarProps = Parameters<NonNullable<ComponentProps<typeof Tabs>['tabBar']>>[0];
function Bar({ state, emitter, navigateToTab }: BarProps) {
  const { c, r, design } = useTheme();
  const inset = useSafeAreaInsets();
  const wide = useWindowDimensions().width >= 1024;
  const instance = useStore((s) => s.instance);
  const me = useStore((s) => s.me);
  const items = state.routes.map((route, i) => {
    const on = state.index === i;
    return (
      <Press key={route.key} accessibilityRole="tab" accessibilityState={{ selected: on }} accessibilityLabel={label(route.name)}
        onPress={() => { const e = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true }); if (!on && !e.defaultPrevented) { buzz.tap(); navigateToTab(route.key); } }}
        style={wide ? { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44, paddingHorizontal: 12, borderRadius: r.sm, backgroundColor: on ? c.sunk : 'transparent' } : { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 3, minHeight: NAV_H }}>
        <Glyph name={ICONS[route.name]} size={wide ? 20 : 23} color={on ? c.accent : c.ink3} />
        <T size={wide ? 'md' : 'xs'} w={on ? 500 : 400} color={on ? (wide ? c.ink : c.accent) : wide ? c.ink : c.ink3} allowFontScaling={wide} style={!wide && { fontSize: 11.5, lineHeight: 15 }}>{label(route.name)}</T>
      </Press>
    );
  });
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

export default function TabsLayout() {
  const { c } = useTheme();
  const wide = useWindowDimensions().width >= 1024;
  return (
    <View style={{ flex: 1 }}>
      <Tabs tabBar={(p) => <Bar {...p} />} backBehavior="initialRoute" screenOptions={{ headerShown: false, tabBarPosition: wide ? 'left' : 'bottom', sceneStyle: { backgroundColor: c.paper }, lazy: true }}>
        <Tabs.Screen name="index" /><Tabs.Screen name="lists" /><Tabs.Screen name="recipes" /><Tabs.Screen name="plan" />
      </Tabs>
      <TimerDock />
    </View>
  );
}
