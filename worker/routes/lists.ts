import { Hono } from 'hono';
import { z } from 'zod';
import type { AppEnv } from '../env';
import { actorFrom, idempotencyKey, requireScope } from '../auth';
import { audit, getSettings, rateLimit, requireListRole } from '../db';
import { HttpError, baseUrl, now, randomId } from '../util';
import { addItems, broadcastChange, createList, deleteItem, itemKey, listDetail, listsForUser, logActivity, notifyMembers, serializeItem, reorderItems, setItemStatus, stepItemQuantity, type ItemRow } from '../lists';
import { parseBody } from '../validate';
import { GUEST_EXPIRY, createGuestLink, guestUrl, serializeGuestLink, type GuestLinkRow } from '../guest';
import { sendMail } from '../email';
import { inviteUserToList } from '../invites';

export const listRoutes = new Hono<AppEnv>();

const THEMES = ['weide', 'moos', 'hafer', 'beere', 'see', 'kohle', 'paprika', 'lavendel'] as const;
const listPatch = z.object({
  name: z.string().trim().min(1).max(60).optional(),
  theme: z.enum(THEMES).optional(),
  icon: z.string().max(60).optional(),
  sortMode: z.enum(['section', 'alpha', 'added', 'manual', 'recipe']).optional(),
  sectionOrder: z.array(z.string().max(40)).max(100).optional(),
  storeId: z.string().max(40).nullable().optional(),
  budgetCents: z.number().int().min(0).max(100_000_000).nullable().optional(),
  currency: z.string().length(3).optional(),
  archived: z.boolean().optional(),
});
const itemSchema = z.object({
  name: z.string().trim().min(1).max(120),
  catalogId: z.string().max(80).nullable().optional(),
  icon: z.string().max(60).nullable().optional(),
  category: z.string().max(40).nullable().optional(),
  spec: z.string().max(200).optional(),
  priceCents: z.number().int().min(0).max(10_000_000).nullable().optional(),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  recurDays: z.number().int().min(1).max(365).nullable().optional(),
  photoId: z.string().max(40).nullable().optional(),
  stock: z.number().int().min(0).max(3).nullable().optional(),
});

listRoutes.get('/', async (c) => {
  const a = requireScope(c, 'read');
  const lists = await listsForUser(c.env, a.user.id);
  if (c.req.query('include') !== 'items') return c.json({ lists });
  // für Integrationen (z. B. Home Assistant): alle Listen samt Artikeln in einer Anfrage
  const detailed = [];
  for (const l of lists) detailed.push({ ...l, items: (await listDetail(c.env, a.user.id, l.id)).items });
  return c.json({ lists: detailed });
});

listRoutes.post('/', async (c) => {
  const a = requireScope(c, 'write');
  const b = await parseBody(c, z.object({ name: z.string().trim().min(1).max(60), kind: z.enum(['shopping', 'pantry', 'template']).optional(), theme: z.enum(THEMES).optional(), icon: z.string().max(60).optional() }));
  const id = await createList(c.env, a.user, b);
  return c.json(await listDetail(c.env, a.user.id, id), 201);
});

listRoutes.post('/reorder', async (c) => {
  const a = requireScope(c, 'write');
  const b = await parseBody(c, z.object({ ids: z.array(z.string().max(40)).max(200) }));
  await c.env.DB.batch(b.ids.map((id, i) => c.env.DB.prepare('UPDATE list_members SET position = ? WHERE list_id = ? AND user_id = ?').bind(i, id, a.user.id)));
  return c.json({ ok: true });
});

listRoutes.get('/:id', async (c) => {
  const a = requireScope(c, 'read');
  return c.json(await listDetail(c.env, a.user.id, c.req.param('id')));
});

listRoutes.patch('/:id', async (c) => {
  const a = requireScope(c, 'write');
  const id = c.req.param('id');
  await requireListRole(c.env, a.user.id, id, 'editor');
  const b = await parseBody(c, listPatch);
  if (b.storeId) {
    const s = await c.env.DB.prepare('SELECT id FROM stores WHERE id = ? AND user_id = ?').bind(b.storeId, a.user.id).first();
    if (!s) throw new HttpError(404, 'store_not_found', 'Geschäft nicht gefunden');
  }
  const map: Record<string, unknown> = {
    name: b.name, theme: b.theme, icon: b.icon, sort_mode: b.sortMode, section_order: b.sectionOrder ? JSON.stringify(b.sectionOrder) : undefined,
    store_id: b.storeId, budget_cents: b.budgetCents, currency: b.currency, archived: b.archived === undefined ? undefined : b.archived ? 1 : 0,
  };
  const keys = Object.keys(map).filter((k) => map[k] !== undefined);
  if (keys.length) {
    await c.env.DB.prepare(`UPDATE lists SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`).bind(...keys.map((k) => map[k]), now(), id).run();
    await broadcastChange(c.env, id, actorFrom(c, a));
  }
  return c.json(await listDetail(c.env, a.user.id, id));
});

