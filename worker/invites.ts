/**
 * Ein Einladungssystem für alles, was man teilen kann: Listen, Kochbücher und den Haushalt.
 *
 * - Bestehende Konten (per Personensuche oder bekannter E-Mail) bekommen die Einladung in der App,
 *   dazu eine E-Mail und eine Push-Benachrichtigung. Annehmen oder ablehnen geht überall gleich.
 * - Wer noch kein Konto hat, bekommt per E-Mail einen Link /invite/<code>, legt ein Konto an
 *   (oder meldet sich an) und ist sofort drin.
 * - Alle Einladungen liegen in der Tabelle "invites": list_id, cookbook_id oder household_id sagt, wozu.
 */
import type { Env } from './env';
import { HttpError, now, randomId } from './util';
import { requireListRole } from './db';
import { logActivity } from './lists';
import { sendMail } from './email';
import { pushToUsers } from './push';
import { bookRole } from './recipebook';
import { syncHousehold } from './routes/extras';

export type InviteKind = 'list' | 'cookbook' | 'household';
export const INVITE_KINDS: InviteKind[] = ['list', 'cookbook', 'household'];

/** Einladung aus der Tabelle "invites". */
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
  cookbook_id: string | null;
  household_id: string | null;
}

interface Who { id: string; email: string; name: string; default_list_id?: string | null; email_verified?: number }

const COLUMN: Record<InviteKind, 'list_id' | 'cookbook_id' | 'household_id'> = { list: 'list_id', cookbook: 'cookbook_id', household: 'household_id' };
const TABLE: Record<InviteKind, string> = { list: 'lists', cookbook: 'cookbooks', household: 'households' };
const WORD: Record<InviteKind, string> = { list: 'Einkaufsliste', cookbook: 'Kochbuch', household: 'Haushalt' };

export function inviteTarget(inv: Pick<InviteRow, 'list_id' | 'cookbook_id' | 'household_id'>): { kind: InviteKind; id: string } | null {
  if (inv.list_id) return { kind: 'list', id: inv.list_id };
  if (inv.cookbook_id) return { kind: 'cookbook', id: inv.cookbook_id };
  if (inv.household_id) return { kind: 'household', id: inv.household_id };
  return null;
}

/** Wohin nach dem Annehmen? */
export function targetPath(kind: InviteKind, id: string): string {
  return kind === 'list' ? `/lists/${id}` : kind === 'cookbook' ? `/recipes?book=${id}` : '/settings';
}

export async function targetName(env: Env, kind: InviteKind, id: string): Promise<string | null> {
  const r = await env.DB.prepare(`SELECT name FROM ${TABLE[kind]} WHERE id = ?`).bind(id).first<{ name: string }>();
  return r?.name ?? null;
}

export async function isMember(env: Env, kind: InviteKind, id: string, userId: string): Promise<boolean> {
  const sql = kind === 'list' ? 'SELECT 1 FROM list_members WHERE list_id = ? AND user_id = ?'
    : kind === 'cookbook' ? 'SELECT 1 FROM cookbook_members WHERE cookbook_id = ? AND user_id = ?'
    : 'SELECT 1 FROM household_members WHERE household_id = ? AND user_id = ?';
  return !!(await env.DB.prepare(sql).bind(id, userId).first());
}

/** Wer darf zu etwas einladen? Listen und Kochbücher: Besitz. Haushalt: wer ihn angelegt hat. */
export async function requireInviteRights(env: Env, kind: InviteKind, id: string, userId: string): Promise<void> {
  if (kind === 'list') await requireListRole(env, userId, id, 'owner');
  else if (kind === 'cookbook') await bookRole(env, userId, id, 'owner');
  else {
    const h = await env.DB.prepare('SELECT owner_id FROM households WHERE id = ?').bind(id).first<{ owner_id: string }>();
    if (!h) throw new HttpError(404, 'not_found', 'Haushalt nicht gefunden');
    if (h.owner_id !== userId) throw new HttpError(403, 'forbidden', 'Nur wer den Haushalt angelegt hat, kann einladen');
  }
}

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
 * Nimmt eine Einladung für ein bestehendes Konto an. Ist die Person schon Mitglied, ändert sich nichts
 * und die Einladung wird nicht verbraucht.
 */
