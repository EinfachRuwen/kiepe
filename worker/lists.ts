import { combineSpecs } from '../shared/recipe/combine';
import { emit, listAudience } from './extensions';
import type { Env, SessionUser } from './env';
import { iconMapFor } from './icons';
import { requireListRole, type ListRole } from './db';
import { HttpError, now, randomId } from './util';
import { broadcast } from './hub';
import { pushReport } from './push';
import { loadCatalog } from './catalog';
import { normalize } from '../shared/normalize';
import { stepSpec } from '../shared/quantity';
import { learnStatements, storeOrder, type StoreRow } from './storeorder';

export interface ListRow {
  id: string; name: string; owner_id: string; kind: string; theme: string; icon: string; sort_mode: string;
  section_order: string; store_id: string | null; budget_cents: number | null; currency: string; archived: number;
  created_at: number; updated_at: number;
}
export interface ItemRow {
  id: string; list_id: string; name: string; catalog_id: string | null; icon: string | null; category: string | null;
  spec: string; photo_id: string | null; status: 'open' | 'done'; price_cents: number | null; stock: number | null;
  due_date: string | null; recur_days: number | null; position: number; added_by: string | null; done_by: string | null;
  created_at: number; updated_at: number; done_at: number | null; norm?: string | null; icon_manual?: number | null;
}

export interface NewItem {
  name: string; catalogId?: string | null; icon?: string | null; category?: string | null; spec?: string;
  priceCents?: number | null; dueDate?: string | null; recurDays?: number | null; photoId?: string | null; stock?: number | null;
}

/**
 * Wer etwas ändert: ein angemeldetes Konto (id) oder ein Gast über einen Gast-Link (id = null).
 * clientId kennzeichnet den Browser-Tab, damit er sein eigenes Echo über den WebSocket erkennt.
 */
export interface Actor { id: string | null; name: string; clientId?: string; guest?: { linkId: string; label: string } }
export interface MutationOpts {
  /** Rechte wurden schon geprüft (Gast-Links prüfen selbst) */
  preauthorized?: boolean;
  /** Idempotenz-Schlüssel des Clients: Wiederholungen derselben Anfrage ändern nichts */
  idempotencyKey?: string;
  /** kein eigenes Echtzeit-Signal (Sammelaktionen senden am Ende eines) */
  quiet?: boolean;
  /** Kauf aus einem Kassenbon: Datum, Laden und Bon für den Kaufverlauf */
  purchase?: { at: number; storeId: string | null; receiptId: string };
  /** false: Abhaken zählt nicht für die gelernte Laden-Reihenfolge (z. B. "Einkauf erledigt" für alles auf einmal) */
  learn?: boolean;
}

const RECENT_LIMIT = 60;

/** Schlüssel für "derselbe Artikel": normalisierter Name (Groß/klein, Umlaute, Satzzeichen egal). */
export function itemKey(name: string): string {
  return normalize(name) || name.trim().toLowerCase();
}

const actorTag = (a: Actor) => a.id ?? `guest:${a.guest?.linkId ?? '?'}`;
const activityPayload = (a: Actor, p: Record<string, unknown>) => (a.guest ? { ...p, guest: a.guest.label || true } : p);

async function checkRole(env: Env, actor: Actor, listId: string, min: ListRole, opts: MutationOpts) {
  if (opts.preauthorized) return;
  if (!actor.id) throw new HttpError(403, 'forbidden', 'Dafür fehlen dir die Rechte in dieser Liste');
  await requireListRole(env, actor.id, listId, min);
}

export async function broadcastChange(env: Env, listId: string, actor: Actor) {
  await broadcast(env, listId, { type: 'changed', by: actorTag(actor), client: actor.clientId ?? null });
}

export async function listsForUser(env: Env, userId: string, opts: { archived?: boolean } = {}) {
  const { results } = await env.DB.prepare(
    `SELECT l.*, m.role, m.position,
      (SELECT COUNT(*) FROM list_items i WHERE i.list_id = l.id AND i.status = 'open' AND (i.due_date IS NULL OR i.due_date <= date('now'))) AS open_count,
      (SELECT COUNT(*) FROM list_members mm WHERE mm.list_id = l.id) AS member_count
     FROM lists l JOIN list_members m ON m.list_id = l.id WHERE m.user_id = ? AND l.archived = ? ORDER BY m.position, l.created_at`,
  ).bind(userId, opts.archived ? 1 : 0).all<ListRow & { role: ListRole; position: number; open_count: number; member_count: number }>();
  return results.map(serializeList);
}

