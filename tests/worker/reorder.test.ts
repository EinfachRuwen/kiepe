import { describe, it, expect, beforeEach } from 'vitest';
import { createEnv, hasSqlite } from '../support/d1';
import { migrate } from '../../worker/schema';
import { addItems, createList, listDetail, reorderItems } from '../../worker/lists';

const user = { id: 'u1', email: 'a@example.org', name: 'Ada', role: 'admin', lang: 'de', theme: 'system', email_verified: 1, notify_push: 0, notify_digest: 0, default_list_id: null, created_at: 0 } as const;

describe.skipIf(!hasSqlite)('Drag & Drop (Server)', () => {
  let env: any;
  let broadcasts: any[];
  let listId: string;
  let otherList: string;
  beforeEach(async () => {
    ({ env, broadcasts } = createEnv());
    await migrate(env.DB);
    await env.DB.prepare("INSERT INTO users (id, email, name, password_hash, role, created_at) VALUES ('u1', 'a@example.org', 'Ada', 'x', 'admin', 0)").run();
    listId = await createList(env, { ...user }, { name: 'Einkauf' });
    otherList = await createList(env, { ...user, default_list_id: listId }, { name: 'Andere' });
  });

  it('speichert die neue Reihenfolge, meldet sie live und hängt neue Artikel hinten an', async () => {
    const items = await addItems(env, user, listId, [{ name: 'Milch' }, { name: 'Brot' }, { name: 'Eier' }]);
    const id = (n: string) => items.find((i) => i.name === n)!.id;
    const before = broadcasts.length;
    await reorderItems(env, user, listId, [id('Eier'), id('Milch'), id('Brot')]);
    expect(broadcasts.length).toBe(before + 1);
    await addItems(env, user, listId, [{ name: 'Käse' }]);
    const d = await listDetail(env, user.id, listId);
    expect(d.items.sort((a, b) => a.position - b.position).map((i) => i.name)).toEqual(['Eier', 'Milch', 'Brot', 'Käse']);
  });

  it('ändert keine Artikel anderer Listen und lehnt Fremde ab', async () => {
    const [mine] = await addItems(env, user, listId, [{ name: 'Milch' }]);
    const [other] = await addItems(env, user, otherList, [{ name: 'Brot' }]);
    await reorderItems(env, user, listId, [other.id, mine.id]);
    const o = await env.DB.prepare('SELECT position FROM list_items WHERE id = ?').bind(other.id).first();
    expect(o.position).toBe(other.position);
    await expect(reorderItems(env, { id: 'fremd', name: 'X' }, listId, [mine.id])).rejects.toThrow();
  });
});
