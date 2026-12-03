import { useEffect, useMemo, useState } from 'preact/hooks';
import { errorToast, getMatcher, toast, useStore, categoryName, getState, setState, refreshInstance } from '../store';
import { t, getLang } from '../i18n';
import { Button, Field, Icon, IconButton, IconPicker, Segmented, Sheet, Switch, Spinner, copyText, confirmDialog, relTime } from '../ui';
import { del, get, patch, post, api } from '../api';
import type { CatalogItem } from '../../../shared/types';
import { builtinCatalog } from '../../../shared/catalog';
import { applyOverrides } from '../../../shared/overrides';
import { Matcher } from '../../../shared/matcher';
import { Markdown, LEGAL_PATH } from './Legal';

type Tab = 'overview' | 'users' | 'invites' | 'instance' | 'email' | 'ai' | 'db' | 'errors' | 'legal' | 'catalog' | 'audit' | 'tokens';

/** Texte der Pflege-Bereiche (Fehler, Sicherungen) liegen hier und nicht in i18n.ts. */
const L = (de: string, en: string) => (getLang() === 'en' ? en : de);

export function Admin() {
  const [tab, setTab] = useState<Tab>('overview');
  const tabs: Tab[] = ['overview', 'users', 'invites', 'instance', 'email', 'ai', 'db', 'errors', 'legal', 'catalog', 'audit', 'tokens'];
  return (
    <div class="page admin">
      <header class="page-head"><h1>{t('admin.title')}</h1></header>
      <nav class="tabs" role="tablist">
        {tabs.map((x) => <button type="button" role="tab" aria-selected={tab === x} class={tab === x ? 'is-on' : ''} onClick={() => setTab(x)}>{x === 'errors' ? L('Fehler', 'Errors') : t(`admin.${x}` as any)}</button>)}
      </nav>
      {tab === 'overview' && <Overview />}
      {tab === 'users' && <Users />}
      {tab === 'invites' && <Invites />}
      {tab === 'instance' && <Instance />}
      {tab === 'email' && <Email />}
      {tab === 'ai' && <AiAdmin />}
      {tab === 'db' && <DbAdmin />}
      {tab === 'errors' && <ErrorsAdmin />}
      {tab === 'legal' && <LegalAdmin />}
      {tab === 'catalog' && <CatalogAdmin />}
      {tab === 'audit' && <Audit />}
      {tab === 'tokens' && <Tokens />}
    </div>
  );
}

function Overview() {
  const [s, setS] = useState<any>(null);
  useEffect(() => { get('/api/admin/stats').then(setS).catch(errorToast); }, []);
  if (!s) return <Spinner />;
  const en = getLang() === 'en';
  const rows: Array<[string, number]> = [
    [en ? 'Users' : 'Nutzer', s.users], [en ? 'Active this week' : 'Diese Woche aktiv', s.activeUsers], [en ? 'Lists' : 'Listen', s.lists],
    [en ? 'Open items' : 'Offene Artikel', s.openItems], [en ? 'Purchases (7 days)' : 'Einkäufe (7 Tage)', s.purchasesWeek], [en ? 'Recipes' : 'Rezepte', s.recipes],
    [en ? 'Active API tokens' : 'Aktive API-Tokens', s.tokens], [en ? 'Push devices' : 'Push-Geräte', s.pushSubs],
  ];
  return (
    <div class="stats-grid">
      <VersionCard />
      <section><dl class="kv">{rows.map(([k, v]) => <><dt>{k}</dt><dd>{v}</dd></>)}</dl></section>
      <section>
        <h2>{en ? 'Popular in the last 30 days' : 'Beliebt in den letzten 30 Tagen'}</h2>
        <ol class="plain-list">{s.topItems.map((x: any) => <li><span class="grow">{x.name}</span><strong>{x.n}</strong></li>)}</ol>
      </section>
    </div>
  );
}

function VersionCard() {
  const [v, setV] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const load = (refresh = false) => { setBusy(true); return get(`/api/admin/version${refresh ? '?refresh=1' : ''}`).then(setV).catch(() => setV(null)).finally(() => setBusy(false)); };
  useEffect(() => { void load(); }, []);
  if (!v) return null;
  const short = (sha: string | null) => (sha ? sha.slice(0, 7) : null);
  const date = (d: string | null) => (d ? new Date(d).toLocaleDateString(getLang()) : '');
  const cur = v.current;
  const up = v.upstream;
  return (
    <section class={`version-card ${v.updateAvailable ? 'has-update' : ''}`}>
      <h2>{t('version.title')}</h2>
      <p>{t('version.running', { version: cur.version })}{short(cur.commit) && <> · <code>{short(cur.commit)}</code></>}{cur.commitDate && <> · {date(cur.commitDate)}</>}</p>
      {up && (up.error ? <p class="hint">{t('version.checkFailed')}</p> : v.updateAvailable ? (
        <p class="banner">
          <strong>{t('version.available')}</strong> {up.version && t('version.upstream', { version: up.version })}
          {short(up.commit) && <> · <code>{short(up.commit)}</code> {date(up.commitDate)}</>}
          {up.release && <> · <a href={up.release.url} target="_blank" rel="noopener noreferrer">{up.release.tag}</a></>}
          <br /><a href={v.guideUrl} target="_blank" rel="noopener noreferrer">{t('version.howTo')}</a>
        </p>
      ) : <p class="hint">{t('version.upToDate', { repo: v.repo })}</p>)}
      <div class="row-actions">
        <Button variant="quiet" disabled={busy} onClick={() => load(true)}>{t('version.check')}</Button>
        <a href={v.guideUrl} target="_blank" rel="noopener noreferrer">{t('version.guide')}</a>
      </div>
    </section>
  );
}

