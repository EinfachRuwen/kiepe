import { Hono } from 'hono';
import { z } from 'zod';
import type { AppEnv } from '../env';
import { requireAdmin, PASSWORD_MIN } from '../auth';
import { audit, getSettings, setSetting, invalidateSettings, DEFAULT_SETTINGS } from '../db';
import { budgetsFrom, CRITICAL_AT, guardOf, SAVER_AT } from '../d1guard';
import { hashPassword } from '../crypto';
import { HttpError, baseUrl, clientIp, now, randomId, sha256 } from '../util';
import { parseBody } from '../validate';
import { emailProvider, resendKey, resendKeySource, sendMail } from '../email';
import { bumpCatalogVersion } from '../catalog';
import { createList, transferOwnedLists } from '../lists';
import { hasAI } from '../ai';
import { imageQuota, imageSettings, usageOverview } from '../aiusage';
import { createBackup, hasBackup, listBackups, previewRestore, restoreBackup, checkName } from '../backup';
import { listErrors } from '../errors';
import { bumpLibraryRev } from '../etag';
import { buildInfo, updateAvailable, upstreamInfo, upstreamRepo } from '../version';

export const adminRoutes = new Hono<AppEnv>();

adminRoutes.use('*', async (c, next) => {
  requireAdmin(c);
  await next();
});

