import { Hono } from 'hono';
import { z } from 'zod';
import type { AppEnv } from '../env';
import { auth, isPersonal, requireScope } from '../auth';
import { audit, rateLimit } from '../db';
import { HttpError, baseUrl, clientIp } from '../util';
import { parseBody } from '../validate';
import { clientFor, createCode, redeemCode, refreshLogin, revokeByToken } from '../oauth';

/** Ohne Sitzung: Tokens holen, erneuern, zurückgeben. Vor der Sitzungsprüfung eingehängt. */
export const oauthTokenRoutes = new Hono<AppEnv>();
/** Mit Sitzung: Zustimmung, QR-Code, angemeldete Geräte, Mitteilungen. */
export const oauthRoutes = new Hono<AppEnv>();

const device = z.string().trim().max(80).optional().transform((v) => v || 'Gerät');
const platform = z.enum(['ios', 'android', 'web', '']).optional().transform((v) => v ?? '');
const tokenBody = z.discriminatedUnion('grant_type', [
  z.object({ grant_type: z.literal('authorization_code'), client_id: z.string().max(60), code: z.string().max(100), redirect_uri: z.string().max(200), code_verifier: z.string().max(200), device, platform }),
  z.object({ grant_type: z.literal('refresh_token'), client_id: z.string().max(60), refresh_token: z.string().max(200) }),
  z.object({ grant_type: z.literal('urn:kiepe:connect'), client_id: z.string().max(60), code: z.string().max(100), device, platform }),
]);

/** RFC 6749 verlangt Formulardaten; JSON geht auch. */
async function readForm(req: Request): Promise<Record<string, unknown>> {
  try {
    if ((req.headers.get('content-type') ?? '').includes('application/json')) return (await req.json()) as Record<string, unknown>;
    return Object.fromEntries(new URLSearchParams(await req.text()));
  } catch { return {}; }
}

oauthTokenRoutes.get('/oauth/metadata', (c) => {
  const base = baseUrl(c.req.raw, c.env);
  return c.json({
    issuer: base, authorization_endpoint: `${base}/oauth/authorize`, token_endpoint: `${base}/api/oauth/token`, revocation_endpoint: `${base}/api/oauth/revoke`,
    response_types_supported: ['code'], grant_types_supported: ['authorization_code', 'refresh_token'], code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'], scopes_supported: ['read', 'write', 'admin'],
  });
});

oauthTokenRoutes.post('/oauth/token', async (c) => {
  const ip = clientIp(c.req.raw);
  await rateLimit(c.env, `oauth-token:${ip}`, 200, 600_000);
  const parsed = tokenBody.safeParse(await readForm(c.req.raw));
  if (!parsed.success) throw new HttpError(400, 'invalid_request', 'Unvollständige Anmelde-Anfrage');
  const b = parsed.data;
  if (b.grant_type === 'refresh_token') {
    clientFor(b.client_id);
    return c.json(await refreshLogin(c.env, b.refresh_token, b.client_id));
  }
  await rateLimit(c.env, `oauth-code:${ip}`, 30, 600_000);
  const code = b.grant_type === 'authorization_code';
  clientFor(b.client_id, code ? b.redirect_uri : undefined);
  const { tokens, userId } = await redeemCode(c.env, {
    kind: code ? 'code' : 'connect', code: b.code, clientId: b.client_id, device: b.device, platform: b.platform,
    ...(code ? { redirectUri: b.redirect_uri, verifier: b.code_verifier } : {}),
  });
  await audit(c.env, userId, 'app_login', tokens.login_id, { device: b.device, scopes: tokens.scope }, ip);
  return c.json(tokens);
});

oauthTokenRoutes.post('/oauth/revoke', async (c) => {
  await rateLimit(c.env, `oauth-revoke:${clientIp(c.req.raw)}`, 60, 600_000);
  const token = (await readForm(c.req.raw)).token;
  if (typeof token === 'string' && token.length <= 200) await revokeByToken(c.env, token);
  return c.json({ ok: true });
});

/** Zustimmen und verbinden geht nur im Browser: Eine App-Anmeldung darf keine weiteren erzeugen. */
function browserOnly(c: Parameters<typeof auth>[0]) {
  const a = auth(c);
  if (a.via !== 'session') throw new HttpError(403, 'session_only', 'Nur im Browser möglich');
  return a;
}
const scopesFor = (role: string, admin: boolean | undefined) => ['read', 'write', ...(admin && role === 'admin' ? ['admin'] : [])];

