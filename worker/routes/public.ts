import { Hono } from 'hono';
import { z } from 'zod';
import type { AppEnv } from '../env';
import { audit, getSettings, rateLimit, setSetting, userCount } from '../db';
import { hashPassword, verifyPassword } from '../crypto';
import { createSession, destroySession, PASSWORD_MIN } from '../auth';
import { HttpError, baseUrl, clientIp, now, randomId, sha256 } from '../util';
import { emailProvider, sendMail } from '../email';
import { getVapidKeys } from '../push';
import { createList } from '../lists';
import { acceptInvite, findInvite, inviteTarget, targetName } from '../invites';
import { parseBody } from '../validate';
import pkg from '../../package.json';
import { LEGAL_KINDS, legalEntry, publicLegal, type LegalKind } from '../legal';

export const publicRoutes = new Hono<AppEnv>();

const email = z.email('Bitte gib eine gültige E-Mail-Adresse an').max(200).transform((s) => s.trim().toLowerCase());
const password = z.string().min(PASSWORD_MIN, `Das Passwort braucht mindestens ${PASSWORD_MIN} Zeichen`).max(200);
const name = z.string().trim().min(1, 'Bitte gib einen Namen an').max(60);

publicRoutes.get('/instance', async (c) => {
  const s = await getSettings(c.env);
  const count = await userCount(c.env);
  return c.json({
    name: s.instance_name,
    accent: s.accent,
    welcomeText: s.welcome_text,
    registrationOpen: s.registration_open === 'true',
    setupRequired: count === 0,
    emailEnabled: !!(await emailProvider(c.env, s)),
    userDirectory: s.user_directory === 'true',
    vapidPublicKey: (await getVapidKeys(c.env)).publicKey,
    legal: publicLegal(s),
    version: pkg.version,
    /** Kiepe-App: Anmeldung per OAuth wird unterstützt (Version der Schnittstelle) */
    appLogin: 1,
  });
});

/** Impressum / Datenschutzerklärung – öffentlich, ohne Anmeldung. */
publicRoutes.get('/legal/:kind', async (c) => {
  const kind = c.req.param('kind') as LegalKind;
  if (!LEGAL_KINDS.includes(kind)) throw new HttpError(404, 'not_found', 'Unbekannte Seite');
  const s = await getSettings(c.env);
  c.header('cache-control', 'public, max-age=300');
  return c.json({ kind, instanceName: s.instance_name, ...legalEntry(s, kind) });
});

/** Einrichtung: der erste Account wird Admin. Nur möglich, solange es keine Nutzer gibt. */
publicRoutes.post('/setup', async (c) => {
  await rateLimit(c.env, `setup:${clientIp(c.req.raw)}`, 10, 3600_000);
  const body = await parseBody(c, z.object({ name, email, password, instanceName: z.string().trim().max(60).optional(), lang: z.enum(['de', 'en']).optional() }));
  if ((await userCount(c.env)) > 0) throw new HttpError(409, 'already_setup', 'Diese Instanz ist bereits eingerichtet');
  const id = randomId();
  // atomar: nur einfügen, solange es wirklich noch kein Konto gibt (zwei gleichzeitige Einrichtungen = ein Admin)
  const ins = await c.env.DB.prepare('INSERT INTO users (id, email, name, password_hash, role, email_verified, lang, created_at) SELECT ?, ?, ?, ?, ?, 1, ?, ? WHERE NOT EXISTS (SELECT 1 FROM users)')
    .bind(id, body.email, body.name, await hashPassword(body.password), 'admin', body.lang ?? 'de', now()).run();
  if (!ins.meta.changes) throw new HttpError(409, 'already_setup', 'Diese Instanz ist bereits eingerichtet');
  if (body.instanceName) await setSetting(c.env, 'instance_name', body.instanceName);
  const user = await c.env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(id).first<any>();
  await createList(c.env, user, { name: body.lang === 'en' ? 'Shopping' : 'Einkauf' });
  const csrf = await createSession(c, id);
  await audit(c.env, id, 'setup', id, { email: body.email }, clientIp(c.req.raw));
  return c.json({ ok: true, csrf });
});

publicRoutes.get('/invites/:code', async (c) => {
  const inv = await findInvite(c.env, c.req.param('code'));
  if (!inv) throw new HttpError(404, 'invalid_invite', 'Diese Einladung ist abgelaufen oder ungültig');
  const target = inviteTarget(inv);
  const name = target ? await targetName(c.env, target.kind, target.id) : null;
  let inviter: { name: string } | null = null;
  if (inv.created_by) inviter = await c.env.DB.prepare('SELECT name FROM users WHERE id = ?').bind(inv.created_by).first();
  // E-Mail nur zeigen, wenn die Einladung an eine Adresse ging (sie wird dann im Formular vorausgefüllt)
  return c.json({
    code: inv.code, email: inv.email, kind: target?.kind ?? null, targetName: name,
    listName: target?.kind === 'list' ? name : null, inviter: inviter?.name ?? null, expiresAt: inv.expires_at, forAccount: !!inv.invitee_id,
  });
});

