// Einstellungen → Integrationen: Geräte, API-Tokens, Siri und Links
import { useEffect, useState } from 'react';
import { Linking, Platform, View } from 'react-native';
import { errorToast, toast, useStore } from '@web/store';
import { getLang, t } from '@web/i18n';
import { del, get, post } from '@/platform/api';
import { baseUrl } from '@/platform/session';
import { MONO, useTheme } from '@/theme';
import { go } from '@/features/nav';
import { L } from '@/features/text';
import { Button, Check, Col, Field, Input, Line, Press, SectionTitle, Select, T, confirm, copyToast, relTime } from '@/ui';
import { Code } from './code';

export function CopyCode({ children }: { children: string }) {
  const { c, r } = useTheme();
  return <Press onPress={() => void copyToast(children)} accessibilityHint={t('common.copy')} style={{ backgroundColor: c.sunk, borderRadius: r.sm, padding: 12 }}><T size="sm" style={{ fontFamily: MONO }}>{children}</T></Press>;
}
interface Login { id: string; device: string; platform: string; admin: boolean; createdAt: number; lastUsedAt: number; current?: boolean }
export function AppDevices() {
  const me = useStore((s) => s.me)!;
  const [logins, setLogins] = useState<Login[]>([]);
  const load = () => get<{ logins: Login[] }>('/api/oauth/logins').then((r) => setLogins(r.logins)).catch(errorToast);
  useEffect(() => { void load(); }, []);
  return (
    <Col gap={8}>
      <SectionTitle>{L('Geräte mit der Kiepe-App', 'Devices with the Kiepe app')}</SectionTitle>
      <Col>{logins.map((l) => <Line key={l.id} lines={2} title={l.device} sub={[l.current ? L('dieses Gerät', 'this device') : `${L('zuletzt benutzt', 'last used')} ${relTime(l.lastUsedAt)}`, l.admin ? L('mit Verwaltung', 'with administration') : ''].filter(Boolean).join(' · ')} end={l.current ? undefined : <Button variant="quiet" onPress={async () => { if (await confirm(L(`„${l.device}“ abmelden?`, `Sign out “${l.device}”?`), { danger: true })) await del(`/api/oauth/logins/${l.id}`).then(load, errorToast); }}>{t('auth.logout')}</Button>} />)}</Col>
      <T size="sm" tone="ink2">{L(`Weiteres Gerät: Öffne ${baseUrl().replace(/^https?:\/\//, '')} im Browser, geh auf Einstellungen → Integrationen und scanne dort den QR-Code mit der App.`, `Another device: open ${baseUrl().replace(/^https?:\/\//, '')} in a browser, go to Settings → Integrations and scan the QR code there with the app.`)}{me.role === 'admin' ? ` ${L('Dort legst du auch fest, ob das Gerät die Verwaltung öffnen darf.', 'There you also decide whether the device may open administration.')}` : ''}</T>
    </Col>
  );
}
interface Token { id: string; name: string; prefix: string; scopes: string; last_used_at: number | null; revoked: number }
export function ApiTokens() {
  const [tokens, setTokens] = useState<Token[]>([]);
  const [name, setName] = useState('');
  const [write, setWrite] = useState(true);
  const [fresh, setFresh] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [mcp, setMcp] = useState(false);
  const load = () => get('/api/tokens').then((r) => setTokens(r.tokens)).catch(errorToast);
  useEffect(() => { void load(); }, []);
  const origin = baseUrl();
  const cfg = JSON.stringify({ mcpServers: { kiepe: { command: 'npx', args: ['-y', 'mcp-remote', `${origin}/mcp`, '--header', 'Authorization:${KIEPE_TOKEN}'], env: { KIEPE_TOKEN: `Bearer ${fresh ?? 'kp_…'}` } } } }, null, 2);
  return (
    <Col gap={12}>
      <SectionTitle>{t('settings.api')}</SectionTitle>
      <T size="sm" tone="ink2">{t('settings.apiHint')}</T>
      <Input value={name} onChangeText={setName} maxLength={60} placeholder={t('settings.tokenName')} accessibilityLabel={t('settings.tokenName')} />
      <Check checked={write} onChange={() => setWrite(!write)} label={L('darf Listen ändern', 'may change lists')}><T>{L('darf Listen ändern', 'may change lists')}</T></Check>
      <Button busy={busy} onPress={async () => { setBusy(true); try { const r = await post<{ token: string }>('/api/tokens', { name: name.trim() || 'Token', scopes: write ? ['read', 'write'] : ['read'] }); setFresh(r.token); setName(''); void load(); } catch (e) { errorToast(e); } finally { setBusy(false); } }}>{t('settings.tokenCreate')}</Button>
      {fresh && <Col gap={8}><T size="sm">{t('settings.tokenOnce')}</T><CopyCode>{fresh}</CopyCode></Col>}
      <Col>{tokens.map((x) => <Line key={x.id} disabled={!!x.revoked} lines={2} title={`${x.name} · ${x.prefix}…`} sub={`${x.scopes} · ${x.last_used_at ? relTime(x.last_used_at) : t('admin.never')}`} end={x.revoked ? undefined : <Button variant="quiet" onPress={async () => { if (await confirm(`${x.name}: ${t('settings.tokenRevoke')}?`, { danger: true })) await del(`/api/tokens/${x.id}`).then(load, errorToast); }}>{t('settings.tokenRevoke')}</Button>} />)}</Col>
      <SectionTitle open={mcp} onToggle={() => setMcp(!mcp)}>{L('Claude Desktop oder anderen MCP-Client verbinden', 'Connect Claude Desktop or another MCP client')}</SectionTitle>
      {mcp && <Col gap={8}><T size="sm">{L('MCP-Endpunkt (Streamable HTTP):', 'MCP endpoint (Streamable HTTP):')}</T><CopyCode>{`${origin}/mcp`}</CopyCode><T size="sm">{L('Clients mit Remote-MCP: Adresse eintragen und diesen Header:', 'Clients with remote MCP support: enter the address and this header:')}</T><CopyCode>{`Authorization: Bearer ${fresh ?? 'kp_…'}`}</CopyCode><T size="sm">{L('Für Claude Desktop (claude_desktop_config.json):', 'For Claude Desktop (claude_desktop_config.json):')}</T><CopyCode>{cfg}</CopyCode><T size="sm">REST (OpenAPI):</T><CopyCode>{`${origin}/api/openapi.json`}</CopyCode></Col>}
    </Col>
  );
}
export function Siri() {
  const lists = useStore((s) => s.lists).filter((l) => l.role !== 'viewer');
  const me = useStore((s) => s.me);
  const [listId, setListId] = useState(me?.default_list_id ?? lists[0]?.id ?? '');
  const [open, setOpen] = useState(false);
  const list = lists.find((l) => l.id === listId) ?? lists[0];
  if (!list) return null;
  const origin = baseUrl();
  const own = `kiepe://add?list=${encodeURIComponent(list.name)}&item=`;
  const body = JSON.stringify({ list: list.name, text: L('2 kg Äpfel, Milch und Brot', '2 kg apples, milk and bread') });
  return (
    <Col gap={12}>
      <SectionTitle>{t('siri.title')}</SectionTitle>
      {Platform.OS !== 'android' && <Line lead="sparkles" title={L('Fertige Kurzbefehle', 'Ready-made shortcuts')} sub={L('Siri, Teilen-Menü, Action-Taste und Automationen.', 'Siri, share sheet, Action button and automations.')} lines={2} chevron onPress={() => go('/kurzbefehle')} />}
      <SectionTitle open={open} onToggle={() => setOpen(!open)}>{L('Selbst bauen', 'Build your own')}</SectionTitle>
      {open && (
        <Col gap={12}>
          <T size="sm" tone="ink2">{t('siri.hint')}</T>
          <Field label={t('siri.list')}><Select label={t('siri.list')} value={list.id} onChange={setListId} options={lists.map((l) => ({ value: l.id, label: l.name }))} /></Field>
          <T w={500}>{t('siri.linkTitle')}</T><T size="sm" tone="ink2">{L('Hinter „item=“ kommt der Artikel. Der Link öffnet diese App.', 'Put the item after “item=”. The link opens this app.')}</T><CopyCode>{own}</CopyCode>
          <T w={500}>{t('siri.apiTitle')}</T><T size="sm" tone="ink2">{t('siri.apiHint')}</T><CopyCode>{`${origin}/api/add?format=text`}</CopyCode><CopyCode>{body}</CopyCode>
          <T size="sm" tone="ink2">{t('siri.steps')}</T>
          {(['siri.step1', 'siri.step2', 'siri.step3', 'siri.step4'] as const).map((k, i) => <T key={k} size="sm">{`${i + 1}. ${t(k)}`}</T>)}
        </Col>
      )}
    </Col>
  );
}
