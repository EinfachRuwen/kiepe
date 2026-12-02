import type { Env } from './env';
import { HttpError, now, randomId } from './util';
import { logActivity } from './lists';
import { sendMail } from './email';
import { pushToUsers } from './push';

/** Einladung zu einer Liste (oder zur Instanz) aus der Tabelle "invites". */
export interface InviteRow {
  id: string;
  code: string;
  email: string | null;
  created_by: string | null;
  role: string;
  list_id: string | null;
  list_role: string | null;
  max_uses: number;
  uses: number;
  expires_at: number | null;
  revoked: number;
  created_at: number;
  invitee_id: string | null;
  declined_at: number | null;
}

interface Who { id: string; email: string; name: string; default_list_id?: string | null }

/** Noch gültig: nicht widerrufen, nicht abgelehnt, nicht abgelaufen, nicht aufgebraucht. */
export function inviteUsable(inv: InviteRow | null | undefined, t = now()): inv is InviteRow {
  return !!inv && !inv.revoked && !inv.declined_at && !(inv.expires_at && inv.expires_at < t) && inv.uses < inv.max_uses;
}

export async function findInvite(env: Env, code: string): Promise<InviteRow | null> {
  if (!code || code.length > 64) return null;
  const inv = await env.DB.prepare('SELECT * FROM invites WHERE code = ?').bind(code).first<InviteRow>();
  return inviteUsable(inv) ? inv : null;
}

/** Persönliche Einladungen gelten nur für das gemeinte Konto (per Konto-ID oder E-Mail-Adresse). */
export function inviteMatchesUser(inv: InviteRow, user: Who): boolean {
  if (inv.invitee_id) return inv.invitee_id === user.id;
  if (inv.email) return inv.email.toLowerCase() === user.email.toLowerCase();
  return true;
}

/**
 * Nimmt eine Listen-Einladung für ein bestehendes Konto an. Ist die Person schon Mitglied, ändert sich nichts
 * und die Einladung wird nicht verbraucht. Gibt die Listen-ID zurück.
 */
export async function acceptListInvite(env: Env, user: Who, inv: InviteRow): Promise<string> {
  if (!inv.list_id) throw new HttpError(400, 'no_list', 'Diese Einladung gehört zu keiner Liste');
  if (!inviteMatchesUser(inv, user)) throw new HttpError(403, 'invite_email', 'Diese Einladung gilt für ein anderes Konto. Melde dich mit der E-Mail-Adresse an, an die sie geschickt wurde.');
  const list = await env.DB.prepare('SELECT id FROM lists WHERE id = ?').bind(inv.list_id).first();
  if (!list) throw new HttpError(404, 'invalid_invite', 'Die Liste zu dieser Einladung gibt es nicht mehr');
  const member = await env.DB.prepare('SELECT role FROM list_members WHERE list_id = ? AND user_id = ?').bind(inv.list_id, user.id).first();
  if (member) return inv.list_id;
  const pos = await env.DB.prepare('SELECT COALESCE(MAX(position), 0) + 1 AS p FROM list_members WHERE user_id = ?').bind(user.id).first<{ p: number }>();
  await env.DB.batch([
    env.DB.prepare('INSERT OR IGNORE INTO list_members (list_id, user_id, role, position, joined_at) VALUES (?, ?, ?, ?, ?)').bind(inv.list_id, user.id, inv.list_role ?? 'editor', pos?.p ?? 0, now()),
    env.DB.prepare('UPDATE invites SET uses = uses + 1 WHERE id = ?').bind(inv.id),
  ]);
  if (!user.default_list_id) await env.DB.prepare('UPDATE users SET default_list_id = ? WHERE id = ? AND default_list_id IS NULL').bind(inv.list_id, user.id).run();
  await logActivity(env, inv.list_id, user.id, 'member_joined', { name: user.name });
  // wer eingeladen hat, erfährt es
  if (inv.created_by && inv.created_by !== user.id) {
    const l = await env.DB.prepare('SELECT name FROM lists WHERE id = ?').bind(inv.list_id).first<{ name: string }>();
    await pushToUsers(env, [inv.created_by], { title: l?.name ?? 'Kiepe', body: `${user.name} ist der Liste beigetreten.`, url: `/lists/${inv.list_id}`, tag: `joined-${inv.list_id}-${user.id}` }).catch(() => 0);
  }
  return inv.list_id;
}

export interface PendingInvitation { id: string; listId: string; listName: string; inviter: string | null; role: string; createdAt: number; expiresAt: number | null }

/**
 * Offene Einladungen für ein Konto, die in der App angezeigt werden. Eingeladen per Konto (Namenssuche, bekannte
 * E-Mail) gilt immer; Einladungen nur an eine E-Mail-Adresse erst, wenn das Konto diese Adresse bestätigt hat –
 * sonst könnte sich jemand mit fremder Adresse registrieren und fremde Einladungen sehen.
 */
