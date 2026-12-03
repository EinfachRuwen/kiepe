// Gast-Links: eine Liste ohne Konto öffnen (ansehen, abhaken, optional hinzufügen).
// Gespeichert wird nur der SHA-256-Hash des Tokens; der Link ist nach dem Erstellen nicht wieder abrufbar.
import { Hono, type Context } from 'hono';
import { z } from 'zod';
import type { AppEnv, Env } from './env';
import { rateLimit } from './db';
import { HttpError, baseUrl, clientIp, now, randomId, sha256 } from './util';
import { addItems, deleteItem, setItemStatus, sortItems, type Actor, type ItemRow, type ListRow } from './lists';
import { idempotencyKey } from './auth';
import { parseBody } from './validate';
import { getSettings } from './db';
import { publicLegal } from './legal';
import { etagMatches, makeEtag } from './etag';

export type GuestPermission = 'read' | 'check' | 'edit';
export const GUEST_EXPIRY = { '24h': 864e5, '7d': 7 * 864e5, '30d': 30 * 864e5, never: null } as const;
export type GuestExpiry = keyof typeof GUEST_EXPIRY;
const MAX_LINKS_PER_LIST = 20;
const RANK: Record<GuestPermission, number> = { read: 1, check: 2, edit: 3 };

export interface GuestLinkRow {
  id: string; list_id: string; token_hash: string; label: string; permission: GuestPermission; created_by: string | null;
  created_at: number; expires_at: number | null; revoked: number; last_used_at: number | null;
}

export const serializeGuestLink = (r: GuestLinkRow, t = now()) => ({
  id: r.id, label: r.label, permission: r.permission, createdAt: r.created_at, expiresAt: r.expires_at,
  lastUsedAt: r.last_used_at, active: !r.revoked && (!r.expires_at || r.expires_at > t),
});

/** Ablaufzeitpunkt für eine gewählte Gültigkeit (null = unbegrenzt). */
export function guestExpiresAt(expiry: GuestExpiry, t = now()): number | null {
  const d = GUEST_EXPIRY[expiry];
  return d === null ? null : t + d;
}

export function guestAllows(permission: GuestPermission, needed: GuestPermission): boolean {
  return RANK[permission] >= RANK[needed];
}

