// Kiepe-App anmelden: Zustimmungsseite (OAuth, /oauth/authorize) und QR-Code samt Geräteliste in den Einstellungen.
// Server: worker/routes/oauth.ts, Beschreibung: docs/APP.md
import { useEffect, useState } from 'preact/hooks';
import { ApiError, del, get, post } from '../api';
import { getLang } from '../i18n';
import { errorToast, toast, useStore } from '../store';
import { Button, Glyph, Spinner } from '../ui';
import { Qr } from '../recipes/share';

const L = (de: string, en: string) => (getLang() === 'en' ? en : de);
export const APP_AUTHORIZE_PATH = '/oauth/authorize';

function AdminChoice({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label class="check" style="white-space:normal;align-items:flex-start">
      <input type="checkbox" checked={checked} onChange={(e) => onChange((e.target as HTMLInputElement).checked)} /> {L('Verwaltung freigeben (Nutzer, Einstellungen, Sicherungen)', 'Allow administration (users, settings, backups)')}
    </label>
  );
}

export function Authorize() {
  const me = useStore((s) => s.me)!;
  const instance = useStore((s) => s.instance);
  const [q] = useState(() => new URLSearchParams(location.search));
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const [admin, setAdmin] = useState(false);
  const [busy, setBusy] = useState(false);
  const [back, setBack] = useState('');
  const redirectUri = q.get('redirect_uri') ?? '';
  const device = (q.get('device') ?? '').slice(0, 80);

  useEffect(() => {
    document.title = L('App anmelden', 'Sign in to the app');
    // Erst wenn der Server die Rücksprungadresse kennt, darf diese Seite dorthin weiterleiten
    get(`/api/oauth/client?${new URLSearchParams({ client_id: q.get('client_id') ?? '', redirect_uri: redirectUri })}`)
      .then(() => setReady(true))
      .catch((e) => setError(e instanceof ApiError ? e.message : L('Keine Verbindung zu Kiepe', 'Cannot reach Kiepe')));
  }, []);

  const leave = (to: string) => { setBack(to); location.href = to; };
  const allow = async () => {
    setBusy(true);
    try {
      const r = await post<{ redirect: string }>('/api/oauth/authorize', {
        clientId: q.get('client_id'), redirectUri, state: q.get('state') ?? '', codeChallenge: q.get('code_challenge') ?? '', codeChallengeMethod: q.get('code_challenge_method') ?? '', admin,
      });
      leave(r.redirect);
    } catch (e) { errorToast(e); } finally { setBusy(false); }
  };

  return (
    <main class="auth">
      <div class="auth-card">
        <div class="brand"><img src="/logo.svg" alt="" width="44" height="44" /><span>{instance?.name ?? 'Kiepe'}</span></div>
        {error ? (<><h1>{L('Das hat nicht geklappt', 'That did not work')}</h1><p class="lead">{error}</p></>)
          : !ready ? <Spinner />
          : back ? (<><h1>{L('Fertig', 'Done')}</h1><p class="lead">{L('Du kannst zurück zur App wechseln.', 'You can switch back to the app.')}</p><a class="btn btn-primary" href={back}><span>{L('Zur App', 'Open the app')}</span></a></>)
          : (
            <>
              <h1>{L('In der Kiepe-App anmelden', 'Sign in to the Kiepe app')}</h1>
              <p class="lead">{device
                ? L(`„${device}“ bekommt Zugriff auf dein Konto ${me.email}: Listen, Rezepte, Essensplan, Bons und Einstellungen.`, `“${device}” gets access to your account ${me.email}: lists, recipes, meal plan, receipts and settings.`)
                : L(`Die App bekommt Zugriff auf dein Konto ${me.email}: Listen, Rezepte, Essensplan, Bons und Einstellungen.`, `The app gets access to your account ${me.email}: lists, recipes, meal plan, receipts and settings.`)}</p>
              {me.role === 'admin' && <AdminChoice checked={admin} onChange={setAdmin} />}
              <p class="hint">{L('Erlaube das nur, wenn du die Anmeldung gerade selbst in der App gestartet hast. Abmelden kannst du das Gerät jederzeit unter Einstellungen → Integrationen.', 'Only allow this if you just started signing in from the app yourself. You can sign the device out any time under Settings → Integrations.')}</p>
              <Button variant="primary" disabled={busy} onClick={allow}>{L('Erlauben', 'Allow')}</Button>
              <Button variant="quiet" disabled={busy} onClick={() => leave(`${redirectUri}?${new URLSearchParams({ error: 'access_denied', state: q.get('state') ?? '' })}`)}>{L('Abbrechen', 'Cancel')}</Button>
            </>
          )}
      </div>
    </main>
  );
}