publicRoutes.post('/auth/register', async (c) => {
  const ip = clientIp(c.req.raw);
  await rateLimit(c.env, `register:${ip}`, 8, 3600_000);
  const body = await parseBody(c, z.object({ name, email, password, invite: z.string().max(64).optional(), lang: z.enum(['de', 'en']).optional() }));
  const settings = await getSettings(c.env);
  const inv = body.invite ? await findInvite(c.env, body.invite) : null;
  if (body.invite && !inv) throw new HttpError(400, 'invalid_invite', 'Diese Einladung ist abgelaufen oder ungültig');
  if (!inv && settings.registration_open !== 'true') throw new HttpError(403, 'registration_closed', 'Die Registrierung ist geschlossen. Du brauchst eine Einladung.');
  if (inv?.email && inv.email !== body.email) throw new HttpError(403, 'invite_email', 'Diese Einladung gilt für eine andere E-Mail-Adresse');
  const exists = await c.env.DB.prepare('SELECT id FROM users WHERE email = ?').bind(body.email).first();
  if (exists) throw new HttpError(409, 'email_taken', inv ? 'Zu dieser E-Mail-Adresse gibt es schon ein Konto. Melde dich an, dann nimmst du die Einladung direkt an.' : 'Zu dieser E-Mail-Adresse gibt es schon ein Konto');
  const id = randomId();
  const t = now();
  const verified = inv?.email ? 1 : 0;
  await c.env.DB.prepare('INSERT INTO users (id, email, name, password_hash, role, email_verified, lang, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(id, body.email, body.name, await hashPassword(body.password), inv?.role === 'admin' ? 'admin' : 'user', verified, body.lang ?? 'de', t).run();
  const user = await c.env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(id).first<any>();
  // Einladung zu Liste, Kochbuch oder Haushalt gleich annehmen (gleiche Logik wie in der App)
  let path = '/';
  if (inv && inviteTarget(inv)) {
    path = (await acceptInvite(c.env, { ...user, email_verified: verified }, inv)).path;
  } else if (inv) {
    await c.env.DB.prepare('UPDATE invites SET uses = uses + 1 WHERE id = ?').bind(inv.id).run();
  }
  if (!inv?.list_id) await createList(c.env, user, { name: body.lang === 'en' ? 'Shopping' : 'Einkauf' });
  if (!verified) await sendVerification(c.env, c.req.raw, id, body.email, body.name).catch(() => undefined);
  const csrf = await createSession(c, id);
  await audit(c.env, id, 'register', id, { invite: inv?.code ?? null }, ip);
  return c.json({ ok: true, csrf, path });
});

export async function sendVerification(env: AppEnv['Bindings'], req: Request, userId: string, to: string, userName: string) {
  const token = randomId(32);
  await env.DB.prepare('INSERT INTO email_tokens (token_hash, user_id, kind, expires_at) VALUES (?, ?, ?, ?)').bind(await sha256(token), userId, 'verify', now() + 3 * 864e5).run();
  const url = `${baseUrl(req, env)}/api/auth/verify?token=${token}`;
  return sendMail(env, {
    to,
    subject: 'Bitte bestätige deine E-Mail-Adresse',
    heading: `Hallo ${userName}, ist das deine Adresse?`,
    paragraphs: ['Ein Klick genügt, dann wissen wir, dass Einladungen und Passwort-Links bei dir ankommen.'],
    action: { label: 'Adresse bestätigen', url },
    footnote: 'Der Link gilt drei Tage. Wenn du dich nicht registriert hast, kannst du diese Nachricht ignorieren.',
  });
}

publicRoutes.get('/auth/verify', async (c) => {
  const token = c.req.query('token') ?? '';
  const row = await c.env.DB.prepare("SELECT * FROM email_tokens WHERE token_hash = ? AND kind = 'verify'").bind(await sha256(token)).first<any>();
  if (!row || row.used || row.expires_at < now()) return c.redirect('/?verified=0');
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE users SET email_verified = 1 WHERE id = ?').bind(row.user_id),
    c.env.DB.prepare('UPDATE email_tokens SET used = 1 WHERE token_hash = ?').bind(row.token_hash),
  ]);
  return c.redirect('/?verified=1');
});