export function serializeList(l: ListRow & { role?: string; open_count?: number; member_count?: number }) {
  return {
    id: l.id, name: l.name, ownerId: l.owner_id, kind: l.kind, theme: l.theme, icon: l.icon, sortMode: l.sort_mode,
    sectionOrder: JSON.parse(l.section_order || '[]') as string[], storeId: l.store_id, budgetCents: l.budget_cents,
    currency: l.currency, role: l.role, openCount: l.open_count, memberCount: l.member_count,
    createdAt: l.created_at, updatedAt: l.updated_at,
  };
}

export function serializeItem(i: ItemRow) {
  return {
    id: i.id, name: i.name, catalogId: i.catalog_id, icon: i.icon, iconManual: i.icon_manual ?? null, category: i.category, spec: i.spec, photoId: i.photo_id,
    status: i.status, priceCents: i.price_cents, stock: i.stock, dueDate: i.due_date, recurDays: i.recur_days,
    position: i.position, addedBy: i.added_by, doneBy: i.done_by, createdAt: i.created_at, updatedAt: i.updated_at, doneAt: i.done_at,
  };
}

/**
 * Plant die Reparatur einer Liste: trägt fehlende normalisierte Namen nach und führt doppelte Artikel
 * (gleicher normalisierter Name) zu einem zusammen. Reine Funktion, damit sie testbar ist.
 * Behalten wird bevorzugt ein offener Artikel, sonst der zuletzt geänderte; leere Angaben/Fotos werden ergänzt.
 */
export function planRepair(rows: ItemRow[]): { remove: string[]; update: Array<{ id: string; norm: string; spec: string; photoId: string | null }>; rows: ItemRow[] } {
  const groups = new Map<string, ItemRow[]>();
  for (const r of rows) {
    const k = r.norm ?? itemKey(r.name);
    groups.set(k, [...(groups.get(k) ?? []), r]);
  }
  const remove: string[] = [];
  const update: Array<{ id: string; norm: string; spec: string; photoId: string | null }> = [];
  const out: ItemRow[] = [];
  for (const [norm, g] of groups) {
    const sorted = [...g].sort((a, b) => (a.status === b.status ? b.updated_at - a.updated_at : a.status === 'open' ? -1 : 1));
    const keep = { ...sorted[0] };
    const others = sorted.slice(1);
    const spec = keep.spec || others.find((o) => o.spec)?.spec || '';
    const photoId = keep.photo_id ?? others.find((o) => o.photo_id)?.photo_id ?? null;
    remove.push(...others.map((o) => o.id));
    if (keep.norm !== norm || spec !== keep.spec || photoId !== keep.photo_id) update.push({ id: keep.id, norm, spec, photoId });
    out.push({ ...keep, norm, spec, photo_id: photoId });
  }
  return { remove, update, rows: out };
}

/** Lädt alle Artikel einer Liste; repariert sie vorher, falls nötig (alte Zeilen ohne norm, Doppel). */
async function loadItems(env: Env, listId: string): Promise<ItemRow[]> {
  const { results } = await env.DB.prepare('SELECT * FROM list_items WHERE list_id = ?').bind(listId).all<ItemRow>();
  if (results.every((r) => r.norm)) return results;
  const plan = planRepair(results);
  const stmts: D1PreparedStatement[] = [
    ...plan.remove.map((id) => env.DB.prepare('DELETE FROM list_items WHERE id = ? AND list_id = ?').bind(id, listId)),
    ...plan.update.map((u) => env.DB.prepare('UPDATE list_items SET norm = ?, spec = ?, photo_id = ? WHERE id = ?').bind(u.norm, u.spec, u.photoId, u.id)),
  ];
  if (stmts.length) {
    try {
      await env.DB.batch(stmts);
    } catch {
      // gleichzeitige Reparatur in einer anderen Anfrage: einfach den aktuellen Stand lesen
      return (await env.DB.prepare('SELECT * FROM list_items WHERE list_id = ?').bind(listId).all<ItemRow>()).results;
    }
  }
  return plan.rows;
}