// ---------- Nutzer ----------
adminRoutes.get('/users', async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT u.id, u.email, u.name, u.role, u.disabled, u.show_intro, u.email_verified, u.created_at, u.last_login_at,
      (SELECT COUNT(*) FROM list_members m WHERE m.user_id = u.id) AS lists,
      (SELECT COUNT(*) FROM api_tokens t WHERE t.user_id = u.id AND t.revoked = 0) AS tokens
     FROM users u ORDER BY u.created_at`,
  ).all();
  return c.json({ users: results });
});

adminRoutes.post('/users', async (c) => {
  const a = requireAdmin(c);
  const b = await parseBody(c, z.object({ name: z.string().trim().min(1).max(60), email: z.email().transform((s) => s.toLowerCase()), password: z.string().min(PASSWORD_MIN).max(200).optional(), role: z.enum(['user', 'admin']).default('user'), sendWelcome: z.boolean().default(true) }));
  if (await c.env.DB.prepare('SELECT id FROM users WHERE email = ?').bind(b.email).first()) throw new HttpError(409, 'email_taken', 'Zu dieser E-Mail-Adresse gibt es schon ein Konto');
  const id = randomId();
  const pw = b.password ?? randomId(24);
  await c.env.DB.prepare('INSERT INTO users (id, email, name, password_hash, role, email_verified, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)').bind(id, b.email, b.name, await hashPassword(pw), b.role, now()).run();
  const user = await c.env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(id).first<any>();
  await createList(c.env, user, { name: 'Einkauf' });
  let resetUrl: string | null = null;
  if (!b.password) resetUrl = await createResetLink(c.env, c.req.raw, id, 72);
  let mailed = false;
  if (b.sendWelcome && resetUrl) {
    const s = await getSettings(c.env);
    const r = await sendMail(c.env, {
      to: b.email,
      subject: `Dein Konto bei ${s.instance_name}`,
      heading: `Willkommen, ${b.name}`,
      paragraphs: [`${a.user.name} hat dir ein Konto bei ${s.instance_name} angelegt. Leg jetzt dein Passwort fest, dann kannst du loslegen.`],
      action: { label: 'Passwort festlegen', url: resetUrl },
      footnote: 'Der Link gilt drei Tage.',
    });
    mailed = r.sent;
  }
  await audit(c.env, a.user.id, 'admin_user_created', id, { email: b.email, role: b.role }, clientIp(c.req.raw));
  return c.json({ id, resetUrl: mailed ? null : resetUrl, mailed }, 201);
});

async function createResetLink(env: AppEnv['Bindings'], req: Request, userId: string, hours: number) {
  const token = randomId(32);
  await env.DB.prepare('INSERT INTO email_tokens (token_hash, user_id, kind, expires_at) VALUES (?, ?, ?, ?)').bind(await sha256(token), userId, 'reset', now() + hours * 3600_000).run();
  return `${baseUrl(req, env)}/reset?token=${token}`;
}

adminRoutes.patch('/users/:id', async (c) => {
  const a = requireAdmin(c);
  const id = c.req.param('id');
  const b = await parseBody(c, z.object({ name: z.string().trim().min(1).max(60).optional(), role: z.enum(['user', 'admin']).optional(), disabled: z.boolean().optional(), showIntro: z.boolean().optional() }));
  if (id === a.user.id && (b.role === 'user' || b.disabled)) throw new HttpError(400, 'self', 'Du kannst dich nicht selbst herabstufen oder sperren');
  await c.env.DB.prepare('UPDATE users SET name = COALESCE(?, name), role = COALESCE(?, role), disabled = COALESCE(?, disabled) WHERE id = ?')
    .bind(b.name ?? null, b.role ?? null, b.disabled === undefined ? null : +b.disabled, id).run();
  if (b.showIntro !== undefined) await c.env.DB.prepare('UPDATE users SET show_intro = ? WHERE id = ?').bind(+b.showIntro, id).run();
  if (b.disabled) await c.env.DB.batch(['sessions', 'app_logins'].map((tb) => c.env.DB.prepare(`DELETE FROM ${tb} WHERE user_id = ?`).bind(id)));
  await audit(c.env, a.user.id, 'admin_user_updated', id, b, clientIp(c.req.raw));
  return c.json({ ok: true });
});

adminRoutes.post('/users/:id/reset-password', async (c) => {
  const a = requireAdmin(c);
  const id = c.req.param('id');
  const u = await c.env.DB.prepare('SELECT email, name FROM users WHERE id = ?').bind(id).first<{ email: string; name: string }>();
  if (!u) throw new HttpError(404, 'not_found', 'Nutzer nicht gefunden');
  const url = await createResetLink(c.env, c.req.raw, id, 24);
  const r = await sendMail(c.env, {
    to: u.email,
    subject: 'Neues Passwort festlegen',
    heading: 'Dein Passwort wurde zurückgesetzt',
    paragraphs: [`Hallo ${u.name}, eine Administratorin oder ein Administrator hat für dein Konto ein neues Passwort angestoßen.`],
    action: { label: 'Neues Passwort festlegen', url },
    footnote: 'Der Link gilt 24 Stunden.',
  });
  await c.env.DB.batch(['sessions', 'app_logins'].map((tb) => c.env.DB.prepare(`DELETE FROM ${tb} WHERE user_id = ?`).bind(id)));
  await audit(c.env, a.user.id, 'admin_password_reset', id, undefined, clientIp(c.req.raw));
  return c.json({ mailed: r.sent, url: r.sent ? null : url });
});

adminRoutes.delete('/users/:id', async (c) => {
  const a = requireAdmin(c);
  const id = c.req.param('id');
  if (id === a.user.id) throw new HttpError(400, 'self', 'Lösche dein eigenes Konto in den Einstellungen');
  // Vorher wurden gemeinsame Listen über lists.owner_id (ON DELETE CASCADE) mitgelöscht – jetzt erst übergeben.
  await transferOwnedLists(c.env, id);
  await c.env.DB.prepare('DELETE FROM users WHERE id = ?').bind(id).run();
  await audit(c.env, a.user.id, 'admin_user_deleted', id, undefined, clientIp(c.req.raw));
  return c.json({ ok: true });
});

// ---------- Einladungen ----------
adminRoutes.get('/invites', async (c) => {
  const { results } = await c.env.DB.prepare('SELECT i.*, u.name AS creator, l.name AS list_name FROM invites i LEFT JOIN users u ON u.id = i.created_by LEFT JOIN lists l ON l.id = i.list_id ORDER BY i.created_at DESC LIMIT 200').all<any>();
  const base = baseUrl(c.req.raw, c.env);
  return c.json({ invites: results.map((i) => ({ ...i, url: `${base}/invite/${i.code}` })) });
});

adminRoutes.post('/invites', async (c) => {
  const a = requireAdmin(c);
  const b = await parseBody(c, z.object({ email: z.email().optional(), role: z.enum(['user', 'admin']).default('user'), maxUses: z.number().int().min(1).max(1000).default(1), days: z.number().int().min(1).max(365).nullable().default(14) }));
  const code = randomId(20);
  const email = b.email?.toLowerCase() ?? null;
  const expires = b.days ? now() + b.days * 864e5 : null;
  await c.env.DB.prepare('INSERT INTO invites (id, code, email, created_by, role, max_uses, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(randomId(), code, email, a.user.id, b.role, email ? 1 : b.maxUses, expires, now()).run();
  const url = `${baseUrl(c.req.raw, c.env)}/invite/${code}`;
  let mailed: boolean | string = false;
  if (email) {
    const s = await getSettings(c.env);
    const r = await sendMail(c.env, {
      to: email,
      subject: `Einladung zu ${s.instance_name}`,
      heading: `Du bist zu ${s.instance_name} eingeladen`,
      paragraphs: [`${a.user.name} lädt dich ein, gemeinsame Einkaufslisten zu nutzen: Was fehlt, steht sofort bei allen auf dem Handy.`],
      action: { label: 'Konto anlegen', url },
      footnote: expires ? `Die Einladung gilt bis ${new Date(expires).toLocaleDateString('de-DE')}.` : undefined,
    });
    mailed = r.sent ? true : r.reason;
  }
  await audit(c.env, a.user.id, 'invite_created', code.slice(0, 6), { email, role: b.role, maxUses: b.maxUses }, clientIp(c.req.raw));
  return c.json({ url, code, mailed }, 201);
});

adminRoutes.delete('/invites/:id', async (c) => {
  const a = requireAdmin(c);
  await c.env.DB.prepare('UPDATE invites SET revoked = 1 WHERE id = ?').bind(c.req.param('id')).run();
  await audit(c.env, a.user.id, 'invite_revoked', c.req.param('id'));
  return c.json({ ok: true });
});

// ---------- Einstellungen ----------
adminRoutes.get('/settings', async (c) => {
  const s = await getSettings(c.env);
  // Schlüssel verlassen den Server nie: nur ob einer gesetzt ist und die letzten Zeichen
  const { vapid_keys: _v, catalog_version: _c, update_check: _u, rev_library: _r, resend_api_key: storedKey, ...rest } = s;
  const keySource = resendKeySource(c.env, s);
  const key = resendKey(c.env, s);
  return c.json({
    settings: rest,
    email: {
      provider: await emailProvider(c.env, s), resendConfigured: !!key, resendKeySource: keySource, resendKeyHint: key ? `…${key.slice(-4)}` : null,
      resendKeyStored: !!storedKey, bindingConfigured: !!c.env.EMAIL, envFrom: c.env.EMAIL_FROM ?? null,
    },
    photos: { r2: !!c.env.PHOTOS },
  });
});

adminRoutes.patch('/settings', async (c) => {
  const a = requireAdmin(c);
  const b = await parseBody(c, z.object({
    instance_name: z.string().trim().min(1).max(60).optional(),
    registration_open: z.enum(['true', 'false']).optional(),
    require_email_verification: z.enum(['true', 'false']).optional(),
    email_provider: z.enum(['auto', 'resend', 'cloudflare', 'webhook', 'off']).optional(),
    email_from: z.string().max(200).optional(),
    email_webhook_url: z.union([z.url().max(500), z.literal('')]).optional(),
    resend_api_key: z.string().trim().max(200).refine((v) => v === '' || /^re_[A-Za-z0-9_-]{8,}$/.test(v), 'Ein Resend-Schlüssel beginnt mit „re_“').optional(),
    user_directory: z.enum(['true', 'false']).optional(),
    extensions_enabled: z.enum(['true', 'false']).optional(),
    accent: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
    welcome_text: z.string().max(500).optional(),
    imprint_mode: z.enum(['off', 'url', 'markdown']).optional(),
    imprint_url: z.union([z.url({ protocol: /^https?$/ }).max(500), z.literal('')]).optional(),
    imprint_md: z.string().max(50_000).optional(),
    privacy_mode: z.enum(['off', 'url', 'markdown']).optional(),
    privacy_url: z.union([z.url({ protocol: /^https?$/ }).max(500), z.literal('')]).optional(),
    privacy_md: z.string().max(50_000).optional(),
    ai_images: z.enum(['true', 'false']).optional(),
    ai_image_limit: z.enum(['auto', 'fixed', 'none']).optional(),
    ai_image_share: z.string().regex(/^\d{1,2}$/).refine((v) => +v >= 5 && +v <= 80, 'zwischen 5 und 80').optional(),
    ai_image_per_user: z.string().regex(/^\d{1,3}$/).refine((v) => +v >= 1 && +v <= 500, 'zwischen 1 und 500').optional(),
    ai_image_beyond_free: z.enum(['true', 'false']).optional(),
    ai_image_admin_exempt: z.enum(['true', 'false']).optional(),
    d1_daily_read_budget: z.string().regex(/^\d{1,9}$/).optional(),
    d1_daily_write_budget: z.string().regex(/^\d{1,9}$/).optional(),
  }));
  for (const [k, v] of Object.entries(b)) if (v !== undefined && k in DEFAULT_SETTINGS) await setSetting(c.env, k, v);
  // lange Rechtstexte nicht komplett ins Protokoll schreiben
  const logged = Object.fromEntries(Object.entries(b).map(([k, v]) => [k, k === 'resend_api_key' ? (v ? 'gesetzt' : 'entfernt') : k.endsWith('_md') && typeof v === 'string' ? `${v.length} Zeichen` : v]));
  await audit(c.env, a.user.id, 'settings_updated', undefined, logged, clientIp(c.req.raw));
  return c.json({ ok: true });
});

/** D1-Tageskontingent: heutiger Stand, Budget und Modus (Schutzschaltung, siehe worker/d1guard.ts). */
adminRoutes.get('/d1', async (c) => {
  requireAdmin(c);
  const g = guardOf(c.env.DB);
  const budget = budgetsFrom(await getSettings(c.env));
  if (!g) return c.json({ active: false, budget });
  await g.refresh(true);
  const st = g.status(budget);
  return c.json({
    active: true, day: st.day, rowsRead: st.read, rowsWritten: st.written, budget: st.budget,
    readPercent: Math.round(st.readPct * 1000) / 10, writePercent: Math.round(st.writePct * 1000) / 10, mode: st.mode, level: st.level,
    thresholds: { saver: SAVER_AT, critical: CRITICAL_AT }, resetsAt: new Date(new Date(st.day + 'T00:00:00Z').getTime() + 864e5).toISOString(),
  });
});

/**
 * Fotos aus D1 (Base64 in der Tabelle photos) nach R2 verschieben. Batchweise und beliebig oft aufrufbar:
 * POST /api/admin/photos/migrate-r2?limit=25 verschiebt bis zu `limit` Fotos und meldet, ob noch welche übrig sind.
 * Erst wird nach R2 geschrieben, dann die Zeile umgestellt (data = NULL, r2 = 1): bricht etwas ab, bleibt das Foto in D1 lesbar.
 */
adminRoutes.post('/photos/migrate-r2', async (c) => {
  const a = requireAdmin(c);
  if (!c.env.PHOTOS) throw new HttpError(409, 'no_r2', 'Es ist kein R2-Bucket (Binding PHOTOS) eingerichtet. Siehe docs/D1-LAST.md.');
  const limit = Math.min(Math.max(Number(c.req.query('limit')) || 25, 1), 100);
  const { results } = await c.env.DB.prepare('SELECT id, mime, data FROM photos WHERE r2 = 0 AND data IS NOT NULL LIMIT ?').bind(limit).all<{ id: string; mime: string; data: string }>();
  let migrated = 0, failed = 0, bytes = 0;
  for (const p of results) {
    try {
      const bin = atob(p.data);
      const u = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
      await c.env.PHOTOS.put(`photos/${p.id}`, u, { httpMetadata: { contentType: p.mime } });
      await c.env.DB.prepare('UPDATE photos SET data = NULL, r2 = 1 WHERE id = ? AND r2 = 0').bind(p.id).run();
      migrated++; bytes += u.length;
    } catch { failed++; }
  }
  const more = !!(await c.env.DB.prepare('SELECT 1 FROM photos WHERE r2 = 0 AND data IS NOT NULL LIMIT 1').first());
  if (migrated) await audit(c.env, a.user.id, 'photos_migrated_r2', undefined, { migrated, failed, bytes }, clientIp(c.req.raw));
  return c.json({ migrated, failed, bytes, done: !more || (results.length === 0) });
});

// ---------- Sicherungen (R2, siehe worker/backup.ts) ----------
/** Sparmodus: Vorschau und Wiederherstellen lesen die ganze Datenbank, deshalb ab Stufe 1 gesperrt; Sichern erst ab Stufe 2. */
async function saverLevel(c: { env: AppEnv['Bindings'] }): Promise<number> {
  const g = guardOf(c.env.DB);
  return g ? g.status(budgetsFrom(await getSettings(c.env))).level : 0;
}

adminRoutes.get('/backups', async (c) => {
  if (!hasBackup(c.env)) return c.json({ available: false, backups: [] });
  return c.json({ available: true, backups: await listBackups(c.env) });
});

adminRoutes.post('/backups', async (c) => {
  const a = requireAdmin(c);
  if (!hasBackup(c.env)) throw new HttpError(409, 'no_r2', 'Für Sicherungen braucht Kiepe einen R2-Bucket (Binding PHOTOS). Siehe DEPLOY.md.');
  if ((await saverLevel(c)) >= 2) throw new HttpError(503, 'limit_critical', 'Das Tageslimit der Datenbank ist fast erreicht. Die Sicherung läuft morgen wieder.');
  const r = await createBackup(c.env, 'manual');
  await audit(c.env, a.user.id, 'backup_created', r.name, { rows: r.rows, size: r.size }, clientIp(c.req.raw));
  return c.json(r, 201);
});

adminRoutes.get('/backups/:name/restore', async (c) => {
  if ((await saverLevel(c)) >= 1) throw new HttpError(503, 'saver_mode', 'Diese Funktion ist heute pausiert, damit das Tageskontingent der Datenbank reicht.');
  return c.json(await previewRestore(c.env, checkName(c.req.param('name'))));
});

adminRoutes.post('/backups/:name/restore', async (c) => {
  const a = requireAdmin(c);
  if ((await saverLevel(c)) >= 1) throw new HttpError(503, 'saver_mode', 'Diese Funktion ist heute pausiert, damit das Tageskontingent der Datenbank reicht.');
  const b = await parseBody(c, z.object({ token: z.string().min(8).max(80) }));
  const name = checkName(c.req.param('name'));
  const r = await restoreBackup(c.env, name, b.token);
  invalidateSettings(c.env);
  await bumpLibraryRev(c.env).catch(() => undefined);
  await bumpCatalogVersion(c.env).catch(() => undefined);
  await audit(c.env, a.user.id, 'backup_restored', name, { undo: r.undo, ...r.total }, clientIp(c.req.raw));
  return c.json(r);
});

// ---------- Fehlerübersicht (siehe worker/errors.ts) ----------
adminRoutes.get('/errors', async (c) => {
  const days = Number(c.req.query('days')) || 7;
  return c.json({ days, errors: await listErrors(c.env, days) });
});

adminRoutes.post('/email/test', async (c) => {
  const a = requireAdmin(c);
  const b = await parseBody(c, z.object({ to: z.email().optional() }));
  const r = await sendMail(c.env, {
    to: b.to ?? a.user.email,
    subject: 'Testnachricht von Kiepe',
    heading: 'Der E-Mail-Versand funktioniert',
    paragraphs: ['Wenn du diese Nachricht liest, kommen Einladungen, Passwort-Links und Tagesüberblicke bei deinen Leuten an.'],
    rows: [{ left: 'Milch', right: '2 l' }, { left: 'Brötchen', right: '6 Stück' }, { left: 'Äpfel', right: '1 kg · bio' }],
    action: { label: 'Kiepe öffnen', url: baseUrl(c.req.raw, c.env) },
  });
  return c.json(r);
});

// ---------- Katalog ----------
adminRoutes.put('/catalog/items/:id', async (c) => {
  const a = requireAdmin(c);
  const b = await parseBody(c, z.object({
    de: z.string().trim().min(1).max(120).optional(), en: z.string().trim().max(120).optional(),
    category: z.string().max(40).optional(), icon: z.string().max(60).optional(),
    synonyms: z.array(z.string().trim().min(1).max(80)).max(60).optional(), hidden: z.boolean().optional(), custom: z.boolean().optional(),
  }));
  const id = c.req.param('id').toLowerCase().replace(/[^a-z0-9-]/g, '-').slice(0, 80);
  await c.env.DB.prepare(
    `INSERT INTO catalog_overrides (id, de, en, category, icon, synonyms, hidden, custom, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET de = COALESCE(excluded.de, de), en = COALESCE(excluded.en, en), category = COALESCE(excluded.category, category), icon = COALESCE(excluded.icon, icon),
     synonyms = COALESCE(excluded.synonyms, synonyms), hidden = excluded.hidden, updated_at = excluded.updated_at`,
  ).bind(id, b.de ?? null, b.en ?? null, b.category ?? null, b.icon ?? null, b.synonyms ? JSON.stringify(b.synonyms) : null, b.hidden ? 1 : 0, b.custom ? 1 : 0, now()).run();
  await bumpCatalogVersion(c.env);
  await audit(c.env, a.user.id, 'catalog_item_saved', id, b);
  return c.json({ id });
});

adminRoutes.delete('/catalog/items/:id', async (c) => {
  const a = requireAdmin(c);
  await c.env.DB.prepare('DELETE FROM catalog_overrides WHERE id = ?').bind(c.req.param('id')).run();
  await bumpCatalogVersion(c.env);
  await audit(c.env, a.user.id, 'catalog_item_reset', c.req.param('id'));
  return c.json({ ok: true });
});

adminRoutes.put('/catalog/categories/:id', async (c) => {
  const a = requireAdmin(c);
  const b = await parseBody(c, z.object({ de: z.string().trim().min(1).max(60), en: z.string().trim().min(1).max(60), icon: z.string().max(60), position: z.number().int().nullable().optional(), custom: z.boolean().optional() }));
  const id = c.req.param('id').toLowerCase().replace(/[^a-z0-9_-]/g, '_').slice(0, 40);
  await c.env.DB.prepare('INSERT INTO category_overrides (id, de, en, icon, position, custom, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET de = excluded.de, en = excluded.en, icon = excluded.icon, position = excluded.position, updated_at = excluded.updated_at')
    .bind(id, b.de, b.en, b.icon, b.position ?? null, b.custom ? 1 : 0, now()).run();
  await bumpCatalogVersion(c.env);
  await audit(c.env, a.user.id, 'catalog_category_saved', id, b);
  return c.json({ id });
});

adminRoutes.delete('/catalog/categories/:id', async (c) => {
  requireAdmin(c);
  await c.env.DB.prepare('DELETE FROM category_overrides WHERE id = ?').bind(c.req.param('id')).run();
  await bumpCatalogVersion(c.env);
  return c.json({ ok: true });
});

// ---------- KI ----------
adminRoutes.get('/ai', async (c) => {
  const a = requireAdmin(c);
  const s = await getSettings(c.env);
  const usage = await usageOverview(c.env);
  // Was eine Person ohne Admin-Rechte gerade bekäme, die heute noch nichts erstellt hat
  const sample = hasAI(c.env) ? await imageQuota(c.env, { id: '__sample__', role: 'user' }, s) : null;
  const mine = hasAI(c.env) ? await imageQuota(c.env, a.user, s) : null;
  return c.json({ available: hasAI(c.env), settings: imageSettings(s), usage, sample, mine });
});

// ---------- Version & Updates ----------
adminRoutes.get('/version', async (c) => {
  const current = await buildInfo(c.env);
  const upstream = await upstreamInfo(c.env, c.req.query('refresh') === '1').catch(() => null);
  const { repo, branch } = upstreamRepo(c.env);
  return c.json({
    current, upstream, repo, branch,
    updateAvailable: upstream ? updateAvailable(current, upstream) : false,
    guideUrl: `https://github.com/${repo}/blob/${branch}/DEPLOY.md#kiepe-aktualisieren`,
  });
});