interface Login { id: string; device: string; platform: string; admin: boolean; createdAt: number; lastUsedAt: number }

/** Einstellungen → Integrationen: App per QR-Code verbinden, angemeldete Geräte sehen und abmelden. */
export function AppDevices() {
  const me = useStore((s) => s.me)!;
  const [logins, setLogins] = useState<Login[]>([]);
  const [admin, setAdmin] = useState(false);
  const [link, setLink] = useState<{ link: string; expiresAt: number } | null>(null);
  const load = () => get<{ logins: Login[] }>('/api/oauth/logins').then((r) => setLogins(r.logins)).catch(() => undefined);
  useEffect(() => { void load(); }, []);
  // Solange der Code offen ist, nachsehen, ob das Gerät angekommen ist; abgelaufene Codes verschwinden
  useEffect(() => {
    if (!link) return;
    const known = new Set(logins.map((l) => l.id));
    const timer = window.setInterval(async () => {
      if (Date.now() > link.expiresAt) { setLink(null); return; }
      const r = await get<{ logins: Login[] }>('/api/oauth/logins').catch(() => null);
      const fresh = r?.logins.find((l) => !known.has(l.id));
      if (r && fresh) { setLogins(r.logins); setLink(null); toast(L(`„${fresh.device}“ ist verbunden`, `“${fresh.device}” is connected`)); }
    }, 4000);
    return () => window.clearInterval(timer);
  }, [link]);

  return (
    <section>
      <h2><span class="sec-ico"><Glyph name="link" size={18} /></span><span>{L('Kiepe-App', 'Kiepe app')}</span></h2>
      <p class="hint">{L('Öffne die Kiepe-App auf dem Handy, tippe auf „QR-Code scannen“ und halte sie vor den Code. Adresse und Passwort musst du nicht eintippen.', 'Open the Kiepe app on your phone, tap “Scan QR code” and point it at the code. No address or password to type.')}</p>
      {link ? (
        <>
          <Qr text={link.link} size={240} />
          <p class="hint">{L('Der Code gilt fünf Minuten und nur einmal. Zeig ihn niemandem.', 'The code is valid for five minutes and only once. Do not show it to anyone.')}</p>
          <div class="row-actions wrap"><a class="btn btn-plain" href={link.link}><span>{L('Auf diesem Gerät öffnen', 'Open on this device')}</span></a><Button variant="quiet" onClick={() => setLink(null)}>{L('Schließen', 'Close')}</Button></div>
        </>
      ) : (
        <>
          {me.role === 'admin' && <AdminChoice checked={admin} onChange={setAdmin} />}
          <div class="row-actions wrap"><Button onClick={() => post<{ link: string; expiresAt: number }>('/api/oauth/connect', { admin }).then(setLink, errorToast)}>{L('QR-Code zeigen', 'Show QR code')}</Button></div>
        </>
      )}
      <ul class="plain-list">
        {logins.map((l) => (
          <li key={l.id}>
            <span class="grow"><strong>{l.device}</strong> <small>{L('Zuletzt benutzt', 'Last used')}: {new Date(l.lastUsedAt).toLocaleString(getLang())}{l.admin ? ` · ${L('mit Verwaltung', 'with administration')}` : ''}</small></span>
            <Button variant="quiet" onClick={() => del(`/api/oauth/logins/${l.id}`).then(load, errorToast)}>{L('Abmelden', 'Sign out')}</Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
