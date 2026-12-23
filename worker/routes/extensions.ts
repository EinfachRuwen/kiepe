// Erweiterungen verwalten (nur in der App, mit Sitzung) und Zugang für Erweiterungen (Code tauschen, eigene Daten lesen).
// Ablauf und Format: docs/ERWEITERUNGEN.md
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppEnv, Env } from '../env';
import { auth, isPersonal } from '../auth';
import { audit, rateLimit } from '../db';
import { HttpError, baseUrl, clientIp, now, randomId, sha256 } from '../util';
import { parseBody } from '../validate';
import { deliver, extensionsAllowed, fetchManifest, invalidateSubscribers, parseManifest, tokenScopes } from '../extensions';
import { EXT_EVENTS, PERMISSION_TEXT, type ExtManifest, type ExtPermission } from '../../shared/extensions';

export const extensionRoutes = new Hono<AppEnv>();
/** Ohne Anmeldung (vor authenticate eingehängt): die Erweiterung tauscht den Code gegen ihren Zugang. */
export const extensionExchange = new Hono<AppEnv>();

const CONNECT_MINUTES = 10;

interface ExtRow {
  id: string; user_id: string; ext_id: string; name: string; version: string; manifest: string; permissions: string; events: string; source_url: string | null;
  enabled: number; secret: string | null; connect_code_hash: string | null; connect_expires_at: number | null; connected_at: number | null;
  last_delivery_at: number | null; last_status: number | null; last_error: string | null; failures: number; created_at: number; updated_at: number;
}

function sessionOnly(c: Parameters<typeof auth>[0]) {
  const a = auth(c);
  if (!isPersonal(a)) throw new HttpError(403, 'session_only', 'Erweiterungen lassen sich nur in der App verwalten');
  return a;
}

async function own(env: Env, userId: string, id: string): Promise<ExtRow> {
  const row = await env.DB.prepare('SELECT * FROM extensions WHERE id = ? AND user_id = ?').bind(id, userId).first<ExtRow>();
  if (!row) throw new HttpError(404, 'not_found', 'Erweiterung nicht gefunden');
  return row;
}

async function tokenOf(env: Env, extId: string) {
  return env.DB.prepare('SELECT id, prefix, last_used_at, created_at FROM api_tokens WHERE extension_id = ? AND revoked = 0 ORDER BY created_at DESC LIMIT 1').bind(extId).first<{ id: string; prefix: string; last_used_at: number | null; created_at: number }>();
}

function serialize(r: ExtRow, token: Awaited<ReturnType<typeof tokenOf>>) {
  const manifest = JSON.parse(r.manifest) as ExtManifest;
  return {
    id: r.id, extId: r.ext_id, name: r.name, version: r.version, manifest, sourceUrl: r.source_url, enabled: !!r.enabled,
    connected: !!token, connectedAt: r.connected_at, lastUsedAt: token?.last_used_at ?? null, tokenPrefix: token?.prefix ?? null,
    delivery: r.last_delivery_at ? { at: r.last_delivery_at, status: r.last_status, error: r.last_error, failures: r.failures } : null,
    createdAt: r.created_at, updatedAt: r.updated_at,
  };
}

/** Was die App vor dem Installieren zeigt: Rechte in Worten, Ziel der Webhooks, Änderungen gegenüber der installierten Fassung. */
function describe(m: ExtManifest, lang: string, existing: ExtRow | null) {
  const l = lang === 'en' ? 'en' : 'de';
  const before = existing ? existing.permissions.split(',').filter(Boolean) : [];
  return {
    manifest: m,
    permissions: m.permissions.map((p) => ({ id: p, text: PERMISSION_TEXT[p][l], new: !!existing && !before.includes(p) })),
    webhookHost: m.webhook ? new URL(m.webhook.url).host : null,
    connectHost: m.connect ? new URL(m.connect.url).host : null,
    update: existing ? { id: existing.id, from: existing.version } : null,
  };
}

async function requireAllowed(env: Env) {
  if (!(await extensionsAllowed(env))) throw new HttpError(403, 'extensions_disabled', 'Erweiterungen sind auf dieser Instanz ausgeschaltet.');
}

const sourceSchema = z.object({ manifest: z.union([z.string().max(64_000), z.record(z.string(), z.unknown())]).optional(), url: z.string().trim().max(2000).optional() });
async function loadManifest(b: z.infer<typeof sourceSchema>): Promise<ExtManifest> {
  if (b.manifest !== undefined) return parseManifest(b.manifest);
  if (b.url) return fetchManifest(b.url);
  throw new HttpError(400, 'validation', 'Manifest oder Adresse fehlt');
}

