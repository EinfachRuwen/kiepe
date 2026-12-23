// Anmeldung der Kiepe-App: OAuth 2.1 (Authorization Code + PKCE) für einen fest hinterlegten, öffentlichen Client.
//
// Tokens: Zugriff „ka_…“ (1 Stunde), Erneuerung „kr_…“ (gleitend 1 Jahr, wird bei jeder Nutzung ausgetauscht).
// In der Datenbank liegen nur Hashes. Das nächste Tokenpaar wird aus dem vorgelegten Refresh-Token und einem Zufallswert
// (salt) abgeleitet. Dadurch liefert eine wiederholte Anfrage dasselbe Paar: Bricht im Laden das Netz ab, bevor die
// Antwort ankommt, bleibt die App angemeldet. Taucht ein altes Token auf, nachdem das neue schon benutzt wurde, ist es
// vermutlich gestohlen – dann endet die Anmeldung.
import type { AuthInfo, Env, SessionUser } from './env';
import { HttpError, b64url, now, randomId, sha256 } from './util';

export const ACCESS_MS = 3600_000;
export const REFRESH_MS = 365 * 864e5;
export const CODE_MS = 2 * 60_000;
export const CONNECT_MS = 5 * 60_000;
/** So lange darf ein gerade getauschtes Refresh-Token noch einmal vorgelegt werden (zwei Prozesse der App gleichzeitig). */
export const REUSE_GRACE_MS = 5 * 60_000;
const TOUCH_MS = 5 * 60_000;

export interface OAuthClient { id: string; name: string; redirectUris: string[] }
/** Nur die eigene App. Neue Clients brauchen eine feste Weiterleitungsadresse. */
export const CLIENTS: Record<string, OAuthClient> = {
  'kiepe-app': { id: 'kiepe-app', name: 'Kiepe-App', redirectUris: ['kiepe://oauth'] },
};

export function clientFor(clientId: string, redirectUri?: string): OAuthClient {
  const client = Object.hasOwn(CLIENTS, clientId) ? CLIENTS[clientId] : undefined;
  if (!client) throw new HttpError(400, 'invalid_client', 'Diese App kennt Kiepe nicht');
  if (redirectUri !== undefined && !client.redirectUris.includes(redirectUri)) throw new HttpError(400, 'invalid_redirect_uri', 'Die Rücksprungadresse gehört nicht zu dieser App');
  return client;
}

/** PKCE S256: BASE64URL(SHA256(verifier)) */
export async function pkceMatches(verifier: string, challenge: string): Promise<boolean> {
  if (!/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)) return false;
  return (await sha256(verifier)) === challenge;
}

