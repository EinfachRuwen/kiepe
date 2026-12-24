// Erweiterungen verwalten (Einstellungen) und ihre Anleitung. Format: docs/ERWEITERUNGEN.md
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Asset } from 'expo-asset';
import * as WebBrowser from 'expo-web-browser';
import { errorToast, toast } from '@web/store';
import { getLang } from '@web/i18n';
import { PERMISSION_TEXT, fillTemplate, type ExtManifest, type ExtPermission } from '@shared/extensions';
import { copyOf, del, get, patch, post } from '@/platform/api';
import { readBytes } from '@/platform/files';
import { baseUrl } from '@/platform/session';
import { MONO } from '@/theme';
import { go } from '@/features/nav';
import { pickFiles } from '@/features/pick';
import { L } from '@/features/text';
import { Banner, Button, Col, Glyph, Header, Input, Line, Link, Row, Rule, Screen, SectionTitle, Sheet, Spinner, Switch, T, confirm, relTime } from '@/ui';
import { reloadExtLinks } from './ext-links';
import { Markdown } from './markdown';
import { CopyCode } from './settings-integr';

interface Ext { id: string; name: string; version: string; manifest: ExtManifest; sourceUrl: string | null; enabled: boolean; connected: boolean; connectedAt: number | null; lastUsedAt: number | null; delivery: { at: number; status: number | null; error: string | null; failures: number } | null }
interface Preview { manifest: ExtManifest; permissions: Array<{ id: string; text: string; new: boolean }>; update: { id: string; from: string } | null }
type Source = { manifest: unknown } | { url: string };

