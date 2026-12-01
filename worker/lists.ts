import type { Env, SessionUser } from './env';
import { requireListRole, type ListRole } from './db';
import { HttpError, now, randomId } from './util';
import { broadcast } from './hub';
import { pushToUsers } from './push';
import { loadCatalog } from './catalog';
import { normalize } from '../shared/normalize';

export interface ListRow {
  id: string; name: string; owner_id: string; kind: string; theme: string; icon: string; sort_mode: string;
  section_order: string; store_id: string | null; budget_cents: number | null; currency: string; archived: number;
  created_at: number; updated_at: number;
}
export interface ItemRow {
  id: string; list_id: string; name: string; catalog_id: string | null; icon: string | null; category: string | null;
  spec: string; photo_id: string | null; status: 'open' | 'done'; price_cents: number | null; stock: number | null;
  due_date: string | null; recur_days: number | null; position: number; added_by: string | null; done_by: string | null;
  created_at: number; updated_at: number; done_at: number | null;
}

export interface NewItem {
  name: string; catalogId?: string | null; icon?: string | null; category?: string | null; spec?: string;
  priceCents?: number | null; dueDate?: string | null; recurDays?: number | null; photoId?: string | null; stock?: number | null;
}

const RECENT_LIMIT = 60;

export async function listsForUser(env: Env, userId: string) {
  const { results } = await env.DB.prepare(
    `SELECT l.*, m.role, m.position,
      (SELECT COUNT(*) FROM list_items i WHERE i.list_id = l.id AND i.status = 'open' AND (i.due_date IS NULL OR i.due_date <= date('now'))) AS open_count,
      (SELECT COUNT(*) FROM list_members mm WHERE mm.list_id = l.id) AS member_count
     FROM lists l JOIN list_members m ON m.list_id = l.id WHERE m.user_id = ? AND l.archived = 0 ORDER BY m.position, l.created_at`,
  ).bind(userId).all<ListRow & { role: ListRole; position: number; open_count: number; member_count: number }>();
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
    id: i.id, name: i.name, catalogId: i.catalog_id, icon: i.icon, category: i.category, spec: i.spec, photoId: i.photo_id,
    status: i.status, priceCents: i.price_cents, stock: i.stock, dueDate: i.due_date, recurDays: i.recur_days,
    position: i.position, addedBy: i.added_by, doneBy: i.done_by, createdAt: i.created_at, updatedAt: i.updated_at, doneAt: i.done_at,
  };
}

export async function listDetail(env: Env, userId: string, listId: string) {
  const role = await requireListRole(env, userId, listId, 'viewer');
  const list = await env.DB.prepare('SELECT * FROM lists WHERE id = ?').bind(listId).first<ListRow>();
  if (!list) throw new HttpError(404, 'not_found', 'Liste nicht gefunden');
  const [items, members, store] = await Promise.all([
    env.DB.prepare('SELECT * FROM list_items WHERE list_id = ? ORDER BY status, position, updated_at DESC').bind(listId).all<ItemRow>(),
    env.DB.prepare('SELECT u.id, u.name, u.email, m.role, m.joined_at FROM list_members m JOIN users u ON u.id = m.user_id WHERE m.list_id = ? ORDER BY m.joined_at').bind(listId).all<{ id: string; name: string; email: string; role: string; joined_at: number }>(),
    list.store_id ? env.DB.prepare('SELECT id, name, section_order FROM stores WHERE id = ?').bind(list.store_id).first<{ id: string; name: string; section_order: string }>() : null,
  ]);
  return {
    list: { ...serializeList({ ...list, role }), store: store ? { id: store.id, name: store.name, sectionOrder: JSON.parse(store.section_order) } : null },
    items: items.results.map(serializeItem),
    members: members.results.map((m) => ({ id: m.id, name: m.name, email: m.email, role: m.role, joinedAt: m.joined_at })),
  };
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
  return id;
}