export async function acceptInvite(env: Env, user: Who, inv: InviteRow): Promise<{ kind: InviteKind; id: string; path: string }> {
  const target = inviteTarget(inv);
  if (!target) throw new HttpError(400, 'no_target', 'Diese Einladung gehört zu keiner Liste und keinem Kochbuch');
  if (!inviteMatchesUser(inv, user)) throw new HttpError(403, 'invite_email', 'Diese Einladung gilt für ein anderes Konto. Melde dich mit der E-Mail-Adresse an, an die sie geschickt wurde.');
  const { kind, id } = target;
  const name = await targetName(env, kind, id);
  if (name === null) throw new HttpError(404, 'invalid_invite', 'Wozu diese Einladung gehörte, gibt es nicht mehr');
  const result = { kind, id, path: targetPath(kind, id) };
  if (await isMember(env, kind, id, user.id)) return result;
  const t = now();
  const use = env.DB.prepare('UPDATE invites SET uses = uses + 1 WHERE id = ?').bind(inv.id);
  if (kind === 'list') {
    const pos = await env.DB.prepare('SELECT COALESCE(MAX(position), 0) + 1 AS p FROM list_members WHERE user_id = ?').bind(user.id).first<{ p: number }>();
    await env.DB.batch([env.DB.prepare('INSERT OR IGNORE INTO list_members (list_id, user_id, role, position, joined_at) VALUES (?, ?, ?, ?, ?)').bind(id, user.id, inv.list_role === 'viewer' ? 'viewer' : 'editor', pos?.p ?? 0, t), use]);
    if (!user.default_list_id) await env.DB.prepare('UPDATE users SET default_list_id = ? WHERE id = ? AND default_list_id IS NULL').bind(id, user.id).run();
    await logActivity(env, id, user.id, 'member_joined', { name: user.name });
  } else if (kind === 'cookbook') {
    await env.DB.batch([env.DB.prepare('INSERT OR IGNORE INTO cookbook_members (cookbook_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)').bind(id, user.id, inv.list_role === 'viewer' ? 'viewer' : 'editor', t), use]);
  } else {
    const other = await env.DB.prepare('SELECT household_id FROM household_members WHERE user_id = ?').bind(user.id).first<{ household_id: string }>();
    if (other && other.household_id !== id) throw new HttpError(400, 'exists', 'Du bist schon in einem anderen Haushalt. Verlasse ihn zuerst unter Einstellungen → Haushalt.');
    await env.DB.batch([env.DB.prepare('INSERT OR IGNORE INTO household_members (household_id, user_id, joined_at) VALUES (?, ?, ?)').bind(id, user.id, t), use]);
    await syncHousehold(env, id);
  }
  // wer eingeladen hat, erfährt es
  if (inv.created_by && inv.created_by !== user.id) {
    await pushToUsers(env, [inv.created_by], { title: name, body: `${user.name} hat deine Einladung angenommen.`, url: targetPath(kind, id), tag: `joined-${id}-${user.id}` }).catch(() => 0);
  }
  return result;
}

/** Kompatibel zu früher: Listen-Einladung annehmen, gibt die Listen-ID zurück. */
export async function acceptListInvite(env: Env, user: Who, inv: InviteRow): Promise<string> {
  const r = await acceptInvite(env, user, inv);
  return r.id;
}

export interface PendingInvitation {
  id: string; kind: InviteKind; targetId: string; targetName: string; path: string;
  /** nur bei Listen (ältere Clients) */
  listId?: string; listName?: string;
  inviter: string | null; role: string; createdAt: number; expiresAt: number | null;
}

/**
 * Offene Einladungen für ein Konto, die in der App angezeigt werden. Eingeladen per Konto (Personensuche, bekannte
 * E-Mail) gilt immer. Einladungen nur an eine E-Mail-Adresse erst, wenn das Konto diese Adresse bestätigt hat –
 * sonst könnte sich jemand mit fremder Adresse registrieren und fremde Einladungen sehen.
 */