publicRoutes.post('/auth/login', async (c) => {
  const ip = clientIp(c.req.raw);
  // invite: Anmeldung von der Einladungsseite aus – die Einladung wird gleich mit angenommen
  const body = await parseBody(c, z.object({ email, password: z.string().min(1).max(200), invite: z.string().max(64).optional() }));
  await rateLimit(c.env, `login:${ip}`, 20, 600_000);
  await rateLimit(c.env, `login:${body.email}`, 10, 600_000);
  const user = await c.env.DB.prepare('SELECT id, password_hash, disabled FROM users WHERE email = ?').bind(body.email).first<{ id: string; password_hash: string; disabled: number }>();
  // gleiche Rechenzeit, auch wenn es den Nutzer nicht gibt
  const ok = await verifyPassword(body.password, user?.password_hash ?? 'pbkdf2-sha256$100000$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA');
  if (!user || !ok) {
    await audit(c.env, user?.id ?? null, 'login_failed', body.email, undefined, ip);
    throw new HttpError(401, 'invalid_credentials', 'E-Mail oder Passwort stimmen nicht');
  }
  if (user.disabled) throw new HttpError(403, 'disabled', 'Dieses Konto ist deaktiviert');
  const csrf = await createSession(c, user.id);
  await audit(c.env, user.id, 'login', user.id, undefined, ip);
  // Einladung serverseitig annehmen: klappt auch dann, wenn der Browser danach nicht mehr weiterkommt
  // (privater Modus, abgebrochene Weiterleitung). Ein Fehler hier verhindert die Anmeldung nicht.
  let invite: { listId?: string; kind: string; path: string } | { error: string; message: string } | undefined;
  if (body.invite) {
    try {
      const inv = await findInvite(c.env, body.invite);
      if (!inv || !inviteTarget(inv)) throw new HttpError(404, 'invalid_invite', 'Diese Einladung ist abgelaufen oder ungültig');
      const me = await c.env.DB.prepare('SELECT id, email, name, default_list_id FROM users WHERE id = ?').bind(user.id).first<{ id: string; email: string; name: string; default_list_id: string | null }>();
      const r = await acceptInvite(c.env, me!, inv);
      invite = { kind: r.kind, path: r.path, ...(r.kind === 'list' ? { listId: r.id } : {}) };
    } catch (e) {
      invite = e instanceof HttpError ? { error: e.code, message: e.message } : { error: 'invite_failed', message: 'Die Einladung konnte nicht angenommen werden' };
    }
  }
  return c.json({ ok: true, csrf, invite });
});

publicRoutes.post('/auth/logout', async (c) => {
  await destroySession(c);
  return c.json({ ok: true });
});

publicRoutes.post('/auth/forgot', async (c) => {
  const ip = clientIp(c.req.raw);
  await rateLimit(c.env, `forgot:${ip}`, 6, 3600_000);
  const body = await parseBody(c, z.object({ email }));
  const user = await c.env.DB.prepare('SELECT id, name, email FROM users WHERE email = ? AND disabled = 0').bind(body.email).first<{ id: string; name: string; email: string }>();
  if (user) {
    const token = randomId(32);
    await c.env.DB.prepare('INSERT INTO email_tokens (token_hash, user_id, kind, expires_at) VALUES (?, ?, ?, ?)').bind(await sha256(token), user.id, 'reset', now() + 3600_000).run();
    await sendMail(c.env, {
      to: user.email,
      subject: 'Neues Passwort für Kiepe',
      heading: 'Passwort zurücksetzen',
      paragraphs: [`Hallo ${user.name}, jemand (hoffentlich du) möchte ein neues Passwort für dein Konto festlegen.`],
      action: { label: 'Neues Passwort festlegen', url: `${baseUrl(c.req.raw, c.env)}/reset?token=${token}` },
      footnote: 'Der Link gilt eine Stunde. Wenn du nichts angefordert hast, bleibt dein Passwort unverändert.',
    });
    await audit(c.env, user.id, 'password_reset_requested', user.id, undefined, ip);
  }
  // keine Auskunft darüber, ob es das Konto gibt
  return c.json({ ok: true });
});

publicRoutes.post('/auth/reset', async (c) => {
  await rateLimit(c.env, `reset:${clientIp(c.req.raw)}`, 10, 3600_000);
  const body = await parseBody(c, z.object({ token: z.string().min(10).max(100), password }));
  const row = await c.env.DB.prepare("SELECT * FROM email_tokens WHERE token_hash = ? AND kind = 'reset'").bind(await sha256(body.token)).first<any>();
  if (!row || row.used || row.expires_at < now()) throw new HttpError(400, 'invalid_token', 'Der Link ist abgelaufen. Fordere bitte einen neuen an.');
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE users SET password_hash = ? WHERE id = ?').bind(await hashPassword(body.password), row.user_id),
    c.env.DB.prepare('UPDATE email_tokens SET used = 1 WHERE token_hash = ?').bind(row.token_hash),
    c.env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(row.user_id),
    c.env.DB.prepare('DELETE FROM app_logins WHERE user_id = ?').bind(row.user_id),
  ]);
  await audit(c.env, row.user_id, 'password_reset', row.user_id, undefined, clientIp(c.req.raw));
  const csrf = await createSession(c, row.user_id);
  return c.json({ ok: true, csrf });
});

export { verifyPassword };
