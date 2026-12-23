// Verwaltung: gleiche Bereiche wie web/src/views/Admin.tsx. Braucht eine App-Anmeldung mit Verwaltungsrecht.
import { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { Image } from 'expo-image';
import * as WebBrowser from 'expo-web-browser';
import { categoryName, errorToast, getMatcher, getState, refreshInstance, setState, toast, useStore } from '@web/store';
import { getLang, t } from '@web/i18n';
import { builtinCatalog } from '@shared/catalog';
import { applyOverrides } from '@shared/overrides';
import { Matcher } from '@shared/matcher';
import type { CatalogItem } from '@shared/types';
import { api, del, get, patch, post } from '@/platform/api';
import { getSession } from '@/platform/session';
import { MONO, useTheme } from '@/theme';
import { go } from '@/features/nav';
import { L } from '@/features/text';
import { Banner, Button, Col, Empty, Field, Header, Icon, IconButton, IconPicker, Input, Line, Link, Row, Screen, SectionTitle, Segmented, Select, Sheet, Spinner, Switch, T, confirm, copyToast, relTime } from '@/ui';
import { ColorPick } from './books';
import { Markdown } from './markdown';
import { CopyCode } from './settings-integr';

const TABS = [['overview', 'chart'], ['users', 'users'], ['invites', 'link'], ['instance', 'home'], ['email', 'bell'], ['ai', 'sparkles'], ['db', 'folder'], ['errors', 'shield'], ['legal', 'file'], ['catalog', 'basket'], ['audit', 'history'], ['tokens', 'key']] as const;
type Tab = (typeof TABS)[number][0];
const tabName = (x: Tab) => (x === 'errors' ? L('Fehler', 'Errors') : t(`admin.${x}` as 'admin.users'));
const num = (n: number | null | undefined) => (n ?? 0).toLocaleString(getLang());
const when = (d: number | string) => new Date(d).toLocaleString(getLang(), { dateStyle: 'medium', timeStyle: 'short' });
const dead = (x: { revoked?: unknown; expires_at?: number | null; uses: number; max_uses: number }) => !!x.revoked || (!!x.expires_at && x.expires_at < Date.now()) || x.uses >= x.max_uses;
/** Laden mit Fehlerhinweis; erneut über das zweite Feld */
function useLoad<R = any>(path: string, dep = ''): [R | null, () => Promise<void>] {
  const [d, setD] = useState<R | null>(null);
  const load = () => get<R>(path).then(setD).catch(errorToast) as Promise<void>;
  useEffect(() => { void load(); }, [path, dep]);
  return [d, load];
}
const Kv = ({ rows }: { rows: Array<[string, string | number]> }) => <Col>{rows.map(([k, v]) => <Row key={k} between gap={16} style={{ minHeight: 40 }}><T tone="ink2" style={{ flex: 1 }}>{k}</T><T w={500} num>{typeof v === 'number' ? num(v) : v}</T></Row>)}</Col>;
function Meter({ pct, marks = [] }: { pct: number; marks?: number[] }) {
  const { c } = useTheme();
  return <View accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: Math.round(pct) }} style={{ height: 10, borderRadius: 5, backgroundColor: c.sunk, overflow: 'hidden' }}><View style={{ height: 10, width: `${Math.min(100, pct)}%`, backgroundColor: c.accent }} />{marks.map((m) => <View key={m} style={{ position: 'absolute', left: `${m}%`, top: 0, bottom: 0, width: 2, backgroundColor: c.ink3 }} />)}</View>;
}

export default function Admin({ tab }: { tab?: string }) {
  const me = useStore((s) => s.me);
  const cur = TABS.find(([x]) => x === tab)?.[0];
  if (me?.role !== 'admin') return <Screen><Header title={t('admin.title')} back="/" /><Empty icon="key" title={L('Nur für Admins', 'Admins only')} /></Screen>;
  if (!getSession()?.scopes.includes('admin')) return <Screen max={560}><Header title={t('admin.title')} back="/" /><Empty icon="key" title={L('Dieses Gerät darf nicht verwalten', 'This device may not administrate')}>{L('Öffne deine Kiepe im Browser, geh auf Einstellungen → Integrationen, erlaube die Verwaltung und scanne den QR-Code mit der Kamera.', 'Open your Kiepe in a browser, go to Settings → Integrations, allow administration and scan the QR code with the camera.')}</Empty></Screen>;
  if (!cur) return <Screen max={640}><Header title={t('admin.title')} back="/" /><Col>{TABS.map(([x, g], i) => <Line key={x} lead={g} title={tabName(x)} chevron last={i === TABS.length - 1} onPress={() => go(`/admin?t=${x}`)} />)}</Col></Screen>;
  const V = { overview: Overview, users: Users, invites: Invites, instance: Instance, email: Email, ai: Ai, db: Db, errors: Errors, legal: Legal, catalog: Catalog, audit: Audit, tokens: Tokens }[cur];
  return <Screen max={760}><Header title={tabName(cur)} back="/admin" /><Col gap={16}><V /></Col></Screen>;
}