export async function pendingInvitations(env: Env, user: Who): Promise<PendingInvitation[]> {
  const { results } = await env.DB.prepare(
    `SELECT i.id, i.list_id, i.cookbook_id, i.household_id, i.list_role, i.created_at, i.expires_at, u.name AS inviter,
            COALESCE(l.name, b.name, h.name) AS target_name
     FROM invites i LEFT JOIN lists l ON l.id = i.list_id LEFT JOIN cookbooks b ON b.id = i.cookbook_id LEFT JOIN households h ON h.id = i.household_id
     LEFT JOIN users u ON u.id = i.created_by
     WHERE i.revoked = 0 AND i.declined_at IS NULL AND i.uses < i.max_uses AND (i.expires_at IS NULL OR i.expires_at > ?)
       AND COALESCE(l.name, b.name, h.name) IS NOT NULL
       AND (i.invitee_id = ? OR (i.invitee_id IS NULL AND ? = 1 AND i.email IS NOT NULL AND lower(i.email) = ?))
       AND NOT EXISTS (SELECT 1 FROM list_members m WHERE m.list_id = i.list_id AND m.user_id = ?)
       AND NOT EXISTS (SELECT 1 FROM cookbook_members m WHERE m.cookbook_id = i.cookbook_id AND m.user_id = ?)
       AND NOT EXISTS (SELECT 1 FROM household_members m WHERE m.household_id = i.household_id AND m.user_id = ?)
     ORDER BY i.created_at DESC LIMIT 50`,
  ).bind(now(), user.id, user.email_verified ? 1 : 0, user.email.toLowerCase(), user.id, user.id, user.id).all<any>();
  // pro Ziel nur die neueste Einladung
  const seen = new Set<string>();
  const out: PendingInvitation[] = [];
  for (const r of results) {
    const target = inviteTarget(r);
    if (!target || seen.has(`${target.kind}:${target.id}`)) continue;
    seen.add(`${target.kind}:${target.id}`);
    out.push({
      id: r.id, kind: target.kind, targetId: target.id, targetName: r.target_name, path: targetPath(target.kind, target.id),
      ...(target.kind === 'list' ? { listId: target.id, listName: r.target_name } : {}),
      inviter: r.inviter, role: r.list_role ?? 'editor', createdAt: r.created_at, expiresAt: r.expires_at,
    });
  }
  return out;
}

/** Holt eine offene Einladung, die diesem Konto in der App angezeigt wird (sonst 404). */
export async function pendingInvitation(env: Env, user: Who, id: string): Promise<InviteRow> {
  const mine = await pendingInvitations(env, user);
  const inv = mine.some((i) => i.id === id) ? await env.DB.prepare('SELECT * FROM invites WHERE id = ?').bind(id).first<InviteRow>() : null;
  if (!inviteUsable(inv)) throw new HttpError(404, 'invalid_invite', 'Diese Einladung ist abgelaufen oder ungültig');
  return inv;
}

const INVITE_DAYS = 30;

function mailFor(kind: InviteKind, inviter: string, name: string) {
  if (kind === 'household') return {
    subject: `${inviter} lädt dich in den Haushalt „${name}“ ein`,
    heading: `Ein Haushalt: „${name}“`,
    lead: `${inviter} möchte dich in den Haushalt „${name}“ aufnehmen. Ihr teilt dann automatisch alle Einkaufslisten, Kochbücher und den Essensplan.`,
  };
  if (kind === 'cookbook') return {
    subject: `${inviter} teilt das Kochbuch „${name}“ mit dir`,
    heading: `Gemeinsam kochen: „${name}“`,
    lead: `${inviter} möchte das Kochbuch „${name}“ mit dir teilen. Rezepte darin seht ihr beide, Änderungen sofort.`,
  };
  return {
    subject: `${inviter} lädt dich zu „${name}“ ein`,
    heading: `Gemeinsam einkaufen: „${name}“`,
    lead: `${inviter} möchte die Einkaufsliste „${name}“ mit dir teilen. Änderungen erscheinen bei allen in Echtzeit.`,
  };
}

