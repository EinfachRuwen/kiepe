// Anmeldung an der eigenen Kiepe: Adresse, OAuth-Tokens, stilles Erneuern. Server: worker/oauth.ts, docs/APP.md
import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';

export const CLIENT = 'kiepe-app';
export const REDIRECT = 'kiepe://oauth';

export interface Session { url: string; access: string; refresh: string; expiresAt: number; scopes: string[]; loginId: string }
interface TokenReply { access_token: string; refresh_token: string; expires_in: number; scope: string; login_id: string }

export class AuthError extends Error { constructor(public code: string, message: string) { super(message); } }

const KEY = 'kiepe.session';
// Nach dem ersten Entsperren lesbar: Der Abgleich im Hintergrund läuft auch bei gesperrtem Handy
const OPTS: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK };
const web = Platform.OS === 'web';
// Verweigert das Gerät den Schlüsselbund (etwa eine lokal gestartete Kopie ohne echte Signatur), liegt die Anmeldung im
// privaten Speicher der App. Sonst wäre sie nach jedem Start weg.
const read = () => {
  if (!web) try { const v = SecureStore.getItem(KEY, OPTS); if (v) return v; } catch { /* siehe oben */ }
  return localStorage.getItem(KEY);
};
const write = (v: string) => {
  if (!web) try { SecureStore.setItem(KEY, v, OPTS); localStorage.removeItem(KEY); return; } catch { /* siehe oben */ }
  localStorage.setItem(KEY, v);
};
const erase = () => { localStorage.removeItem(KEY); if (!web) void SecureStore.deleteItemAsync(KEY, OPTS).catch(() => undefined); };

let session: Session | null = null;
try { session = JSON.parse(read() ?? 'null'); } catch { session = null; }
/** Abgelaufen oder am Server entzogen: Die Daten bleiben liegen, bis sich jemand neu anmeldet. */
const lostSubs = new Set<() => void>();
export const onSessionLost = (fn: () => void) => { lostSubs.add(fn); return () => { lostSubs.delete(fn); }; };

export const getSession = () => session;
/** Zuletzt benutzte Adresse, damit man sie nach dem Abmelden nicht neu tippt. */
export const lastServer = () => session?.url ?? localStorage.getItem('kiepe.server') ?? '';
/** Ohne Anmeldung geöffnete Gast-Links und geteilte Rezepte: Bilder kommen dann von deren Kiepe. */
let guest = '';
export const setGuestBase = (url: string) => { guest = url; };
export const baseUrl = () => session?.url ?? guest;

function save(s: Session) {
  session = s;
  write(JSON.stringify(s));
  localStorage.setItem('kiepe.server', s.url);
}
export function dropSession() { session = null; erase(); }

const toSession = (url: string, r: TokenReply): Session => ({
  url, access: r.access_token, refresh: r.refresh_token, expiresAt: Date.now() + r.expires_in * 1000, scopes: r.scope.split(/[ ,]+/).filter(Boolean), loginId: r.login_id,
});

async function token(url: string, body: Record<string, string>): Promise<TokenReply> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 20_000);
  let r: Response;
  try {
    r = await fetch(`${url}/api/oauth/token`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify(body), signal: ctl.signal, credentials: 'omit' });
  } finally { clearTimeout(timer); }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new AuthError(d.error ?? 'error', d.message ?? d.error_description ?? `Fehler ${r.status}`), { status: r.status });
  return d as TokenReply;
}

export async function signIn(url: string, body: { grant: 'code'; code: string; verifier: string } | { grant: 'connect'; code: string }, device: { name: string; platform: string }) {
  const common = { client_id: CLIENT, code: body.code, device: device.name, platform: device.platform };
  const r = await token(url, body.grant === 'code'
    ? { ...common, grant_type: 'authorization_code', redirect_uri: REDIRECT, code_verifier: body.verifier }
    : { ...common, grant_type: 'urn:kiepe:connect' });
  const old = session;
  save(toSession(url, r));
  // Neu verbunden, z. B. um die Verwaltung freizugeben: Die alte Anmeldung wird nicht mehr gebraucht
  if (old && old.refresh !== r.refresh_token) void giveBack(old);
}

let refreshing: Promise<string | null> | null = null;
/**
 * Gültigen Zugang liefern, bei Bedarf erneuern. Gleichzeitige Anfragen warten auf dieselbe Erneuerung.
 * Netzfehler werfen (später nochmal); nur eine klare Absage des Servers beendet die Anmeldung.
 */
export function accessToken(force = false): Promise<string | null> {
  if (!session) return Promise.resolve(null);
  if (!force && session.expiresAt - Date.now() > 60_000) return Promise.resolve(session.access);
  refreshing ??= (async () => {
    const s = session!;
    try {
      const r = await token(s.url, { grant_type: 'refresh_token', client_id: CLIENT, refresh_token: s.refresh });
      if (session !== s) return session ? (session as Session).access : null; // inzwischen ab- oder umgemeldet
      save(toSession(s.url, r));
      return r.access_token;
    } catch (e) {
      if (e instanceof AuthError && (e.code === 'invalid_grant' || e.code === 'invalid_client') && session === s) { dropSession(); lostSubs.forEach((f) => f()); return null; }
      throw e;
    }
  })().finally(() => { refreshing = null; });
  return refreshing;
}
/** Ohne Warten: für WebSocket und Bilder, die ihren Kopf sofort brauchen. */
export const currentAccess = () => session?.access ?? '';

/** Am Server abmelden. Klappt auch ohne Netz: dann läuft der Zugang dort von selbst ab. */
export async function revoke() {
  const s = session;
  dropSession();
  if (s) await giveBack(s);
}
const giveBack = (s: Session) => fetch(`${s.url}/api/oauth/revoke`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: s.refresh }) }).catch(() => undefined);