function Overview() {
  const [s] = useLoad('/api/admin/stats');
  if (!s) return <Spinner />;
  return (
    <>
      <Version />
      <Kv rows={[[L('Nutzer', 'Users'), s.users], [L('Diese Woche aktiv', 'Active this week'), s.activeUsers], [L('Listen', 'Lists'), s.lists], [L('Offene Artikel', 'Open items'), s.openItems], [L('Einkäufe (7 Tage)', 'Purchases (7 days)'), s.purchasesWeek], [L('Rezepte', 'Recipes'), s.recipes], [L('Aktive API-Tokens', 'Active API tokens'), s.tokens], [L('Push-Geräte', 'Push devices'), s.pushSubs]]} />
      {s.topItems.length > 0 && <View><SectionTitle>{L('Beliebt in den letzten 30 Tagen', 'Popular in the last 30 days')}</SectionTitle><Kv rows={s.topItems.map((x: { name: string; n: number }) => [x.name, x.n])} /></View>}
    </>
  );
}
function Version() {
  const [v, setV] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const load = (fresh = false) => { setBusy(true); return get(`/api/admin/version${fresh ? '?refresh=1' : ''}`).then(setV).catch((e) => { if (fresh) errorToast(e); }).finally(() => setBusy(false)); };
  useEffect(() => { void load(); }, []);
  if (!v) return null;
  const sha = (x: string | null) => (x ? x.slice(0, 7) : ''); const day = (d: string | null) => (d ? new Date(d).toLocaleDateString(getLang()) : '');
  const up = v.upstream;
  return (
    <Col gap={8}>
      <T w={500}>{[t('version.running', { version: v.current.version }), sha(v.current.commit), day(v.current.commitDate)].filter(Boolean).join(' · ')}</T>
      {up && (up.error ? <T size="sm" tone="ink2">{t('version.checkFailed')}</T> : v.updateAvailable ? <Banner>{[t('version.available'), up.version && t('version.upstream', { version: up.version }), sha(up.commit), day(up.commitDate)].filter(Boolean).join(' · ')}</Banner> : <T size="sm" tone="ink2">{t('version.upToDate', { repo: v.repo })}</T>)}
      <Row gap={16} wrap><Button variant="quiet" busy={busy} onPress={() => load(true)}>{t('version.check')}</Button><Link onPress={() => void WebBrowser.openBrowserAsync(v.guideUrl)}>{v.updateAvailable ? t('version.howTo') : t('version.guide')}</Link></Row>
    </Col>
  );
}
interface User { id: string; name: string; email: string; role: 'user' | 'admin'; disabled: number; show_intro: number; last_login_at: number | null }
const ROLES = () => [{ value: 'user' as const, label: L('Nutzer', 'User') }, { value: 'admin' as const, label: 'Admin' }];
function Users() {
  const me = useStore((s) => s.me);
  const [d, load] = useLoad<{ users: User[] }>('/api/admin/users');
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [f, setF] = useState<{ name: string; email: string; role: 'user' | 'admin' }>({ name: '', email: '', role: 'user' });
  const [link, setLink] = useState('');
  const act = async (fn: () => Promise<unknown>) => { try { await fn(); await load(); } catch (e) { errorToast(e); } };
  const u = d?.users.find((x) => x.id === open);
  if (!d) return <Spinner />;
  return (
    <>
      <Button icon="plus" onPress={() => setAdding(true)}>{t('admin.newUser')}</Button>
      {!!link && <Col gap={8}><T size="sm">{L('Gib diesen Link weiter (kein E-Mail-Versand):', 'Pass this link on (no email provider):')}</T><CopyCode>{link}</CopyCode></Col>}
      <Col>{d.users.map((x) => <Line key={x.id} lead={x.role === 'admin' ? 'shield' : 'user'} lines={2} title={x.name} sub={[x.email, x.disabled ? t('admin.disable') : '', x.show_intro ? L('Einstieg ausstehend', 'Intro pending') : '', x.last_login_at ? relTime(x.last_login_at) : t('admin.never')].filter(Boolean).join(' · ')} chevron onPress={() => setOpen(x.id)} />)}</Col>
      {u && (
        <Sheet open onClose={() => setOpen(null)} title={u.name}>
          <T tone="ink2">{u.email}</T>
          <Col>
            <Line lead="sparkles" title={u.show_intro ? L('Einstieg nicht mehr zeigen', 'Don’t show intro') : L('Einstieg erneut zeigen', 'Show intro again')} onPress={() => void act(() => patch(`/api/admin/users/${u.id}`, { showIntro: !u.show_intro }))} />
            {u.id !== me?.id && <>
              <Line lead="shield" title={u.role === 'admin' ? t('admin.demote') : t('admin.promote')} onPress={async () => { if (await confirm(`${u.name}: ${u.role === 'admin' ? t('admin.demote') : t('admin.promote')}?`)) await act(() => patch(`/api/admin/users/${u.id}`, { role: u.role === 'admin' ? 'user' : 'admin' })); }} />
              <Line lead={u.disabled ? 'check' : 'close'} title={u.disabled ? t('admin.enable') : t('admin.disable')} onPress={() => void act(() => patch(`/api/admin/users/${u.id}`, { disabled: !u.disabled }))} />
              <Line lead="key" title={t('admin.resetPw')} onPress={() => void act(async () => { const r = await post<{ url?: string }>(`/api/admin/users/${u.id}/reset-password`); setOpen(null); if (r.url) setLink(r.url); else toast(t('settings.list.mailSent')); })} />
              <Line lead="trash" tone="danger" last title={t('common.delete')} onPress={async () => { if (await confirm(`${u.email}: ${t('common.delete')}?`, { danger: true })) { setOpen(null); await act(() => del(`/api/admin/users/${u.id}`)); } }} />
            </>}
          </Col>
        </Sheet>
      )}
      {adding && (
        <Sheet open onClose={() => setAdding(false)} title={t('admin.newUser')} footer={<Button variant="primary" full disabled={!f.name.trim() || !/^\S+@\S+$/.test(f.email)} onPress={() => act(async () => { const r = await post<{ resetUrl?: string }>('/api/admin/users', f); setAdding(false); setF({ name: '', email: '', role: 'user' }); if (r.resetUrl) setLink(r.resetUrl); else toast(t('settings.list.mailSent')); })}>{t('common.create')}</Button>}>
          <Field label={t('auth.name')}><Input value={f.name} onChangeText={(name) => setF({ ...f, name })} maxLength={60} /></Field>
          <Field label={t('auth.email')}><Input value={f.email} onChangeText={(v) => setF({ ...f, email: v.trim() })} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} /></Field>
          <Segmented label={L('Rolle', 'Role')} value={f.role} options={ROLES()} onChange={(role) => setF({ ...f, role })} />
        </Sheet>
      )}
    </>
  );
}
function Invites() {
  const [d, load] = useLoad<{ invites: any[] }>('/api/admin/invites');
  const [f, setF] = useState<{ email: string; maxUses: string; days: string; role: 'user' | 'admin' }>({ email: '', maxUses: '1', days: '14', role: 'user' });
  const [last, setLast] = useState('');
  const [busy, setBusy] = useState(false);
  const create = async () => {
    setBusy(true);
    try { const r = await post<{ url: string; mailed?: boolean }>('/api/admin/invites', { email: f.email || undefined, maxUses: Math.max(1, Number(f.maxUses) || 1), days: Math.max(1, Number(f.days) || 1), role: f.role }); setLast(r.url); if (r.mailed === true) toast(t('settings.list.mailSent')); else await copyToast(r.url); await load(); } catch (e) { errorToast(e); } finally { setBusy(false); }
  };
  return (
    <>
      <Field label={t('settings.list.inviteEmail')}><Input value={f.email} onChangeText={(v) => setF({ ...f, email: v.trim() })} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} /></Field>
      <Row gap={12} top><View style={{ flex: 1 }}><Field label={t('admin.uses')}><Input value={f.maxUses} editable={!f.email} keyboardType="number-pad" onChangeText={(maxUses) => setF({ ...f, maxUses })} /></Field></View><View style={{ flex: 1 }}><Field label={L('Tage gültig', 'Days valid')}><Input value={f.days} keyboardType="number-pad" onChangeText={(days) => setF({ ...f, days })} /></Field></View></Row>
      <Segmented label={L('Rolle', 'Role')} value={f.role} options={ROLES()} onChange={(role) => setF({ ...f, role })} />
      <Button variant="primary" busy={busy} onPress={create}>{t('admin.newInvite')}</Button>
      {!!last && <CopyCode>{last}</CopyCode>}
      {!d ? <Spinner /> : <Col>{d.invites.map((i) => <Line key={i.id} lines={2} disabled={dead(i)} title={i.email ?? (i.list_name ? `„${i.list_name}“` : L('Link', 'Link'))} sub={`${i.uses}/${i.max_uses} · ${t('admin.expires')} ${i.expires_at ? new Date(i.expires_at).toLocaleDateString(getLang()) : '∞'}`} end={dead(i) ? undefined : <Row gap={4}><IconButton icon="copy" label={t('common.copy')} onPress={() => void copyToast(i.url)} /><IconButton icon="close" label={t('admin.revoke')} onPress={() => void del(`/api/admin/invites/${i.id}`).then(load, errorToast)} /></Row>} />)}</Col>}
    </>
  );
}
function useSettings() {
  const [s, load] = useLoad('/api/admin/settings');
  const save = async (changes: Record<string, string>) => { try { await patch('/api/admin/settings', changes); toast(t('common.saved')); await load(); void refreshInstance(); } catch (e) { errorToast(e); } };
  return { s, save };
}
type Save = (c: Record<string, string>) => Promise<void>;
/** Textfeld, das beim Verlassen speichert, wenn sich etwas geändert hat */
function Text({ label, hint, value, onSave, required, ...rest }: { label: string; hint?: string; value: string; onSave: (v: string) => void; required?: boolean } & Partial<React.ComponentProps<typeof Input>>) {
  const [v, setV] = useState(value ?? '');
  useEffect(() => setV(value ?? ''), [value]);
  return <Field label={label} hint={hint}><Input {...rest} value={v} onChangeText={setV} onBlur={() => { const x = v.trim(); if (x === (value ?? '')) return; if (required && !x) { setV(value); return; } onSave(x); }} /></Field>;
}
function Instance() {
  const { s, save } = useSettings();
  if (!s) return <Spinner />;
  const st = s.settings;
  return (
    <>
      <Switch label={t('admin.registration')} hint={t('admin.registrationHint')} checked={st.registration_open === 'true'} onChange={(v) => void save({ registration_open: String(v) })} />
      <Switch label={t('admin.directory')} hint={t('admin.directoryHint')} checked={st.user_directory === 'true'} onChange={(v) => void save({ user_directory: String(v) })} />
      <Switch label={L('Erweiterungen erlauben', 'Allow extensions')} hint={L('Aus: nichts installieren, Zugänge von Erweiterungen gelten nicht mehr, keine Ereignisse werden verschickt.', 'Off: no installs, extension access stops working, no events are sent.')} checked={st.extensions_enabled !== 'false'} onChange={(v) => void save({ extensions_enabled: String(v) })} />
      <Text label={t('admin.instanceName')} value={st.instance_name} required maxLength={60} onSave={(v) => void save({ instance_name: v })} />
      <Text label={t('admin.welcome')} value={st.welcome_text} multiline onSave={(v) => void save({ welcome_text: v })} />
      <Field label={t('admin.accent')}><ColorPick value={st.accent} onChange={(accent) => void save({ accent })} /></Field>
      <T size="sm" tone="ink2">{s.photos.r2 ? L('Fotos liegen in R2.', 'Photos are stored in R2.') : L('Fotos liegen in D1 (höchstens 1,5 MB pro Foto). Für viele Fotos hilft ein R2-Bucket.', 'Photos are stored in D1 (max. 1.5 MB each). Add an R2 bucket for larger amounts.')}</T>
    </>
  );
}
function Email() {
  const { s, save } = useSettings();
  const [to, setTo] = useState('');
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  if (!s) return <Spinner />;
  const st = s.settings; const e = s.email;
  const status = e.resendKeySource === 'admin' ? t('admin.resendFromAdmin', { hint: e.resendKeyHint ?? '' }) : e.resendKeySource === 'env' ? t('admin.resendFromEnv', { hint: e.resendKeyHint ?? '' }) : t('admin.resendNone');
  return (
    <>
      {!e.provider && <Banner>{t('admin.emailNone')}</Banner>}
      <Field label={t('admin.emailProvider')}><Select label={t('admin.emailProvider')} value={st.email_provider as string} onChange={(v) => void save({ email_provider: v })} options={[{ value: 'auto', label: `${L('Automatisch', 'Automatic')} (${e.provider ?? '–'})` }, { value: 'resend', label: `Resend${e.resendConfigured ? '' : L(' (API-Schlüssel fehlt)', ' (API key missing)')}` }, { value: 'cloudflare', label: `Cloudflare Email${e.bindingConfigured ? '' : L(' (Binding fehlt)', ' (binding missing)')}` }, { value: 'webhook', label: 'Webhook / SMTP-Relay' }, { value: 'off', label: L('Aus', 'Off') }]} /></Field>
      <Field label={t('admin.resendKey')} hint={`${status} ${t('admin.resendKeyHint')}`}><Input value={key} onChangeText={setKey} secureTextEntry autoCapitalize="none" autoCorrect={false} placeholder="re_…" /></Field>
      <Row gap={8}><Button disabled={!key.trim()} onPress={async () => { await save({ resend_api_key: key.trim() }); setKey(''); }}>{t('common.save')}</Button>{e.resendKeyStored && <Button variant="quiet" onPress={async () => { if (await confirm(`${t('admin.resendKey')}: ${t('common.remove')}?`, { danger: true })) await save({ resend_api_key: '' }); }}>{t('common.remove')}</Button>}</Row>
      <Text label={t('admin.emailFrom')} hint={e.envFrom ? `EMAIL_FROM: ${e.envFrom}` : undefined} value={st.email_from} placeholder="Kiepe <kiepe@deine-domain.de>" autoCapitalize="none" autoCorrect={false} onSave={(v) => void save({ email_from: v })} />
      <Text label={t('admin.webhook')} hint={L('Bekommt POST-JSON {from, to, subject, html, text}', 'Receives POST JSON {from, to, subject, html, text}')} value={st.email_webhook_url} keyboardType="url" autoCapitalize="none" autoCorrect={false} onSave={(v) => void save({ email_webhook_url: v })} />
      <Field label={t('admin.testEmail')}><Input value={to} onChangeText={setTo} placeholder={getState().me?.email} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} /></Field>
      <Button busy={busy} onPress={async () => { setBusy(true); try { const r = await post<{ sent: boolean; provider?: string; reason?: string }>('/api/admin/email/test', to.trim() ? { to: to.trim() } : {}); toast(r.sent ? L(`Gesendet über ${r.provider}`, `Sent via ${r.provider}`) : `${t('common.error')}: ${r.reason}`); } catch (x) { errorToast(x); } finally { setBusy(false); } }}>{t('admin.testEmail')}</Button>
    </>
  );
}
function Ai() {
  const [info, load] = useLoad('/api/admin/ai');
  const [busy, setBusy] = useState(false);
  const [out, setOut] = useState<{ img?: string; err?: string } | null>(null);
  if (!info) return <Spinner />;
  const save = async (c: Record<string, string>) => { try { await patch('/api/admin/settings', c); toast(t('common.saved')); await load(); } catch (e) { errorToast(e); } };
  const st = info.settings; const u = info.usage;
  const images = u.byKind.find((k: any) => k.kind === 'image')?.calls ?? 0;
  const test = async () => { setBusy(true); setOut(null); try { setOut({ img: (await post<{ image: string }>('/api/ai/image', { kind: 'icon', subject: 'Apfel' })).image }); } catch (e) { const x = e as { status?: number; code?: string; message?: string }; setOut({ err: `${x.status ?? ''} ${x.code ?? ''}: ${x.message ?? String(e)}` }); } finally { setBusy(false); void load(); } };
  const share = (d: number) => void save({ ai_image_share: String(Math.min(80, Math.max(10, st.share + d))) });
  return (
    <>
      {!info.available && <Banner>{t('aiadmin.unavailable')}</Banner>}
      <Switch label={t('aiadmin.enabled')} hint={t('aiadmin.enabledHint')} checked={st.enabled} onChange={(v) => void save({ ai_images: String(v) })} />
      {st.enabled && <>
        <Field label={t('aiadmin.limit')} hint={t(`aiadmin.modeHint.${st.mode}` as 'aiadmin.modeHint.auto')}><Segmented label={t('aiadmin.limit')} value={st.mode as 'auto'} onChange={(v) => void save({ ai_image_limit: v })} options={(['auto', 'fixed', 'none'] as const).map((v) => ({ value: v as 'auto', label: t(`aiadmin.mode.${v}`) }))} /></Field>
        {st.mode === 'auto' && <Field label={t('aiadmin.share').replace('{n}', String(st.share))} hint={t('aiadmin.shareHint').replace('{n}', String(Math.floor((u.freeNeurons * st.share) / 100 / u.neuronsPerImage)))}><Row gap={8}><IconButton icon="minus" label="−5 %" disabled={st.share <= 10} onPress={() => share(-5)} /><View style={{ flex: 1 }}><Meter pct={st.share} /></View><IconButton icon="plus" label="+5 %" disabled={st.share >= 80} onPress={() => share(5)} /></Row></Field>}
        {st.mode === 'fixed' && <Text label={t('aiadmin.perUser')} value={String(st.perUser)} required keyboardType="number-pad" onSave={(v) => +v && void save({ ai_image_per_user: String(Math.min(500, Math.max(1, Math.round(+v)))) })} />}
        {st.mode !== 'none' && <><Switch label={t('aiadmin.adminExempt')} checked={st.adminExempt} onChange={(v) => void save({ ai_image_admin_exempt: String(v) })} /><Switch label={t('aiadmin.beyondFree')} hint={t('aiadmin.beyondFreeHint')} checked={st.beyondFree} onChange={(v) => void save({ ai_image_beyond_free: String(v) })} /></>}
        {info.sample && <T w={500}>{info.sample.unlimited ? t('aiadmin.nowUnlimited') : t('aiadmin.now').replace('{limit}', String(info.sample.limit)).replace('{left}', String(info.sample.remaining))}</T>}
        {info.available && <><Button icon="sparkles" busy={busy} onPress={test}>{busy ? t('aiimg.busy') : t('aiadmin.test')}</Button>{out?.img && <Image source={{ uri: out.img }} style={{ width: 128, height: 128 }} />}{out?.err && <Banner tone="danger">{out.err}</Banner>}</>}
      </>}
      <SectionTitle>{t('aiadmin.today')}</SectionTitle>
      <Meter pct={(u.neuronsToday / u.freeNeurons) * 100} marks={[(u.safeNeurons / u.freeNeurons) * 100]} />
      <T size="sm" tone="ink2">{t('aiadmin.neurons').replace('{used}', num(u.neuronsToday)).replace('{free}', num(u.freeNeurons)).replace('{images}', String(images))}</T>
      <Kv rows={u.byKind.map((k: any) => [t(`aiadmin.kind.${k.kind}` as 'aiadmin.kind.image'), `${k.kind === 'prompt' ? '' : `${k.calls} × · `}${num(k.neurons)} Neurons`])} />
      {u.users.length > 0 && <><SectionTitle>{t('aiadmin.users')}</SectionTitle><Kv rows={u.users.map((x: any) => [x.name, t('aiadmin.userRow').replace('{today}', String(x.today)).replace('{week}', String(x.week))])} /></>}
    </>
  );
}
function Db() {
  const [d, load] = useLoad('/api/admin/d1');
  const { s, save } = useSettings();
  const [mig, setMig] = useState('');
  const [busy, setBusy] = useState(false);
  if (!d || !s) return <Spinner />;
  const st = s.settings;
  const migrate = async () => {
    setBusy(true); let total = 0;
    try { for (let i = 0; i < 200; i++) { const r = await post<{ migrated?: number; done?: boolean }>('/api/admin/photos/migrate-r2?limit=25'); total += r.migrated ?? 0; setMig(`${total} …`); if (r.done || !r.migrated) break; } setMig(t('dbadmin.migrated').replace('{n}', String(total))); } catch (e) { setMig((e as Error).message); } finally { setBusy(false); }
  };
  const budget = (k: string) => (v: string) => void save({ [k]: String(Math.max(0, Math.round(Number(v) || 0))) }).then(load);
  return (
    <>
      <T size="sm" tone="ink2">{t('dbadmin.hint')}</T>
      {d.active ? <><T w={500}>{t(`dbadmin.mode.${d.level ?? 0}` as 'dbadmin.mode.0')}</T><Field label={t('dbadmin.read').replace('{used}', num(d.rowsRead)).replace('{budget}', num(d.budget.read))}><Meter pct={d.readPercent} marks={[70, 95]} /></Field><Field label={t('dbadmin.write').replace('{used}', num(d.rowsWritten)).replace('{budget}', num(d.budget.write))}><Meter pct={d.writePercent} marks={[70, 95]} /></Field></> : <Banner>{t('dbadmin.inactive')}</Banner>}
      <Text label={t('dbadmin.readBudget')} hint={t('dbadmin.budgetHint')} value={st.d1_daily_read_budget ?? '4000000'} keyboardType="number-pad" onSave={budget('d1_daily_read_budget')} />
      <Text label={t('dbadmin.writeBudget')} value={st.d1_daily_write_budget ?? '80000'} keyboardType="number-pad" onSave={budget('d1_daily_write_budget')} />
      <SectionTitle>{t('dbadmin.r2')}</SectionTitle><T size="sm" tone="ink2">{t('dbadmin.r2Hint')}</T>
      <Button busy={busy} onPress={migrate}>{t('dbadmin.migrate')}</Button>{!!mig && <T tone="ink2">{mig}</T>}
      <Backups />
    </>
  );
}
interface Backup { name: string; kind: 'daily' | 'manual' | 'undo'; size: number; at: number }
interface Restore { name: string; createdAt: number; tables: Array<{ table: string; now: number; backup: number; add: number; change: number; remove: number }>; total: { add: number; change: number; remove: number }; token: string }
function Backups() {
  const [info, load] = useLoad<{ available: boolean; backups: Backup[] }>('/api/admin/backups');
  const [busy, setBusy] = useState('');
  const [pv, setPv] = useState<Restore | null>(null);
  if (!info) return <Spinner />;
  const run = async (id: string, fn: () => Promise<unknown>) => { setBusy(id); try { await fn(); } catch (e) { errorToast(e); } finally { setBusy(''); } };
  const kind = (k: Backup['kind']) => (k === 'daily' ? L('täglich', 'daily') : k === 'manual' ? L('von Hand', 'manual') : L('vor dem Wiederherstellen', 'before restore'));
  const size = (n: number) => (n > 1e6 ? `${(n / 1e6).toLocaleString(getLang(), { maximumFractionDigits: 1 })} MB` : `${Math.max(1, Math.round(n / 1000))} KB`);
  const stamp = (b: Backup) => { const m = /^(\d{4}-\d{2}-\d{2})(?:-(\d{2})(\d{2})\d{2})?/.exec(b.name); return m?.[2] ? when(`${m[1]}T${m[2]}:${m[3]}:00Z`) : new Date(m ? `${m[1]}T12:00:00Z` : b.at).toLocaleDateString(getLang(), { dateStyle: 'medium' }); };
  const total = pv ? pv.total.add + pv.total.change + pv.total.remove : 0;
  return (
    <>
      <SectionTitle>{L('Sicherungen', 'Backups')}</SectionTitle>
      <T size="sm" tone="ink2">{L('Jede Nacht sichert Kiepe alle Daten (ohne Fotos und Sitzungen) nach R2: 14 Tage täglich, dazu 8 Wochen sonntags.', 'Every night Kiepe backs up all data (without photos and sessions) to R2: 14 days daily plus 8 weeks of Sundays.')}</T>
      {!info.available ? <Banner>{L('Ohne R2-Bucket (Binding PHOTOS) gibt es keine Sicherung. Siehe DEPLOY.md.', 'Backups need an R2 bucket (binding PHOTOS). See DEPLOY.md.')}</Banner> : <>
        <Button busy={busy === 'now'} onPress={() => run('now', async () => { const r = await post<{ rows: number }>('/api/admin/backups'); toast(L(`Gesichert (${num(r.rows)} Zeilen)`, `Backed up (${num(r.rows)} rows)`)); await load(); })}>{L('Jetzt sichern', 'Back up now')}</Button>
        {!info.backups.length ? <T tone="ink2">{L('Noch keine Sicherung.', 'No backups yet.')}</T> : <Col>{info.backups.map((b) => <Line key={b.name} lines={2} title={stamp(b)} sub={`${kind(b.kind)} · ${size(b.size)}`} end={<Button variant="quiet" disabled={!!busy} busy={busy === b.name} onPress={() => run(b.name, async () => setPv(await get<Restore>(`/api/admin/backups/${encodeURIComponent(b.name)}/restore`)))}>{L('Wiederherstellen', 'Restore')}</Button>} />)}</Col>}
      </>}
      {pv && (
        <Sheet open onClose={() => setPv(null)} title={L('Wiederherstellen', 'Restore')} footer={total > 0 ? <Button variant="danger" full busy={busy === 'restore'} onPress={async () => { if (await confirm(L('Den jetzigen Stand durch diese Sicherung ersetzen?', 'Replace the current state with this backup?'), { danger: true })) await run('restore', async () => { await post(`/api/admin/backups/${encodeURIComponent(pv.name)}/restore`, { token: pv.token }); setPv(null); toast(L('Wiederhergestellt. Rückgängig-Punkt angelegt.', 'Restored. An undo point was saved.')); await load(); }); }}>{L('Jetzt ersetzen', 'Replace now')}</Button> : undefined}>
          <T>{`${L('Stand vom', 'State from')} ${when(pv.createdAt)}`}</T>
          {!total ? <T tone="ink2">{L('Nichts zu ersetzen: Die Daten sind schon auf diesem Stand.', 'Nothing to replace: the data already matches this state.')}</T> : <>
            {pv.tables.map((r) => <Line key={r.table} lines={2} title={r.table} sub={L(`Jetzt ${num(r.now)}, Sicherung ${num(r.backup)}: ${r.add} neu, ${r.change} geändert, ${r.remove} entfallen`, `Now ${num(r.now)}, backup ${num(r.backup)}: ${r.add} added, ${r.change} changed, ${r.remove} removed`)} />)}
            <T size="sm" tone="ink2">{L('Vorher legt Kiepe automatisch eine frische Sicherung als Rückgängig-Punkt an. Sitzungen und Fotos bleiben unberührt.', 'Kiepe first saves a fresh backup as an undo point. Sessions and photos are left alone.')}</T>
          </>}
        </Sheet>
      )}
    </>
  );
}
type ErrKind = 'import' | 'ai' | 'd1' | 'email' | 'push' | 'other';
const ERR = (): Record<ErrKind, [string, string]> => ({ import: ['Import', L('Importe', 'imports')], ai: [L('KI', 'AI'), L('KI-Fehler', 'AI errors')], d1: [L('Datenbank', 'Database'), L('Datenbank-Meldungen', 'database notices')], email: [L('E-Mail', 'Email'), L('E-Mail-Fehler', 'email errors')], push: ['Push', L('Push-Fehler', 'push errors')], other: [L('Sonstiges', 'Other'), L('sonstige Fehler', 'other errors')] });
function Errors() {
  const [days, setDays] = useState<'1' | '7' | '30'>('7');
  const [kind, setKind] = useState<'all' | ErrKind>('all');
  const [d] = useLoad<{ errors: Array<{ id: string; at: number; kind: ErrKind; code: string; message: string; path: string; count: number }> }>(`/api/admin/errors?days=${days}`);
  if (!d) return <Spinner />;
  const w = ERR(); const start = new Date().setHours(0, 0, 0, 0); const keys = Object.keys(w) as ErrKind[];
  const today = keys.map((k) => [k, d.errors.filter((r) => r.kind === k && r.at >= start).reduce((n, r) => n + r.count, 0)] as const).filter(([, n]) => n);
  const shown = d.errors.filter((r) => kind === 'all' || r.kind === kind);
  return (
    <>
      <T size="sm" tone="ink2">{L('Gleiche Fehler werden zusammengezählt und verschwinden nach 30 Tagen.', 'Identical errors are counted together and disappear after 30 days.')}</T>
      <T>{today.length ? `${L('Heute', 'Today')}: ${today.map(([k, n]) => `${n} ${w[k][1]}`).join(' · ')}` : L('Heute ist nichts schiefgegangen.', 'Nothing has gone wrong today.')}</T>
      <Segmented label={L('Zeitraum', 'Period')} value={days} onChange={setDays} options={[{ value: '1', label: L('Heute', 'Today') }, { value: '7', label: L('7 Tage', '7 days') }, { value: '30', label: L('30 Tage', '30 days') }]} />
      <Select label={L('Art', 'Kind')} value={kind} onChange={setKind} options={[{ value: 'all', label: L('Alle Arten', 'All kinds') }, ...keys.map((k) => ({ value: k, label: w[k][0] }))]} />
      {!shown.length ? <T tone="ink2">{L('Keine Einträge.', 'No entries.')}</T> : <Col>{shown.map((r) => <Line key={r.id} lines={3} title={r.message || r.code} sub={[relTime(r.at), w[r.kind]?.[0], r.path, r.code].filter(Boolean).join(' · ')} end={r.count > 1 ? <T tone="ink2" num>{`×${r.count}`}</T> : undefined} />)}</Col>}
    </>
  );
}
function Legal() {
  const { s, save } = useSettings();
  if (!s) return <Spinner />;
  return <><T size="sm" tone="ink2">{t('legal.adminHint')}</T><LegalEditor kind="imprint" st={s.settings} save={save} /><LegalEditor kind="privacy" st={s.settings} save={save} /></>;
}
function LegalEditor({ kind, st, save }: { kind: 'imprint' | 'privacy'; st: Record<string, string>; save: Save }) {
  const [mode, setMode] = useState((st[`${kind}_mode`] || 'off') as 'off' | 'url' | 'markdown');
  const [url, setUrl] = useState(st[`${kind}_url`] ?? '');
  const [md, setMd] = useState(st[`${kind}_md`] ?? '');
  const [look, setLook] = useState(false);
  const title = t(kind === 'imprint' ? 'legal.imprint' : 'legal.privacy');
  return (
    <Col gap={12}>
      <SectionTitle>{title}</SectionTitle>
      <Segmented label={title} value={mode} onChange={setMode} options={(['off', 'url', 'markdown'] as const).map((v) => ({ value: v, label: t(`legal.mode.${v}`) }))} />
      {mode === 'url' && <Field label={t('legal.url')}><Input value={url} onChangeText={setUrl} keyboardType="url" autoCapitalize="none" autoCorrect={false} placeholder="https://…" /></Field>}
      {mode === 'markdown' && <><Field label={t('legal.text')} hint={t('legal.textHint')}><Input multiline value={md} maxLength={50000} onChangeText={setMd} style={{ minHeight: 220, fontFamily: MONO }} /></Field><Link onPress={() => setLook(!look)}>{t('legal.preview')}</Link>{look && <Markdown text={md} />}</>}
      <Row gap={16}><Button onPress={() => save({ [`${kind}_mode`]: mode, [`${kind}_url`]: url.trim(), [`${kind}_md`]: md })}>{t('common.save')}</Button>{mode !== 'off' && <Link onPress={() => go(kind === 'imprint' ? '/impressum' : '/datenschutz')}>{t('legal.open')}</Link>}</Row>
    </Col>
  );
}
function Catalog() {
  const catalog = useStore((s) => s.catalog);
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState<(Partial<CatalogItem> & { isNew?: boolean }) | null>(null);
  const [over, setOver] = useState<{ items: Array<{ id: string }>; categories: unknown[] }>({ items: [], categories: [] });
  const load = () => get('/api/catalog/overrides').then((o) => { setOver(o); setState({ catalog: applyOverrides(builtinCatalog, o) }); }).catch(errorToast);
  useEffect(() => { void load(); }, []);
  const matcher = useMemo(() => new Matcher(catalog.items), [catalog]);
  const changed = useMemo(() => new Set(over.items.map((o) => o.id)), [over]);
  const rows = q ? matcher.search(q, 40).map((r) => r.item) : catalog.items.filter((i) => i.custom || changed.has(i.id)).slice(0, 60);
  return (
    <>
      <T size="sm" tone="ink2">{L(`${catalog.items.length} Artikel in ${catalog.categories.length} Bereichen. Änderungen gelten für alle auf dieser Instanz.`, `${catalog.items.length} items in ${catalog.categories.length} sections. Changes apply to everyone on this instance.`)}</T>
      <Input value={q} onChangeText={setQ} placeholder={t('admin.catalogSearch')} accessibilityLabel={t('admin.catalogSearch')} />
      <Button icon="plus" onPress={() => setEdit({ isNew: true, de: q, en: '', c: 'other', i: getMatcher().guessIcon(q), s: [] })}>{t('admin.newItem')}</Button>
      <Col>{rows.map((it) => <Line key={it.id} lead={<Icon name={it.i} size={28} />} title={it.de} sub={[it.en, categoryName(it.c), it.hidden ? t('admin.hidden') : '', changed.has(it.id) ? L('geändert', 'changed') : ''].filter(Boolean).join(' · ')} chevron onPress={() => setEdit(it)} />)}</Col>
      <Categories onSaved={load} />
      {edit && <ItemEditor item={edit} changed={changed.has(edit.id ?? '')} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); void load(); }} />}
    </>
  );
}
function ItemEditor({ item, changed, onClose, onSaved }: { item: Partial<CatalogItem> & { isNew?: boolean }; changed: boolean; onClose: () => void; onSaved: () => void }) {
  const cats = useStore((s) => s.catalog.categories);
  const [f, setF] = useState({ de: item.de ?? '', en: item.en ?? '', category: item.c ?? 'other', icon: item.i ?? 'basket', synonyms: (item.s ?? []).join(', '), hidden: !!item.hidden });
  const [pick, setPick] = useState(false);
  const save = async () => {
    const uml: Record<string, string> = { ä: 'ae', ö: 'oe', ü: 'ue', ß: 'ss' };
    const id = item.isNew ? `x-${f.de.trim().toLowerCase().replace(/[^a-z0-9äöüß]+/g, '-').replace(/[äöüß]/g, (c) => uml[c])}` : item.id!;
    try { await api('PUT', `/api/admin/catalog/items/${encodeURIComponent(id)}`, { de: f.de.trim(), en: f.en.trim() || f.de.trim(), category: f.category, icon: f.icon, synonyms: f.synonyms.split(',').map((s) => s.trim()).filter(Boolean), hidden: f.hidden, custom: !!item.isNew }); onSaved(); } catch (e) { errorToast(e); }
  };
  return (
    <Sheet open onClose={onClose} title={item.isNew ? t('admin.newItem') : item.de!} footer={<Button variant="primary" full disabled={!f.de.trim()} onPress={save}>{t('common.save')}</Button>}>
      <Line lead={<Icon name={f.icon} size={48} />} title={t('item.icon')} chevron minHeight={64} onPress={() => setPick(!pick)} />
      {pick && <IconPicker open onClose={() => setPick(false)} value={f.icon} query={f.en || f.de} onPick={(icon) => { setF({ ...f, icon }); setPick(false); }} />}
      <Field label="Deutsch"><Input value={f.de} onChangeText={(de) => setF({ ...f, de })} /></Field>
      <Field label="English"><Input value={f.en} onChangeText={(en) => setF({ ...f, en })} /></Field>
      <Field label={t('item.category')}><Select label={t('item.category')} value={f.category} onChange={(category) => setF({ ...f, category })} options={cats.map((c) => ({ value: c.id, label: categoryName(c.id) }))} /></Field>
      <Field label={t('admin.synonyms')}><Input multiline value={f.synonyms} onChangeText={(synonyms) => setF({ ...f, synonyms })} /></Field>
      <Switch label={t('admin.hidden')} checked={f.hidden} onChange={(hidden) => setF({ ...f, hidden })} />
      {changed && !item.isNew && <Button variant="quiet" onPress={() => void del(`/api/admin/catalog/items/${encodeURIComponent(item.id!)}`).then(onSaved, errorToast)}>{t('admin.resetItem')}</Button>}
    </Sheet>
  );
}
function Categories({ onSaved }: { onSaved: () => void }) {
  const cats = useStore((s) => s.catalog.categories);
  const [open, setOpen] = useState(false);
  const [edit, setEdit] = useState<{ id: string; de: string; en: string; icon: string; isNew?: boolean } | null>(null);
  const [pick, setPick] = useState(false);
  const save = async () => {
    const e = edit!; const id = e.isNew ? e.de.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_') : e.id;
    try { await api('PUT', `/api/admin/catalog/categories/${encodeURIComponent(id)}`, { de: e.de.trim(), en: e.en.trim(), icon: e.icon, custom: !!e.isNew }); setEdit(null); onSaved(); } catch (x) { errorToast(x); }
  };
  return (
    <>
      <SectionTitle n={cats.length} open={open} onToggle={() => setOpen(!open)}>{t('admin.categories')}</SectionTitle>
      {open && <Col gap={8}><Col>{cats.map((c, i) => <Line key={c.id} lead={<Icon name={c.icon} size={24} />} title={c.de} sub={c.en} onPress={() => { setPick(false); setEdit({ ...c }); }} end={<IconButton icon="up" label={`${c.de}: ${t('common.up')}`} disabled={i === 0} onPress={() => void api('PUT', `/api/admin/catalog/categories/${encodeURIComponent(c.id)}`, { ...c, position: i * 10 - 15 }).then(onSaved, errorToast)} />} />)}</Col><Button icon="plus" onPress={() => { setPick(false); setEdit({ id: '', de: '', en: '', icon: 'basket', isNew: true }); }}>{L('Neuer Bereich', 'New section')}</Button></Col>}
      {edit && (
        <Sheet open onClose={() => setEdit(null)} title={edit.de || t('admin.categories')} footer={<Button variant="primary" full disabled={!edit.de.trim() || !edit.en.trim()} onPress={save}>{t('common.save')}</Button>}>
          <Line lead={<Icon name={edit.icon} size={48} />} title={t('item.icon')} chevron minHeight={64} onPress={() => setPick(!pick)} />
          {pick && <IconPicker open onClose={() => setPick(false)} value={edit.icon} onPick={(icon) => { setEdit({ ...edit, icon }); setPick(false); }} />}
          <Field label="Deutsch"><Input value={edit.de} onChangeText={(de) => setEdit({ ...edit, de })} /></Field>
          <Field label="English"><Input value={edit.en} onChangeText={(en) => setEdit({ ...edit, en })} /></Field>
        </Sheet>
      )}
    </>
  );
}
function Audit() {
  const [d] = useLoad<{ entries: any[] }>('/api/admin/audit');
  if (!d) return <Spinner />;
  return <Col>{d.entries.map((r) => <Line key={r.id} lines={3} title={r.action} sub={[r.user_name ?? '–', r.target, r.ip].filter(Boolean).join(' · ')} end={<T size="sm" tone="ink2">{relTime(r.created_at)}</T>} />)}</Col>;
}
function Tokens() {
  const [d, load] = useLoad<{ tokens: any[] }>('/api/admin/tokens');
  if (!d) return <Spinner />;
  return <><T size="sm" tone="ink2">{L('Mit Tokens handeln Programme und MCP-Clients im Namen einer Person. Widerrufe alles, was du nicht zuordnen kannst.', 'Tokens let programs and MCP clients act as a user. Revoke anything you don’t recognise.')}</T>{!d.tokens.length && <T tone="ink3">{L('Keine Tokens.', 'No tokens.')}</T>}<Col>{d.tokens.map((r) => <Line key={r.id} lines={2} disabled={!!r.revoked} title={`${r.name} · ${r.prefix}…`} sub={[r.user_name, r.scopes, r.last_used_at ? relTime(r.last_used_at) : t('admin.never')].join(' · ')} end={r.revoked ? undefined : <Button variant="quiet" onPress={async () => { if (await confirm(`${r.name}: ${t('admin.revoke')}?`, { danger: true })) await del(`/api/admin/tokens/${r.id}`).then(load, errorToast); }}>{t('admin.revoke')}</Button>} />)}</Col></>;
}