type Role = 'editor' | 'viewer';
export type InviteResult =
  | { invited: true; alreadyMember?: false; mailed: boolean | string; pushed: number; url: string; name: string | null; inviteId: string }
  | { invited: false; alreadyMember: true; name: string };

/**
 * Lädt ein bestehendes Konto ein: Die Einladung erscheint in der App, dazu E-Mail und Push.
 * Eine noch offene Einladung derselben Person zum selben Ziel wird aufgefrischt statt verdoppelt.
 */
export async function inviteUser(env: Env, base: string, inviter: { id: string; name: string }, kind: InviteKind, targetId: string, person: { id: string; name: string; email: string }, role: Role = 'editor'): Promise<InviteResult> {
  if (person.id === inviter.id) throw new HttpError(400, 'self', 'Dich selbst brauchst du nicht einzuladen');
  if (await isMember(env, kind, targetId, person.id)) return { invited: false, alreadyMember: true, name: person.name };
  return createInvite(env, base, inviter, kind, targetId, { email: person.email, inviteeId: person.id, inviteeName: person.name, role });
}

/** Einladung an eine E-Mail-Adresse ohne Konto (Registrierung über den Link) – oder an ein Konto. */
export async function createInvite(
  env: Env, base: string, inviter: { id: string; name: string }, kind: InviteKind, targetId: string,
  opts: { email: string; inviteeId?: string; inviteeName?: string; role?: Role },
): Promise<Extract<InviteResult, { invited: true }>> {
  const name = (await targetName(env, kind, targetId)) ?? '';
  const t = now();
  const expires = t + INVITE_DAYS * 864e5;
  const email = opts.email.trim().toLowerCase();
  const role = opts.role ?? 'editor';
  const col = COLUMN[kind];
  const existing = await env.DB.prepare(
    `SELECT * FROM invites WHERE ${col} = ? AND ${opts.inviteeId ? 'invitee_id = ?' : 'invitee_id IS NULL AND lower(email) = ?'} AND revoked = 0 AND uses < max_uses ORDER BY created_at DESC LIMIT 1`,
  ).bind(targetId, opts.inviteeId ?? email).first<InviteRow>();
  let code: string;
  let inviteId: string;
  if (existing) {
    code = existing.code;
    inviteId = existing.id;
    // erneut einladen: auch eine abgelehnte Einladung wird wieder offen
    await env.DB.prepare('UPDATE invites SET expires_at = ?, list_role = ?, created_by = ?, declined_at = NULL WHERE id = ?').bind(expires, role, inviter.id, existing.id).run();
  } else {
    code = randomId(20);
    inviteId = randomId();
    await env.DB.prepare(`INSERT INTO invites (id, code, email, created_by, role, ${col}, list_role, max_uses, expires_at, created_at, invitee_id) VALUES (?, ?, ?, ?, 'user', ?, ?, 1, ?, ?, ?)`)
      .bind(inviteId, code, email, inviter.id, targetId, role, expires, t, opts.inviteeId ?? null).run();
  }
  const url = `${base}/invite/${code}`;
  const m = mailFor(kind, inviter.name, name);
  const r = await sendMail(env, {
    to: email,
    subject: m.subject,
    heading: m.heading,
    paragraphs: [
      m.lead,
      opts.inviteeId
        ? 'Du findest die Einladung auch direkt in der App, sobald du angemeldet bist. Ein Tipp auf „Annehmen“ genügt.'
        : 'Mit der Einladung legst du ein Konto an – hast du schon eins, meldest du dich auf der Einladungsseite einfach an.',
    ],
    action: { label: 'Einladung ansehen', url },
    footnote: `Die Einladung gilt bis ${new Date(expires).toLocaleDateString('de-DE')}. Wenn du nicht mitmachen willst, lehne sie in der App ab oder ignoriere diese Nachricht.`,
  }).catch((e) => ({ sent: false as const, reason: String(e) }));
  const pushed = opts.inviteeId
    ? await pushToUsers(env, [opts.inviteeId], { title: `Einladung: ${WORD[kind]}`, body: `${inviter.name} lädt dich zu „${name}“ ein.`, url: '/?einladungen=1', tag: `invite-${kind}-${targetId}` }).catch(() => 0)
    : 0;
  return { invited: true, mailed: r.sent ? true : r.reason, pushed, url, name: opts.inviteeName ?? null, inviteId };
}