/** Prüft die Anfrage der App, bevor die Zustimmungsseite etwas anzeigt. */
oauthRoutes.get('/oauth/client', (c) => {
  const client = clientFor(c.req.query('client_id') ?? '', c.req.query('redirect_uri') ?? '');
  return c.json({ id: client.id, name: client.name });
});

oauthRoutes.post('/oauth/authorize', async (c) => {
  const a = browserOnly(c);
  const b = await parseBody(c, z.object({
    clientId: z.string().max(60), redirectUri: z.string().max(200), state: z.string().min(8).max(200),
    codeChallenge: z.string().regex(/^[A-Za-z0-9_-]{43}$/, 'Ungültige PKCE-Prüfsumme'), codeChallengeMethod: z.literal('S256'), admin: z.boolean().optional(),
  }));
  clientFor(b.clientId, b.redirectUri);
  await rateLimit(c.env, `oauth-authorize:${a.user.id}`, 30, 600_000);
  const { code } = await createCode(c.env, { kind: 'code', userId: a.user.id, clientId: b.clientId, redirectUri: b.redirectUri, challenge: b.codeChallenge, scopes: scopesFor(a.user.role, b.admin) });
  return c.json({ redirect: `${b.redirectUri}?${new URLSearchParams({ code, state: b.state })}` });
});

/** QR-Code in den Einstellungen: scannen statt Adresse und Passwort tippen. Gilt fünf Minuten und genau einmal. */
oauthRoutes.post('/oauth/connect', async (c) => {
  const a = browserOnly(c);
  const b = await parseBody(c, z.object({ admin: z.boolean().optional() }));
  await rateLimit(c.env, `oauth-connect:${a.user.id}`, 20, 600_000);
  const { code, expiresAt } = await createCode(c.env, { kind: 'connect', userId: a.user.id, clientId: 'kiepe-app', scopes: scopesFor(a.user.role, b.admin) });
  return c.json({ link: `kiepe://connect?${new URLSearchParams({ url: baseUrl(c.req.raw, c.env), code })}`, expiresAt });
});

oauthRoutes.get('/oauth/logins', async (c) => {
  const a = auth(c);
  if (!isPersonal(a)) throw new HttpError(403, 'session_only', 'Nur in der App möglich');
  const { results } = await c.env.DB.prepare('SELECT id, device, platform, scopes, created_at, last_used_at FROM app_logins WHERE user_id = ? AND expires_at > ? ORDER BY last_used_at DESC').bind(a.user.id, Date.now())
    .all<{ id: string; device: string; platform: string; scopes: string; created_at: number; last_used_at: number }>();
  return c.json({ logins: results.map((r) => ({ id: r.id, device: r.device, platform: r.platform, admin: r.scopes.split(',').includes('admin'), createdAt: r.created_at, lastUsedAt: r.last_used_at, current: r.id === a.loginId })) });
});
oauthRoutes.delete('/oauth/logins/:id', async (c) => {
  const a = auth(c);
  if (!isPersonal(a)) throw new HttpError(403, 'session_only', 'Nur in der App möglich');
  const r = await c.env.DB.prepare('DELETE FROM app_logins WHERE id = ? AND user_id = ?').bind(c.req.param('id'), a.user.id).run();
  if (!r.meta.changes) throw new HttpError(404, 'not_found', 'Dieses Gerät ist nicht (mehr) angemeldet');
  await audit(c.env, a.user.id, 'app_logout', c.req.param('id'));
  return c.json({ ok: true });
});

/** Mitteilungen seit „after“ (laufende Nummer). Ohne „after“ nur der aktuelle Stand, damit eine neue Anmeldung nichts Altes meldet. */
oauthRoutes.get('/app/inbox', async (c) => {
  const a = requireScope(c, 'read');
  if (!isPersonal(a)) throw new HttpError(403, 'session_only', 'Nur in der App möglich');
  const q = c.req.query('after');
  const after = q !== undefined && /^\d{1,15}$/.test(q) ? Number(q) : null;
  if (after === null) {
    const last = await c.env.DB.prepare('SELECT MAX(seq) AS seq FROM app_inbox WHERE user_id = ?').bind(a.user.id).first<{ seq: number | null }>();
    return c.json({ last: last?.seq ?? 0, messages: [] });
  }
  const { results } = await c.env.DB.prepare('SELECT seq, payload, created_at FROM app_inbox WHERE user_id = ? AND seq > ? ORDER BY seq LIMIT 50').bind(a.user.id, after).all<{ seq: number; payload: string; created_at: number }>();
  return c.json({ last: results.at(-1)?.seq ?? after, messages: results.map((r) => ({ seq: r.seq, at: r.created_at, ...(JSON.parse(r.payload) as object) })) });
});
