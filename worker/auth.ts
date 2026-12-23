import type { Context, MiddlewareHandler } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import type { AppEnv, AuthInfo, Env, SessionUser } from './env';
import { HttpError, now, randomId, sha256, timingSafeEqual } from './util';
import type { Actor } from './lists';
import { resolveAppToken } from './oauth';
import { checkExtensionAccess, extensionsAllowed, setActingExtension } from './extensions';

export const SESSION_COOKIE = 'kiepe_session';
const SESSION_DAYS = 60;
const TOKEN_TOUCH_MS = 5 * 60_000;
const USER_COLS = 'u.id, u.email, u.name, u.role, u.lang, u.theme, u.email_verified, u.notify_push, u.notify_digest, u.default_list_id, u.created_at, u.show_intro';

export async function createSession(c: Context<AppEnv>, userId: string): Promise<string> {
  const token = randomId(32);
  const csrf = randomId(24);
  const t = now();
  await c.env.DB.prepare('INSERT INTO sessions (id, user_id, csrf, user_agent, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(await sha256(token), userId, csrf, (c.req.header('user-agent') ?? '').slice(0, 200), t, t + SESSION_DAYS * 864e5)
    .run();
  await c.env.DB.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').bind(t, userId).run();
  const secure = new URL(c.req.url).protocol === 'https:';
  setCookie(c, SESSION_COOKIE, token, { httpOnly: true, secure, sameSite: 'Lax', path: '/', maxAge: SESSION_DAYS * 86400 });
  return csrf;
}

export async function destroySession(c: Context<AppEnv>): Promise<void> {
  const token = getCookie(c, SESSION_COOKIE);
  if (token) await c.env.DB.prepare('DELETE FROM sessions WHERE id = ?').bind(await sha256(token)).run();
  deleteCookie(c, SESSION_COOKIE, { path: '/' });
}

/** Personal Access Token: "kp_" + Zufall. Gespeichert wird nur der Hash. */
export async function resolveToken(env: Env, raw: string): Promise<AuthInfo | null> {
  if (!raw.startsWith('kp_')) return null;
  const row = await env.DB.prepare(
    `SELECT t.id AS token_id, t.scopes, t.expires_at, t.last_used_at, t.extension_id, e.ext_id, e.permissions AS ext_permissions, e.enabled AS ext_enabled, ${USER_COLS}, u.disabled
     FROM api_tokens t JOIN users u ON u.id = t.user_id LEFT JOIN extensions e ON e.id = t.extension_id WHERE t.token_hash = ? AND t.revoked = 0`,
  ).bind(await sha256(raw)).first<SessionUser & { token_id: string; scopes: string; expires_at: number | null; last_used_at: number | null; disabled: number; extension_id: string | null; ext_id: string | null; ext_permissions: string | null; ext_enabled: number | null }>();
  if (!row || row.disabled || (row.expires_at && row.expires_at < now())) return null;
  // Erweiterung abgeschaltet, gelöscht oder auf der Instanz nicht erlaubt: Token gilt nicht
  if (row.extension_id && (!row.ext_enabled || !(await extensionsAllowed(env)))) return null;
  // "zuletzt benutzt" nur alle paar Minuten schreiben: Integrationen (z. B. Home Assistant) fragen oft im Minutentakt
  if (!row.last_used_at || now() - row.last_used_at > TOKEN_TOUCH_MS) await env.DB.prepare('UPDATE api_tokens SET last_used_at = ? WHERE id = ?').bind(now(), row.token_id).run();
  const { token_id, scopes, expires_at: _e, last_used_at: _l, disabled: _d, extension_id, ext_id, ext_permissions, ext_enabled: _x, ...user } = row;
  const extension = extension_id ? { id: extension_id, extId: ext_id ?? '', permissions: (ext_permissions ?? '').split(',').filter(Boolean) } : undefined;
  return { user, via: 'token', scopes: scopes.split(',').map((s) => s.trim()), tokenId: token_id, extension };
}

/** Liest Sitzung oder Bearer-Token und prüft bei Cookie-Sitzungen CSRF für schreibende Anfragen. */
export const authenticate: MiddlewareHandler<AppEnv> = async (c, next) => {
  const authz = c.req.header('authorization');
  if (authz?.toLowerCase().startsWith('bearer ')) {
    const raw = authz.slice(7).trim();
    const info = raw.startsWith('ka_') ? await resolveAppToken(c.env, raw, USER_COLS) : await resolveToken(c.env, raw);
    if (!info) throw new HttpError(401, 'invalid_token', 'Ungültiges oder abgelaufenes Token');
    checkExtensionAccess(info, c.req.method, c.req.path);
    setActingExtension(info.extension?.id);
    c.set('auth', info);
    return next();
  }
  const token = getCookie(c, SESSION_COOKIE);
  if (token) {
    const row = await c.env.DB.prepare(
      `SELECT s.id AS sid, s.csrf, s.expires_at, ${USER_COLS}, u.disabled FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id = ?`,
    ).bind(await sha256(token)).first<SessionUser & { sid: string; csrf: string; expires_at: number; disabled: number }>();
    if (row && row.expires_at > now() && !row.disabled) {
      const { sid, csrf, expires_at: _e, disabled: _d, ...user } = row;
      c.set('auth', { user, via: 'session', csrf, sessionId: sid, scopes: ['read', 'write', 'admin'] });
      const method = c.req.method;
      if (method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS') {
        const header = c.req.header('x-csrf-token') ?? '';
        if (!timingSafeEqual(header, csrf)) throw new HttpError(403, 'csrf', 'Sicherheitsprüfung fehlgeschlagen. Bitte lade die Seite neu.');
        const origin = c.req.header('origin');
        if (origin && new URL(origin).host !== new URL(c.req.url).host) throw new HttpError(403, 'origin', 'Fremde Herkunft');
      }
    }
  }
  return next();
};

export function auth(c: Context<AppEnv>): AuthInfo {
  const a = c.get('auth');
  if (!a) throw new HttpError(401, 'unauthenticated', 'Bitte melde dich an');
  return a;
}

/** Handelnde Person samt Browser-Tab-Kennung (für das Echo über den WebSocket). */
export function actorFrom(c: Context<AppEnv>, a: AuthInfo = auth(c)): Actor {
  const clientId = (c.req.header('x-kiepe-client') ?? '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40) || undefined;
  return { ...a.user, clientId };
}

/** Idempotenz-Schlüssel aus dem Header "Idempotency-Key" (optional). */
export function idempotencyKey(c: Context<AppEnv>): string | undefined {
  const k = (c.req.header('idempotency-key') ?? '').trim();
  return k && k.length <= 100 && /^[\x21-\x7e]+$/.test(k) ? k : undefined;
}

/** Die Person selbst, im Browser oder in der Kiepe-App. Zugangstokens und Erweiterungen zählen nicht dazu. */
export const isPersonal = (a: AuthInfo): boolean => a.via === 'session' || a.via === 'app';

export function requireScope(c: Context<AppEnv>, scope: 'read' | 'write' | 'admin'): AuthInfo {
  const a = auth(c);
  if (!a.scopes.includes(scope)) throw new HttpError(403, 'scope', `Token fehlt der Bereich „${scope}“`);
  return a;
}

export function requireAdmin(c: Context<AppEnv>): AuthInfo {
  const a = auth(c);
  // Die App braucht dafür den Bereich „admin“, den man beim Anmelden ausdrücklich freigibt
  if (a.user.role !== 'admin' || !isPersonal(a) || !a.scopes.includes('admin')) throw new HttpError(403, 'admin_only', 'Nur für Admins');
  return a;
}

export const PASSWORD_MIN = 10;
