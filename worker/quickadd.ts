import type { Env, SessionUser } from './env';
import { addItems, listsForUser, type Actor } from './lists';
import { loadCatalog } from './catalog';
import { parseInput } from '../shared/parser';
import { collectEntries, quickAddMessage, resolveListRef } from '../shared/quickadd';
import { HttpError } from './util';

/** Schnell hinzufügen für Siri, Kurzbefehle und die App (POST /api/add). */
export async function quickAdd(env: Env, user: SessionUser, actor: Actor, input: { list?: unknown; text?: unknown; items?: unknown; item?: unknown }, opts: { idempotencyKey?: string; source?: string } = {}) {
  const raw = collectEntries(input);
  if (!raw) throw new HttpError(400, 'empty', user.lang === 'en' ? 'No items given' : 'Keine Artikel angegeben');
  const lists = await listsForUser(env, user.id);
  const list = resolveListRef(lists, typeof input.list === 'string' ? input.list : null, user.default_list_id);
  if (!list) throw new HttpError(404, 'list_not_found', user.lang === 'en' ? `No list named “${String(input.list ?? '')}”` : `Keine Liste „${String(input.list ?? '')}“ gefunden`);
  const { matcher } = await loadCatalog(env);
  const parsed = parseInput(raw, matcher).slice(0, 100);
  const added = await addItems(env, actor, list.id, parsed.map((p) => ({ name: p.name, catalogId: p.item?.id ?? null, icon: p.item?.i ?? p.hint?.i ?? null, category: p.item?.c ?? p.hint?.c ?? null, spec: p.spec })), opts.source ?? 'shortcut', { idempotencyKey: opts.idempotencyKey });
  const names = added.map((i) => (i.spec ? `${i.spec} ${i.name}` : i.name));
  return { list: { id: list.id, name: list.name }, added, message: quickAddMessage(names, list.name, user.lang) };
}