extensionRoutes.get('/extensions', async (c) => {
  const a = sessionOnly(c);
  const { results } = await c.env.DB.prepare('SELECT * FROM extensions WHERE user_id = ? ORDER BY created_at').bind(a.user.id).all<ExtRow>();
  const out = [];
  for (const r of results) out.push(serialize(r, await tokenOf(c.env, r.id)));
  return c.json({ allowed: await extensionsAllowed(c.env), extensions: out });
});

/** Links der eingeschalteten Erweiterungen für Rezeptseite, Essensplan und Einstellungen. */
extensionRoutes.get('/extensions/links', async (c) => {
  const a = auth(c);
  if (a.extension || !(await extensionsAllowed(c.env))) return c.json({ links: [] });
  const { results } = await c.env.DB.prepare('SELECT id, name, manifest FROM extensions WHERE user_id = ? AND enabled = 1').bind(a.user.id).all<{ id: string; name: string; manifest: string }>();
  const links = results.flatMap((r) => {
    const m = JSON.parse(r.manifest) as ExtManifest;
    return (m.links ?? []).map((l) => ({ extension: r.id, name: r.name, icon: m.icon ?? null, ...l }));
  });
  c.header('cache-control', 'private, max-age=60');
  return c.json({ links });
});

extensionRoutes.post('/extensions/preview', async (c) => {
  const a = sessionOnly(c);
  await requireAllowed(c.env);
  await rateLimit(c.env, `ext-preview:${a.user.id}`, 60, 3600_000);
  const m = await loadManifest(await parseBody(c, sourceSchema));
  const existing = await c.env.DB.prepare('SELECT * FROM extensions WHERE user_id = ? AND ext_id = ?').bind(a.user.id, m.id).first<ExtRow>();
  return c.json(describe(m, a.user.lang, existing));
});

/** Installieren oder (gleiche id) aktualisieren. Die App zeigt vorher die Vorschau mit den Rechten. */
extensionRoutes.post('/extensions', async (c) => {
  const a = sessionOnly(c);
  await requireAllowed(c.env);
  await rateLimit(c.env, `ext-install:${a.user.id}`, 30, 3600_000);
  const b = await parseBody(c, sourceSchema);
  const m = await loadManifest(b);
  const t = now();
  const perms = m.permissions.join(',');
  const events = (m.webhook?.events ?? []).join(',');
  const existing = await c.env.DB.prepare('SELECT * FROM extensions WHERE user_id = ? AND ext_id = ?').bind(a.user.id, m.id).first<ExtRow>();
  let id: string;
  if (existing) {
    id = existing.id;
    await c.env.DB.prepare('UPDATE extensions SET name = ?, version = ?, manifest = ?, permissions = ?, events = ?, source_url = COALESCE(?, source_url), updated_at = ? WHERE id = ?')
      .bind(m.name, m.version, JSON.stringify(m), perms, events, b.url ?? null, t, id).run();
    // Schreibrechte dazugekommen oder weggefallen: Bereiche des Tokens anpassen
    await c.env.DB.prepare('UPDATE api_tokens SET scopes = ? WHERE extension_id = ?').bind(tokenScopes(m.permissions).join(','), id).run();
  } else {
    const count = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM extensions WHERE user_id = ?').bind(a.user.id).first<{ n: number }>();
    if ((count?.n ?? 0) >= 25) throw new HttpError(400, 'too_many', 'Höchstens 25 Erweiterungen pro Konto');
    id = randomId();
    await c.env.DB.prepare('INSERT INTO extensions (id, user_id, ext_id, name, version, manifest, permissions, events, source_url, enabled, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)')
      .bind(id, a.user.id, m.id, m.name, m.version, JSON.stringify(m), perms, events, b.url ?? null, t, t).run();
  }
  invalidateSubscribers();
  await audit(c.env, a.user.id, existing ? 'extension_updated' : 'extension_installed', id, { ext: m.id, version: m.version, permissions: m.permissions }, clientIp(c.req.raw));
  const row = await own(c.env, a.user.id, id);
  return c.json({ extension: serialize(row, await tokenOf(c.env, id)) }, existing ? 200 : 201);
});