export function ExtensionDocs() {
  const [md, setMd] = useState('');
  useEffect(() => {
    void (async () => {
      const a = Asset.fromModule(require('../../../docs/ERWEITERUNGEN.md'));
      await a.downloadAsync();
      setMd(new TextDecoder().decode(await readBytes(a.localUri ?? a.uri)));
    })().catch(errorToast);
  }, []);
  return (
    <Screen max={760}>
      <Header title={L('Erweiterungen', 'Extensions')} back="/settings?g=extensions" />
      {getLang() === 'en' && <T tone="ink2">This guide is in German. The manifest format, endpoints and examples work the same in every language.</T>}
      {md ? <Markdown text={md} /> : <Spinner center />}
    </Screen>
  );
}
export function Extensions() {
  const [list, setList] = useState<Ext[] | null>(() => copyOf<{ extensions: Ext[] }>('/api/extensions')?.extensions ?? null);
  const [allowed, setAllowed] = useState(true);
  const [url, setUrl] = useState('');
  const [text, setText] = useState('');
  const [paste, setPaste] = useState(false);
  const [preview, setPreview] = useState<{ p: Preview; source: Source } | null>(null);
  const [creds, setCreds] = useState<{ name: string; token: string; secret: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const load = () => get<{ allowed: boolean; extensions: Ext[] }>('/api/extensions').then((r) => { setList(r.extensions); setAllowed(r.allowed); reloadExtLinks(); }).catch((e) => { errorToast(e); setList((x) => x ?? []); });
  useEffect(() => { void load(); }, []);
  const run = async (fn: () => Promise<unknown>) => { setBusy(true); try { await fn(); } catch (e) { errorToast(e); } finally { setBusy(false); } };
  const check = (source: Source) => run(async () => setPreview({ p: await post<Preview>('/api/extensions/preview', source), source }));
  const fromFile = async () => {
    const [f] = await pickFiles(['application/json', 'text/plain']); if (!f) return;
    try { const b = await readBytes(f.uri); if (b.length > 64_000) { toast(L('Die Datei ist zu groß (höchstens 64 KB).', 'The file is too large (max. 64 KB).')); return; } await check({ manifest: JSON.parse(new TextDecoder().decode(b)) }); } catch { toast(L('Das ist keine gültige JSON-Datei.', 'This is not a valid JSON file.')); }
  };
  // Die Verbinden-Seite der Erweiterung läuft im Browserfenster; danach zeigt die Liste den neuen Stand
  const connect = async (x: Ext) => { const r = await post<{ url: string }>(`/api/extensions/${x.id}/connect`, {}); await WebBrowser.openBrowserAsync(r.url); await load(); };
  const install = () => run(async () => {
    const r = await post<{ extension: Ext }>('/api/extensions', preview!.source);
    const update = !!preview!.p.update;
    setPreview(null); setUrl(''); setText('');
    toast(update ? L('Erweiterung aktualisiert', 'Extension updated') : L('Erweiterung installiert', 'Extension installed'));
    await load();
    if (!update && r.extension.manifest.connect) await connect(r.extension);
  });
  return (
    <Col gap={16}>
      <T tone="ink2">{L('Erweiterungen verbinden Kiepe mit anderen Programmen, z. B. deinem Wochenplaner. Du lädst ihre Beschreibung (Manifest) hoch und entscheidest, was sie darf.', 'Extensions connect Kiepe with other programs, such as your weekly planner. You upload their description (manifest) and decide what they may do.')}</T>
      <Link onPress={() => go('/erweiterungen')}>{L('Anleitung und Entwickler-Doku', 'Guide and developer docs')}</Link>
      {!allowed && <Banner tone="danger">{L('Erweiterungen sind auf dieser Instanz ausgeschaltet (Verwaltung → Instanz).', 'Extensions are turned off on this instance (Admin → Instance).')}</Banner>}
      {!list ? <Spinner /> : !list.length ? <T tone="ink2">{L('Noch keine Erweiterungen installiert.', 'No extensions installed yet.')}</T> : list.map((x) => <Card key={x.id} x={x} allowed={allowed} busy={busy} run={run} load={load} connect={connect} onCreds={setCreds} onUpdate={() => check({ url: x.sourceUrl! })} />)}
      {allowed && (
        <Col gap={12}>
          <SectionTitle>{L('Erweiterung hinzufügen', 'Add extension')}</SectionTitle>
          <Button icon="file" onPress={fromFile}>{L('Manifest-Datei (.json)', 'Manifest file (.json)')}</Button>
          <Row gap={8}><View style={{ flex: 1 }}><Input value={url} onChangeText={setUrl} keyboardType="url" autoCapitalize="none" autoCorrect={false} placeholder="https://…/manifest.json" accessibilityLabel={L('Adresse des Manifests', 'Manifest address')} /></View><Button disabled={busy || !url.trim()} onPress={() => check({ url: url.trim() })}>{L('Prüfen', 'Check')}</Button></Row>
          <SectionTitle open={paste} onToggle={() => setPaste(!paste)}>{L('Manifest als Text einfügen', 'Paste manifest as text')}</SectionTitle>
          {paste && <><Input multiline value={text} onChangeText={setText} autoCapitalize="none" autoCorrect={false} spellCheck={false} style={{ minHeight: 160, fontFamily: MONO }} placeholder='{ "kiepe": 1, "id": "…" }' accessibilityLabel="Manifest" /><Button disabled={busy || !text.trim()} onPress={() => check({ manifest: text })}>{L('Prüfen', 'Check')}</Button></>}
        </Col>
      )}
      {preview && (
        <Sheet open onClose={() => setPreview(null)} title={preview.p.update ? L(`„${preview.p.manifest.name}“ aktualisieren`, `Update “${preview.p.manifest.name}”`) : L(`„${preview.p.manifest.name}“ installieren?`, `Install “${preview.p.manifest.name}”?`)} footer={<Button variant="primary" full busy={busy} onPress={install}>{preview.p.update ? L('Aktualisieren', 'Update') : L('Installieren', 'Install')}</Button>}>
          <T size="sm" tone="ink2">{`${preview.p.update ? `${preview.p.update.from} → ` : ''}${preview.p.manifest.version}${preview.p.manifest.author ? ` · ${preview.p.manifest.author}` : ''}`}</T>
          {!!preview.p.manifest.description && <T>{preview.p.manifest.description}</T>}
          {!!preview.p.manifest.homepage && <Link onPress={() => void WebBrowser.openBrowserAsync(preview.p.manifest.homepage!)}>{preview.p.manifest.homepage}</Link>}
          <T w={500}>{L('Diese Erweiterung darf', 'This extension may')}</T>
          <Permissions perms={preview.p.permissions} m={preview.p.manifest} />
          <T size="sm" tone="ink2">{L('Kiepe führt keinen Code der Erweiterung aus. Sie bekommt einen eigenen Zugang mit genau diesen Rechten, den du jederzeit trennen kannst. Teilen, Einladungen, Konto und Verwaltung sind für Erweiterungen immer gesperrt.', 'Kiepe does not run any code of the extension. It gets its own access with exactly these permissions, which you can disconnect at any time. Sharing, invitations, account and administration are always off limits.')}</T>
        </Sheet>
      )}
      {creds && <Sheet open onClose={() => setCreds(null)} title={L(`Zugang für „${creds.name}“`, `Credentials for “${creds.name}”`)}><T>{L('Nur jetzt sichtbar. Trag beides in die Erweiterung ein.', 'Only visible now. Enter both into the extension.')}</T><T size="sm" tone="ink2">Token (Authorization: Bearer …)</T><CopyCode>{creds.token}</CopyCode><T size="sm" tone="ink2">{L('Webhook-Schlüssel (Signatur prüfen)', 'Webhook secret (verify signatures)')}</T><CopyCode>{creds.secret}</CopyCode></Sheet>}
    </Col>
  );
}
function Card({ x, allowed, busy, run, load, connect, onCreds, onUpdate }: { x: Ext; allowed: boolean; busy: boolean; run: (fn: () => Promise<unknown>) => Promise<void>; load: () => Promise<void>; connect: (x: Ext) => Promise<void>; onCreds: (c: { name: string; token: string; secret: string }) => void; onUpdate: () => void }) {
  const [open, setOpen] = useState(false);
  const m = x.manifest; const d = x.delivery;
  const status = x.connected ? `${L('Verbunden', 'Connected')}${x.connectedAt ? ` ${relTime(x.connectedAt)}` : ''}${x.lastUsedAt ? ` · ${L('zuletzt benutzt', 'last used')} ${relTime(x.lastUsedAt)}` : ''}` : L('Noch nicht verbunden', 'Not connected yet');
  return (
    <Col gap={12}>
      <Rule />
      <Row gap={12} top>{m.icon ? <T size="2xl">{m.icon}</T> : <Glyph name="link" size={28} />}<View style={{ flex: 1 }}><T w={500}>{x.name}</T><T size="sm" tone="ink2">{`${x.version}${m.author ? ` · ${m.author}` : ''}`}</T>{!!m.description && <T size="sm" tone="ink2">{m.description}</T>}</View></Row>
      <Switch label={L('Eingeschaltet', 'Enabled')} hint={status} checked={x.enabled} onChange={(v) => void run(async () => { await patch(`/api/extensions/${x.id}`, { enabled: v }); await load(); })} />
      {d && <T size="sm" tone={d.error ? 'danger' : 'ink2'}>{`${L('Letztes Ereignis', 'Last event')} ${relTime(d.at)}: ${d.error ? `${d.error}${d.failures > 1 ? ` (${d.failures}×)` : ''}` : `OK (${d.status})`}`}</T>}
      <SectionTitle open={open} onToggle={() => setOpen(!open)}>{L('Rechte und Adressen', 'Permissions and addresses')}</SectionTitle>
      {open && <Permissions perms={m.permissions.map((p) => ({ id: p, text: '', new: false }))} m={m} />}
      <Row wrap gap={8}>
        <Button disabled={!allowed || busy} onPress={() => run(async () => {
          if (m.connect) return connect(x);
          if (x.connected && !(await confirm(L('Neuen Zugang erzeugen? Der bisherige gilt dann nicht mehr.', 'Create new credentials? The current ones stop working.')))) return;
          onCreds({ name: x.name, ...(await post<{ token: string; secret: string }>(`/api/extensions/${x.id}/credentials`, {})) }); await load();
        })}>{m.connect ? (x.connected ? L('Neu verbinden', 'Reconnect') : L('Verbinden', 'Connect')) : x.connected ? L('Neuer Zugang', 'New credentials') : L('Zugang erzeugen', 'Create credentials')}</Button>
        {!!m.webhook && x.connected && <Button variant="quiet" onPress={() => run(async () => { const r = await post<{ ok: boolean; status: number | null; error: string | null }>(`/api/extensions/${x.id}/test`, {}); toast(r.ok ? L(`Test angekommen (${r.status})`, `Test delivered (${r.status})`) : L(`Test nicht angekommen: ${r.error ?? r.status}`, `Test failed: ${r.error ?? r.status}`)); await load(); })}>{L('Test senden', 'Send test')}</Button>}
        {!!x.sourceUrl && <Button variant="quiet" disabled={busy || !allowed} onPress={onUpdate}>{L('Aktualisieren', 'Update')}</Button>}
        {x.connected && <Button variant="quiet" onPress={async () => { if (await confirm(L(`Verbindung zu „${x.name}“ trennen? Der Zugang wird sofort ungültig.`, `Disconnect “${x.name}”? Its access stops immediately.`), { danger: true })) await run(async () => { await post(`/api/extensions/${x.id}/disconnect`, {}); await load(); }); }}>{L('Trennen', 'Disconnect')}</Button>}
        <Button variant="danger" onPress={async () => { if (await confirm(L(`„${x.name}“ entfernen? Der Zugang wird widerrufen.`, `Remove “${x.name}”? Its access is revoked.`), { danger: true })) await run(async () => { await del(`/api/extensions/${x.id}`); toast(L('Entfernt', 'Removed')); await load(); }); }}>{L('Entfernen', 'Remove')}</Button>
      </Row>
      {m.links?.filter((l) => l.place === 'settings').map((l) => <Line key={l.url} lead="link" title={l.label} onPress={() => void WebBrowser.openBrowserAsync(fillTemplate(l.url, { kiepe: baseUrl() }))} />)}
    </Col>
  );
}
function Permissions({ perms, m }: { perms: Preview['permissions']; m: ExtManifest }) {
  const rows: Array<[string, string]> = perms.map((p) => ['check', `${p.text || PERMISSION_TEXT[p.id as ExtPermission]?.[getLang() === 'en' ? 'en' : 'de'] || p.id}${p.new ? ` (${L('neu', 'new')})` : ''}`]);
  if (!rows.length) rows.push(['minus', L('Keine Daten (nur Links)', 'No data (links only)')]);
  if (m.webhook) rows.push(['bell', `${L('Bekommt Ereignisse an', 'Receives events at')} ${new URL(m.webhook.url).host} (${m.webhook.events.join(', ')})`]);
  if (m.connect) rows.push(['link', `${L('Verbinden über', 'Connects via')} ${new URL(m.connect.url).host}`]);
  if (m.links?.length) rows.push(['forward', `${L('Links in Kiepe', 'Links in Kiepe')}: ${m.links.map((l) => l.label).join(', ')}`]);
  return <Col gap={8}>{rows.map(([g, x], i) => <Row key={i} gap={12} top><Glyph name={g} size={18} /><T size="sm" style={{ flex: 1 }}>{x}</T></Row>)}</Col>;
}