async function derive(kind: 'access' | 'refresh', secret: string, salt: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${kind}:${salt}`));
  return `${kind === 'access' ? 'ka_' : 'kr_'}${b64url(mac)}`;
}

export interface TokenSet { access_token: string; refresh_token: string; token_type: 'Bearer'; expires_in: number; scope: string; login_id: string }
const tokenSet = (access: string, refresh: string, scopes: string, id: string): TokenSet => ({
  access_token: access, refresh_token: refresh, token_type: 'Bearer', expires_in: ACCESS_MS / 1000, scope: scopes.split(',').join(' '), login_id: id,
});

export async function createCode(env: Env, o: { kind: 'code' | 'connect'; userId: string; clientId: string; redirectUri?: string; challenge?: string; scopes: string[] }): Promise<{ code: string; expiresAt: number }> {
  const code = randomId(40);
  const t = now();
  const expiresAt = t + (o.kind === 'code' ? CODE_MS : CONNECT_MS);
  await env.DB.prepare('INSERT INTO oauth_codes (code_hash, kind, user_id, client_id, redirect_uri, challenge, scopes, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(await sha256(code), o.kind, o.userId, o.clientId, o.redirectUri ?? null, o.challenge ?? null, o.scopes.join(','), t, expiresAt).run();
  return { code, expiresAt };
}

const badGrant = () => new HttpError(400, 'invalid_grant', 'Der Anmelde-Code ist abgelaufen oder wurde schon benutzt. Bitte melde dich noch einmal an.');

/** Löst einen Einmal-Code ein und legt die Anmeldung des Geräts an. */
export async function redeemCode(env: Env, o: { kind: 'code' | 'connect'; code: string; clientId: string; redirectUri?: string; verifier?: string; device: string; platform: string }): Promise<{ tokens: TokenSet; userId: string }> {
  const hash = await sha256(o.code);
  const row = await env.DB.prepare('SELECT * FROM oauth_codes WHERE code_hash = ? AND kind = ?').bind(hash, o.kind)
    .first<{ user_id: string; client_id: string; redirect_uri: string | null; challenge: string | null; scopes: string; login_id: string | null; used: number; expires_at: number }>();
  if (!row) throw badGrant();
  if (row.used) {
    // Zweites Einlösen: Der Code ist in falsche Hände geraten – die daraus entstandene Anmeldung beenden (RFC 6749, 4.1.2)
    if (row.login_id) await env.DB.prepare('DELETE FROM app_logins WHERE id = ?').bind(row.login_id).run();
    throw badGrant();
  }
  if (row.expires_at < now() || row.client_id !== o.clientId) throw badGrant();
  if (o.kind === 'code' && (row.redirect_uri !== o.redirectUri || !row.challenge || !(await pkceMatches(o.verifier ?? '', row.challenge)))) throw badGrant();
  const id = randomId();
  // genau einmal: Wer die Zeile auf „benutzt“ setzt, bekommt die Tokens
  const claimed = await env.DB.prepare('UPDATE oauth_codes SET used = 1, login_id = ? WHERE code_hash = ? AND used = 0').bind(id, hash).run();
  if (!claimed.meta.changes) throw badGrant();
  const user = await env.DB.prepare('SELECT disabled FROM users WHERE id = ?').bind(row.user_id).first<{ disabled: number }>();
  if (!user || user.disabled) throw new HttpError(403, 'disabled', 'Dieses Konto ist deaktiviert');
  const access = `ka_${randomId(43)}`;
  const refresh = `kr_${randomId(43)}`;
  const t = now();
  await env.DB.batch([
    env.DB.prepare('INSERT INTO app_logins (id, user_id, client_id, device, platform, scopes, access_hash, access_expires_at, refresh_hash, salt, rotated_at, confirmed, created_at, last_used_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)')
      .bind(id, row.user_id, o.clientId, o.device, o.platform, row.scopes, await sha256(access), t + ACCESS_MS, await sha256(refresh), '', t, t, t, t + REFRESH_MS),
    env.DB.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').bind(t, row.user_id),
  ]);
  return { tokens: tokenSet(access, refresh, row.scopes, id), userId: row.user_id };
}

interface LoginRow { id: string; user_id: string; client_id: string; scopes: string; refresh_hash: string; prev_refresh_hash: string | null; salt: string; rotated_at: number; confirmed: number; expires_at: number; disabled: number }
const badRefresh = () => new HttpError(400, 'invalid_grant', 'Die Anmeldung ist abgelaufen. Bitte melde dich noch einmal an.');

export async function refreshLogin(env: Env, refresh: string, clientId: string): Promise<TokenSet> {
  if (!refresh.startsWith('kr_')) throw badRefresh();
  const hash = await sha256(refresh);
  const find = () => env.DB.prepare('SELECT a.*, u.disabled FROM app_logins a JOIN users u ON u.id = a.user_id WHERE a.refresh_hash = ? OR a.prev_refresh_hash = ?').bind(hash, hash).first<LoginRow>();
  let row = await find();
  const t = now();
  if (!row || row.client_id !== clientId || row.expires_at < t || row.disabled) throw badRefresh();
  if (row.refresh_hash === hash) {
    const salt = randomId(24);
    const [access, next] = await Promise.all([derive('access', refresh, salt), derive('refresh', refresh, salt)]);
    const r = await env.DB.prepare('UPDATE app_logins SET access_hash = ?, access_expires_at = ?, refresh_hash = ?, prev_refresh_hash = ?, salt = ?, rotated_at = ?, confirmed = 0, last_used_at = ?, expires_at = ? WHERE id = ? AND refresh_hash = ?')
      .bind(await sha256(access), t + ACCESS_MS, await sha256(next), hash, salt, t, t, t + REFRESH_MS, row.id, hash).run();
    if (r.meta.changes) return tokenSet(access, next, row.scopes, row.id);
    // Eine gleichzeitige Anfrage war schneller: deren Ergebnis mitbenutzen
    row = await find();
    if (!row || row.prev_refresh_hash !== hash) throw badRefresh();
  }
  if (row.confirmed && t - row.rotated_at > REUSE_GRACE_MS) {
    await env.DB.prepare('DELETE FROM app_logins WHERE id = ?').bind(row.id).run();
    throw badRefresh();
  }
  const [access, next] = await Promise.all([derive('access', refresh, row.salt), derive('refresh', refresh, row.salt)]);
  await env.DB.prepare('UPDATE app_logins SET access_expires_at = ?, last_used_at = ? WHERE id = ? AND prev_refresh_hash = ?').bind(t + ACCESS_MS, t, row.id, hash).run();
  return tokenSet(access, next, row.scopes, row.id);
}

/** Zugriffstoken der App prüfen. */
export async function resolveAppToken(env: Env, raw: string, userCols: string): Promise<AuthInfo | null> {
  if (!raw.startsWith('ka_')) return null;
  const row = await env.DB.prepare(
    `SELECT a.id AS login_id, a.scopes, a.access_expires_at, a.last_used_at, a.confirmed, ${userCols}, u.disabled FROM app_logins a JOIN users u ON u.id = a.user_id WHERE a.access_hash = ?`,
  ).bind(await sha256(raw)).first<SessionUser & { login_id: string; scopes: string; access_expires_at: number; last_used_at: number; confirmed: number; disabled: number }>();
  if (!row || row.disabled || row.access_expires_at < now()) return null;
  if (!row.confirmed || now() - row.last_used_at > TOUCH_MS) await env.DB.prepare('UPDATE app_logins SET confirmed = 1, last_used_at = ? WHERE id = ?').bind(now(), row.login_id).run();
  const { login_id, scopes, access_expires_at: _a, last_used_at: _l, confirmed: _c, disabled: _d, ...user } = row;
  return { user, via: 'app', scopes: scopes.split(','), loginId: login_id };
}

/** Abmelden mit einem der beiden Tokens (RFC 7009: unbekannte Tokens sind kein Fehler). */
export async function revokeByToken(env: Env, token: string): Promise<void> {
  const h = await sha256(token);
  await env.DB.prepare('DELETE FROM app_logins WHERE access_hash = ? OR refresh_hash = ? OR prev_refresh_hash = ?').bind(h, h, h).run();
}

/** Mitteilung für Geräte mit der App ablegen. Nur für Konten, die dort angemeldet sind und Mitteilungen wollen. Gibt deren Zahl zurück. */
export async function toAppInbox(env: Env, userIds: string[], message: unknown): Promise<number> {
  if (!userIds.length) return 0;
  const r = await env.DB.prepare(
    `INSERT INTO app_inbox (user_id, payload, created_at) SELECT DISTINCT a.user_id, ?, ? FROM app_logins a JOIN users u ON u.id = a.user_id WHERE a.user_id IN (${userIds.map(() => '?').join(',')}) AND u.notify_push = 1 AND u.disabled = 0`,
  ).bind(JSON.stringify(message), now(), ...userIds).run();
  return r.meta.changes ?? 0;
}
