import { useEffect, type ReactNode, type Ref } from 'react';
import { ScrollView, View, type TextInput, type TextInputProps } from 'react-native';
import { KeyboardStickyView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useIsFocused } from 'expo-router';
import { NAV_H, useTheme } from '@/theme';
import { Glyph, Input, Row, T, Press, setDock, useMargin, useWide } from '@/ui';

export const DOCK_H = 64;
/** Eingabeleiste über der Navigation, wandert mit der Tastatur. Vorschläge erscheinen als Zeilen darüber. */
export function Dock({ inputRef, children, actions, tabs = true, top, ...input }: TextInputProps & { inputRef?: Ref<TextInput>; children?: ReactNode; actions?: ReactNode; tabs?: boolean; top?: boolean }) {
  const { c, r } = useTheme();
  const inset = useSafeAreaInsets();
  const m = useMargin();
  const wide = useWide();
  const focused = useIsFocused();
  useEffect(() => { if (!focused || top) return; setDock(DOCK_H); return () => setDock(0); }, [focused, top]);
  const under = wide || !tabs ? inset.bottom : 0;
  const bar = (
    <View style={{ width: '100%', maxWidth: top ? undefined : 760, alignSelf: 'center', backgroundColor: c.raised, borderRadius: r.md, borderWidth: 1, borderColor: c.rule, shadowColor: '#000', shadowOpacity: top ? 0 : 0.1, shadowRadius: 16, shadowOffset: { width: 0, height: 4 }, elevation: top ? 0 : 5 }}>
      {!top && children && <ScrollView keyboardShouldPersistTaps="always" style={{ maxHeight: 300 }} contentContainerStyle={{ paddingHorizontal: 12, paddingTop: 4 }}>{children}</ScrollView>}
      <Row gap={4} style={{ minHeight: 52, paddingLeft: 14, paddingRight: 4, borderTopWidth: !top && children ? 1 : 0, borderTopColor: c.rule }}>
        <Glyph name="plus" color={c.accent} />
        <Input bare ref={inputRef} returnKeyType="done" submitBehavior="submit" autoCapitalize="sentences" autoComplete="off" {...input} style={{ flex: 1, minWidth: 0, minHeight: 50 }} />
        {actions}
      </Row>
      {top && children && <View style={{ paddingHorizontal: 12, borderTopWidth: 1, borderTopColor: c.rule }}>{children}</View>}
    </View>
  );
  if (top) return <View style={{ marginBottom: 16 }}>{bar}</View>;
  return (
    <KeyboardStickyView offset={{ closed: 0, opened: tabs && !wide ? NAV_H + inset.bottom : under }} style={{ position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: m - 8, paddingBottom: 8 + under }}>
      {bar}
    </KeyboardStickyView>
  );
}
export function Suggest({ lead, title, spec, end, onPress, last }: { lead: ReactNode; title: string; spec?: string; end?: string; onPress?: () => void; last?: boolean }) {
  const { c } = useTheme();
  const body = <Row gap={12} style={{ minHeight: 52, borderBottomWidth: last ? 0 : 1, borderBottomColor: c.rule }}>{lead}<T lines={1} style={{ flex: 1 }}>{title}{!!spec && <T tone="ink2">  {spec}</T>}</T>{!!end && <T size="sm" tone="ink3" lines={1}>{end}</T>}</Row>;
  return onPress ? <Press onPress={onPress}>{body}</Press> : body;
}