// ---------- Statistik, Protokoll, Tokens ----------
adminRoutes.get('/stats', async (c) => {
  const q = (sql: string) => c.env.DB.prepare(sql).first<{ n: number }>().then((r) => r?.n ?? 0);
  const week = now() - 7 * 864e5;
  const [users, activeUsers, lists, items, purchases, purchasesWeek, recipes, tokens, pushSubs, cards] = await Promise.all([
    q('SELECT COUNT(*) AS n FROM users'),
    c.env.DB.prepare('SELECT COUNT(*) AS n FROM users WHERE last_login_at > ?').bind(week).first<{ n: number }>().then((r) => r?.n ?? 0),
    q('SELECT COUNT(*) AS n FROM lists'),
    q("SELECT COUNT(*) AS n FROM list_items WHERE status = 'open'"),
    q('SELECT COUNT(*) AS n FROM purchases'),
    c.env.DB.prepare('SELECT COUNT(*) AS n FROM purchases WHERE purchased_at > ?').bind(week).first<{ n: number }>().then((r) => r?.n ?? 0),
    q('SELECT COUNT(*) AS n FROM recipes'),
    q('SELECT COUNT(*) AS n FROM api_tokens WHERE revoked = 0'),
    q('SELECT COUNT(*) AS n FROM push_subscriptions'),
    q('SELECT COUNT(*) AS n FROM loyalty_cards'),
  ]);
  const top = await c.env.DB.prepare('SELECT name, COUNT(*) AS n FROM purchases WHERE purchased_at > ? GROUP BY name ORDER BY n DESC LIMIT 10').bind(now() - 30 * 864e5).all();
  return c.json({ users, activeUsers, lists, openItems: items, purchases, purchasesWeek, recipes, tokens, pushSubs, cards, topItems: top.results });
});

adminRoutes.get('/audit', async (c) => {
  const before = Number(c.req.query('before') ?? now() + 1);
  const { results } = await c.env.DB.prepare('SELECT a.*, u.name AS user_name, u.email AS user_email FROM audit_log a LEFT JOIN users u ON u.id = a.user_id WHERE a.created_at < ? ORDER BY a.created_at DESC LIMIT 100').bind(before).all();
  return c.json({ entries: results });
});

adminRoutes.get('/tokens', async (c) => {
  const { results } = await c.env.DB.prepare('SELECT t.id, t.name, t.prefix, t.scopes, t.created_at, t.last_used_at, t.expires_at, t.revoked, u.name AS user_name, u.email AS user_email FROM api_tokens t JOIN users u ON u.id = t.user_id ORDER BY t.created_at DESC').all();
  return c.json({ tokens: results });
});

adminRoutes.delete('/tokens/:id', async (c) => {
  const a = requireAdmin(c);
  await c.env.DB.prepare('UPDATE api_tokens SET revoked = 1 WHERE id = ?').bind(c.req.param('id')).run();
  await audit(c.env, a.user.id, 'admin_token_revoked', c.req.param('id'));
  return c.json({ ok: true });
});
