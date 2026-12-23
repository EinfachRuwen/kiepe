import { describe, it, expect, beforeEach } from 'vitest';
import { createEnv, hasSqlite } from '../support/d1';
import { migrate, MIGRATIONS, splitStatements } from '../../worker/schema';
import { addItems, createList, listDetail, planRepair, setItemStatus, type ItemRow } from '../../worker/lists';
import { mergeItems, findOpen } from '../../web/src/lib/merge';
import { bumpSpec } from '../../shared/quantity';
import m0001 from '../../migrations/0001_init.sql';

const user = { id: 'u1', email: 'a@example.org', name: 'Ada', role: 'admin', lang: 'de', theme: 'system', email_verified: 1, notify_push: 0, notify_digest: 0, default_list_id: null, created_at: 0 } as const;

async function setup() {
  const { env, broadcasts } = createEnv();
  await migrate(env.DB);
  await env.DB.prepare("INSERT INTO users (id, email, name, password_hash, role, created_at) VALUES ('u1', 'a@example.org', 'Ada', 'x', 'admin', 0)").run();
  const listId = await createList(env, { ...user }, { name: 'action' });
  return { env, broadcasts, listId };
}

describe.skipIf(!hasSqlite)('Doppelte Artikel (Server)', () => {
  let ctx: Awaited<ReturnType<typeof setup>>;
  beforeEach(async () => { ctx = await setup(); });

  it('legt „Snackbox“ bei zweimaligem Hinzufügen nur einmal an', async () => {
    const { env, listId } = ctx;
    await addItems(env, user, listId, [{ name: 'Snackbox' }]);
    await addItems(env, user, listId, [{ name: 'snackbox ' }]);
    const d = await listDetail(env, user.id, listId);
    expect(d.items.filter((i) => i.name.toLowerCase().startsWith('snackbox'))).toHaveLength(1);
  });

  it('übersteht gleichzeitige Anfragen (Race Condition) dank UNIQUE-Index und UPSERT', async () => {
    const { env, listId } = ctx;
    await Promise.all([
      addItems(env, user, listId, [{ name: 'Snackbox' }]),
      addItems(env, user, listId, [{ name: 'Snackbox' }]),
      addItems(env, user, listId, [{ name: 'SNACKBOX', spec: '2' }]),
    ]);
    const d = await listDetail(env, user.id, listId);
    expect(d.items).toHaveLength(1);
    expect(d.items[0].status).toBe('open');
  });

  it('ignoriert eine Wiederholung mit gleichem Idempotenz-Schlüssel', async () => {
    const { env, listId, broadcasts } = ctx;
    await addItems(env, user, listId, [{ name: 'Milch', spec: '1 l' }], 'app', { idempotencyKey: 'k1' });
    const before = broadcasts.length;
    const again = await addItems(env, user, listId, [{ name: 'Milch', spec: '1 l' }], 'app', { idempotencyKey: 'k1' });
    expect(again).toHaveLength(1);
    expect(broadcasts.length).toBe(before); // nichts geändert, nichts gesendet
    const d = await listDetail(env, user.id, listId);
    expect(d.items).toHaveLength(1);
  });

  it('fasst denselben Artikel innerhalb einer Anfrage zusammen', async () => {
    const { env, listId } = ctx;
    await addItems(env, user, listId, [{ name: 'Äpfel' }, { name: 'aepfel', spec: '1 kg' }]);
    const d = await listDetail(env, user.id, listId);
    expect(d.items).toHaveLength(1);
    expect(d.items[0].spec).toBe('1 kg');
  });

  it('behält die Menge, wenn ein offener Artikel ohne Angabe erneut hinzugefügt wird', async () => {
    const { env, listId } = ctx;
    await addItems(env, user, listId, [{ name: 'Kartoffeln', spec: '2 kg' }]);
    await addItems(env, user, listId, [{ name: 'Kartoffeln', spec: '' }]);
    expect((await listDetail(env, user.id, listId)).items[0].spec).toBe('2 kg');
  });

  it('bucht einen doppelt gesendeten Kauf nur einmal in den Verlauf', async () => {
    const { env, listId } = ctx;
    const [it] = await addItems(env, user, listId, [{ name: 'Brot' }]);
    await setItemStatus(env, user, listId, it.id, 'done');
    await setItemStatus(env, user, listId, it.id, 'done');
    const p = await env.DB.prepare('SELECT COUNT(*) AS n FROM purchases WHERE list_id = ?').bind(listId).first();
    expect(p.n).toBe(1);
    // abgehakt und wieder hinzugefügt: derselbe Artikel wird reaktiviert
    await addItems(env, user, listId, [{ name: 'Brot' }]);
    const d = await listDetail(env, user.id, listId);
    expect(d.items).toHaveLength(1);
    expect(d.items[0].status).toBe('open');
  });

  it('sendet beim Echo die Tab-Kennung mit', async () => {
    const { env, listId, broadcasts } = ctx;
    await addItems(env, { ...user, clientId: 'tab-a' }, listId, [{ name: 'Tee' }]);
    expect(broadcasts.at(-1)).toMatchObject({ type: 'changed', by: 'u1', client: 'tab-a' });
  });
});