/**
 * Änderungsstand einer Liste für ETag/If-None-Match: ein paar Zeilen statt aller Artikel.
 * Jede Änderung an Artikeln setzt updated_at des Artikels (Index idx_items_list_upd) und meist auch das der Liste;
 * Löschungen setzen updated_at der Liste. Mitglieder (Anzahl) und das Geschäft (Reihenfolge) fließen mit ein.
 */
export async function listVersion(env: Env, userId: string, listId: string): Promise<Array<string | number | null>> {
  const role = await requireListRole(env, userId, listId, 'viewer');
  const r = await env.DB.prepare(
    `SELECT l.updated_at AS lu, l.section_order AS so, l.sort_mode AS sm, l.name AS nm, l.theme AS th, l.icon AS ic, l.budget_cents AS bc, l.store_id AS sid,
       (SELECT MAX(updated_at) FROM list_items WHERE list_id = l.id) AS iu,
       (SELECT COUNT(*) FROM list_members WHERE list_id = l.id) AS mc,
       (SELECT section_order || learn FROM stores WHERE id = l.store_id) AS st
     FROM lists l WHERE l.id = ?`,
  ).bind(listId).first<Record<string, string | number | null>>();
  if (!r) throw new HttpError(404, 'not_found', 'Liste nicht gefunden');
  return [role, r.lu, r.so, r.sm, r.nm, r.th, r.ic, r.bc, r.sid, r.iu, r.mc, r.st, userId];
}

export async function listDetail(env: Env, userId: string, listId: string) {
  const role = await requireListRole(env, userId, listId, 'viewer');
  const list = await env.DB.prepare('SELECT * FROM lists WHERE id = ?').bind(listId).first<ListRow>();
  if (!list) throw new HttpError(404, 'not_found', 'Liste nicht gefunden');
  const [items, members, store] = await Promise.all([
    loadItems(env, listId),
    env.DB.prepare('SELECT u.id, u.name, u.email, m.role, m.joined_at FROM list_members m JOIN users u ON u.id = m.user_id WHERE m.list_id = ? ORDER BY m.joined_at').bind(listId).all<{ id: string; name: string; email: string; role: string; joined_at: number }>(),
    list.store_id ? env.DB.prepare('SELECT id, name, section_order, learn FROM stores WHERE id = ?').bind(list.store_id).first<StoreRow>() : null,
  ]);
  const so = store ? await storeOrder(env, store, JSON.parse(list.section_order || '[]')) : null;
  return {
    list: {
      ...serializeList({ ...list, role }),
      store: store && so ? { id: store.id, name: store.name, sectionOrder: so.order, learn: so.learn, observations: so.observations } : null,
    },
    items: sortItems(items).map(serializeItem),
    members: members.results.map((m) => ({ id: m.id, name: m.name, email: m.email, role: m.role, joinedAt: m.joined_at })),
  };
}

/** Gleiche Reihenfolge wie bisher: ORDER BY status, position, updated_at DESC */
export function sortItems(items: ItemRow[]): ItemRow[] {
  return [...items].sort((a, b) => (a.status !== b.status ? (a.status < b.status ? -1 : 1) : a.position !== b.position ? a.position - b.position : b.updated_at - a.updated_at));
}