export interface SentInvite { id: string; name: string | null; email: string | null; role: string; link: boolean; usesLeft: number; expiresAt: number | null; declined: boolean }

/** Offene (oder abgelehnte) Einladungen zu einem Ziel – für die, die einladen dürfen. */
export async function sentInvites(env: Env, kind: InviteKind, targetId: string): Promise<SentInvite[]> {
  const col = COLUMN[kind];
  const memberCheck = kind === 'list' ? 'SELECT 1 FROM list_members m WHERE m.list_id = i.list_id AND m.user_id = i.invitee_id'
    : kind === 'cookbook' ? 'SELECT 1 FROM cookbook_members m WHERE m.cookbook_id = i.cookbook_id AND m.user_id = i.invitee_id'
    : 'SELECT 1 FROM household_members m WHERE m.household_id = i.household_id AND m.user_id = i.invitee_id';
  const { results } = await env.DB.prepare(
    `SELECT i.id, i.email, i.list_role, i.max_uses, i.uses, i.expires_at, i.declined_at, u.name AS invitee_name
     FROM invites i LEFT JOIN users u ON u.id = i.invitee_id
     WHERE i.${col} = ? AND i.revoked = 0 AND i.uses < i.max_uses AND (i.expires_at IS NULL OR i.expires_at > ?)
       AND (i.invitee_id IS NULL OR NOT EXISTS (${memberCheck}))
     ORDER BY i.created_at DESC LIMIT 50`,
  ).bind(targetId, now()).all<any>();
  return results.map((i) => ({ id: i.id, name: i.invitee_name ?? null, email: i.email ?? null, role: i.list_role ?? 'editor', link: !i.email, usesLeft: i.max_uses - i.uses, expiresAt: i.expires_at, declined: !!i.declined_at }));
}

/** Einladung zurückziehen (nur wer zu ihrem Ziel einladen darf). */
export async function revokeInvite(env: Env, userId: string, inviteId: string, expected?: { kind: InviteKind; id: string }): Promise<void> {
  const inv = await env.DB.prepare('SELECT * FROM invites WHERE id = ?').bind(inviteId).first<InviteRow>();
  const target = inv ? inviteTarget(inv) : null;
  if (!inv || !target || (expected && (expected.kind !== target.kind || expected.id !== target.id))) throw new HttpError(404, 'not_found', 'Einladung nicht gefunden');
  await requireInviteRights(env, target.kind, target.id, userId);
  await env.DB.prepare('UPDATE invites SET revoked = 1 WHERE id = ?').bind(inviteId).run();
}

/** Status je Person für die Personensuche: schon dabei, schon eingeladen oder frei. */
export async function personStatus(env: Env, kind: InviteKind, targetId: string, userIds: string[]): Promise<Record<string, 'member' | 'invited'>> {
  const out: Record<string, 'member' | 'invited'> = {};
  for (const id of userIds) {
    if (await isMember(env, kind, targetId, id)) out[id] = 'member';
  }
  const invited = await env.DB.prepare(`SELECT invitee_id FROM invites WHERE ${COLUMN[kind]} = ? AND invitee_id IS NOT NULL AND revoked = 0 AND declined_at IS NULL AND uses < max_uses AND (expires_at IS NULL OR expires_at > ?)`).bind(targetId, now()).all<{ invitee_id: string }>();
  for (const r of invited.results) if (userIds.includes(r.invitee_id) && !out[r.invitee_id]) out[r.invitee_id] = 'invited';
  return out;
}