function Users() {
  const me = useStore((s) => s.me);
  const [users, setUsers] = useState<any[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ name: '', email: '', role: 'user' });
  const [link, setLink] = useState<string | null>(null);
  const load = () => get('/api/admin/users').then((r) => setUsers(r.users)).catch(errorToast);
  useEffect(() => { void load(); }, []);
  const act = async (fn: () => Promise<unknown>) => { try { await fn(); await load(); } catch (e) { errorToast(e); } };
  if (!users) return <Spinner />;
  return (
    <section>
      <div class="row-actions"><Button icon="plus" variant="primary" onClick={() => setAdding(true)}>{t('admin.newUser')}</Button></div>
      {link && <p class="hint">{getLang() === 'en' ? 'Pass this link on (no email provider):' : 'Gib diesen Link weiter (kein E-Mail-Versand):'} <code class="copyable" onClick={() => copyText(link).then(() => toast(t('list.copied')))}>{link}</code></p>}
      <table class="table">
        <thead><tr><th>{t('auth.name')}</th><th>{t('auth.email')}</th><th>Rolle</th><th>{t('admin.lastLogin')}</th><th /></tr></thead>
        <tbody>
          {users.map((u) => (
            <tr key={u.id} class={u.disabled ? 'is-disabled' : ''}>
              <td>{u.name}</td><td>{u.email}</td>
              <td>{u.role === 'admin' ? 'Admin' : getLang() === 'en' ? 'User' : 'Nutzer'}{u.disabled ? ` · ${t('admin.disable')}` : ''}{u.show_intro ? ` · ${L('Einstieg ausstehend', 'Intro pending')}` : ''}</td>
              <td>{u.last_login_at ? relTime(u.last_login_at, getLang()) : t('admin.never')}</td>
              <td class="actions">
                <Button variant="quiet" onClick={() => act(() => patch(`/api/admin/users/${u.id}`, { showIntro: !u.show_intro }))}>{u.show_intro ? L('Einstieg nicht mehr zeigen', 'Don’t show intro') : L('Einstieg erneut zeigen', 'Show intro again')}</Button>
                {u.id !== me?.id && (
                  <>
                    <Button variant="quiet" onClick={() => act(() => patch(`/api/admin/users/${u.id}`, { role: u.role === 'admin' ? 'user' : 'admin' }))}>{u.role === 'admin' ? t('admin.demote') : t('admin.promote')}</Button>
                    <Button variant="quiet" onClick={() => act(() => patch(`/api/admin/users/${u.id}`, { disabled: !u.disabled }))}>{u.disabled ? t('admin.enable') : t('admin.disable')}</Button>
                    <Button variant="quiet" onClick={() => act(async () => { const r = await post(`/api/admin/users/${u.id}/reset-password`); if (r.url) setLink(r.url); else toast(t('settings.list.mailSent')); })}>{t('admin.resetPw')}</Button>
                    <IconButton icon="trash" label={t('common.delete')} onClick={() => confirmDialog(`${u.email}: ${t('common.delete')}?`) && act(() => del(`/api/admin/users/${u.id}`))} />
                  </>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <Sheet open={adding} onClose={() => setAdding(false)} title={t('admin.newUser')}>
        <div class="form">
          <Field label={t('auth.name')}><input class="input" value={form.name} onInput={(e) => setForm({ ...form, name: (e.target as HTMLInputElement).value })} /></Field>
          <Field label={t('auth.email')}><input class="input" type="email" value={form.email} onInput={(e) => setForm({ ...form, email: (e.target as HTMLInputElement).value })} /></Field>
          <Segmented label="Rolle" value={form.role} options={[{ value: 'user', label: getLang() === 'en' ? 'User' : 'Nutzer' }, { value: 'admin', label: 'Admin' }]} onChange={(v) => setForm({ ...form, role: v })} />
          <div class="sheet-actions"><Button variant="primary" onClick={() => act(async () => { const r = await post('/api/admin/users', form); setAdding(false); setForm({ name: '', email: '', role: 'user' }); if (r.resetUrl) setLink(r.resetUrl); else toast(t('settings.list.mailSent')); })}>{t('common.create')}</Button></div>
        </div>
      </Sheet>
    </section>
  );
}

function Invites() {
  const [rows, setRows] = useState<any[] | null>(null);
  const [f, setF] = useState({ email: '', maxUses: 1, days: 14, role: 'user' });
  const [last, setLast] = useState<string | null>(null);
  const load = () => get('/api/admin/invites').then((r) => setRows(r.invites)).catch(errorToast);
  useEffect(() => { void load(); }, []);
  return (
    <section>
      <form class="form inline-form" onSubmit={async (e) => {
        e.preventDefault();
        try {
          const r = await post('/api/admin/invites', { ...f, email: f.email || undefined });
          await copyText(r.url);
          setLast(r.url);
          toast(r.mailed === true ? t('settings.list.mailSent') : t('list.copied'));
          void load();
        } catch (err) { errorToast(err); }
      }}>
        <Field label={t('settings.list.inviteEmail')}><input class="input" type="email" value={f.email} onInput={(e) => setF({ ...f, email: (e.target as HTMLInputElement).value })} /></Field>
        <Field label={t('admin.uses')}><input class="input input-sm" type="number" min={1} max={1000} value={f.maxUses} disabled={!!f.email} onInput={(e) => setF({ ...f, maxUses: Number((e.target as HTMLInputElement).value) || 1 })} /></Field>
        <Field label={getLang() === 'en' ? 'Days valid' : 'Tage gültig'}><input class="input input-sm" type="number" min={1} max={365} value={f.days} onInput={(e) => setF({ ...f, days: Number((e.target as HTMLInputElement).value) || 1 })} /></Field>
        <Field label="Rolle"><select class="input" value={f.role} onChange={(e) => setF({ ...f, role: (e.target as HTMLSelectElement).value })}><option value="user">{getLang() === 'en' ? 'User' : 'Nutzer'}</option><option value="admin">Admin</option></select></Field>
        <Button type="submit" variant="primary">{t('admin.newInvite')}</Button>
      </form>
      {last && <p class="hint"><code class="copyable" onClick={() => copyText(last).then(() => toast(t('list.copied')))}>{last}</code></p>}
      {!rows ? <Spinner /> : (
        <table class="table">
          <thead><tr><th>{t('auth.email')}</th><th>{t('admin.uses')}</th><th>{t('admin.expires')}</th><th>Link</th><th /></tr></thead>
          <tbody>
            {rows.map((i) => {
              const dead = i.revoked || (i.expires_at && i.expires_at < Date.now()) || i.uses >= i.max_uses;
              return (
                <tr key={i.id} class={dead ? 'is-disabled' : ''}>
                  <td>{i.email ?? (i.list_name ? `„${i.list_name}“` : '–')}</td>
                  <td>{i.uses}/{i.max_uses}</td>
                  <td>{i.expires_at ? new Date(i.expires_at).toLocaleDateString(getLang()) : '∞'}</td>
                  <td>{!dead && <button type="button" class="link" onClick={() => copyText(i.url).then(() => toast(t('list.copied')))}>{t('common.copy')}</button>}</td>
                  <td>{!dead && <Button variant="quiet" onClick={async () => { await del(`/api/admin/invites/${i.id}`); void load(); }}>{t('admin.revoke')}</Button>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </section>
  );
}

function useSettings() {
  const [s, setS] = useState<any>(null);
  const load = () => get('/api/admin/settings').then(setS).catch(errorToast);
  useEffect(() => { void load(); }, []);
  const save = async (changes: Record<string, string>) => {
    try { await patch('/api/admin/settings', changes); toast(t('common.saved')); await load(); void refreshInstance(); } catch (e) { errorToast(e); }
  };
  return { s, save };
}

function Instance() {
  const { s, save } = useSettings();
  if (!s) return <Spinner />;
  const st = s.settings;
  return (
    <section class="form">
      <Switch label={t('admin.registration')} hint={t('admin.registrationHint')} checked={st.registration_open === 'true'} onChange={(v) => save({ registration_open: String(v) })} />
      <Switch label={t('admin.directory')} hint={t('admin.directoryHint')} checked={st.user_directory === 'true'} onChange={(v) => save({ user_directory: String(v) })} />
      <Switch label={getLang() === 'en' ? 'Allow extensions' : 'Erweiterungen erlauben'} hint={getLang() === 'en' ? 'Members can install their own extensions (Settings → Extensions). Off: no installs, extension tokens stop working, no webhooks are sent.' : 'Mitglieder können eigene Erweiterungen installieren (Einstellungen → Erweiterungen). Aus: keine Installation, Erweiterungs-Tokens gelten nicht mehr, es gehen keine Webhooks raus.'} checked={st.extensions_enabled !== 'false'} onChange={(v) => save({ extensions_enabled: String(v) })} />
      <Field label={t('admin.instanceName')}><input class="input" defaultValue={st.instance_name} onBlur={(e) => { const v = (e.target as HTMLInputElement).value.trim(); if (v && v !== st.instance_name) void save({ instance_name: v }); }} /></Field>
      <Field label={t('admin.welcome')}><textarea class="input" rows={3} defaultValue={st.welcome_text} onBlur={(e) => save({ welcome_text: (e.target as HTMLTextAreaElement).value })} /></Field>
      <Field label={t('admin.accent')}>
        <input type="color" class="color" value={st.accent} onChange={(e) => { const v = (e.target as HTMLInputElement).value; document.documentElement.style.setProperty('--brand-accent', v); void save({ accent: v }); }} />
      </Field>
      <p class="hint">{s.photos.r2 ? (getLang() === 'en' ? 'Photos are stored in R2.' : 'Fotos liegen in R2.') : (getLang() === 'en' ? 'Photos are stored in D1 (max. 1.5 MB each). Add an R2 bucket for larger amounts.' : 'Fotos liegen in D1 (max. 1,5 MB pro Foto). Für viele Fotos ein R2-Bucket anbinden.')}</p>
    </section>
  );
}

function Email() {
  const { s, save } = useSettings();
  const [to, setTo] = useState('');
  if (!s) return <Spinner />;
  const st = s.settings;
  return (
    <section class="form">
      {!s.email.provider && <p class="banner">{t('admin.emailNone')}</p>}
      <Field label={t('admin.emailProvider')}>
        <select class="input" value={st.email_provider} onChange={(e) => save({ email_provider: (e.target as HTMLSelectElement).value })}>
          <option value="auto">Automatisch ({s.email.provider ?? '–'})</option>
          <option value="resend">Resend {s.email.resendConfigured ? '✓' : getLang() === 'en' ? '(API key missing)' : '(API-Schlüssel fehlt)'}</option>
          <option value="cloudflare">Cloudflare Email {s.email.bindingConfigured ? '✓' : '(Binding fehlt)'}</option>
          <option value="webhook">Webhook / SMTP-Relay</option>
          <option value="off">{getLang() === 'en' ? 'Off' : 'Aus'}</option>
        </select>
      </Field>
      <ResendKey email={s.email} save={save} />
      <Field label={t('admin.emailFrom')} hint={s.email.envFrom ? `EMAIL_FROM: ${s.email.envFrom}` : 'Kiepe <kiepe@deine-domain.de>'}>
        <input class="input" defaultValue={st.email_from} placeholder="Kiepe <kiepe@deine-domain.de>" onBlur={(e) => save({ email_from: (e.target as HTMLInputElement).value.trim() })} />
      </Field>
      <Field label={t('admin.webhook')} hint={getLang() === 'en' ? 'Receives POST JSON {from, to, subject, html, text}' : 'Bekommt POST-JSON {from, to, subject, html, text}'}>
        <input class="input" type="url" defaultValue={st.email_webhook_url} onBlur={(e) => save({ email_webhook_url: (e.target as HTMLInputElement).value.trim() })} />
      </Field>
      <div class="row-actions">
        <input class="input grow" type="email" placeholder={getState().me?.email} value={to} onInput={(e) => setTo((e.target as HTMLInputElement).value)} />
        <Button variant="primary" onClick={async () => { const r = await post('/api/admin/email/test', to ? { to } : {}).catch(errorToast); if (r) toast(r.sent ? `✓ ${r.provider}` : `${t('common.error')}: ${r.reason}`); }}>{t('admin.testEmail')}</Button>
      </div>
    </section>
  );
}

/** Resend-API-Schlüssel direkt hier eintragen (statt als Secret beim Deployment). Der Schlüssel wird nie angezeigt. */
function ResendKey({ email, save }: { email: { resendKeySource?: 'admin' | 'env' | null; resendKeyHint?: string | null; resendKeyStored?: boolean }; save: (c: Record<string, string>) => Promise<void> }) {
  const [key, setKey] = useState('');
  const status = email.resendKeySource === 'admin' ? t('admin.resendFromAdmin', { hint: email.resendKeyHint ?? '' })
    : email.resendKeySource === 'env' ? t('admin.resendFromEnv', { hint: email.resendKeyHint ?? '' }) : t('admin.resendNone');
  return (
    <Field label={t('admin.resendKey')} hint={`${status} ${t('admin.resendKeyHint')}`}>
      <div class="row-actions">
        <input class="input grow mono" type="password" autocomplete="off" spellcheck={false} placeholder="re_…" value={key} onInput={(e) => setKey((e.target as HTMLInputElement).value)} />
        <Button variant="primary" disabled={!key.trim()} onClick={async () => { await save({ resend_api_key: key.trim() }); setKey(''); }}>{t('common.save')}</Button>
        {email.resendKeyStored && <Button variant="quiet" onClick={() => save({ resend_api_key: '' })}>{t('common.remove')}</Button>}
      </div>
    </Field>
  );
}

interface AiInfo {
  available: boolean;
  settings: { enabled: boolean; mode: 'auto' | 'fixed' | 'none'; share: number; perUser: number; beyondFree: boolean; adminExempt: boolean };
  usage: { freeNeurons: number; safeNeurons: number; neuronsPerImage: number; neuronsToday: number; byKind: Array<{ kind: string; calls: number; neurons: number }>; week: Array<{ day: string; neurons: number; images: number }>; users: Array<{ id: string; name: string; today: number; week: number }> };
  sample: { unlimited: boolean; limit: number | null; remaining: number | null; reason?: string } | null;
}

/** D1-Tageskontingent mit Schutzschaltung und Umzug der Fotos nach R2. */
function DbAdmin() {
  const [d, setD] = useState<any>(null);
  const [st, setSt] = useState<Record<string, string> | null>(null);
  const [mig, setMig] = useState<string>('');
  const load = () => { get('/api/admin/d1').then(setD).catch(errorToast); get('/api/admin/settings').then((r) => setSt(r.settings)).catch(errorToast); };
  useEffect(load, []);
  if (!d || !st) return <Spinner />;
  const fmt = (n: number) => (n ?? 0).toLocaleString(getLang());
  const bar = (pct: number) => <div class="meter"><div class="meter-fill" style={{ width: `${Math.min(100, pct)}%` }} /><div class="meter-mark" style={{ left: '70%' }} /><div class="meter-mark" style={{ left: '95%' }} /></div>;
  const save = async (k: string, v: string) => { try { await patch('/api/admin/settings', { [k]: v }); toast(t('common.saved')); load(); } catch (e) { errorToast(e); } };
  const migrate = async () => {
    setMig('…');
    let total = 0;
    try {
      for (let i = 0; i < 200; i++) { const r = await post<any>('/api/admin/photos/migrate-r2?limit=25'); total += r.migrated ?? 0; setMig(`${total} …`); if (r.done || !r.migrated) break; }
      setMig(t('dbadmin.migrated').replace('{n}', String(total)));
    } catch (e) { setMig((e as Error).message); }
  };
  return (
    <section class="form ai-admin">
      <p class="hint">{t('dbadmin.hint')}</p>
      {d.active ? (
        <>
          <p class="ai-now">{t(`dbadmin.mode.${d.level ?? 0}` as any)}</p>
          <Field label={t('dbadmin.read').replace('{used}', fmt(d.rowsRead)).replace('{budget}', fmt(d.budget.read))}>{bar(d.readPercent)}</Field>
          <Field label={t('dbadmin.write').replace('{used}', fmt(d.rowsWritten)).replace('{budget}', fmt(d.budget.write))}>{bar(d.writePercent)}</Field>
        </>
      ) : <p class="banner">{t('dbadmin.inactive')}</p>}
      <Field label={t('dbadmin.readBudget')} hint={t('dbadmin.budgetHint')}><input class="input" type="number" min={0} defaultValue={st.d1_daily_read_budget ?? '4000000'} onBlur={(e) => save('d1_daily_read_budget', (e.target as HTMLInputElement).value || '0')} /></Field>
      <Field label={t('dbadmin.writeBudget')}><input class="input" type="number" min={0} defaultValue={st.d1_daily_write_budget ?? '80000'} onBlur={(e) => save('d1_daily_write_budget', (e.target as HTMLInputElement).value || '0')} /></Field>
      <h3>{t('dbadmin.r2')}</h3>
      <p class="hint">{t('dbadmin.r2Hint')}</p>
      <div class="row-actions"><Button onClick={migrate} disabled={mig.endsWith('…')}>{t('dbadmin.migrate')}</Button>{mig && <span class="muted">{mig}</span>}</div>
      <Backups />
    </section>
  );
}

interface BackupRow { name: string; kind: 'daily' | 'manual' | 'undo'; size: number; at: number }
interface RestoreRow { table: string; now: number; backup: number; add: number; change: number; remove: number }
interface RestorePreview { name: string; createdAt: number; tables: RestoreRow[]; unchanged: number; skipped: string[]; total: { add: number; change: number; remove: number }; token: string }

/** Sicherungen in R2: Liste, „Jetzt sichern“, Wiederherstellen mit Vorschau (was ersetzt wird) und Bestätigung. */
function Backups() {
  const [info, setInfo] = useState<{ available: boolean; backups: BackupRow[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [pv, setPv] = useState<RestorePreview | null>(null);
  const [loadingPv, setLoadingPv] = useState('');
  const load = () => get('/api/admin/backups').then(setInfo).catch(errorToast);
  useEffect(() => { void load(); }, []);
  if (!info) return <Spinner />;
  const kindWord = (k: BackupRow['kind']) => (k === 'daily' ? L('täglich', 'daily') : k === 'manual' ? L('von Hand', 'manual') : L('vor dem Wiederherstellen', 'before restore'));
  const size = (n: number) => (n > 1e6 ? `${(n / 1e6).toLocaleString(getLang(), { maximumFractionDigits: 1 })} MB` : `${Math.max(1, Math.round(n / 1000))} KB`);
  const stamp = (b: BackupRow) => {
    const m = /^(\d{4}-\d{2}-\d{2})(?:-(\d{2})(\d{2})\d{2})?/.exec(b.name);
    const d = new Date(m ? `${m[1]}T${m[2] ? `${m[2]}:${m[3]}` : '12:00'}:00Z` : b.at);
    return m?.[2] ? d.toLocaleString(getLang(), { dateStyle: 'medium', timeStyle: 'short' }) : d.toLocaleDateString(getLang(), { dateStyle: 'medium', timeZone: 'UTC' });
  };
  const backupNow = async () => {
    setBusy(true);
    try { const r = await post<{ rows: number }>('/api/admin/backups'); toast(L(`Gesichert (${r.rows.toLocaleString(getLang())} Zeilen)`, `Backed up (${r.rows.toLocaleString(getLang())} rows)`)); await load(); } catch (e) { errorToast(e); } finally { setBusy(false); }
  };
  const openRestore = async (b: BackupRow) => {
    setLoadingPv(b.name);
    try { setPv(await get<RestorePreview>(`/api/admin/backups/${encodeURIComponent(b.name)}/restore`)); } catch (e) { errorToast(e); } finally { setLoadingPv(''); }
  };
  const restore = async () => {
    if (!pv) return;
    setBusy(true);
    try {
      const r = await post<{ undo: string }>(`/api/admin/backups/${encodeURIComponent(pv.name)}/restore`, { token: pv.token });
      setPv(null);
      toast(L('Wiederhergestellt. Rückgängig-Punkt angelegt.', 'Restored. An undo point was saved.'));
      void r; await load();
    } catch (e) { errorToast(e); } finally { setBusy(false); }
  };
  const total = pv ? pv.total.add + pv.total.change + pv.total.remove : 0;
  return (
    <>
      <h3>{L('Sicherungen', 'Backups')}</h3>
      <p class="hint">{L('Jede Nacht sichert Kiepe alle Daten (ohne Fotos und Sitzungen) nach R2: 14 Tage täglich, dazu 8 Wochen sonntags.', 'Every night Kiepe backs up all data (without photos and sessions) to R2: 14 days daily plus 8 weeks of Sundays.')}</p>
      {!info.available ? <p class="banner">{L('Ohne R2-Bucket (Binding PHOTOS) gibt es keine Sicherung. Siehe DEPLOY.md.', 'Backups need an R2 bucket (binding PHOTOS). See DEPLOY.md.')}</p> : (
        <>
          <div class="row-actions"><Button disabled={busy} onClick={backupNow}>{busy ? L('Sichert …', 'Backing up …') : L('Jetzt sichern', 'Back up now')}</Button></div>
          {!info.backups.length ? <p class="muted">{L('Noch keine Sicherung.', 'No backups yet.')}</p> : (
            <ol class="plain-list">
              {info.backups.map((b) => (
                <li key={b.name}>
                  <div><div>{stamp(b)}</div><small>{kindWord(b.kind)} · {size(b.size)}</small></div>
                  <Button variant="quiet" disabled={busy || !!loadingPv} onClick={() => openRestore(b)}>{loadingPv === b.name ? '…' : L('Wiederherstellen', 'Restore')}</Button>
                </li>
              ))}
            </ol>
          )}
        </>
      )}
      <Sheet open={!!pv} onClose={() => setPv(null)} title={L('Wiederherstellen', 'Restore')}>
        {pv && (
          <div class="form">
            <p>{L('Stand vom', 'State from')} {new Date(pv.createdAt).toLocaleString(getLang(), { dateStyle: 'medium', timeStyle: 'short' })}</p>
            {!total ? <p class="muted">{L('Nichts zu ersetzen: Die Daten sind schon auf diesem Stand.', 'Nothing to replace: the data already matches this state.')}</p> : (
              <>
                <p>{L('Das wird ersetzt:', 'This will be replaced:')}</p>
                <table class="table">
                  <thead><tr><th>{L('Tabelle', 'Table')}</th><th>{L('Jetzt', 'Now')}</th><th>{L('Sicherung', 'Backup')}</th><th>{L('Neu', 'Added')}</th><th>{L('Geändert', 'Changed')}</th><th>{L('Entfällt', 'Removed')}</th></tr></thead>
                  <tbody>{pv.tables.map((r) => <tr key={r.table}><td><code>{r.table}</code></td><td>{r.now}</td><td>{r.backup}</td><td>{r.add}</td><td>{r.change}</td><td>{r.remove}</td></tr>)}</tbody>
                </table>
                <p class="hint">{L('Vorher legt Kiepe automatisch eine frische Sicherung als Rückgängig-Punkt an. Sitzungen und Fotos bleiben unberührt.', 'Kiepe first saves a fresh backup as an undo point. Sessions and photos are left alone.')}</p>
              </>
            )}
            <div class="sheet-actions">
              <Button variant="quiet" onClick={() => setPv(null)}>{t('common.cancel' as any)}</Button>
              {total > 0 && <Button variant="primary" disabled={busy} onClick={restore}>{busy ? '…' : L('Jetzt ersetzen', 'Replace now')}</Button>}
            </div>
          </div>
        )}
      </Sheet>
    </>
  );
}

type ErrKind = 'import' | 'ai' | 'd1' | 'email' | 'push' | 'other';
interface ErrRow { id: string; at: number; kind: ErrKind; code: string; message: string; path: string; count: number }
const ERR_WORDS = (): Record<ErrKind, [string, string]> => ({
  import: [L('Import', 'Import'), L('Importe', 'imports')], ai: [L('KI', 'AI'), L('KI-Fehler', 'AI errors')], d1: [L('Datenbank', 'Database'), L('Datenbank-Meldungen', 'database notices')],
  email: [L('E-Mail', 'Email'), L('E-Mail-Fehler', 'email errors')], push: [L('Push', 'Push'), L('Push-Fehler', 'push errors')], other: [L('Sonstiges', 'Other'), L('sonstige Fehler', 'other errors')],
});

/** Fehlerübersicht: fehlgeschlagene Importe, KI-Fehler, D1-Sparmodus, E-Mail und Push, gedrosselt gezählt (siehe worker/errors.ts). */
function ErrorsAdmin() {
  const [days, setDays] = useState('7');
  const [kind, setKind] = useState<'all' | ErrKind>('all');
  const [rows, setRows] = useState<ErrRow[] | null>(null);
  useEffect(() => { setRows(null); get(`/api/admin/errors?days=${days}`).then((r) => setRows(r.errors)).catch(errorToast); }, [days]);
  if (!rows) return <Spinner />;
  const words = ERR_WORDS();
  const todayStart = new Date().setHours(0, 0, 0, 0);
  const today = (Object.keys(words) as ErrKind[]).map((k) => [k, rows.filter((r) => r.kind === k && r.at >= todayStart).reduce((n, r) => n + r.count, 0)] as const).filter(([, n]) => n > 0);
  const shown = rows.filter((r) => kind === 'all' || r.kind === kind);
  return (
    <section class="form">
      <p class="hint">{L('Fehlgeschlagene Importe, KI-Fehler, Sparmodus der Datenbank sowie E-Mail- und Push-Fehler. Gleiche Fehler werden zusammengezählt; nach 30 Tagen verschwinden sie.', 'Failed imports, AI errors, database saver mode, and email and push errors. Identical errors are counted together and disappear after 30 days.')}</p>
      <p>{today.length ? `${L('Heute', 'Today')}: ${today.map(([k, n]) => `${n} ${words[k][1]}`).join(' · ')}` : L('Heute ist nichts schiefgegangen.', 'Nothing has gone wrong today.')}</p>
      <Segmented label={L('Zeitraum', 'Period')} value={days} options={[{ value: '1', label: L('Heute', 'Today') }, { value: '7', label: L('7 Tage', '7 days') }, { value: '30', label: L('30 Tage', '30 days') }]} onChange={setDays} />
      <Segmented label={L('Art', 'Kind')} value={kind} options={[{ value: 'all' as const, label: L('Alle', 'All') }, ...(Object.keys(words) as ErrKind[]).map((k) => ({ value: k, label: words[k][0] }))]} onChange={setKind} />
      {!shown.length ? <p class="muted">{L('Keine Einträge.', 'No entries.')}</p> : (
        <ol class="plain-list">
          {shown.map((r) => (
            <li key={r.id}>
              <div>
                <div>{r.message || r.code}</div>
                <small title={new Date(r.at).toLocaleString(getLang())}>{relTime(r.at, getLang())} · {words[r.kind][0]}{r.path ? ` · ${r.path}` : ''}{r.code ? ` · ${r.code}` : ''}</small>
              </div>
              {r.count > 1 && <span class="muted" title={L('Anzahl', 'Count')}>×{r.count}</span>}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

/** Testbild: zeigt das Bild oder die genaue Fehlermeldung von Workers AI. */
function AiTest({ onDone }: { onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [out, setOut] = useState<{ img?: string; err?: string } | null>(null);
  const run = async () => {
    setBusy(true); setOut(null);
    try { const r = await post<{ image: string }>('/api/ai/image', { kind: 'icon', subject: 'Apfel' }); setOut({ img: r.image }); }
    catch (e) { setOut({ err: `${(e as any)?.status ?? ''} ${(e as any)?.code ?? ''}: ${(e as Error)?.message ?? String(e)}` }); }
    finally { setBusy(false); onDone(); }
  };
  return (
    <div class="ai-test">
      <Button icon="sparkles" disabled={busy} onClick={run}>{busy ? t('aiimg.busy') : t('aiadmin.test')}</Button>
      {out?.img && <img src={out.img} width={128} height={128} alt="" />}
      {out?.err && <p class="banner" role="alert">{out.err}</p>}
    </div>
  );
}

/** KI-Bilder: an/aus, Limits (automatisch, fest, ohne) und Verbrauch heute. */
function AiAdmin() {
  const [info, setInfo] = useState<AiInfo | null>(null);
  const load = () => get<AiInfo>('/api/admin/ai').then(setInfo).catch(errorToast);
  useEffect(() => { void load(); }, []);
  const save = async (changes: Record<string, string>) => {
    try { await patch('/api/admin/settings', changes); toast(t('common.saved')); await load(); } catch (e) { errorToast(e); }
  };
  if (!info) return <Spinner />;
  const st = info.settings;
  const u = info.usage;
  const pct = Math.min(100, Math.round((u.neuronsToday / u.freeNeurons) * 100));
  const kindName = (k: string) => t(`aiadmin.kind.${k}` as any);
  const images = u.byKind.find((k) => k.kind === 'image')?.calls ?? 0;
  return (
    <section class="form ai-admin">
      {!info.available && <p class="banner">{t('aiadmin.unavailable')}</p>}
      <Switch label={t('aiadmin.enabled')} hint={t('aiadmin.enabledHint')} checked={st.enabled} onChange={(v) => save({ ai_images: String(v) })} />
      {st.enabled && (
        <>
          <Field label={t('aiadmin.limit')}>
            <Segmented label={t('aiadmin.limit')} value={st.mode} onChange={(v) => save({ ai_image_limit: v })}
              options={[{ value: 'auto', label: t('aiadmin.mode.auto') }, { value: 'fixed', label: t('aiadmin.mode.fixed') }, { value: 'none', label: t('aiadmin.mode.none') }]} />
          </Field>
          <p class="hint">{t(`aiadmin.modeHint.${st.mode}` as any)}</p>
          {st.mode === 'auto' && (
            <Field label={t('aiadmin.share').replace('{n}', String(st.share))} hint={t('aiadmin.shareHint').replace('{n}', String(Math.floor((u.freeNeurons * st.share) / 100 / u.neuronsPerImage)))}>
              <input type="range" min={10} max={80} step={5} value={st.share} onChange={(e) => save({ ai_image_share: (e.target as HTMLInputElement).value })} />
            </Field>
          )}
          {st.mode === 'fixed' && (
            <Field label={t('aiadmin.perUser')}>
              <input class="input" type="number" min={1} max={500} defaultValue={String(st.perUser)} onBlur={(e) => { const v = (e.target as HTMLInputElement).value; if (v && +v !== st.perUser) void save({ ai_image_per_user: String(Math.min(500, Math.max(1, Math.round(+v)))) }); }} />
            </Field>
          )}
          {st.mode !== 'none' && (
            <>
              <Switch label={t('aiadmin.adminExempt')} checked={st.adminExempt} onChange={(v) => save({ ai_image_admin_exempt: String(v) })} />
              <Switch label={t('aiadmin.beyondFree')} hint={t('aiadmin.beyondFreeHint')} checked={st.beyondFree} onChange={(v) => save({ ai_image_beyond_free: String(v) })} />
            </>
          )}
          {info.sample && (
            <p class="ai-now">{info.sample.unlimited ? t('aiadmin.nowUnlimited') : t('aiadmin.now').replace('{limit}', String(info.sample.limit)).replace('{left}', String(info.sample.remaining))}</p>
          )}
        </>
      )}
      {info.available && st.enabled && <AiTest onDone={load} />}
      <h3>{t('aiadmin.today')}</h3>
      <div class="meter" role="meter" aria-valuemin={0} aria-valuemax={u.freeNeurons} aria-valuenow={u.neuronsToday} aria-label={t('aiadmin.today')}>
        <div class="meter-fill" style={{ width: `${pct}%` }} />
        <div class="meter-mark" style={{ left: `${(u.safeNeurons / u.freeNeurons) * 100}%` }} title={t('aiadmin.safeMark')} />
      </div>
      <p class="hint">{t('aiadmin.neurons').replace('{used}', u.neuronsToday.toLocaleString(getLang())).replace('{free}', u.freeNeurons.toLocaleString(getLang())).replace('{images}', String(images))}</p>
      {u.byKind.length > 0 && <dl class="kv">{u.byKind.map((k) => <><dt>{kindName(k.kind)}</dt><dd>{k.kind === 'prompt' ? '' : `${k.calls} × · `}{k.neurons.toLocaleString(getLang())} Neurons</dd></>)}</dl>}
      {u.users.length > 0 && (
        <>
          <h3>{t('aiadmin.users')}</h3>
          <dl class="kv">{u.users.map((x) => <><dt>{x.name}</dt><dd>{t('aiadmin.userRow').replace('{today}', String(x.today)).replace('{week}', String(x.week))}</dd></>)}</dl>
        </>
      )}
    </section>
  );
}

function LegalAdmin() {
  const { s, save } = useSettings();
  if (!s) return <Spinner />;
  return (
    <section class="form">
      <p class="hint">{t('legal.adminHint')}</p>
      <LegalEditor kind="imprint" st={s.settings} save={save} />
      <LegalEditor kind="privacy" st={s.settings} save={save} />
    </section>
  );
}

function LegalEditor({ kind, st, save }: { kind: 'imprint' | 'privacy'; st: Record<string, string>; save: (c: Record<string, string>) => Promise<void> }) {
  const [mode, setMode] = useState(st[`${kind}_mode`] || 'off');
  const [url, setUrl] = useState(st[`${kind}_url`] ?? '');
  const [md, setMd] = useState(st[`${kind}_md`] ?? '');
  const [preview, setPreview] = useState(false);
  const title = t(kind === 'imprint' ? 'legal.imprint' : 'legal.privacy');
  return (
    <fieldset class="legal-editor">
      <legend>{title}</legend>
      <Segmented label={title} value={mode} onChange={setMode} options={[{ value: 'off', label: t('legal.mode.off') }, { value: 'url', label: t('legal.mode.url') }, { value: 'markdown', label: t('legal.mode.markdown') }]} />
      {mode === 'url' && (
        <Field label={t('legal.url')}><input class="input" type="url" placeholder="https://…" value={url} onInput={(e) => setUrl((e.target as HTMLInputElement).value)} /></Field>
      )}
      {mode === 'markdown' && (
        <>
          <Field label={t('legal.text')} hint={t('legal.textHint')}>
            <textarea class="input mono" rows={12} maxLength={50000} value={md} onInput={(e) => setMd((e.target as HTMLTextAreaElement).value)} />
          </Field>
          <button type="button" class="link" onClick={() => setPreview(!preview)}>{t('legal.preview')}</button>
          {preview && <div class="legal-preview"><Markdown text={md} /></div>}
        </>
      )}
      <div class="row-actions">
        <Button variant="primary" onClick={() => save({ [`${kind}_mode`]: mode, [`${kind}_url`]: url.trim(), [`${kind}_md`]: md })}>{t('common.save')}</Button>
        {mode !== 'off' && <a href={LEGAL_PATH[kind]} target="_blank" rel="noopener">{t('legal.open')}</a>}
      </div>
    </fieldset>
  );
}

function CatalogAdmin() {
  const catalog = useStore((s) => s.catalog);
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState<Partial<CatalogItem> & { isNew?: boolean } | null>(null);
  const [overrides, setOverrides] = useState<any>({ items: [], categories: [] });
  const loadO = () => get('/api/catalog/overrides').then((o) => {
    setOverrides(o);
    const c = applyOverrides(builtinCatalog, o);
    setState({ catalog: c });
  });
  useEffect(() => { void loadO(); }, []);
  const matcher = useMemo(() => new Matcher(catalog.items), [catalog]);
  const results = q ? matcher.search(q, 40).map((r) => r.item) : catalog.items.filter((i) => i.custom || overrides.items.some((o: any) => o.id === i.id)).slice(0, 60);
  const changed = new Set(overrides.items.map((o: any) => o.id));
  return (
    <section>
      <p class="hint">{getLang() === 'en' ? `${catalog.items.length} items in ${catalog.categories.length} sections. Changes apply to everyone on this instance.` : `${catalog.items.length} Artikel in ${catalog.categories.length} Bereichen. Änderungen gelten für alle auf dieser Instanz.`}</p>
      <div class="row-actions">
        <input class="input grow" type="search" placeholder={t('admin.catalogSearch')} value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)} />
        <Button icon="plus" onClick={() => setEdit({ isNew: true, de: q, en: '', c: 'other', i: getMatcher().guessIcon(q), s: [] })}>{t('admin.newItem')}</Button>
      </div>
      <ul class="plain-list catalog-admin">
        {results.map((it) => (
          <li key={it.id}>
            <Icon name={it.i} size={28} />
            <span class="grow"><strong>{it.de}</strong> <small>{it.en} · {categoryName(it.c)}{it.hidden ? ` · ${t('admin.hidden')}` : ''}{changed.has(it.id) ? ' · *' : ''}</small></span>
            <Button variant="quiet" onClick={() => setEdit(it)}>{t('common.edit')}</Button>
          </li>
        ))}
      </ul>
      <CategoriesAdmin onSaved={loadO} />
      {edit && <CatalogItemEditor item={edit} isChanged={changed.has(edit.id ?? '')} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); void loadO(); }} />}
    </section>
  );
}

function CatalogItemEditor({ item, onClose, onSaved, isChanged }: { item: Partial<CatalogItem> & { isNew?: boolean }; onClose: () => void; onSaved: () => void; isChanged: boolean }) {
  const categories = useStore((s) => s.catalog.categories);
  const [f, setF] = useState({ de: item.de ?? '', en: item.en ?? '', category: item.c ?? 'other', icon: item.i ?? 'basket', synonyms: (item.s ?? []).join(', '), hidden: !!item.hidden });
  const [pick, setPick] = useState(false);
  const save = async () => {
    const id = item.isNew ? `x-${f.de.toLowerCase().replace(/[^a-z0-9äöüß]+/g, '-').replace(/[äöüß]/g, (c) => ({ ä: 'ae', ö: 'oe', ü: 'ue', ß: 'ss' })[c]!)}` : item.id!;
    try {
      await api('PUT', `/api/admin/catalog/items/${encodeURIComponent(id)}`, { de: f.de, en: f.en || f.de, category: f.category, icon: f.icon, synonyms: f.synonyms.split(',').map((s) => s.trim()).filter(Boolean), hidden: f.hidden, custom: !!item.isNew });
      onSaved();
    } catch (e) { errorToast(e); }
  };
  return (
    <Sheet open onClose={onClose} title={item.isNew ? t('admin.newItem') : item.de!}>
      <div class="form">
        <div class="item-sheet-top">
          <button type="button" class="icon-choose" onClick={() => setPick(!pick)}><Icon name={f.icon} size={56} /></button>
          <div class="grow">
            <Field label="Deutsch"><input class="input" value={f.de} onInput={(e) => setF({ ...f, de: (e.target as HTMLInputElement).value })} /></Field>
            <Field label="English"><input class="input" value={f.en} onInput={(e) => setF({ ...f, en: (e.target as HTMLInputElement).value })} /></Field>
          </div>
        </div>
        {pick && <IconPicker value={f.icon} query={f.en || f.de} onPick={(k) => { setF({ ...f, icon: k }); setPick(false); }} />}
        <Field label={t('item.category')}>
          <select class="input" value={f.category} onChange={(e) => setF({ ...f, category: (e.target as HTMLSelectElement).value })}>{categories.map((c) => <option value={c.id}>{categoryName(c.id)}</option>)}</select>
        </Field>
        <Field label={t('admin.synonyms')}><textarea class="input" rows={3} value={f.synonyms} onInput={(e) => setF({ ...f, synonyms: (e.target as HTMLTextAreaElement).value })} /></Field>
        <Switch label={t('admin.hidden')} checked={f.hidden} onChange={(v) => setF({ ...f, hidden: v })} />
        <div class="sheet-actions split">
          {isChanged && !item.isNew ? <Button variant="quiet" onClick={async () => { await del(`/api/admin/catalog/items/${encodeURIComponent(item.id!)}`); onSaved(); }}>{t('admin.resetItem')}</Button> : <span />}
          <Button variant="primary" disabled={!f.de.trim()} onClick={save}>{t('common.save')}</Button>
        </div>
      </div>
    </Sheet>
  );
}

function CategoriesAdmin({ onSaved }: { onSaved: () => void }) {
  const categories = useStore((s) => s.catalog.categories);
  const [edit, setEdit] = useState<{ id: string; de: string; en: string; icon: string; isNew?: boolean } | null>(null);
  const [pick, setPick] = useState(false);
  return (
    <details class="cat-admin">
      <summary>{t('admin.categories')} ({categories.length})</summary>
      <ul class="plain-list">
        {categories.map((c, i) => (
          <li key={c.id}><Icon name={c.icon} size={24} /><span class="grow">{c.de} · <small>{c.en}</small></span>
            <Button variant="quiet" onClick={() => setEdit({ ...c })}>{t('common.edit')}</Button>
            <IconButton icon="up" label={t('common.up')} disabled={i === 0} onClick={async () => { await api('PUT', `/api/admin/catalog/categories/${c.id}`, { ...c, position: i * 10 - 15 }); onSaved(); }} />
          </li>
        ))}
      </ul>
      <Button icon="plus" onClick={() => setEdit({ id: '', de: '', en: '', icon: 'basket', isNew: true })}>{getLang() === 'en' ? 'New section' : 'Neuer Bereich'}</Button>
      {edit && (
        <Sheet open onClose={() => setEdit(null)} title={edit.de || t('admin.categories')}>
          <div class="form">
            <button type="button" class="icon-choose" onClick={() => setPick(!pick)}><Icon name={edit.icon} size={48} /></button>
            {pick && <IconPicker value={edit.icon} onPick={(k) => { setEdit({ ...edit, icon: k }); setPick(false); }} />}
            <Field label="Deutsch"><input class="input" value={edit.de} onInput={(e) => setEdit({ ...edit, de: (e.target as HTMLInputElement).value })} /></Field>
            <Field label="English"><input class="input" value={edit.en} onInput={(e) => setEdit({ ...edit, en: (e.target as HTMLInputElement).value })} /></Field>
            <div class="sheet-actions"><Button variant="primary" disabled={!edit.de || !edit.en} onClick={async () => {
              const id = edit.isNew ? edit.de.toLowerCase().replace(/[^a-z0-9]+/g, '_') : edit.id;
              await api('PUT', `/api/admin/catalog/categories/${id}`, { de: edit.de, en: edit.en, icon: edit.icon, custom: !!edit.isNew }).catch(errorToast);
              setEdit(null); onSaved();
            }}>{t('common.save')}</Button></div>
          </div>
        </Sheet>
      )}
    </details>
  );
}

function Audit() {
  const [rows, setRows] = useState<any[] | null>(null);
  useEffect(() => { get('/api/admin/audit').then((r) => setRows(r.entries)).catch(errorToast); }, []);
  if (!rows) return <Spinner />;
  return (
    <table class="table">
      <thead><tr><th>Zeit</th><th>Wer</th><th>Aktion</th><th>Ziel</th><th>IP</th></tr></thead>
      <tbody>{rows.map((r) => <tr key={r.id}><td>{new Date(r.created_at).toLocaleString(getLang())}</td><td>{r.user_name ?? '–'}</td><td><code>{r.action}</code></td><td>{r.target ?? ''}</td><td>{r.ip ?? ''}</td></tr>)}</tbody>
    </table>
  );
}

function Tokens() {
  const [rows, setRows] = useState<any[] | null>(null);
  const load = () => get('/api/admin/tokens').then((r) => setRows(r.tokens)).catch(errorToast);
  useEffect(() => { void load(); }, []);
  if (!rows) return <Spinner />;
  return (
    <section>
      <p class="hint">{getLang() === 'en' ? 'Tokens let programs and MCP clients act as a user. Revoke anything you don’t recognise.' : 'Mit Tokens handeln Programme und MCP-Clients im Namen einer Person. Widerrufe alles, was du nicht zuordnen kannst.'}</p>
      <table class="table">
        <thead><tr><th>Token</th><th>{t('auth.name')}</th><th>Scopes</th><th>{t('admin.lastLogin')}</th><th /></tr></thead>
        <tbody>{rows.map((r) => (
          <tr key={r.id} class={r.revoked ? 'is-disabled' : ''}>
            <td>{r.name} <code>{r.prefix}…</code></td><td>{r.user_name}</td><td>{r.scopes}</td>
            <td>{r.last_used_at ? relTime(r.last_used_at, getLang()) : t('admin.never')}</td>
            <td>{!r.revoked && <Button variant="quiet" onClick={async () => { await del(`/api/admin/tokens/${r.id}`); void load(); }}>{t('admin.revoke')}</Button>}</td>
          </tr>
        ))}</tbody>
      </table>
    </section>
  );
}