export async function pendingInvitations(env: Env, user: Who & { email_verified?: number }): Promise<PendingInvitation[]> {
  const t = now();
  const { results } = await env.DB.prepare(
    `SELECT i.id, i.list_id, i.list_role, i.created_at, i.expires_at, l.name AS list_name, u.name AS inviter
     FROM invites i JOIN lists l ON l.id = i.list_id LEFT JOIN users u ON u.id = i.created_by
     WHERE i.revoked = 0 AND i.declined_at IS NULL AND i.uses < i.max_uses AND (i.expires_at IS NULL OR i.expires_at > ?)
       AND (i.invitee_id = ? OR (i.invitee_id IS NULL AND ? = 1 AND i.email IS NOT NULL AND lower(i.email) = ?))
       AND NOT EXISTS (SELECT 1 FROM list_members m WHERE m.list_id = i.list_id AND m.user_id = ?)
     ORDER BY i.created_at DESC LIMIT 50`,
  ).bind(t, user.id, user.email_verified ? 1 : 0, user.email.toLowerCase(), user.id).all<{ id: string; list_id: string; list_role: string | null; created_at: number; expires_at: number | null; list_name: string; inviter: string | null }>();
  // pro Liste nur die neueste Einladung
  const seen = new Set<string>();
  const out: PendingInvitation[] = [];
  for (const r of results) {
    if (seen.has(r.list_id)) continue;
    seen.add(r.list_id);
    out.push({ id: r.id, listId: r.list_id, listName: r.list_name, inviter: r.inviter, role: r.list_role ?? 'editor', createdAt: r.created_at, expiresAt: r.expires_at });
  }
  return out;
}

/** Holt eine offene Einladung, die diesem Konto in der App angezeigt wird (sonst 404). */
export async function pendingInvitation(env: Env, user: Who & { email_verified?: number }, id: string): Promise<InviteRow> {
  const mine = await pendingInvitations(env, user);
  const inv = mine.some((i) => i.id === id) ? await env.DB.prepare('SELECT * FROM invites WHERE id = ?').bind(id).first<InviteRow>() : null;
  if (!inviteUsable(inv)) throw new HttpError(404, 'invalid_invite', 'Diese Einladung ist abgelaufen oder ungültig');
  return inv;
}

const INVITE_DAYS = 30;

/**
 * Lädt ein bestehendes Konto zu einer Liste ein: Die Einladung erscheint in der App, dazu E-Mail und Push.
 * Eine noch offene Einladung derselben Person zur selben Liste wird aufgefrischt statt verdoppelt.
 */
export async function inviteUserToList(
  env: Env,
  base: string,
  inviter: { id: string; name: string },
  listId: string,
  target: { id: string; name: string; email: string },
  role: 'editor' | 'viewer',
): Promise<{ invited: true; alreadyMember?: false; mailed: boolean | string; pushed: number; url: string; name: string } | { invited: false; alreadyMember: true; name: string }> {
  const member = await env.DB.prepare('SELECT 1 FROM list_members WHERE list_id = ? AND user_id = ?').bind(listId, target.id).first();
  if (member) return { invited: false, alreadyMember: true, name: target.name };
  const list = await env.DB.prepare('SELECT name FROM lists WHERE id = ?').bind(listId).first<{ name: string }>();
  const t = now();
  const expires = t + INVITE_DAYS * 864e5;
  const existing = await env.DB.prepare(
    'SELECT * FROM invites WHERE list_id = ? AND invitee_id = ? AND revoked = 0 AND declined_at IS NULL AND uses < max_uses ORDER BY created_at DESC LIMIT 1',
  ).bind(listId, target.id).first<InviteRow>();
  let code: string;
  if (existing) {
    code = existing.code;
    await env.DB.prepare('UPDATE invites SET expires_at = ?, list_role = ?, created_by = ? WHERE id = ?').bind(expires, role, inviter.id, existing.id).run();
  } else {
    code = randomId(20);
    await env.DB.prepare('INSERT INTO invites (id, code, email, created_by, role, list_id, list_role, max_uses, expires_at, created_at, invitee_id) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)')
      .bind(randomId(), code, target.email.toLowerCase(), inviter.id, 'user', listId, role, expires, t, target.id).run();
  }
  const url = `${base}/invite/${code}`;
  const r = await sendMail(env, {
    to: target.email,
    subject: `${inviter.name} lädt dich zu „${list?.name}“ ein`,
    heading: `Gemeinsam einkaufen: „${list?.name}“`,
    paragraphs: [
      `${inviter.name} möchte die Einkaufsliste „${list?.name}“ mit dir teilen.`,
      'Du findest die Einladung auch direkt in der App, sobald du angemeldet bist. Ein Tipp auf „Annehmen“ genügt.',
    ],
    action: { label: 'Einladung ansehen', url },
    footnote: `Die Einladung gilt bis ${new Date(expires).toLocaleDateString('de-DE')}. Wenn du nicht mitmachen willst, lehne sie in der App ab oder ignoriere diese Nachricht.`,
  }).catch((e) => ({ sent: false as const, reason: String(e) }));
  const pushed = await pushToUsers(env, [target.id], { title: 'Neue Einladung', body: `${inviter.name} lädt dich zu „${list?.name}“ ein.`, url: '/?einladungen=1', tag: `invite-${listId}` }).catch(() => 0);
  return { invited: true, mailed: r.sent ? true : r.reason, pushed, url, name: target.name };
}
