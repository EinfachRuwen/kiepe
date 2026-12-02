import { useEffect, useState } from 'preact/hooks';
import { afterLogin, errorToast, refreshLists, toast, useStore } from '../store';
import { ApiError } from '../api';
import { t, getLang, setLang } from '../i18n';
import { Button, Field, Spinner } from '../ui';
import { get, post } from '../api';
import { navigate } from '../router';
import { LegalLinks } from './Legal';

function Shell({ title, children, lead }: { title: string; lead?: string; children: preact.ComponentChildren }) {
  const instance = useStore((s) => s.instance);
  return (
    <main class="auth">
      <div class="auth-card">
        <div class="brand"><img src="/logo.svg" alt="" width="44" height="44" /><span>{instance?.name ?? 'Kiepe'}</span></div>
        <div class="weave" aria-hidden="true" />
        <h1>{title}</h1>
        {lead && <p class="lead">{lead}</p>}
        {children}
      </div>
      <div class="auth-foot">
        <button type="button" class="link" onClick={() => { setLang(getLang() === 'de' ? 'en' : 'de'); navigate(location.pathname + '?l=' + getLang(), true); }}>{getLang() === 'de' ? 'English' : 'Deutsch'}</button>
        <LegalLinks />
      </div>
    </main>
  );
}

function useForm<T extends Record<string, string>>(init: T) {
  const [v, setV] = useState(init);
  const bind = (k: keyof T) => ({ value: v[k], onInput: (e: Event) => setV((cur) => ({ ...cur, [k]: (e.target as HTMLInputElement).value })) });
  return { v, bind, set: setV };
}

export function Setup() {
  const { v, bind } = useForm({ name: '', email: '', password: '', instanceName: 'Kiepe' });
  const [busy, setBusy] = useState(false);
  const submit = async (e: Event) => {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await post<{ csrf: string }>('/api/setup', { ...v, lang: getLang() });
      await afterLogin(r.csrf);
      navigate('/', true);
    } catch (err) { errorToast(err); } finally { setBusy(false); }
  };
  return (
    <Shell title={t('setup.title')} lead={t('setup.body')}>
      <form onSubmit={submit} class="form">
        <Field label={t('setup.instance')}><input class="input" required maxLength={60} {...bind('instanceName')} /></Field>
        <Field label={t('auth.name')}><input class="input" required autocomplete="name" {...bind('name')} /></Field>
        <Field label={t('auth.email')}><input class="input" type="email" required autocomplete="email" {...bind('email')} /></Field>
        <Field label={t('auth.password')} hint={t('auth.pwHint')}><input class="input" type="password" required minLength={10} autocomplete="new-password" {...bind('password')} /></Field>
        <Button variant="primary" type="submit" disabled={busy}>{t('setup.go')}</Button>
      </form>
    </Shell>
  );
}

type LoginResult = { csrf: string; invite?: { listId?: string; path: string } | { error: string; message: string } };

/** Nur Pfade dieser Instanz zulassen ("/lists/…"), keine fremden Adressen ("//evil.example", "https://…"). */
export function safeNext(next: string | null | undefined): string {
  return next && /^\/(?![/\\])/.test(next) ? next : '/';
}

/** Wohin nach der Anmeldung? Angenommene Einladung → direkt in die Liste, sonst Hinweis und weiter wie geplant. */
function afterInvite(r: LoginResult, fallback: string): string {
  if (r.invite && 'path' in r.invite) { toast(t('invite.joined')); return r.invite.path; }
  if (r.invite && 'message' in r.invite) toast(r.invite.message);
  return fallback.startsWith('/invite/') && r.invite ? '/' : fallback;
}