listRoutes.delete('/:id', async (c) => {
  const a = requireScope(c, 'write');
  const id = c.req.param('id');
  const role = await requireListRole(c.env, a.user.id, id, 'viewer');
  if (role === 'owner') {
    await c.env.DB.prepare('DELETE FROM lists WHERE id = ?').bind(id).run();
    await audit(c.env, a.user.id, 'list_deleted', id);
  } else {
    // Nicht-Besitzer verlassen die Liste
    await c.env.DB.prepare('DELETE FROM list_members WHERE list_id = ? AND user_id = ?').bind(id, a.user.id).run();
    await logActivity(c.env, id, a.user.id, 'member_left');
  }
  await c.env.DB.prepare('UPDATE users SET default_list_id = NULL WHERE id = ? AND default_list_id = ?').bind(a.user.id, id).run();
  await broadcastChange(c.env, id, actorFrom(c, a));
  return c.json({ ok: true });
});

// ---------- Artikel ----------
listRoutes.post('/:id/items', async (c) => {
  const a = requireScope(c, 'write');
  const b = await parseBody(c, z.object({ items: z.array(itemSchema).min(1).max(200) }));
  const listId = c.req.param('id');
  await requireListRole(c.env, a.user.id, listId, 'editor');
  for (const it of b.items) if (it.photoId) await requireOwnPhoto(c.env, a.user.id, it.photoId, listId);
  return c.json({ items: await addItems(c.env, actorFrom(c, a), listId, b.items, a.via === 'token' ? 'api' : 'app', { idempotencyKey: idempotencyKey(c), preauthorized: true }) });
});

/** Eigene Reihenfolge per Drag & Drop: IDs in der neuen Reihenfolge. */
listRoutes.post('/:id/items/reorder', async (c) => {
  const a = requireScope(c, 'write');
  const b = await parseBody(c, z.object({ ids: z.array(z.string().max(40)).min(1).max(500) }));
  await reorderItems(c.env, actorFrom(c, a), c.req.param('id'), b.ids);
  return c.json({ ok: true });
});

listRoutes.patch('/:id/items/:itemId', async (c) => {
  const a = requireScope(c, 'write');
  const listId = c.req.param('id');
  const itemId = c.req.param('itemId');
  await requireListRole(c.env, a.user.id, listId, 'editor');
  const b = await parseBody(c, itemSchema.partial().extend({ status: z.enum(['open', 'done']).optional(), position: z.number().int().optional(), iconManual: z.union([z.boolean(), z.number().int().min(0).max(1)]).nullable().optional() }));
  const actor = actorFrom(c, a);
  if (b.photoId) await requireOwnPhoto(c.env, a.user.id, b.photoId, listId, itemId);
  let norm: string | undefined;
  if (b.name !== undefined) {
    norm = itemKey(b.name);
    const clash = await c.env.DB.prepare('SELECT id FROM list_items WHERE list_id = ? AND norm = ? AND id != ?').bind(listId, norm, itemId).first();
    if (clash) throw new HttpError(409, 'duplicate', 'Ein Artikel mit diesem Namen steht schon auf der Liste');
  }
  if (b.status) await setItemStatus(c.env, actor, listId, itemId, b.status, { preauthorized: true });
  const map: Record<string, unknown> = {
    name: b.name, norm, catalog_id: b.catalogId, icon: b.icon, icon_manual: b.iconManual === undefined ? undefined : b.iconManual === null ? null : b.iconManual ? 1 : 0, category: b.category, spec: b.spec, price_cents: b.priceCents,
    due_date: b.dueDate, recur_days: b.recurDays, photo_id: b.photoId, stock: b.stock, position: b.position,
  };
  const keys = Object.keys(map).filter((k) => map[k] !== undefined);
  if (keys.length) {
    const r = await c.env.DB.prepare(`UPDATE list_items SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ? AND list_id = ?`)
      .bind(...keys.map((k) => map[k]), now(), itemId, listId).run();
    if (!r.meta.changes) throw new HttpError(404, 'not_found', 'Artikel nicht gefunden');
    await broadcastChange(c.env, listId, actor);
  }
  const item = await c.env.DB.prepare('SELECT * FROM list_items WHERE id = ? AND list_id = ?').bind(itemId, listId).first<ItemRow>();
  return c.json({ item: item ? serializeItem(item) : null });
});

