import { describe, it, expect } from 'vitest';
import { createEnv, hasSqlite } from '../support/d1';
import { migrate } from '../../worker/schema';
import { addItems, createList, listDetail } from '../../worker/lists';
import { previewReset, resetIcons, restoreIcons } from '../../worker/iconreset';
import { loadCatalog } from '../../worker/catalog';
import pics from '../../shared/pics.json';

const user = { id: 'u1', email: 'a@example.org', name: 'Ada', role: 'admin', lang: 'de', theme: 'system', email_verified: 1, notify_push: 0, notify_digest: 0, default_list_id: null, created_at: 0 } as const;
const classic = (i: string) => (pics as Record<string, string>)[i] ?? i;

async function setup() {
  const { env } = createEnv();
  await migrate(env.DB);
  await env.DB.prepare("INSERT INTO users (id, email, name, password_hash, role, created_at) VALUES ('u1', 'a@example.org', 'Ada', 'x', 'admin', 0), ('u2', 'b@example.org', 'Bob', 'x', 'user', 0)").run();
  const listId = await createList(env, { ...user }, { name: 'Einkauf' });
  const other = await createList(env, { ...user, id: 'u2' }, { name: 'Fremd' });
  const cat = await loadCatalog(env);
  const apple = [...cat.byId.values()].find((c) => c.id === 'aepfel') ?? [...cat.byId.values()][0];
  const guessed = cat.matcher.guessIcon('Zimtschnecken');
  const ins = (id: string, list: string, name: string, catalogId: string | null, icon: string | null, manual: number | null) =>
    env.DB.prepare("INSERT INTO list_items (id, list_id, name, norm, catalog_id, icon, icon_manual, status, position, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'open', 1, 0, 0)").bind(id, list, name, name.toLowerCase(), catalogId, icon, manual).run();
  await ins('a', listId, apple.de, apple.id, classic(apple.i), null); // alter Katalog-Artikel mit altem Klassisch-Icon
  await ins('b', listId, 'Zimtschnecken', null, classic(guessed), null); // Freitext mit altem Namens-Icon
  await ins('c', listId, 'Hammerteil', null, 'hammer', 1); // bewusst gewählt
  await ins('d', listId, 'Unklares', null, 'anchor', null); // alter Bestand, fremdes Icon
  await ins('e', listId, 'Eigenbild', null, 'ci_xyz', null); // eigenes Bild
  await ins('f', other, 'Fremd', null, classic(guessed), null); // Liste einer anderen Person
  return { env, listId, apple, guessed };
}

const icon = async (env: any, id: string) => (await env.DB.prepare('SELECT icon, icon_manual FROM list_items WHERE id = ?').bind(id).first()) as { icon: string | null; icon_manual: number | null };

describe.skipIf(!hasSqlite)('Icons zurücksetzen (Server)', () => {
  it('neue Artikel werden als automatisch vermerkt, eigene Bild-Icons als von Hand', async () => {
    const { env, listId } = await setup();
    await addItems(env, user, listId, [{ name: 'Brot' }]);
    const d = await listDetail(env, 'u1', listId);
    expect(d.items.find((i) => i.name === 'Brot')!.iconManual).toBe(0);
  });

  it('Vorschau zählt auto, von Hand und unsicher getrennt und nur eigene Listen', async () => {
    const { env } = await setup();
    expect(await previewReset(env, 'u1')).toMatchObject({ auto: 2, manual: 2, uncertain: 1, total: 5, changeable: 2 });
  });

  it('Standard-Reset ändert nur eindeutig automatische Artikel, von Hand gewählte und unsichere bleiben', async () => {
    const { env, apple, guessed } = await setup();
    const r = await resetIcons(env, 'u1', {});
    expect(r.changed).toBe(2);
    expect(await icon(env, 'a')).toEqual({ icon: apple.i, icon_manual: 0 });
    expect(await icon(env, 'b')).toEqual({ icon: guessed, icon_manual: 0 });
    expect((await icon(env, 'c')).icon).toBe('hammer');
    expect((await icon(env, 'd')).icon).toBe('anchor');
    expect((await icon(env, 'e')).icon).toBe('ci_xyz');
    expect((await icon(env, 'f')).icon).toBe(classic(guessed)); // fremde Liste unberührt
  });

  it('unsicheren Bestand setzt nur zurück, wer es ausdrücklich verlangt', async () => {
    const { env } = await setup();
    const r = await resetIcons(env, 'u1', { includeUncertain: true });
    expect(r.changed).toBe(3);
    expect((await icon(env, 'd')).icon_manual).toBe(0);
    expect((await icon(env, 'c')).icon).toBe('hammer');
  });

  it('einzelner Artikel: von Hand gewähltes Icon wird nur mit ausdrücklicher Freigabe zurückgesetzt', async () => {
    const { env } = await setup();
    expect((await resetIcons(env, 'u1', { itemIds: ['c'] })).changed).toBe(0);
    expect((await resetIcons(env, 'u1', { itemIds: ['c'], includeManual: true })).changed).toBe(1);
    expect((await icon(env, 'c')).icon_manual).toBe(0);
  });

  it('Rückgängig stellt Icon und Vermerk wieder her', async () => {
    const { env, guessed } = await setup();
    const r = await resetIcons(env, 'u1', { includeUncertain: true });
    expect(await restoreIcons(env, 'u1', r.backup)).toBe(3);
    expect(await icon(env, 'b')).toEqual({ icon: classic(guessed), icon_manual: null });
    expect(await icon(env, 'd')).toEqual({ icon: 'anchor', icon_manual: null });
  });

  it('Wiederherstellen und Zurücksetzen fassen fremde Artikel nicht an', async () => {
    const { env } = await setup();
    expect((await resetIcons(env, 'u1', { itemIds: ['f'], includeManual: true, includeUncertain: true })).changed).toBe(0);
    expect(await restoreIcons(env, 'u1', [{ id: 'f', icon: 'x', iconManual: 1 }])).toBe(0);
  });

  it('zweiter Reset ändert nichts mehr', async () => {
    const { env } = await setup();
    await resetIcons(env, 'u1', {});
    expect((await resetIcons(env, 'u1', {})).changed).toBe(0);
  });
});