export function Login() {
  const instance = useStore((s) => s.instance);
  const { v, bind } = useForm({ email: '', password: '' });
  const [mode, setMode] = useState<'login' | 'forgot' | 'sent'>('login');
  const [busy, setBusy] = useState(false);
  const submit = async (e: Event) => {
    e.preventDefault();
    setBusy(true);
    try {
      if (mode === 'forgot') { await post('/api/auth/forgot', { email: v.email }); setMode('sent'); return; }
      // nur Pfade dieser Instanz ("/lists/…"), keine fremden Adressen ("//evil.example", "https://…")
      const next = safeNext(new URLSearchParams(location.search).get('next'));
      // kam die Person von einer Einladung, nimmt der Server sie bei der Anmeldung gleich mit an
      const invite = /^\/invite\/([A-Za-z0-9_-]{1,64})$/.exec(next)?.[1];
      const r = await post<LoginResult>('/api/auth/login', { ...v, invite });
      await afterLogin(r.csrf);
      navigate(afterInvite(r, next), true);
    } catch (err) { errorToast(err); } finally { setBusy(false); }
  };
  return (
    <Shell title={mode === 'login' ? t('auth.login') : t('auth.forgot')} lead={mode === 'login' ? instance?.welcomeText || t('app.tagline') : undefined}>
      {mode === 'sent' ? <p class="hint">{t('auth.linkSent')}</p> : (
        <form onSubmit={submit} class="form">
          <Field label={t('auth.email')}><input class="input" type="email" required autocomplete="username" {...bind('email')} /></Field>
          {mode === 'login' && <Field label={t('auth.password')}><input class="input" type="password" required autocomplete="current-password" {...bind('password')} /></Field>}
          <Button variant="primary" type="submit" disabled={busy}>{mode === 'login' ? t('auth.login') : t('auth.sendLink')}</Button>
        </form>
      )}
      <div class="auth-links">
        {mode === 'login' ? <button type="button" class="link" onClick={() => setMode('forgot')}>{t('auth.forgot')}</button> : <button type="button" class="link" onClick={() => setMode('login')}>{t('common.back')}</button>}
        {instance?.registrationOpen && <a href="/register">{t('auth.noAccount')} {t('auth.register')}</a>}
      </div>
    </Shell>
  );
}