/** Mengen-Stepper (+/−): relativ, damit gleichzeitige Tipps mehrerer Personen nicht verloren gehen. */
listRoutes.post('/:id/items/:itemId/quantity', async (c) => {
  const a = requireScope(c, 'write');
  const b = await parseBody(c, z.object({ delta: z.number().int().min(-20).max(20) }));
  const item = await stepItemQuantity(c.env, actorFrom(c, a), c.req.param('id'), c.req.param('itemId'), b.delta, { idempotencyKey: idempotencyKey(c) });
  return c.json({ item });
});

listRoutes.post('/:id/items/:itemId/toggle', async (c) => {
  const a = requireScope(c, 'write');
  const listId = c.req.param('id');
  const itemId = c.req.param('itemId');
  const item = await c.env.DB.prepare('SELECT status FROM list_items WHERE id = ? AND list_id = ?').bind(itemId, listId).first<{ status: string }>();
  if (!item) throw new HttpError(404, 'not_found', 'Artikel nicht gefunden');
  await setItemStatus(c.env, actorFrom(c, a), listId, itemId, item.status === 'open' ? 'done' : 'open');
  return c.json({ ok: true, status: item.status === 'open' ? 'done' : 'open' });
});

listRoutes.delete('/:id/items/:itemId', async (c) => {
  const a = requireScope(c, 'write');
  await deleteItem(c.env, actorFrom(c, a), c.req.param('id'), c.req.param('itemId'));
  return c.json({ ok: true });
});

/** Alle offenen Artikel als gekauft markieren ("Einkauf erledigt") oder Verlauf leeren. */
listRoutes.post('/:id/bulk', async (c) => {
  const a = requireScope(c, 'write');
  const listId = c.req.param('id');
  await requireListRole(c.env, a.user.id, listId, 'editor');
  const b = await parseBody(c, z.object({ action: z.enum(['complete_all', 'clear_recent', 'reopen_ids', 'complete_ids', 'delete_ids']), ids: z.array(z.string()).max(500).optional() }));
  const t = now();
  if (b.action === 'clear_recent') {
    await c.env.DB.prepare("DELETE FROM list_items WHERE list_id = ? AND status = 'done'").bind(listId).run();
  } else if (b.action === 'delete_ids' && b.ids?.length) {
    await c.env.DB.batch(b.ids.map((id) => c.env.DB.prepare('DELETE FROM list_items WHERE id = ? AND list_id = ?').bind(id, listId)));
  } else {
    const ids = b.action === 'complete_all'
      ? (await c.env.DB.prepare("SELECT id FROM list_items WHERE list_id = ? AND status = 'open' AND (due_date IS NULL OR due_date <= date('now'))").bind(listId).all<{ id: string }>()).results.map((r) => r.id)
      : b.ids ?? [];
    for (const id of ids) {
      await setItemStatus(c.env, actorFrom(c, a), listId, id, b.action === 'reopen_ids' ? 'open' : 'done', { preauthorized: true, quiet: true, learn: false }).catch((e) => {
        if (!(e instanceof HttpError && e.status === 404)) throw e; // schon gelöscht: überspringen
      });
    }
  }
  await c.env.DB.prepare('UPDATE lists SET updated_at = ? WHERE id = ?').bind(t, listId).run();
  await broadcastChange(c.env, listId, actorFrom(c, a));
  return c.json(await listDetail(c.env, a.user.id, listId));
});

/** Vorlage oder andere Liste übernehmen */
listRoutes.post('/:id/apply', async (c) => {
  const a = requireScope(c, 'write');
  const b = await parseBody(c, z.object({ sourceListId: z.string().max(40), onlyOpen: z.boolean().optional() }));
  await requireListRole(c.env, a.user.id, b.sourceListId, 'viewer');
  const { results } = await c.env.DB.prepare(`SELECT * FROM list_items WHERE list_id = ? ${b.onlyOpen ? "AND status = 'open'" : ''}`).bind(b.sourceListId).all<ItemRow>();
  const items = await addItems(c.env, actorFrom(c, a), c.req.param('id'), results.map((r) => ({ name: r.name, catalogId: r.catalog_id, icon: r.icon, category: r.category, spec: r.spec })), 'template');
  return c.json({ added: items.length });
});