export async function createList(env: Env, user: SessionUser, data: { name: string; kind?: string; theme?: string; icon?: string }) {
  const id = randomId();
  const t = now();
  const pos = await env.DB.prepare('SELECT COALESCE(MAX(position), 0) + 1 AS p FROM list_members WHERE user_id = ?').bind(user.id).first<{ p: number }>();
  await env.DB.batch([
    env.DB.prepare('INSERT INTO lists (id, name, owner_id, kind, theme, icon, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(id, data.name, user.id, data.kind ?? 'shopping', data.theme ?? 'weide', data.icon ?? 'basket', t, t),
    env.DB.prepare('INSERT INTO list_members (list_id, user_id, role, position, joined_at) VALUES (?, ?, ?, ?, ?)').bind(id, user.id, 'owner', pos?.p ?? 0, t),
  ]);
  if (!user.default_list_id) await env.DB.prepare('UPDATE users SET default_list_id = ? WHERE id = ?').bind(id, user.id).run();
  // im Haushalt: neue Listen gleich mit allen teilen
  const h = await env.DB.prepare('SELECT household_id FROM household_members WHERE user_id = ?').bind(user.id).first<{ household_id: string }>().catch(() => null);
  if (h) {
    await env.DB.prepare("INSERT OR IGNORE INTO list_members (list_id, user_id, role, joined_at) SELECT ?, user_id, 'editor', ? FROM household_members WHERE household_id = ?").bind(id, t, h.household_id).run();
  }
  return id;
}

async function itemsByKeys(env: Env, listId: string, keys: string[]) {
  if (!keys.length) return [];
  const uniq = [...new Set(keys)];
  const { results } = await env.DB.prepare(`SELECT * FROM list_items WHERE list_id = ? AND norm IN (${uniq.map(() => '?').join(',')})`).bind(listId, ...uniq).all<ItemRow>();
  return results.map(serializeItem);
}

/**
 * Fügt Artikel hinzu. Steht ein Artikel (gleicher normalisierter Name) schon auf der Liste, wird er
 * reaktiviert bzw. aktualisiert statt doppelt angelegt. Abgesichert dreifach:
 *  1. Idempotenz-Schlüssel: dieselbe Anfrage zweimal (Doppelklick, Offline-Warteschlange) ändert nichts.
 *  2. Abgleich mit den vorhandenen Artikeln per normalisiertem Namen.
 *  3. UNIQUE-Index (list_id, norm) + UPSERT gegen gleichzeitige Anfragen (Race Condition).
 */
export async function addItems(env: Env, actor: Actor, listId: string, items: NewItem[], source = 'app', opts: MutationOpts = {}) {
  await checkRole(env, actor, listId, 'editor', opts);
  if (!opts.idempotencyKey) return insertItems(env, actor, listId, items, source);
  const key = `items:${listId}:${actorTag(actor)}:${opts.idempotencyKey}`.slice(0, 300);
  const r = await env.DB.prepare('INSERT OR IGNORE INTO idempotency_keys (key, created_at) VALUES (?, ?)').bind(key, now()).run();
  if (!r.meta.changes) return itemsByKeys(env, listId, items.map((i) => itemKey(i.name.trim().slice(0, 120))));
  try {
    return await insertItems(env, actor, listId, items, source);
  } catch (e) {
    await env.DB.prepare('DELETE FROM idempotency_keys WHERE key = ?').bind(key).run().catch(() => undefined);
    throw e;
  }
}

async function insertItems(env: Env, actor: Actor, listId: string, items: NewItem[], source: string) {
  const catalog = await loadCatalog(env);
  const t = now();
  const existing = await loadItems(env, listId);
  const customIcons = await iconMapFor(env, actor.id);
  const byKey = new Map(existing.map((e) => [e.norm ?? itemKey(e.name), e]));
  const pending = new Map<string, NewItem & { name: string }>();
  const merging = source === 'recipe' || source === 'template';
  const stmts: D1PreparedStatement[] = [];
  let pos = existing.reduce((m, e) => Math.max(m, e.position), 0);
  for (const raw of items) {
    const name = raw.name.trim().slice(0, 120);
    if (!name) continue;
    const key = itemKey(name);
    const spec = (raw.spec ?? '').trim();
    const dup = pending.get(key);
    if (dup) {
      // derselbe Artikel zweimal in einer Anfrage: Angaben zusammenführen statt doppelt anlegen
      if (spec && dup.spec !== spec) dup.spec = dup.spec && merging ? combineSpecs(dup.spec, spec) : spec;
      continue;
    }
    pending.set(key, { ...raw, name, spec });
  }
  for (const [key, it] of pending) {
    const name = it.name;
    const cat = it.catalogId ? catalog.byId.get(it.catalogId) : undefined;
    const icon = customIcons.get(itemKey(name)) ?? it.icon ?? cat?.i ?? catalog.matcher.guessIcon(name);
    const category = it.category ?? cat?.c ?? (catalog.matcher.best(name, 0.7)?.item.c ?? 'other');
    const ex = byKey.get(key);
    let spec = it.spec ?? '';
    if (ex) {
      if (!spec) spec = ex.spec ?? '';
      else if (merging && ex.status === 'open' && ex.spec && ex.spec !== spec) spec = combineSpecs(ex.spec, spec);
      stmts.push(env.DB.prepare(
        `UPDATE list_items SET status = 'open', spec = ?, icon = COALESCE(?, icon), category = COALESCE(?, category), catalog_id = COALESCE(?, catalog_id),
         price_cents = COALESCE(?, price_cents), due_date = ?, recur_days = COALESCE(?, recur_days), photo_id = COALESCE(?, photo_id), stock = COALESCE(?, stock),
         added_by = CASE WHEN status = 'open' THEN added_by ELSE ? END, updated_at = ?, done_at = NULL, done_by = NULL WHERE id = ?`,
      ).bind(spec, it.icon ?? null, it.category ?? null, it.catalogId ?? null, it.priceCents ?? null, it.dueDate ?? null, it.recurDays ?? null, it.photoId ?? null, it.stock ?? null, actor.id, t, ex.id));
    } else {
      stmts.push(env.DB.prepare(
        `INSERT INTO list_items (id, list_id, name, norm, catalog_id, icon, icon_manual, category, spec, photo_id, status, price_cents, stock, due_date, recur_days, position, added_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(list_id, norm) DO UPDATE SET status = 'open', spec = CASE WHEN excluded.spec != '' THEN excluded.spec ELSE list_items.spec END,
           due_date = excluded.due_date, updated_at = excluded.updated_at, done_at = NULL, done_by = NULL`,
      ).bind(randomId(), listId, name, key, it.catalogId ?? null, icon, icon.startsWith('ci_') ? 1 : 0, category, spec, it.photoId ?? null, it.priceCents ?? null, it.stock ?? null, it.dueDate ?? null, it.recurDays ?? null, ++pos, actor.id, t, t));
    }
  }
  if (!stmts.length) return [];
  stmts.push(env.DB.prepare('UPDATE lists SET updated_at = ? WHERE id = ?').bind(t, listId));
  await env.DB.batch(stmts);
  await logActivity(env, listId, actor.id, 'items_added', activityPayload(actor, { names: [...pending.values()].map((i) => i.name).slice(0, 20), source }));
  await broadcastChange(env, listId, actor);
  return itemsByKeys(env, listId, [...pending.keys()]);
}

/** Abhaken (gekauft) oder zurück auf die Liste. Gekaufte Artikel landen in "Zuletzt verwendet". Wiederholungen ändern nichts. */
export async function setItemStatus(env: Env, actor: Actor, listId: string, itemId: string, status: 'open' | 'done', opts: MutationOpts = {}) {
  await checkRole(env, actor, listId, 'editor', opts);
  const item = await env.DB.prepare('SELECT * FROM list_items WHERE id = ? AND list_id = ?').bind(itemId, listId).first<ItemRow>();
  if (!item) throw new HttpError(404, 'not_found', 'Artikel nicht gefunden');
  const t = now();
  const today = new Date(t).toISOString().slice(0, 10);
  const recurring = !!(item.recur_days && item.recur_days > 0);
  // Idempotent: schon gekauft (bzw. wiederkehrend und noch nicht wieder fällig) oder schon offen -> nichts tun.
  if (status === 'done' && (recurring ? item.status === 'open' && !!item.due_date && item.due_date > today : item.status === 'done')) return;
  if (status === 'open' && item.status === 'open' && !(recurring && item.due_date && item.due_date > today)) return;
  const stmts: D1PreparedStatement[] = [];
  if (status === 'done') {
    if (recurring) {
      // wiederkehrend: bleibt offen, wird aber erst wieder fällig
      const due = new Date(t + item.recur_days! * 864e5).toISOString().slice(0, 10);
      stmts.push(env.DB.prepare('UPDATE list_items SET due_date = ?, updated_at = ?, done_at = ?, done_by = ? WHERE id = ?').bind(due, t, t, actor.id, itemId));
    } else {
      stmts.push(env.DB.prepare("UPDATE list_items SET status = 'done', updated_at = ?, done_at = ?, done_by = ? WHERE id = ?").bind(t, t, actor.id, itemId));
    }
    // Laden-Reihenfolge lernen: welche Bereiche wurden in diesem Einkauf im selben Geschäft schon vorher abgehakt?
    const shop = await env.DB.prepare('SELECT l.store_id, s.learn FROM lists l LEFT JOIN stores s ON s.id = l.store_id WHERE l.id = ?').bind(listId).first<{ store_id: string | null; learn: number | null }>();
    const storeId = shop?.learn != null ? shop.store_id : null;
    if (storeId && shop?.learn && opts.learn !== false) stmts.push(...(await learnStatements(env, storeId, item.category, t)));
    const bon = opts.purchase;
    stmts.push(env.DB.prepare('INSERT INTO purchases (id, list_id, user_id, name, catalog_id, category, spec, price_cents, purchased_at, store_id, receipt_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(randomId(), listId, actor.id, item.name, item.catalog_id, item.category, item.spec, item.price_cents, bon?.at ?? t, bon ? bon.storeId : storeId, bon?.receiptId ?? null));
  } else {
    stmts.push(env.DB.prepare("UPDATE list_items SET status = 'open', due_date = NULL, updated_at = ?, done_at = NULL, done_by = NULL, added_by = ? WHERE id = ?").bind(t, actor.id, itemId));
  }
  stmts.push(env.DB.prepare('UPDATE lists SET updated_at = ? WHERE id = ?').bind(t, listId));
  await env.DB.batch(stmts);
  await pruneRecent(env, listId);
  await logActivity(env, listId, actor.id, status === 'done' ? 'item_done' : 'item_reopened', activityPayload(actor, { name: item.name }));
  if (!opts.quiet) await broadcastChange(env, listId, actor);
}

/**
 * Mengen-Stepper: ändert die Menge eines Artikels um delta Schritte (relativ, damit zwei Personen, die gleichzeitig
 * auf "+" tippen, beide zählen). Mit Idempotenz-Schlüssel ändert eine wiederholt gesendete Anfrage nichts.
 */
export async function stepItemQuantity(env: Env, actor: Actor, listId: string, itemId: string, delta: number, opts: MutationOpts = {}) {
  await checkRole(env, actor, listId, 'editor', opts);
  const load = () => env.DB.prepare('SELECT * FROM list_items WHERE id = ? AND list_id = ?').bind(itemId, listId).first<ItemRow>();
  const item = await load();
  if (!item) throw new HttpError(404, 'not_found', 'Artikel nicht gefunden');
  if (opts.idempotencyKey) {
    const key = `qty:${listId}:${actorTag(actor)}:${opts.idempotencyKey}`.slice(0, 300);
    const r = await env.DB.prepare('INSERT OR IGNORE INTO idempotency_keys (key, created_at) VALUES (?, ?)').bind(key, now()).run();
    if (!r.meta.changes) return serializeItem(item);
  }
  const spec = stepSpec(item.spec, delta);
  if (spec === item.spec) return serializeItem(item);
  const t = now();
  // nur schreiben, wenn sich die Angabe seit dem Lesen nicht geändert hat; sonst einmal neu lesen und wiederholen
  let r = await env.DB.prepare('UPDATE list_items SET spec = ?, updated_at = ? WHERE id = ? AND spec = ?').bind(spec, t, itemId, item.spec).run();
  if (!r.meta.changes) {
    const fresh = await load();
    if (!fresh) throw new HttpError(404, 'not_found', 'Artikel nicht gefunden');
    r = await env.DB.prepare('UPDATE list_items SET spec = ?, updated_at = ? WHERE id = ?').bind(stepSpec(fresh.spec, delta), t, itemId).run();
  }
  await env.DB.prepare('UPDATE lists SET updated_at = ? WHERE id = ?').bind(t, listId).run();
  if (!opts.quiet) await broadcastChange(env, listId, actor);
  const out = await load();
  return out ? serializeItem(out) : null;
}

/**
 * Eigene Reihenfolge (Drag & Drop): die übergebenen Artikel bekommen die Positionen 1, 2, 3 … in dieser Reihenfolge.
 * Unbekannte oder fremde IDs werden ignoriert, nicht genannte Artikel behalten ihre Position. Wiederholungen sind harmlos.
 */
export async function reorderItems(env: Env, actor: Actor, listId: string, ids: string[], opts: MutationOpts = {}) {
  await checkRole(env, actor, listId, 'editor', opts);
  const uniq = [...new Set(ids)].slice(0, 500);
  if (!uniq.length) return;
  const t = now();
  await env.DB.batch([
    ...uniq.map((id, i) => env.DB.prepare('UPDATE list_items SET position = ? WHERE id = ? AND list_id = ?').bind(i + 1, id, listId)),
    // neue Artikel landen hinter der sortierten Reihe (insertItems nimmt MAX(position) + 1)
    env.DB.prepare('UPDATE lists SET updated_at = ? WHERE id = ?').bind(t, listId),
  ]);
  if (!opts.quiet) await broadcastChange(env, listId, actor);
}

/**
 * Listen eines Kontos vor dem Löschen an das nächste Mitglied übergeben; Listen ohne weitere Mitglieder löschen.
 * Wichtig, weil lists.owner_id per ON DELETE CASCADE sonst auch gemeinsame Listen mitlöschen würde.
 */
export async function transferOwnedLists(env: Env, userId: string) {
  const { results: owned } = await env.DB.prepare('SELECT id FROM lists WHERE owner_id = ?').bind(userId).all<{ id: string }>();
  for (const o of owned) {
    const next = await env.DB.prepare(
      "SELECT user_id FROM list_members WHERE list_id = ? AND user_id != ? ORDER BY CASE role WHEN 'owner' THEN 0 WHEN 'editor' THEN 1 ELSE 2 END, joined_at LIMIT 1",
    ).bind(o.id, userId).first<{ user_id: string }>();
    if (next) {
      await env.DB.batch([
        env.DB.prepare("UPDATE list_members SET role = 'owner' WHERE list_id = ? AND user_id = ?").bind(o.id, next.user_id),
        env.DB.prepare('UPDATE lists SET owner_id = ? WHERE id = ?').bind(next.user_id, o.id),
      ]);
    } else {
      await env.DB.prepare('DELETE FROM lists WHERE id = ?').bind(o.id).run();
    }
  }
}

async function pruneRecent(env: Env, listId: string) {
  await env.DB.prepare(
    `DELETE FROM list_items WHERE list_id = ? AND status = 'done' AND id NOT IN (SELECT id FROM list_items WHERE list_id = ? AND status = 'done' ORDER BY done_at DESC LIMIT ${RECENT_LIMIT})`,
  ).bind(listId, listId).run();
}

export async function deleteItem(env: Env, actor: Actor, listId: string, itemId: string, opts: MutationOpts = {}) {
  await checkRole(env, actor, listId, 'editor', opts);
  const r = await env.DB.prepare('DELETE FROM list_items WHERE id = ? AND list_id = ?').bind(itemId, listId).run();
  if (!r.meta.changes) throw new HttpError(404, 'not_found', 'Artikel nicht gefunden');
  // Löschen ändert kein updated_at eines Artikels: Stand der Liste hochsetzen (ETag)
  await env.DB.prepare('UPDATE lists SET updated_at = ? WHERE id = ?').bind(now(), listId).run();
  await broadcastChange(env, listId, actor);
}

export async function logActivity(env: Env, listId: string, userId: string | null, type: string, payload: unknown = {}) {
  await env.DB.prepare('INSERT INTO activity (id, list_id, user_id, type, payload, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(randomId(), listId, userId, type, JSON.stringify(payload), now()).run();
  // Erweiterungen: Artikel hinzugefügt / abgehakt / wieder offen
  const ev = ({ items_added: 'list.items_added', item_done: 'list.item_checked', item_reopened: 'list.item_unchecked' } as const)[type as 'items_added'];
  if (ev) {
    const p = (payload ?? {}) as { names?: string[]; name?: string };
    emit(env, ev, { listId, ...(p.names ? { names: p.names } : {}), ...(p.name ? { name: p.name } : {}) }, listAudience(env, listId));
  }
}

const NOTIFY_TEXT: Record<string, { de: string; en: string }> = {
  going: { de: '{name} geht jetzt einkaufen.', en: '{name} is going shopping now.' },
  done: { de: '{name} hat den Einkauf erledigt.', en: '{name} has finished shopping.' },
  add_request: { de: '{name} fragt: Fehlt noch etwas auf „{list}“?', en: '{name} asks: anything missing on "{list}"?' },
  changed: { de: '{name} hat „{list}“ geändert.', en: '{name} changed "{list}".' },
  message: { de: '{name}: {message}', en: '{name}: {message}' },
};

/** Ein Satz, was aus einer Benachrichtigung geworden ist (für Toast, Kurzbefehl, Siri). */
export function notifySummary(r: { recipients: number; reachable: number; pushed: number }, lang: 'de' | 'en', list: string): string {
  const E = lang === 'en';
  const people = (n: number) => (E ? `${n} ${n === 1 ? 'person' : 'people'}` : n === 1 ? '1 Person' : `${n} Personen`);
  if (!r.recipients) return E ? `Nobody else is on “${list}” yet. Invite someone to notify them.` : `Auf „${list}“ ist sonst noch niemand. Lade jemanden ein, dann kommt die Nachricht an.`;
  if (!r.reachable) return E ? `Nobody on “${list}” has turned on notifications yet; they’ll see it in the list’s history.` : `Niemand auf „${list}“ hat Benachrichtigungen eingeschaltet. Sie sehen es im Verlauf der Liste.`;
  if (!r.pushed) return E ? 'The push service refused delivery. Check Settings → Notifications → Send test.' : 'Der Push-Dienst hat die Zustellung abgelehnt. Prüfen: Einstellungen → Benachrichtigungen → Test senden.';
  const rest = r.recipients - r.reachable;
  const head = E ? `Sent to ${people(r.reachable)}.` : `An ${people(r.reachable)} gesendet.`;
  if (!rest) return head;
  return head + (E ? ` ${people(rest)} without notifications will see it in the history.` : ` ${people(rest)} ohne Benachrichtigungen ${rest === 1 ? 'sieht' : 'sehen'} es im Verlauf.`);
}

/** Benachrichtigt alle anderen Mitglieder einer Liste (Push + Aktivitätsverlauf). */
export async function notifyMembers(env: Env, user: SessionUser, listId: string, type: keyof typeof NOTIFY_TEXT, message?: string) {
  await requireListRole(env, user.id, listId, 'viewer');
  const list = await env.DB.prepare('SELECT name FROM lists WHERE id = ?').bind(listId).first<{ name: string }>();
  const { results } = await env.DB.prepare('SELECT u.id, u.lang FROM list_members m JOIN users u ON u.id = m.user_id WHERE m.list_id = ? AND m.user_id != ?').bind(listId, user.id).all<{ id: string; lang: string }>();
  await logActivity(env, listId, user.id, `notify_${type}`, { message: message ?? null });
  await broadcast(env, listId, { type: 'notice', kind: type, by: user.id, name: user.name, message: message ?? null });
  const byLang = new Map<string, string[]>();
  for (const r of results) byLang.set(r.lang === 'en' ? 'en' : 'de', [...(byLang.get(r.lang === 'en' ? 'en' : 'de') ?? []), r.id]);
  let sent = 0;
  let devices = 0;
  for (const [lang, ids] of byLang) {
    const tpl = NOTIFY_TEXT[type][lang as 'de' | 'en'];
    const body = tpl.replace('{name}', user.name).replace('{list}', list?.name ?? '').replace('{message}', message ?? '');
    const r = await pushReport(env, ids, { title: list?.name ?? 'Kiepe', body, url: `/lists/${listId}`, tag: `list-${listId}-${type}` });
    sent += r.sent + r.inbox;
    devices += r.devices;
  }
  // reachable: Mitglieder mit mindestens einem Gerät, auf dem Benachrichtigungen an sind
  const reachable = results.length ? ((await env.DB.prepare(
    `SELECT COUNT(*) AS n FROM users u WHERE u.id IN (${results.map(() => '?').join(',')}) AND u.notify_push = 1 AND u.disabled = 0
     AND (EXISTS (SELECT 1 FROM push_subscriptions p WHERE p.user_id = u.id) OR EXISTS (SELECT 1 FROM app_logins a WHERE a.user_id = u.id))`,
  ).bind(...results.map((r) => r.id)).first<{ n: number }>())?.n ?? 0) : 0;
  const lang = user.lang === 'en' ? 'en' : 'de';
  const report = { recipients: results.length, reachable, devices, pushed: sent };
  return { ...report, message: notifySummary(report, lang, list?.name ?? '') };
}
