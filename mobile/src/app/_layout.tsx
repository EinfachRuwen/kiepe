import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import * as SystemUI from 'expo-system-ui';
import { useFonts } from 'expo-font';
import { Stack, useRootNavigationState } from 'expo-router';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { KeyboardProvider } from 'react-native-keyboard-controller';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { getLocales } from 'expo-localization';
import { boot, leanStore, refreshInvitations, saveNow, setState, useStore } from '@web/store';
import { setLang, t } from '@web/i18n';
import { safeGet } from '@web/lib/storage';
import { onResume } from '@/platform/platform';
import { flushStorage } from '@/platform/storage';
import { onSessionLost } from '@/platform/session';
import { FONTS, useTheme } from '@/theme';
import { Button, Col, SheetHost, T, Toasts } from '@/ui';
import { NewListSheet, ProfileSheet } from '@/screens/profile';
import { ShareIn } from '@/screens/share-in';
import { LockGate } from '@/features/lock';
import { startNative } from '@/features/start';
import { L } from '@/features/text';
import { PdfHost } from '@/features/pdf';

void SplashScreen.preventAutoHideAsync().catch(() => undefined);
// Vor der Anmeldung in der Sprache des Handys, danach gilt die Einstellung des Kontos
if (!safeGet('kiepe.me')) setLang(getLocales()[0]?.languageCode === 'de' ? 'de' : 'en');
leanStore();
const booting = boot({ instant: true });
AppState.addEventListener('change', (s) => { if (s !== 'active') { saveNow(); flushStorage(); } });

/** Fehler beim Zeichnen: statt eines Absturzes ein Hinweis mit Ausweg. */
export function ErrorBoundary({ error, retry }: { error: Error; retry: () => Promise<void> }) {
  console.error(error);
  return (
    <SafeAreaProvider>
      <Col gap={12} style={{ flex: 1, justifyContent: 'center', padding: 32, backgroundColor: '#f8f5ef' }}>
        <T size="lg" w={500} color="#1f1a15">{t('crash.h')}</T>
        <T color="#574f46">{L('Deine Daten sind sicher. Versuch es noch einmal.', 'Your data is safe. Please try again.')}</T>
        <T size="xs" color="#776e64">{error.message}</T>
        <Button variant="primary" onPress={() => void retry()}>{t('common.retry')}</Button>
      </Col>
    </SafeAreaProvider>
  );
}

export default function Root() {
  const [fonts, fontError] = useFonts(FONTS);
  const ready = useStore((s) => s.ready);
  const me = useStore((s) => s.me);
  const { c, dark } = useTheme();
  const nav = useRootNavigationState();
  const [native, setNative] = useState(false);

  useEffect(() => { void booting; return onSessionLost(() => { setState({ me: null }); }); }, []);
  useEffect(() => onResume(() => { if (me) void refreshInvitations(); }), [!!me]);
  useEffect(() => { void SystemUI.setBackgroundColorAsync(c.paper).catch(() => undefined); }, [c.paper]);
  const up = ready && (fonts || !!fontError);
  useEffect(() => { if (up) void SplashScreen.hideAsync().catch(() => undefined); }, [up]);
  // Mitteilungen, Schnellaktionen, Widgets und Hintergrundabgleich erst mit Konto und fertiger Navigation
  useEffect(() => { if (up && me && nav?.key && !native) { setNative(true); startNative(); } }, [up, me?.id, nav?.key]);
  if (!up) return null;
  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: c.paper }}>
      <SafeAreaProvider>
        <KeyboardProvider>
          <StatusBar style={dark ? 'light' : 'dark'} />
          <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.paper }, gestureEnabled: true }}>
            <Stack.Protected guard={!!me}>
              <Stack.Screen name="(tabs)" />
              <Stack.Screen name="lists/[id]/shop" options={{ animation: 'fade', gestureEnabled: false }} />
              <Stack.Screen name="recipes/[id]/cook" options={{ animation: 'fade', gestureEnabled: false }} />
              <Stack.Screen name="recipes/[id]/index" />
              <Stack.Screen name="recipes/[id]/edit" options={{ gestureEnabled: false }} />
              <Stack.Screen name="recipes/new" options={{ gestureEnabled: false }} />
              <Stack.Screen name="recipes/import" />
              <Stack.Screen name="recipes/discover" />
              <Stack.Screen name="lists/[id]/index" options={{ animation: 'none' }} />
              <Stack.Screen name="add" />
              <Stack.Screen name="cards" />
              <Stack.Screen name="stats" />
              <Stack.Screen name="bons" />
              <Stack.Screen name="artikel" />
              <Stack.Screen name="settings" />
              <Stack.Screen name="erweiterungen" />
              <Stack.Screen name="kurzbefehle" />
              <Stack.Screen name="admin" />
              <Stack.Screen name="share" />
              <Stack.Screen name="kochbuch/[token]" />
              <Stack.Screen name="haushalt/[token]" />
            </Stack.Protected>
            <Stack.Protected guard={!me}><Stack.Screen name="login" options={{ animation: 'fade' }} /></Stack.Protected>
          </Stack>
          {me && <><ProfileSheet /><NewListSheet /><PdfHost /><ShareIn /></>}
          <SheetHost />
          <Toasts />
          {me && <LockGate />}
        </KeyboardProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