export function Register({ invite }: { invite?: string }) {
  const instance = useStore((s) => s.instance);
  const me = useStore((s) => s.me);
  const [info, setInfo] = useState<{ email: string | null; listName: string | null; targetName?: string | null; kind?: 'list' | 'cookbook' | 'household' | null; inviter: string | null; forAccount?: boolean } | null | 'invalid'>(invite ? null : { email: null, listName: null, inviter: null });
  const { v, bind } = useForm({ name: '', email: '', password: '' });
  const login = useForm({ email: '', password: '' });
  // Wer schon ein Konto hat, meldet sich direkt hier an – die Einladung wird dabei angenommen.
  const [mode, setMode] = useState<'register' | 'login'>('register');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (invite) get(`/api/invites/${invite}`).then((r) => { setInfo(r); if (r.forAccount) setMode('login'); }).catch(() => setInfo('invalid'));
  }, [invite]);

  if (info === 'invalid') return <Shell title={t('invite.invalid')}><p class="hint">{t('invite.invalidHint')}</p><a class="btn btn-plain" href="/">{me ? t('invite.toApp') : t('auth.login')}</a></Shell>;
  if (!info) return <Shell title="…"><Spinner /></Shell>;

  const title = invite ? t('invite.title', { inviter: info.inviter ?? instance?.name ?? '' }) : t('auth.register');
  const tName = info.targetName ?? info.listName;
  const lead = tName ? t(`invitations.to.${info.kind ?? 'list'}` as 'invitations.to.list', { n: tName }) : undefined;

  // bereits angemeldet: Einladung zu einer Liste direkt annehmen
  if (me && invite) {
    return (
      <Shell title={title} lead={lead}>
        <p class="hint">{t('invite.signedInAs', { email: me.email })}</p>
        <Button variant="primary" disabled={busy} onClick={async () => {
          setBusy(true);
          try { const r = await post<{ path: string }>(`/api/invites/${invite}/accept`); await refreshLists().catch(() => undefined); toast(t('invite.joined')); navigate(r.path || '/', true); } catch (e) { errorToast(e); } finally { setBusy(false); }
        }}>{t('invite.accept')}</Button>
        <div class="auth-links"><a href="/">{t('invite.later')}</a></div>
      </Shell>
    );
  }
  if (!invite && !instance?.registrationOpen) return <Shell title={t('auth.register')}><p class="hint">{t('auth.closed')}</p><a href="/login">{t('auth.haveAccount')} {t('auth.login')}</a></Shell>;

  const submit = async (e: Event) => {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await post<{ csrf: string; path?: string }>('/api/auth/register', { ...v, email: info.email ?? v.email, invite, lang: getLang() });
      await afterLogin(r.csrf);
      navigate(r.path || '/', true);
    } catch (err) {
      // Konto gibt es schon: gleich zur Anmeldung wechseln, E-Mail mitnehmen
      if (invite && err instanceof ApiError && err.code === 'email_taken') { login.set({ email: info.email ?? v.email, password: '' }); setMode('login'); }
      errorToast(err);
    } finally { setBusy(false); }
  };
  const submitLogin = async (e: Event) => {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await post<LoginResult>('/api/auth/login', { ...login.v, invite });
      await afterLogin(r.csrf);
      navigate(afterInvite(r, '/'), true);
    } catch (err) { errorToast(err); } finally { setBusy(false); }
  };

  if (invite && mode === 'login') {
    return (
      <Shell title={title} lead={lead}>
        <p class="hint">{t('invite.loginHint')}</p>
        <form onSubmit={submitLogin} class="form">
          <Field label={t('auth.email')}><input class="input" type="email" required autocomplete="username" {...login.bind('email')} /></Field>
          <Field label={t('auth.password')}><input class="input" type="password" required autocomplete="current-password" {...login.bind('password')} /></Field>
          <Button variant="primary" type="submit" disabled={busy}>{t('invite.loginAccept')}</Button>
        </form>
        <div class="auth-links">
          <button type="button" class="link" onClick={() => setMode('register')}>{t('invite.noAccount')}</button>
          <a href={`/login?next=${encodeURIComponent(location.pathname)}`}>{t('auth.forgot')}</a>
        </div>
      </Shell>
    );
  }

  return (
    <Shell title={title} lead={lead}>
      {invite && (
        <div class="auth-choice">
          <Button variant="primary" onClick={() => setMode('login')}>{t('invite.haveAccount')}</Button>
          <p class="hint">{t('invite.orRegister')}</p>
        </div>
      )}
      <form onSubmit={submit} class="form">
        <Field label={t('auth.name')}><input class="input" required autocomplete="name" {...bind('name')} /></Field>
        <Field label={t('auth.email')}><input class="input" type="email" required autocomplete="email" {...(info.email ? { value: info.email, disabled: true } : bind('email'))} /></Field>
        <Field label={t('auth.password')} hint={t('auth.pwHint')}><input class="input" type="password" required minLength={10} autocomplete="new-password" {...bind('password')} /></Field>
        <Button variant={invite ? 'plain' : 'primary'} type="submit" disabled={busy}>{invite ? t('invite.register') : t('auth.register')}</Button>
      </form>
      {!invite && <div class="auth-links"><a href="/login">{t('auth.haveAccount')} {t('auth.login')}</a></div>}
    </Shell>
  );
}

export function Reset() {
  const token = new URLSearchParams(location.search).get('token') ?? '';
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <Shell title={t('auth.newPassword')}>
      <form class="form" onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        try { const r = await post<{ csrf: string }>('/api/auth/reset', { token, password: pw }); await afterLogin(r.csrf); navigate('/', true); } catch (err) { errorToast(err); } finally { setBusy(false); }
      }}>
        <Field label={t('auth.newPassword')} hint={t('auth.pwHint')}><input class="input" type="password" required minLength={10} autocomplete="new-password" value={pw} onInput={(e) => setPw((e.target as HTMLInputElement).value)} /></Field>
        <Button variant="primary" type="submit" disabled={busy}>{t('auth.setPassword')}</Button>
      </form>
    </Shell>
  );
}