// ---------- Mitglieder & Teilen ----------
listRoutes.post('/:id/invite', async (c) => {
  const a = requireScope(c, 'write');
  const listId = c.req.param('id');
  await requireListRole(c.env, a.user.id, listId, 'owner');
  const b = await parseBody(c, z.object({
    email: z.email().max(200).optional(),
    /** Konto aus der Personensuche (nur wenn der Admin sie eingeschaltet hat) */
    userId: z.string().max(40).optional(),
    role: z.enum(['editor', 'viewer']).default('editor'),
    maxUses: z.number().int().min(1).max(50).default(5),
    days: z.number().int().min(1).max(60).default(14),
  }));
  await rateLimit(c.env, `list-invite:${a.user.id}`, 60, 3600_000);
  const list = await c.env.DB.prepare('SELECT name FROM lists WHERE id = ?').bind(listId).first<{ name: string }>();
  const email = b.email?.trim().toLowerCase();
  const base = baseUrl(c.req.raw, c.env);
  // bestehendes Konto (per Suche oder bekannter E-Mail): Einladung in der App + E-Mail + Push, annehmen oder ablehnen
  let target: { id: string; name: string; email: string } | null = null;
  if (b.userId) {
    if ((await getSettings(c.env)).user_directory !== 'true') throw new HttpError(403, 'directory_off', 'Die Personensuche ist auf dieser Instanz ausgeschaltet');
    target = await c.env.DB.prepare('SELECT id, name, email FROM users WHERE id = ? AND disabled = 0').bind(b.userId).first();
    if (!target) throw new HttpError(404, 'user_not_found', 'Diese Person gibt es nicht (mehr)');
  } else if (email) {
    target = await c.env.DB.prepare('SELECT id, name, email FROM users WHERE email = ? AND disabled = 0').bind(email).first();
  }
  if (target) {
    if (target.id === a.user.id) throw new HttpError(400, 'self', 'Du bist schon in dieser Liste');
    const r = await inviteUserToList(c.env, base, a.user, listId, target, b.role);
    await audit(c.env, a.user.id, 'list_invite_created', listId, { userId: target.id });
    return c.json(r);
  }
  const code = randomId(20);
  const expires = now() + b.days * 864e5;
  await c.env.DB.prepare('INSERT INTO invites (id, code, email, created_by, role, list_id, list_role, max_uses, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(randomId(), code, email ?? null, a.user.id, 'user', listId, b.role, email ? 1 : b.maxUses, expires, now()).run();
  const url = `${base}/invite/${code}`;
  let mailed: boolean | string = false;
  if (email) {
    const r = await sendMail(c.env, {
      to: email,
      subject: `${a.user.name} lädt dich zu „${list?.name}“ ein`,
      heading: `Gemeinsam einkaufen: „${list?.name}“`,
      paragraphs: [
        `${a.user.name} möchte die Einkaufsliste „${list?.name}“ mit dir teilen.`,
        'Mit der Einladung legst du ein Konto an und siehst die Liste sofort. Änderungen erscheinen bei allen in Echtzeit. Hast du schon ein Konto, melde dich auf der Einladungsseite einfach an.',
      ],
      action: { label: 'Einladung annehmen', url },
      footnote: `Die Einladung gilt bis ${new Date(expires).toLocaleDateString('de-DE')}.`,
    });
    mailed = r.sent ? true : r.reason;
  }
  await audit(c.env, a.user.id, 'list_invite_created', listId, { email: email ?? null });
  return c.json({ url, code, expiresAt: expires, mailed });
});

/** Offene Einladungen dieser Liste (für die Besitzer): wer ist eingeladen, aber noch nicht dabei? */
listRoutes.get('/:id/invites', async (c) => {
  const a = requireScope(c, 'read');
  const listId = c.req.param('id');
  await requireListRole(c.env, a.user.id, listId, 'owner');
  const { results } = await c.env.DB.prepare(
    `SELECT i.id, i.email, i.list_role, i.max_uses, i.uses, i.expires_at, i.created_at, i.declined_at, u.name AS invitee_name
     FROM invites i LEFT JOIN users u ON u.id = i.invitee_id
     WHERE i.list_id = ? AND i.revoked = 0 AND i.uses < i.max_uses AND (i.expires_at IS NULL OR i.expires_at > ?)
       AND (i.invitee_id IS NULL OR NOT EXISTS (SELECT 1 FROM list_members m WHERE m.list_id = i.list_id AND m.user_id = i.invitee_id))
     ORDER BY i.created_at DESC LIMIT 50`,
  ).bind(listId, now()).all<any>();
  return c.json({ invites: results.map((i) => ({ id: i.id, name: i.invitee_name ?? null, email: i.email ?? null, role: i.list_role ?? 'editor', link: !i.email, usesLeft: i.max_uses - i.uses, expiresAt: i.expires_at, declined: !!i.declined_at })) });
});

listRoutes.delete('/:id/invites/:inviteId', async (c) => {
  const a = requireScope(c, 'write');
  const listId = c.req.param('id');
  await requireListRole(c.env, a.user.id, listId, 'owner');
  await c.env.DB.prepare('UPDATE invites SET revoked = 1 WHERE id = ? AND list_id = ?').bind(c.req.param('inviteId'), listId).run();
  await audit(c.env, a.user.id, 'list_invite_revoked', listId, { invite: c.req.param('inviteId') });
  return c.json({ ok: true });
});

listRoutes.patch('/:id/members/:userId', async (c) => {
  const a = requireScope(c, 'write');
  const listId = c.req.param('id');
  await requireListRole(c.env, a.user.id, listId, 'owner');
  const b = await parseBody(c, z.object({ role: z.enum(['owner', 'editor', 'viewer']) }));
  const target = c.req.param('userId');
  if (target === a.user.id && b.role !== 'owner') {
    const owners = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM list_members WHERE list_id = ? AND role = 'owner'").bind(listId).first<{ n: number }>();
    if ((owners?.n ?? 0) < 2) throw new HttpError(400, 'last_owner', 'Eine Liste braucht mindestens eine Besitzerin oder einen Besitzer');
  }
  await c.env.DB.prepare('UPDATE list_members SET role = ? WHERE list_id = ? AND user_id = ?').bind(b.role, listId, target).run();
  await broadcastChange(c.env, listId, actorFrom(c, a));
  return c.json({ ok: true });
});

listRoutes.delete('/:id/members/:userId', async (c) => {
  const a = requireScope(c, 'write');
  const listId = c.req.param('id');
  const target = c.req.param('userId');
  // selbst austreten darf jedes Mitglied, andere entfernen nur die Besitzer
  await requireListRole(c.env, a.user.id, listId, target === a.user.id ? 'viewer' : 'owner');
  await c.env.DB.prepare("DELETE FROM list_members WHERE list_id = ? AND user_id = ? AND (role != 'owner' OR (SELECT COUNT(*) FROM list_members WHERE list_id = ? AND role = 'owner') > 1)").bind(listId, target, listId).run();
  await logActivity(c.env, listId, a.user.id, 'member_removed', { userId: target });
  await broadcastChange(c.env, listId, actorFrom(c, a));
  return c.json({ ok: true });
});

// ---------- Gast-Links (nur Besitzer) ----------
listRoutes.get('/:id/guest-links', async (c) => {
  const a = requireScope(c, 'read');
  const listId = c.req.param('id');
  await requireListRole(c.env, a.user.id, listId, 'owner');
  const { results } = await c.env.DB.prepare('SELECT * FROM guest_links WHERE list_id = ? AND revoked = 0 ORDER BY created_at DESC').bind(listId).all<GuestLinkRow>();
  return c.json({ links: results.map((r) => serializeGuestLink(r)).filter((l) => l.active) });
});

listRoutes.post('/:id/guest-links', async (c) => {
  const a = requireScope(c, 'write');
  const listId = c.req.param('id');
  await requireListRole(c.env, a.user.id, listId, 'owner');
  const b = await parseBody(c, z.object({
    permission: z.enum(['read', 'check', 'edit']).default('check'),
    expiry: z.enum(Object.keys(GUEST_EXPIRY) as [keyof typeof GUEST_EXPIRY, ...Array<keyof typeof GUEST_EXPIRY>]).default('7d'),
    label: z.string().trim().max(40).optional(),
  }));
  const r = await createGuestLink(c.env, listId, a.user.id, b);
  await audit(c.env, a.user.id, 'guest_link_created', listId, { permission: b.permission, expiry: b.expiry });
  return c.json({ id: r.id, url: guestUrl(c.req.raw, c.env, r.token), expiresAt: r.expiresAt, permission: b.permission, label: b.label ?? '' }, 201);
});

listRoutes.delete('/:id/guest-links/:linkId', async (c) => {
  const a = requireScope(c, 'write');
  const listId = c.req.param('id');
  await requireListRole(c.env, a.user.id, listId, 'owner');
  await c.env.DB.prepare('UPDATE guest_links SET revoked = 1 WHERE id = ? AND list_id = ?').bind(c.req.param('linkId'), listId).run();
  await audit(c.env, a.user.id, 'guest_link_revoked', listId);
  return c.json({ ok: true });
});

listRoutes.post('/:id/notify', async (c) => {
  const a = requireScope(c, 'write');
  const b = await parseBody(c, z.object({ type: z.enum(['going', 'done', 'add_request', 'changed', 'message']), message: z.string().trim().max(200).optional() }));
  // Push-Spam verhindern: höchstens 20 Benachrichtigungen pro Person und Liste in 10 Minuten
  await rateLimit(c.env, `notify:${a.user.id}:${c.req.param('id')}`, 20, 600_000);
  return c.json(await notifyMembers(c.env, a.user, c.req.param('id'), b.type, b.message));
});

listRoutes.get('/:id/activity', async (c) => {
  const a = requireScope(c, 'read');
  const listId = c.req.param('id');
  await requireListRole(c.env, a.user.id, listId, 'viewer');
  const { results } = await c.env.DB.prepare(
    'SELECT a.id, a.type, a.payload, a.created_at, a.user_id, u.name AS user_name FROM activity a LEFT JOIN users u ON u.id = a.user_id WHERE a.list_id = ? ORDER BY a.created_at DESC LIMIT 80',
  ).bind(listId).all<{ id: string; type: string; payload: string; created_at: number; user_id: string; user_name: string }>();
  return c.json({ activity: results.map((r) => ({ id: r.id, type: r.type, payload: JSON.parse(r.payload), createdAt: r.created_at, userId: r.user_id, userName: r.user_name })) });
});

listRoutes.get('/:id/history', async (c) => {
  const a = requireScope(c, 'read');
  const listId = c.req.param('id');
  await requireListRole(c.env, a.user.id, listId, 'viewer');
  const { results } = await c.env.DB.prepare('SELECT p.*, u.name AS user_name FROM purchases p LEFT JOIN users u ON u.id = p.user_id WHERE p.list_id = ? ORDER BY purchased_at DESC LIMIT 300').bind(listId).all<any>();
  return c.json({ purchases: results.map((p) => ({ id: p.id, name: p.name, spec: p.spec, category: p.category, priceCents: p.price_cents, purchasedAt: p.purchased_at, userName: p.user_name })) });
});

/** Echtzeit: WebSocket zum Durable Object der Liste */
listRoutes.get('/:id/live', async (c) => {
  const a = requireScope(c, 'read');
  const listId = c.req.param('id');
  await requireListRole(c.env, a.user.id, listId, 'viewer');
  if (c.req.header('upgrade')?.toLowerCase() !== 'websocket') throw new HttpError(426, 'upgrade_required', 'WebSocket erwartet');
  // Cross-Site-WebSocket-Hijacking verhindern: Browser senden immer einen Origin-Header
  const origin = c.req.header('origin');
  if (origin && new URL(origin).host !== new URL(c.req.url).host) throw new HttpError(403, 'origin', 'Fremde Herkunft');
  const stub = c.env.LIST_HUB.get(c.env.LIST_HUB.idFromName(listId));
  const url = new URL(c.req.url);
  url.pathname = '/connect';
  url.search = `?user=${encodeURIComponent(a.user.id)}`;
  return stub.fetch(new Request(url.toString(), c.req.raw));
});

/** Fotos darf man nur an Artikel hängen, wenn sie einem selbst gehören oder schon an diesem Artikel hängen. */
async function requireOwnPhoto(env: AppEnv['Bindings'], userId: string, photoId: string, listId: string, itemId?: string) {
  const ok = await env.DB.prepare(
    'SELECT 1 FROM photos p WHERE p.id = ? AND (p.user_id = ? OR EXISTS (SELECT 1 FROM list_items i WHERE i.photo_id = p.id AND i.list_id = ? AND i.id = ?))',
  ).bind(photoId, userId, listId, itemId ?? '').first();
  if (!ok) throw new HttpError(404, 'photo_not_found', 'Foto nicht gefunden');
}

export { getSettings };