describe.skipIf(!hasSqlite)('Migration 0002 und Reparatur bestehender Doppel', () => {
  it('migriert eine bestehende 0001-Datenbank und führt vorhandene Doppel zusammen', async () => {
    const { env } = createEnv();
    await env.DB.batch(splitStatements(m0001).map((s) => env.DB.prepare(s)));
    await env.DB.prepare("INSERT INTO users (id, email, name, password_hash, created_at) VALUES ('u1', 'a@example.org', 'Ada', 'x', 0)").run();
    await env.DB.prepare("INSERT INTO lists (id, name, owner_id, created_at, updated_at) VALUES ('l1', 'action', 'u1', 0, 0)").run();
    await env.DB.prepare("INSERT INTO list_members (list_id, user_id, role, joined_at) VALUES ('l1', 'u1', 'owner', 0)").run();
    for (const [id, t, spec] of [['a', 1, ''], ['b', 2, '3 Stück']] as const) {
      await env.DB.prepare("INSERT INTO list_items (id, list_id, name, spec, status, created_at, updated_at) VALUES (?, 'l1', 'Snackbox', ?, 'open', ?, ?)").bind(id, spec, t, t).run();
    }
    const ran = await migrate(env.DB);
    expect(ran).toEqual(['0002_gastlinks_und_duplikatschutz.sql', '0003_laden_reihenfolge_lernen.sql', '0004_eigene_icons.sql', '0005_icon_manuell.sql', '0006_kochbuecher.sql', '0007_rezepte_haushalt.sql', '0008_rezept_in_mehreren_kochbuechern.sql', '0009_einladungen_in_der_app.sql', '0010_ki_bilder.sql', '0011_einladungen_einheitlich.sql', '0012_indizes.sql', '0013_preise.sql', '0014_fehler_und_kaufhistorie.sql', '0015_einstieg_erneut.sql', '0016_erweiterungen.sql', '0017_einkaeufe.sql', '0018_artikel_und_produkte.sql', '0019_app_anmeldung.sql']);
    const d = await listDetail(env, 'u1', 'l1');
    expect(d.items).toHaveLength(1);
    expect(d.items[0].spec).toBe('3 Stück');
    const booked = await env.DB.prepare('SELECT name FROM d1_migrations ORDER BY id').all();
    expect(booked.results.map((r: any) => r.name)).toEqual(MIGRATIONS.map((m) => m.name));
    expect(await migrate(env.DB)).toEqual([]); // zweiter Lauf: nichts zu tun
  });

  it('planRepair bevorzugt offene Artikel und ergänzt leere Angaben', () => {
    const row = (id: string, status: 'open' | 'done', t: number, spec = ''): ItemRow => ({ id, list_id: 'l', name: 'Milch', catalog_id: null, icon: null, category: null, spec, photo_id: null, status, price_cents: null, stock: null, due_date: null, recur_days: null, position: 0, added_by: null, done_by: null, created_at: t, updated_at: t, done_at: null, norm: null });
    const plan = planRepair([row('x', 'done', 9, '2 l'), row('y', 'open', 1)]);
    expect(plan.remove).toEqual(['x']);
    expect(plan.rows[0]).toMatchObject({ id: 'y', norm: 'milch', spec: '2 l' });
  });
});

describe('Abgleich im Client', () => {
  const it0 = (id: string, name: string, status = 'open', updatedAt = 0) => ({ id, name, status, updatedAt });

  it('ersetzt den optimistischen tmp-Eintrag durch den Server-Artikel', () => {
    const merged = mergeItems([it0('srv1', 'Snackbox')], [it0('tmp-1', 'Snackbox')], new Set(['snackbox']));
    expect(merged.map((i) => i.id)).toEqual(['srv1']);
  });

  it('behält tmp-Einträge nur, solange sie unterwegs sind', () => {
    expect(mergeItems([], [it0('tmp-1', 'Tee')], new Set(['tee'])).map((i) => i.id)).toEqual(['tmp-1']);
    expect(mergeItems([], [it0('tmp-1', 'Tee')], new Set())).toEqual([]);
  });

  it('entfernt doppelte Server-Einträge (gleiche ID oder gleicher Name)', () => {
    const merged = mergeItems([it0('a', 'Snackbox', 'done', 5), it0('b', 'snackbox', 'open', 1), it0('b', 'snackbox', 'open', 1)], undefined, new Set());
    expect(merged.map((i) => i.id)).toEqual(['b']);
  });

  it('findet offene Artikel unabhängig von Schreibweise, aber nicht geplante', () => {
    const items = [{ ...it0('a', 'Äpfel'), dueDate: null }, { ...it0('b', 'Brot'), dueDate: '2999-01-01' }];
    expect(findOpen(items, 'aepfel')?.id).toBe('a');
    expect(findOpen(items, 'brot')).toBeUndefined();
  });
});

describe('Menge +1', () => {
  it.each([
    ['', '2'], ['3', '4'], ['2x', '3x'], ['2 kg', '3 kg'], ['0,5 l', '1,5 l'], ['1.5 kg', '2.5 kg'], ['bio', '2 · bio'],
  ])('%s → %s', (a, b) => expect(bumpSpec(a)).toBe(b));
});

describe.skipIf(!hasSqlite)('Konto löschen', () => {
  it('übergibt gemeinsame Listen statt sie per CASCADE mitzulöschen', async () => {
    const { env } = createEnv();
    await migrate(env.DB);
    const { transferOwnedLists } = await import('../../worker/lists');
    await env.DB.prepare("INSERT INTO users (id, email, name, password_hash, created_at) VALUES ('u1', 'a@x', 'Ada', 'x', 0), ('u2', 'b@x', 'Bo', 'x', 0)").run();
    const shared = await createList(env, { ...user }, { name: 'WG' });
    const own = await createList(env, { ...user }, { name: 'Privat' });
    await env.DB.prepare("INSERT INTO list_members (list_id, user_id, role, joined_at) VALUES (?, 'u2', 'editor', 1)").bind(shared).run();
    await transferOwnedLists(env, 'u1');
    await env.DB.prepare("DELETE FROM users WHERE id = 'u1'").run();
    const lists = await env.DB.prepare('SELECT id, owner_id FROM lists').all();
    expect(lists.results).toEqual([{ id: shared, owner_id: 'u2' }]);
    expect(own).toBeTruthy();
  });
});