/** Fügt Artikel hinzu. Gleichnamige Artikel werden reaktiviert statt doppelt angelegt. */
export async function addItems(env: Env, user: SessionUser, listId: string, items: NewItem[], source = 'app') {
  await requireListRole(env, user.id, listId, 'editor');
  const catalog = await loadCatalog(env);
  const t = now();
  const { results: existing } = await env.DB.prepare('SELECT * FROM list_items WHERE list_id = ?').bind(listId).all<ItemRow>();
  const byName = new Map(existing.map((e) => [normalize(e.name), e]));
  const stmts: D1PreparedStatement[] = [];
  const touched: string[] = [];
  let pos = existing.reduce((m, e) => Math.max(m, e.position), 0);
  for (const it of items) {
    const name = it.name.trim().slice(0, 120);
    if (!name) continue;
    const cat = it.catalogId ? catalog.byId.get(it.catalogId) : undefined;
    const icon = it.icon ?? cat?.i ?? catalog.matcher.guessIcon(name);
    const category = it.category ?? cat?.c ?? (catalog.matcher.best(name, 0.7)?.item.c ?? 'other');
    const ex = byName.get(normalize(name));
    if (ex && ex.status === 'open' && ex.spec && it.spec && ex.spec !== it.spec && (source === 'recipe' || source === 'template')) {
      // Artikel steht schon drauf: Angaben zusammenführen statt überschreiben
      it.spec = `${ex.spec} + ${it.spec}`.slice(0, 200);
    }
    if (ex) {
      stmts.push(env.DB.prepare(
        `UPDATE list_items SET status = 'open', spec = ?, icon = COALESCE(?, icon), category = COALESCE(?, category), catalog_id = COALESCE(?, catalog_id),
         price_cents = COALESCE(?, price_cents), due_date = ?, recur_days = COALESCE(?, recur_days), photo_id = COALESCE(?, photo_id), stock = COALESCE(?, stock),
         added_by = ?, updated_at = ?, done_at = NULL, done_by = NULL WHERE id = ?`,
      ).bind(it.spec ?? ex.spec ?? '', it.icon ?? null, it.category ?? null, it.catalogId ?? null, it.priceCents ?? null, it.dueDate ?? null, it.recurDays ?? null, it.photoId ?? null, it.stock ?? null, user.id, t, ex.id));
      touched.push(ex.id);
    } else {
      const id = randomId();
      stmts.push(env.DB.prepare(
        `INSERT INTO list_items (id, list_id, name, catalog_id, icon, category, spec, photo_id, status, price_cents, stock, due_date, recur_days, position, added_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(id, listId, name, it.catalogId ?? null, icon, category, it.spec ?? '', it.photoId ?? null, it.priceCents ?? null, it.stock ?? null, it.dueDate ?? null, it.recurDays ?? null, ++pos, user.id, t, t));
      byName.set(normalize(name), { id } as ItemRow);
      touched.push(id);
    }
  }
  if (!stmts.length) return [];
  stmts.push(env.DB.prepare('UPDATE lists SET updated_at = ? WHERE id = ?').bind(t, listId));
  await env.DB.batch(stmts);
  await logActivity(env, listId, user.id, 'items_added', { names: items.map((i) => i.name).slice(0, 20), source });
  await broadcast(env, listId, { type: 'changed', by: user.id });
  const placeholders = touched.map(() => '?').join(',');
  const { results } = await env.DB.prepare(`SELECT * FROM list_items WHERE id IN (${placeholders})`).bind(...touched).all<ItemRow>();
  return results.map(serializeItem);
}

/** Abhaken (gekauft) oder zurück auf die Liste. Gekaufte Artikel landen in "Zuletzt verwendet". */
export async function setItemStatus(env: Env, user: SessionUser, listId: string, itemId: string, status: 'open' | 'done') {
  await requireListRole(env, user.id, listId, 'editor');
  const item = await env.DB.prepare('SELECT * FROM list_items WHERE id = ? AND list_id = ?').bind(itemId, listId).first<ItemRow>();
  if (!item) throw new HttpError(404, 'not_found', 'Artikel nicht gefunden');
  const t = now();
  const stmts: D1PreparedStatement[] = [];
  if (status === 'done') {
    if (item.recur_days && item.recur_days > 0) {
      // wiederkehrend: bleibt offen, wird aber erst wieder fällig
      const due = new Date(t + item.recur_days * 864e5).toISOString().slice(0, 10);
      stmts.push(env.DB.prepare('UPDATE list_items SET due_date = ?, updated_at = ?, done_at = ?, done_by = ? WHERE id = ?').bind(due, t, t, user.id, itemId));
    } else {
      stmts.push(env.DB.prepare("UPDATE list_items SET status = 'done', updated_at = ?, done_at = ?, done_by = ? WHERE id = ?").bind(t, t, user.id, itemId));
    }
    stmts.push(env.DB.prepare('INSERT INTO purchases (id, list_id, user_id, name, catalog_id, category, spec, price_cents, purchased_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(randomId(), listId, user.id, item.name, item.catalog_id, item.category, item.spec, item.price_cents, t));
  } else {
    stmts.push(env.DB.prepare("UPDATE list_items SET status = 'open', updated_at = ?, done_at = NULL, done_by = NULL, added_by = ? WHERE id = ?").bind(t, user.id, itemId));
  }
  stmts.push(env.DB.prepare('UPDATE lists SET updated_at = ? WHERE id = ?').bind(t, listId));
  await env.DB.batch(stmts);
  await pruneRecent(env, listId);
  await logActivity(env, listId, user.id, status === 'done' ? 'item_done' : 'item_reopened', { name: item.name });
  await broadcast(env, listId, { type: 'changed', by: user.id });
}

async function pruneRecent(env: Env, listId: string) {
  await env.DB.prepare(
    `DELETE FROM list_items WHERE list_id = ? AND status = 'done' AND id NOT IN (SELECT id FROM list_items WHERE list_id = ? AND status = 'done' ORDER BY done_at DESC LIMIT ${RECENT_LIMIT})`,
  ).bind(listId, listId).run();
}

export async function deleteItem(env: Env, user: SessionUser, listId: string, itemId: string) {
  await requireListRole(env, user.id, listId, 'editor');
  const r = await env.DB.prepare('DELETE FROM list_items WHERE id = ? AND list_id = ?').bind(itemId, listId).run();
  if (!r.meta.changes) throw new HttpError(404, 'not_found', 'Artikel nicht gefunden');
  await broadcast(env, listId, { type: 'changed', by: user.id });
}

export async function logActivity(env: Env, listId: string, userId: string | null, type: string, payload: unknown = {}) {
  await env.DB.prepare('INSERT INTO activity (id, list_id, user_id, type, payload, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(randomId(), listId, userId, type, JSON.stringify(payload), now()).run();
}

const NOTIFY_TEXT: Record<string, { de: string; en: string }> = {
  going: { de: '{name} geht jetzt einkaufen.', en: '{name} is going shopping now.' },
  done: { de: '{name} hat den Einkauf erledigt.', en: '{name} has finished shopping.' },
  add_request: { de: '{name} fragt: Fehlt noch etwas auf „{list}“?', en: '{name} asks: anything missing on "{list}"?' },
  changed: { de: '{name} hat „{list}“ geändert.', en: '{name} changed "{list}".' },
  message: { de: '{name}: {message}', en: '{name}: {message}' },
};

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
  for (const [lang, ids] of byLang) {
    const tpl = NOTIFY_TEXT[type][lang as 'de' | 'en'];
    const body = tpl.replace('{name}', user.name).replace('{list}', list?.name ?? '').replace('{message}', message ?? '');
    sent += await pushToUsers(env, ids, { title: list?.name ?? 'Kiepe', body, url: `/lists/${listId}`, tag: `list-${listId}` });
  }
  return { recipients: results.length, pushed: sent };
}
