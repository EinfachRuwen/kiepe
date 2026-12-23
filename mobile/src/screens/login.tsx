// Anmelden: Adresse der eigenen Kiepe, QR-Code aus den Einstellungen oder ein eingefügter Link (Verbinden, Einladung, Gast, Rezept).
import { useEffect, useState } from 'react';
import { Platform, View } from 'react-native';
import { Image } from 'expo-image';
import { useIsFocused } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { errorToast } from '@web/store';
import { t } from '@web/i18n';
import { baseUrl, lastServer, REDIRECT } from '@/platform/session';
import { checkServer, completeLogin, connect, loginWithBrowser, normalizeUrl, parseConnect } from '@/features/login';
import { go } from '@/features/nav';
import { ScanSheet } from '@/features/scan';
import { L } from '@/features/text';
import { Button, Col, Field, Input, Row, Rule, Screen, Spinner, T, buzz } from '@/ui';
import { LegalLinks } from './markdown';

/** Gast-Liste, geteiltes Rezept oder Einladung aus einem eingefügten Link */
export function parseLink(input: string): { kind: 'g' | 'r' | 'invite'; server: string; token: string } | null {
  const m = /^(https?:\/\/[^/\s]+)\/(g|r|invite)\/([A-Za-z0-9_-]{1,128})/.exec(input.trim());
  return m ? { kind: m[2] as 'g', server: m[1], token: m[3] } : null;
}

export default function Login() {
  const [url, setUrl] = useState(lastServer().replace(/^https:\/\//, ''));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [scan, setScan] = useState(false);
  const run = async (raw: string) => {
    if (busy) return;
    setError(''); setBusy(true);
    try {
      const link = parseLink(raw);
      if (parseConnect(raw)) await connect(raw);
      else if (link && link.kind !== 'invite') go(`/${link.kind}/${link.token}?s=${encodeURIComponent(link.server)}`);
      else {
        const server = normalizeUrl(link?.server ?? raw);
        await checkServer(server);
        // Einladung: erst im Browserfenster Konto anlegen oder annehmen, danach mit demselben Fenster anmelden
        if (link) await WebBrowser.openAuthSessionAsync(`${server}/invite/${link.token}`, REDIRECT);
        await loginWithBrowser(server);
      }
    } catch (e) { buzz.warn(); setError((e as Error).message || t('common.error')); } finally { setBusy(false); }
  };
  return (
    <Screen max={440}>
      <View style={{ minHeight: 48 }} />
      <Col gap={24}>
        <Col gap={12}>
          <Image source={require('../../assets/splash.png')} style={{ width: 72, height: 72 }} contentFit="contain" accessibilityLabel="Kiepe" />
          <T size="3xl" serif w={500} accessibilityRole="header">{L('Willkommen bei Kiepe', 'Welcome to Kiepe')}</T>
          <T tone="ink2">{L('Verbinde die App mit deiner eigenen Kiepe. Deine Listen, Rezepte und Pläne sind danach sofort da.', 'Connect the app to your own Kiepe. Your lists, recipes and plans will be here right away.')}</T>
        </Col>
        <Field label={L('Adresse deiner Kiepe', 'Address of your Kiepe')}>
          <Input value={url} onChangeText={(v) => { setUrl(v); setError(''); }} placeholder="kiepe.beispiel.de" autoCapitalize="none" autoCorrect={false} keyboardType="url" inputMode="url" textContentType="URL" returnKeyType="go" onSubmitEditing={() => void run(url)} />
        </Field>
        {!!error && <T tone="danger" accessibilityRole="alert">{error}</T>}
        <Button variant="primary" full busy={busy} disabled={!url.trim()} onPress={() => void run(url)}>{L('Anmelden', 'Sign in')}</Button>
        <Row gap={12}><View style={{ flex: 1 }}><Rule /></View><T size="sm" tone="ink3">{L('oder', 'or')}</T><View style={{ flex: 1 }}><Rule /></View></Row>
        {Platform.OS !== 'web' && <Button icon="qr" full disabled={busy} onPress={() => setScan(true)}>{L('QR-Code scannen', 'Scan QR code')}</Button>}
        <T size="sm" tone="ink2">{L('Den QR-Code findest du in Kiepe am Computer unter Einstellungen → Integrationen. Einen Gast-Link, ein geteiltes Rezept oder eine Einladung kannst du oben einfügen.', 'You find the QR code in Kiepe on your computer under Settings → Integrations. You can also paste a guest link, a shared recipe or an invitation above.')}</T>
        <LegalLinks />
      </Col>
      {scan && <ScanSheet types={['qr']} title={L('QR-Code scannen', 'Scan QR code')} hint={L('Einstellungen → Integrationen → App verbinden', 'Settings → Integrations → Connect app')} onClose={() => setScan(false)} onCode={(code) => { setScan(false); void run(code); }} />}
    </Screen>
  );
}

/** Rückkehr aus dem Browserfenster als App-Link (vor allem Android). */
export function OAuthReturn({ query, signedIn }: { query: string; signedIn: boolean }) {
  useEffect(() => { void completeLogin(`kiepe://oauth?${query}`).catch(errorToast); }, [query]);
  const focused = useIsFocused(); // liegt die Seite nur noch im Hintergrund, darf sie niemanden mehr wegschicken
  useEffect(() => {
    if (!focused) return;
    if (signedIn) { go('/', true); return; }
    const x = setTimeout(() => go('/login', true), 20_000); // nichts kam zurück: neu versuchen lassen
    return () => clearTimeout(x);
  }, [signedIn, focused]);
  return <Screen><Spinner center /></Screen>;
}

/** kiepe://connect?…: QR-Code mit der Kamera-App gescannt. Fragt nach, damit kein fremder Link still ein Konto wechselt. */
export function ConnectLink({ url, code, signedIn: has }: { url: string; code: string; signedIn: boolean }) {
  // Dieselbe Kiepe noch einmal: erneuert die Anmeldung, z. B. mit Verwaltung
  const signedIn = has && baseUrl() !== normalizeUrl(url);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const link = `kiepe://connect?${new URLSearchParams({ url, code })}`;
  const ok = parseConnect(link);
  return (
    <Screen max={440}>
      <View style={{ minHeight: 48 }} />
      <Col gap={20}>
        <T size="2xl" serif w={500}>{ok ? L('Mit dieser Kiepe verbinden?', 'Connect to this Kiepe?') : L('Der Code ist ungültig', 'This code is not valid')}</T>
        {ok && <T size="lg">{ok.url.replace(/^https?:\/\//, '')}</T>}
        <T tone="ink2">{!ok ? L('Hol dir in den Einstellungen einen neuen.', 'Get a new one in the settings.') : signedIn ? L('Du bist schon angemeldet. Melde dich zuerst ab, wenn du die Kiepe wechseln willst.', 'You are already signed in. Sign out first if you want to switch.') : L('Mach das nur mit einem Code, den du gerade selbst geöffnet hast.', 'Only do this with a code you have just opened yourself.')}</T>
        {!!error && <T tone="danger" accessibilityRole="alert">{error}</T>}
        {ok && !signedIn && <Button variant="primary" full busy={busy} onPress={async () => { setBusy(true); setError(''); try { await connect(link); go('/', true); } catch (e) { setError((e as Error).message); setBusy(false); } }}>{L('Verbinden', 'Connect')}</Button>}
        <Button variant="quiet" full onPress={() => go('/', true)}>{t('common.cancel')}</Button>
      </Col>
    </Screen>
  );
}
