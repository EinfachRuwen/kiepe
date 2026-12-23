// Fertige Kurzbefehle für iPhone, iPad und Mac: Code kopieren, laden, einrichten. Bau und Signatur: docs/KURZBEFEHLE.md
import { useRef, useState } from 'react';
import { Linking, View } from 'react-native';
import { errorToast, toast } from '@web/store';
import { MAIN, MORE, type Sc } from '@web/lib/shortcutsText';
import { setupCode, shortcutFileUrl } from '@shared/shortcut';
import { post } from '@/platform/api';
import { baseUrl } from '@/platform/session';
import { L } from '@/features/text';
import { Button, Col, Glyph, Header, Row, Screen, SectionTitle, T, copyText } from '@/ui';

const STEPS: Array<[string, string]> = [
  ['„Laden“ tippen, Safari fragt kurz nach → „Laden“.', 'Tap “Get”, Safari asks once → “Download”.'],
  ['Die Kurzbefehle-App öffnet sich → „Kurzbefehl hinzufügen“. Öffnet sie sich nicht: in Safari auf den Pfeil für Downloads tippen und die Datei öffnen.', 'The Shortcuts app opens → “Add Shortcut”. If not: tap the downloads arrow in Safari and open the file.'],
  ['„Kiepe einrichten“: ins Feld tippen → „Einsetzen“ → „Kurzbefehl hinzufügen“.', '“Set up Kiepe”: tap the field → “Paste” → “Add Shortcut”.'],
];
const TIPS: Array<[string, [string, string], [string, string]]> = [
  ['mic', ['Siri', 'Siri'], ['„Hey Siri, Auf die Einkaufsliste“, dann einfach sagen: „Milch, zwei Kilo Äpfel und Brot“.', '“Hey Siri, Auf die Einkaufsliste”, then just say: “milk, two kilos of apples and bread”.']],
  ['forward', ['Action-Taste und Zurücktippen', 'Action button and Back Tap'], ['Einstellungen → Action-Taste → Kurzbefehl, oder Bedienungshilfen → Tippen → Rückseite tippen.', 'Settings → Action Button → Shortcut, or Accessibility → Touch → Back Tap.']],
  ['clock', ['Automationen', 'Automations'], ['Kurzbefehle → Automation: „Ich gehe einkaufen“ beim Ankommen am Supermarkt, „Was gibt es heute“ jeden Tag um 17 Uhr.', 'Shortcuts → Automation: “Ich gehe einkaufen” when arriving at the supermarket, “Was gibt es heute” daily at 5 pm.']],
  ['globe', ['Mac und Apple Watch', 'Mac and Apple Watch'], ['Über iCloud sind die Kurzbefehle auch dort, auf der Watch mit Siri.', 'Via iCloud they are there too, on the Watch with Siri.']],
];
export default function Shortcuts() {
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const code = useRef<Promise<string> | null>(null);
  /** Ein Token pro Besuch reicht: mehrmals tippen legt kein zweites an. */
  const copy = async () => {
    setBusy(true);
    try {
      code.current ??= post<{ token: string }>('/api/tokens', { name: L('Kurzbefehle (iPhone)', 'Shortcuts (iPhone)'), scopes: ['read', 'write'] }).then((r) => setupCode(baseUrl(), r.token));
      const ok = await copyText(await code.current); setCopied(ok); return ok;
    } catch (e) { code.current = null; errorToast(e); return false; } finally { setBusy(false); }
  };
  const load = async (s: Sc) => { if (!copied && !(await copy())) return; toast(L('Kiepe-Code kopiert', 'Kiepe code copied')); await Linking.openURL(baseUrl() + shortcutFileUrl(s.name)).catch(errorToast); };
  return (
    <Screen max={720}>
      <Header title={L('Kurzbefehle', 'Shortcuts')} back="/settings?g=integr" />
      <Col gap={20}>
        <T tone="ink2">{L('Kiepe mit Siri, auf der Action-Taste und in Automationen. Zum Teilen brauchst du sie nicht: Das kann die App selbst.', 'Kiepe with Siri, on the Action button and in automations. You do not need them for sharing: the app does that itself.')}</T>
        <Col gap={12}>
          <SectionTitle>{L('1. Code kopieren', '1. Copy the code')}</SectionTitle>
          <T size="sm" tone="ink2">{L('Mit dem Code wissen die Kurzbefehle, wohin sie gehören. Er ist wie ein Passwort: Gib ihn nicht weiter. Widerrufen kannst du ihn unter Einstellungen → Integrationen.', 'The code tells the shortcuts where they belong. It is like a password: do not pass it on. You can revoke it under Settings → Integrations.')}</T>
          <Button variant={copied ? 'plain' : 'primary'} icon={copied ? 'check' : 'copy'} busy={busy} onPress={() => void copy()}>{copied ? L('Code ist kopiert', 'Code copied') : L('Kiepe-Code kopieren', 'Copy Kiepe code')}</Button>
        </Col>
        <Col gap={12}>
          <SectionTitle>{L('2. Laden und hinzufügen', '2. Download and add')}</SectionTitle>
          {STEPS.map((s, i) => <T key={i} size="sm">{`${i + 1}. ${L(...s)}`}</T>)}
          {[MAIN, ...MORE].map((s) => <Row key={s.name} gap={12} top style={{ paddingVertical: 8 }}><Glyph name={s.icon} size={24} /><View style={{ flex: 1, gap: 2 }}><T w={500}>{s.name}</T><T size="sm" tone="ink2">{L(...s.what)}</T></View><Button icon="download" label={`${s.name}: ${L('Laden', 'Get')}`} onPress={() => void load(s)}>{L('Laden', 'Get')}</Button></Row>)}
        </Col>
        <Col gap={12}><SectionTitle>{L('3. Benutzen', '3. Use')}</SectionTitle>{TIPS.map(([g, a, b]) => <Row key={g} gap={12} top><Glyph name={g} size={20} /><View style={{ flex: 1 }}><T w={500}>{L(...a)}</T><T size="sm" tone="ink2">{L(...b)}</T></View></Row>)}</Col>
      </Col>
    </Screen>
  );
}