extensionRoutes.patch('/extensions/:id', async (c) => {
  const a = sessionOnly(c);
  const b = await parseBody(c, z.object({ enabled: z.boolean() }));
  const row = await own(c.env, a.user.id, c.req.param('id'));
  await c.env.DB.prepare('UPDATE extensions SET enabled = ?, updated_at = ? WHERE id = ?').bind(b.enabled ? 1 : 0, now(), row.id).run();
  invalidateSubscribers();
  return c.json({ ok: true });
});

/** Zugang beenden: Token widerrufen, Erweiterung bekommt (wenn möglich) noch „extension.disconnected“. */
async function disconnect(env: Env, row: ExtRow, base: string) {
  const m = JSON.parse(row.manifest) as ExtManifest;
  if (m.webhook && row.secret && (await tokenOf(env, row.id))) {
    await deliver(env, { id: row.id, user_id: row.user_id, ext_id: row.ext_id, webhook: m.webhook.url, secret: row.secret }, 'extension.disconnected', {}, base).catch(() => undefined);
  }
  await env.DB.batch([
    env.DB.prepare('UPDATE api_tokens SET revoked = 1 WHERE extension_id = ?').bind(row.id),
    env.DB.prepare('UPDATE extensions SET secret = NULL, connected_at = NULL, connect_code_hash = NULL, connect_expires_at = NULL, updated_at = ? WHERE id = ?').bind(now(), row.id),
  ]);
  invalidateSubscribers();
}

extensionRoutes.delete('/extensions/:id', async (c) => {
  const a = sessionOnly(c);
  const row = await own(c.env, a.user.id, c.req.param('id'));
  await disconnect(c.env, row, baseUrl(c.req.raw, c.env));
  await c.env.DB.prepare('DELETE FROM extensions WHERE id = ?').bind(row.id).run();
  await audit(c.env, a.user.id, 'extension_removed', row.id, { ext: row.ext_id }, clientIp(c.req.raw));
  return c.json({ ok: true });
});

extensionRoutes.post('/extensions/:id/disconnect', async (c) => {
  const a = sessionOnly(c);
  const row = await own(c.env, a.user.id, c.req.param('id'));
  await disconnect(c.env, row, baseUrl(c.req.raw, c.env));
  return c.json({ ok: true });
});

/** Verbinden starten: einmaliger Code (10 Minuten), die App öffnet danach die Verbinden-Adresse der Erweiterung. */
extensionRoutes.post('/extensions/:id/connect', async (c) => {
  const a = sessionOnly(c);
  await requireAllowed(c.env);
  const row = await own(c.env, a.user.id, c.req.param('id'));
  const m = JSON.parse(row.manifest) as ExtManifest;
  if (!m.connect) throw new HttpError(400, 'no_connect', 'Diese Erweiterung hat keine Verbinden-Adresse. Nutze „Zugang erzeugen“.');
  const code = `kpc_${randomId(32)}`;
  await c.env.DB.prepare('UPDATE extensions SET connect_code_hash = ?, connect_expires_at = ?, enabled = 1 WHERE id = ?').bind(await sha256(code), now() + CONNECT_MINUTES * 60_000, row.id).run();
  const base = baseUrl(c.req.raw, c.env);
  const u = new URL(m.connect.url);
  u.searchParams.set('kiepe', base);
  u.searchParams.set('code', code);
  u.searchParams.set('extension', m.id);
  u.searchParams.set('return', `${base}/settings#extensions`);
  return c.json({ url: u.toString(), expiresInMinutes: CONNECT_MINUTES });
});

/** Neues Token und neuer Webhook-Schlüssel; die alten gelten danach nicht mehr. */
async function issueCredentials(env: Env, row: ExtRow) {
  const perms = row.permissions.split(',').filter(Boolean) as ExtPermission[];
  const token = `kp_${randomId(36)}`;
  const secret = `kps_${randomId(40)}`;
  const t = now();
  await env.DB.batch([
    env.DB.prepare('UPDATE api_tokens SET revoked = 1 WHERE extension_id = ?').bind(row.id),
    env.DB.prepare('INSERT INTO api_tokens (id, user_id, name, token_hash, prefix, scopes, created_at, expires_at, extension_id) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?)')
      .bind(randomId(), row.user_id, `Erweiterung: ${row.name}`.slice(0, 60), await sha256(token), token.slice(0, 10), tokenScopes(perms).join(','), t, row.id),
    env.DB.prepare('UPDATE extensions SET secret = ?, connected_at = ?, connect_code_hash = NULL, connect_expires_at = NULL, failures = 0, last_error = NULL, updated_at = ? WHERE id = ?').bind(secret, t, t, row.id),
  ]);
  invalidateSubscribers();
  return { token, secret };
}

