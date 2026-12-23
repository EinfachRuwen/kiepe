import { useState, type ReactNode, type Ref } from 'react';
import { RefreshControl, View, useWindowDimensions, type ScrollView, type StyleProp, type ViewStyle } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { t } from '@web/i18n';
import { Room, useTheme, type RoomName } from '@/theme';
import { Col, Row, T } from './text';
import { IconButton } from './controls';

/** Rand: 20 am Handy, 32 ab 720 px */
export const useMargin = () => (useWindowDimensions().width >= 720 ? 32 : 20);
export const useWide = () => useWindowDimensions().width >= 1024;

export const goBack = (fallback = '/') => { if (router.canGoBack()) router.back(); else router.replace(fallback as any); };

export function Header({ title, sub, back, actions, serif, large = true, onTitle }: { title: string; sub?: ReactNode; back?: boolean | string | (() => void); actions?: ReactNode; serif?: boolean; large?: boolean; onTitle?: () => void }) {
  return (
    <Col gap={2} style={{ paddingTop: 4, paddingBottom: 12 }}>
      {(back || (!large && actions)) && (
        <Row between style={{ marginHorizontal: -10, minHeight: 44 }}>
          {back ? <IconButton icon="back" label={t('common.back')} onPress={() => (typeof back === 'function' ? back() : goBack(typeof back === 'string' ? back : '/'))} /> : <View />}
          {back ? <Row>{actions}</Row> : null}
        </Row>
      )}
      <Row between gap={8} top>
        <Col flex style={{ paddingTop: 2 }}>
          <T size={large ? '2xl' : 'xl'} w={500} serif={serif} accessibilityRole="header" onPress={onTitle} style={serif ? undefined : { letterSpacing: -0.6 }}>{title}</T>
          {typeof sub === 'string' ? <T size="sm" tone="ink2" num>{sub}</T> : sub}
        </Col>
        {!back && actions ? <Row style={{ marginRight: -10 }}>{actions}</Row> : null}
      </Row>
    </Col>
  );
}

/** Seite mit Rand, sicherem Bereich, Ziehen zum Aktualisieren und Platz für Tastatur und Navigation. */
export function Screen({ children, room = 'base', onRefresh, footer, tabs, scrollRef, style, max = 760, bottom = 0, header, onScroll }: {
  children?: ReactNode; room?: RoomName; onRefresh?: () => Promise<unknown>; footer?: ReactNode; tabs?: boolean; scrollRef?: Ref<any>; style?: StyleProp<ViewStyle>; max?: number; bottom?: number; header?: ReactNode; onScroll?: (y: number) => void;
}) {
  return <Room name={room}><Inner {...{ onRefresh, footer, tabs, scrollRef, style, max, bottom, header, onScroll }}>{children}</Inner></Room>;
}
function Inner({ children, onRefresh, footer, tabs, scrollRef, style, max, bottom = 0, header, onScroll }: any) {
  const { c } = useTheme();
  const inset = useSafeAreaInsets();
  const m = useMargin();
  const [busy, setBusy] = useState(false);
  const refresh = async () => { setBusy(true); try { await onRefresh(); } catch { /* der alte Stand bleibt sichtbar */ } finally { setBusy(false); } };
  return (
    <View style={{ flex: 1, backgroundColor: c.paper }}>
      <KeyboardAwareScrollView
        ref={scrollRef as Ref<ScrollView> as any} bottomOffset={32} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" scrollEventThrottle={32}
        onScroll={onScroll ? (e: any) => onScroll(e.nativeEvent.contentOffset.y) : undefined}
        refreshControl={onRefresh ? <RefreshControl refreshing={busy} onRefresh={refresh} tintColor={c.ink3} colors={[c.accent]} progressViewOffset={inset.top} /> : undefined}
        contentContainerStyle={{ paddingTop: inset.top + 8, paddingBottom: (tabs ? 0 : inset.bottom) + 32 + bottom, flexGrow: 1 }}
      >
        {header}
        <View style={[{ width: '100%', maxWidth: max, alignSelf: 'center', paddingHorizontal: m, flexGrow: 1 }, style]}>{children}</View>
      </KeyboardAwareScrollView>
      {footer}
    </View>
  );
}