export async function createGuestLink(env: Env, listId: string, userId: string, data: { permission: GuestPermission; expiry: GuestExpiry; label?: string }) {
  const active = await env.DB.prepare('SELECT COUNT(*) AS n FROM guest_links WHERE list_id = ? AND revoked = 0 AND (expires_at IS NULL OR expires_at > ?)').bind(listId, now()).first<{ n: number }>();
  if ((active?.n ?? 0) >= MAX_LINKS_PER_LIST) throw new HttpError(400, 'too_many_links', `Höchstens ${MAX_LINKS_PER_LIST} aktive Gast-Links pro Liste. Widerrufe zuerst einen alten.`);
  const token = `kg_${randomId(32)}`;
  const id = randomId();
  const t = now();
  const expiresAt = guestExpiresAt(data.expiry, t);
  await env.DB.prepare('INSERT INTO guest_links (id, list_id, token_hash, label, permission, created_by, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(id, listId, await sha256(token), (data.label ?? '').trim().slice(0, 40), data.permission, userId, t, expiresAt).run();
  return { id, token, expiresAt };
}

export interface GuestAccess { link: GuestLinkRow; list: ListRow }

/** Prüft ein Gast-Token. Abgelaufen/widerrufen/unbekannt -> 404 bzw. 410, Fehlversuche pro IP begrenzt. */
export async function resolveGuest(env: Env, token: string, ip: string): Promise<GuestAccess> {
  if (!/^kg_[A-Za-z0-9]{20,64}$/.test(token)) {
    await rateLimit(env, `guest-miss:${ip}`, 30, 600_000);
    throw new HttpError(404, 'guest_link_invalid', 'Dieser Link ist ungültig.');
  }
  const link = await env.DB.prepare('SELECT * FROM guest_links WHERE token_hash = ?').bind(await sha256(token)).first<GuestLinkRow>();
  if (!link) {
    await rateLimit(env, `guest-miss:${ip}`, 30, 600_000);
    throw new HttpError(404, 'guest_link_invalid', 'Dieser Link ist ungültig.');
  }
  const t = now();
  if (link.revoked || (link.expires_at && link.expires_at <= t)) throw new HttpError(410, 'guest_link_expired', 'Dieser Link ist abgelaufen oder wurde widerrufen.');
  const list = await env.DB.prepare('SELECT * FROM lists WHERE id = ?').bind(link.list_id).first<ListRow>();
  if (!list || list.archived) throw new HttpError(410, 'guest_link_expired', 'Diese Liste gibt es nicht mehr.');
  if (!link.last_used_at || t - link.last_used_at > 300_000) {
    await env.DB.prepare('UPDATE guest_links SET last_used_at = ? WHERE id = ?').bind(t, link.id).run();
  }
  return { link, list };
}

/** Artikel ohne interne Konto-IDs und Fotos (Gäste sind nicht angemeldet). */
function guestItem(i: ItemRow) {
  return {
    id: i.id, name: i.name, catalogId: i.catalog_id, icon: i.icon, category: i.category, spec: i.spec, photoId: null,
    status: i.status, priceCents: null, stock: i.stock, dueDate: i.due_date, recurDays: i.recur_days, position: i.position,
    addedBy: null, doneBy: null, createdAt: i.created_at, updatedAt: i.updated_at, doneAt: i.done_at,
  };
}

function guestToken(c: Context<AppEnv>): string {
  return (c.req.header('x-guest-token') ?? c.req.query('token') ?? '').trim();
}

function guestActor(c: Context<AppEnv>, g: GuestAccess): Actor {
  const name = (c.req.header('x-guest-name') ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 40);
  let decoded = name;
  try { decoded = decodeURIComponent(name); } catch { /* unverändert */ }
  const clientId = (c.req.header('x-kiepe-client') ?? '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40) || undefined;
  const label = decoded || g.link.label;
  return { id: null, name: label || 'Gast', clientId, guest: { linkId: g.link.id, label } };
}

async function access(c: Context<AppEnv>, needed: GuestPermission): Promise<GuestAccess> {
  const g = await resolveGuest(c.env, guestToken(c), clientIp(c.req.raw));
  if (!guestAllows(g.link.permission, needed)) throw new HttpError(403, 'guest_forbidden', 'Dieser Link erlaubt das nicht.');
  if (needed !== 'read') await rateLimit(c.env, `guest-write:${g.link.id}`, 300, 600_000);
  return g;
}

export const guestRoutes = new Hono<AppEnv>();

/**
 * Gast-Ansicht laden. Wie bei den Listen mit ETag: Fragt der Browser (Rückfall ohne WebSocket, alle 15 s) mit If-None-Match,
 * kostet ein unveränderter Stand nur Link, Liste, jüngsten Artikel und Geschäft (ein paar Zeilen) statt aller Artikel.
 * Jede Änderung setzt updated_at eines Artikels, Löschen setzt updated_at der Liste (siehe listVersion in worker/lists.ts).
 */
guestRoutes.get('/', async (c) => {
  const g = await access(c, 'read');
  const settings = await getSettings(c.env);
  const ver = await c.env.DB.prepare(
    `SELECT (SELECT MAX(updated_at) FROM list_items WHERE list_id = ?) AS iu, (SELECT section_order FROM stores WHERE id = ?) AS st`,
  ).bind(g.list.id, g.list.store_id ?? '').first<{ iu: number | null; st: string | null }>();
  const etag = await makeEtag('guest', g.link.permission, g.link.expires_at, g.link.label, g.list.updated_at, g.list.name, g.list.kind, g.list.theme, g.list.icon, g.list.sort_mode, g.list.section_order, g.list.store_id,
    ver?.iu, ver?.st, settings.instance_name, settings.accent, JSON.stringify(publicLegal(settings)));
  if (etagMatches(c, etag)) return c.body(null, 304, { etag });
  c.header('etag', etag);
  const [items, store] = await Promise.all([
    c.env.DB.prepare('SELECT * FROM list_items WHERE list_id = ?').bind(g.list.id).all<ItemRow>(),
    g.list.store_id ? c.env.DB.prepare('SELECT section_order FROM stores WHERE id = ?').bind(g.list.store_id).first<{ section_order: string }>() : null,
  ]);
  const done = sortItems(items.results.filter((i) => i.status === 'done')).sort((a, b) => (b.done_at ?? 0) - (a.done_at ?? 0)).slice(0, 36);
  const open = sortItems(items.results.filter((i) => i.status === 'open'));
  return c.json({
    list: {
      id: g.list.id, name: g.list.name, kind: g.list.kind, theme: g.list.theme, icon: g.list.icon, sortMode: g.list.sort_mode,
      sectionOrder: JSON.parse((store?.section_order && store.section_order !== '[]' ? store.section_order : g.list.section_order) || '[]'),
    },
    items: [...open, ...done].map(guestItem),
    link: { permission: g.link.permission, expiresAt: g.link.expires_at, label: g.link.label },
    instance: { name: settings.instance_name, accent: settings.accent },
    legal: publicLegal(settings),
  });
});

guestRoutes.post('/items', async (c) => {
  const g = await access(c, 'edit');
  const b = await parseBody(c, z.object({
    items: z.array(z.object({
      name: z.string().trim().min(1).max(120), catalogId: z.string().max(80).nullable().optional(), icon: z.string().max(60).nullable().optional(),
      category: z.string().max(40).nullable().optional(), spec: z.string().max(200).optional(),
    })).min(1).max(50),
  }));
  const items = await addItems(c.env, guestActor(c, g), g.list.id, b.items, 'guest', { preauthorized: true, idempotencyKey: idempotencyKey(c) });
  return c.json({ items: items.map((i) => ({ ...i, addedBy: null, doneBy: null, photoId: null })) });
});

guestRoutes.post('/items/:itemId/status', async (c) => {
  const g = await access(c, 'check');
  const b = await parseBody(c, z.object({ status: z.enum(['open', 'done']) }));
  await setItemStatus(c.env, guestActor(c, g), g.list.id, c.req.param('itemId'), b.status, { preauthorized: true });
  return c.json({ ok: true });
});

guestRoutes.delete('/items/:itemId', async (c) => {
  const g = await access(c, 'edit');
  await deleteItem(c.env, guestActor(c, g), g.list.id, c.req.param('itemId'), { preauthorized: true });
  return c.json({ ok: true });
});

/** Echtzeit für Gäste: derselbe WebSocket-Hub wie für Mitglieder (Token als ?token=, weil Browser beim WebSocket keine Header setzen). */
guestRoutes.get('/live', async (c) => {
  const g = await access(c, 'read');
  if (c.req.header('upgrade')?.toLowerCase() !== 'websocket') throw new HttpError(426, 'upgrade_required', 'WebSocket erwartet');
  const origin = c.req.header('origin');
  if (origin && new URL(origin).host !== new URL(c.req.url).host) throw new HttpError(403, 'origin', 'Fremde Herkunft');
  const stub = c.env.LIST_HUB.get(c.env.LIST_HUB.idFromName(g.list.id));
  const url = new URL(c.req.url);
  url.pathname = '/connect';
  url.search = `?user=${encodeURIComponent(`guest:${g.link.id}`)}`;
  return stub.fetch(new Request(url.toString(), c.req.raw));
});

export function guestUrl(req: Request, env: Env, token: string) {
  return `${baseUrl(req, env)}/g/${token}`;
}