/** Für Erweiterungen ohne Verbinden-Adresse (z. B. eigene Skripte): Zugang einmal anzeigen. */
extensionRoutes.post('/extensions/:id/credentials', async (c) => {
  const a = sessionOnly(c);
  await requireAllowed(c.env);
  const row = await own(c.env, a.user.id, c.req.param('id'));
  const creds = await issueCredentials(c.env, row);
  await audit(c.env, a.user.id, 'extension_credentials', row.id, { ext: row.ext_id }, clientIp(c.req.raw));
  return c.json(creds);
});

/** Test-Ereignis „ping“ senden und das Ergebnis sofort zeigen. */
extensionRoutes.post('/extensions/:id/test', async (c) => {
  const a = sessionOnly(c);
  const row = await own(c.env, a.user.id, c.req.param('id'));
  const m = JSON.parse(row.manifest) as ExtManifest;
  if (!m.webhook) throw new HttpError(400, 'no_webhook', 'Diese Erweiterung empfängt keine Ereignisse.');
  if (!row.secret || !(await tokenOf(c.env, row.id))) throw new HttpError(400, 'not_connected', 'Erst verbinden, dann testen.');
  await rateLimit(c.env, `ext-test:${a.user.id}`, 30, 3600_000);
  const r = await deliver(c.env, { id: row.id, user_id: row.user_id, ext_id: row.ext_id, webhook: m.webhook.url, secret: row.secret }, 'ping', { message: 'Hallo von Kiepe' }, baseUrl(c.req.raw, c.env));
  return c.json(r);
});

/** Für die Erweiterung selbst (mit ihrem Token): wer bin ich, was darf ich, welche Ereignisse kommen. */
extensionRoutes.get('/extensions/self', async (c) => {
  const a = auth(c);
  if (!a.extension) throw new HttpError(403, 'extension_only', 'Nur mit dem Token einer Erweiterung');
  const row = await c.env.DB.prepare('SELECT * FROM extensions WHERE id = ?').bind(a.extension.id).first<ExtRow>();
  if (!row) throw new HttpError(404, 'not_found', 'Erweiterung nicht gefunden');
  return c.json({
    extension: { id: row.ext_id, name: row.name, version: row.version },
    permissions: a.extension.permissions,
    events: row.events.split(',').filter(Boolean),
    user: { id: a.user.id, name: a.extension.permissions.includes('profile:read') ? a.user.name : null },
    kiepe: baseUrl(c.req.raw, c.env),
  });
});

extensionExchange.post('/extensions/exchange', async (c) => {
  await rateLimit(c.env, `ext-exchange:${clientIp(c.req.raw)}`, 30, 3600_000);
  const b = await parseBody(c, z.object({ code: z.string().regex(/^kpc_[A-Za-z0-9]{32}$/), extension: z.string().max(60) }));
  if (!(await extensionsAllowed(c.env))) throw new HttpError(403, 'extensions_disabled', 'Erweiterungen sind auf dieser Instanz ausgeschaltet.');
  const row = await c.env.DB.prepare('SELECT * FROM extensions WHERE connect_code_hash = ?').bind(await sha256(b.code)).first<ExtRow>();
  if (!row || row.ext_id !== b.extension || !row.connect_expires_at || row.connect_expires_at < now()) {
    throw new HttpError(400, 'invalid_code', 'Der Code ist ungültig oder abgelaufen. Bitte in Kiepe noch einmal auf „Verbinden“ tippen.');
  }
  const creds = await issueCredentials(c.env, row);
  const user = await c.env.DB.prepare('SELECT name FROM users WHERE id = ?').bind(row.user_id).first<{ name: string }>();
  const perms = row.permissions.split(',').filter(Boolean);
  await audit(c.env, row.user_id, 'extension_connected', row.id, { ext: row.ext_id }, clientIp(c.req.raw));
  return c.json({
    ...creds,
    kiepe: baseUrl(c.req.raw, c.env),
    extension: { id: row.ext_id, version: row.version },
    permissions: perms,
    events: row.events.split(',').filter((e) => e in EXT_EVENTS),
    user: { id: row.user_id, name: perms.includes('profile:read') ? user?.name ?? null : null },
  });
});
