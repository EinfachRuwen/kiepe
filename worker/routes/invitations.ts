/**
 * Zentrale Einladungs-Routen für Listen, Kochbücher und den Haushalt – überall gleich:
 *  GET    /api/invitations                 eigene offene Einladungen
 *  POST   /api/invitations/:id/accept      annehmen
 *  POST   /api/invitations/:id/decline     ablehnen
 *  POST   /api/invitations                 jemanden einladen { kind, targetId, userId | email, role }
 *  GET    /api/invitations/sent?kind&id    offene Einladungen zu einem Ziel
 *  DELETE /api/invitations/:id             Einladung zurückziehen
 *  GET    /api/users/search?q&kind&id      Personensuche (nur wenn der Admin sie eingeschaltet hat)
 */
import { Hono, type Context } from 'hono';
import { z } from 'zod';
import type { AppEnv } from '../env';
import { requireScope } from '../auth';
import { audit, getSettings, rateLimit } from '../db';
import { HttpError, baseUrl, now } from '../util';
import { parseBody } from '../validate';
import {
  INVITE_KINDS, acceptInvite, createInvite, inviteUser, pendingInvitation, pendingInvitations, personStatus,
  requireInviteRights, revokeInvite, sentInvites, type InviteKind,
} from '../invites';

export const invitationRoutes = new Hono<AppEnv>();

const kindSchema = z.enum(INVITE_KINDS as [InviteKind, ...InviteKind[]]);
export const inviteBody = z.object({
  /** Konto aus der Personensuche (nur wenn der Admin sie eingeschaltet hat) */
  userId: z.string().max(40).optional(),
  email: z.email('Bitte gib eine vollständige E-Mail-Adresse an').max(200).optional(),
  role: z.enum(['editor', 'viewer']).default('editor'),
});

async function directoryOn(c: Context<AppEnv>): Promise<boolean> {
  return (await getSettings(c.env)).user_directory === 'true';
}

/**
 * Lädt jemanden ein – gleiche Logik für Listen, Kochbücher und Haushalt. Bestehende Konten (per Suche oder
 * bekannter E-Mail) bekommen die Einladung in der App plus E-Mail und Push, neue Adressen einen Link per E-Mail.
 */
export async function sendInvitation(c: Context<AppEnv>, kind: InviteKind, targetId: string, b: z.infer<typeof inviteBody>) {
  const a = requireScope(c, 'write');
  await requireInviteRights(c.env, kind, targetId, a.user.id);
  await rateLimit(c.env, `invite:${a.user.id}`, 60, 3600_000);
  const base = baseUrl(c.req.raw, c.env);
  const email = b.email?.trim().toLowerCase();
  let person: { id: string; name: string; email: string } | null = null;
  if (b.userId) {
    if (!(await directoryOn(c))) throw new HttpError(403, 'directory_off', 'Die Personensuche ist auf dieser Instanz ausgeschaltet');
    person = await c.env.DB.prepare('SELECT id, name, email FROM users WHERE id = ? AND disabled = 0').bind(b.userId).first();
    if (!person) throw new HttpError(404, 'user_not_found', 'Diese Person gibt es nicht (mehr)');
  } else if (email) {
    person = await c.env.DB.prepare('SELECT id, name, email FROM users WHERE lower(email) = ? AND disabled = 0').bind(email).first();
  } else {
    throw new HttpError(400, 'no_person', 'Wähle eine Person oder gib eine E-Mail-Adresse an');
  }
  const r = person
    ? await inviteUser(c.env, base, a.user, kind, targetId, person, b.role)
    : await createInvite(c.env, base, a.user, kind, targetId, { email: email!, role: b.role });
  await audit(c.env, a.user.id, `${kind}_invite_created`, targetId, person ? { userId: person.id } : { email });
  return r;
}

// ---------- eigene Einladungen ----------
invitationRoutes.get('/invitations', async (c) => {
  const a = requireScope(c, 'read');
  return c.json({ invitations: await pendingInvitations(c.env, a.user) });
});

invitationRoutes.post('/invitations/:id/accept', async (c) => {
  const a = requireScope(c, 'write');
  const inv = await pendingInvitation(c.env, a.user, c.req.param('id'));
  const r = await acceptInvite(c.env, a.user, inv);
  return c.json({ ...r, ...(r.kind === 'list' ? { listId: r.id } : {}) });
});

invitationRoutes.post('/invitations/:id/decline', async (c) => {
  const a = requireScope(c, 'write');
  const inv = await pendingInvitation(c.env, a.user, c.req.param('id'));
  await c.env.DB.prepare('UPDATE invites SET declined_at = ? WHERE id = ?').bind(now(), inv.id).run();
  await audit(c.env, a.user.id, 'invite_declined', inv.id);
  return c.json({ ok: true });
});

// ---------- einladen ----------
invitationRoutes.post('/invitations', async (c) => {
  const b = await parseBody(c, inviteBody.extend({ kind: kindSchema, targetId: z.string().min(1).max(40) }));
  return c.json(await sendInvitation(c, b.kind, b.targetId, b));
});

invitationRoutes.get('/invitations/sent', async (c) => {
  const a = requireScope(c, 'read');
  const kind = kindSchema.parse(c.req.query('kind'));
  const id = c.req.query('id') ?? '';
  await requireInviteRights(c.env, kind, id, a.user.id);
  return c.json({ invites: await sentInvites(c.env, kind, id) });
});

invitationRoutes.delete('/invitations/:id', async (c) => {
  const a = requireScope(c, 'write');
  await revokeInvite(c.env, a.user.id, c.req.param('id'));
  await audit(c.env, a.user.id, 'invite_revoked', c.req.param('id'));
  return c.json({ ok: true });
});

// ---------- Personensuche ----------
invitationRoutes.get('/users/search', async (c) => {
  const a = requireScope(c, 'read');
  if (!(await directoryOn(c))) throw new HttpError(403, 'directory_off', 'Die Personensuche ist auf dieser Instanz ausgeschaltet');
  const q = (c.req.query('q') ?? '').trim().toLowerCase().slice(0, 60);
  if (q.length < 2) return c.json({ users: [] });
  await rateLimit(c.env, `user-search:${a.user.id}`, 120, 600_000);
  const esc = q.replace(/[\\%_]/g, (m) => `\\${m}`);
  const { results } = await c.env.DB.prepare(
    `SELECT id, name, email FROM users WHERE disabled = 0 AND id != ? AND (lower(name) LIKE ? ESCAPE '\\' OR lower(email) LIKE ? ESCAPE '\\')
     ORDER BY CASE WHEN lower(name) LIKE ? ESCAPE '\\' THEN 0 ELSE 1 END, name LIMIT 8`,
  ).bind(a.user.id, `%${esc}%`, `%${esc}%`, `${esc}%`).all<{ id: string; name: string; email: string }>();
  // optional: für ein Ziel gleich sagen, wer schon dabei oder eingeladen ist
  const kind = kindSchema.safeParse(c.req.query('kind'));
  const id = c.req.query('id');
  let status: Record<string, 'member' | 'invited'> = {};
  if (kind.success && id) {
    try { await requireInviteRights(c.env, kind.data, id, a.user.id); status = await personStatus(c.env, kind.data, id, results.map((u) => u.id)); } catch { /* ohne Status */ }
  }
  return c.json({ users: results.map((u) => ({ ...u, status: status[u.id] ?? null })) });
});
