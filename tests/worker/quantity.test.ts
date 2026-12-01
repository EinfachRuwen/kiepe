import { describe, it, expect, beforeEach } from 'vitest';
import { createEnv, hasSqlite } from '../support/d1';
import { migrate } from '../../worker/schema';
import { addItems, createList, listDetail, stepItemQuantity } from '../../worker/lists';
import { stepSpec, specCount } from '../../shared/quantity';

const user = { id: 'u1', email: 'a@example.org', name: 'Ada', role: 'admin', lang: 'de', theme: 'system', email_verified: 1, notify_push: 0, notify_digest: 0, default_list_id: null, created_at: 0 } as const;

describe('Mengen-Stepper (stepSpec)', () => {
  it.each([
    ['', 1, '2'],
    ['', -1, ''],
    ['2', -1, ''],
    ['2', 1, '3'],
    ['3x', -1, '2x'],
    ['2 kg', -1, '1 kg'],
    ['1 kg', -1, '1 kg'],
    ['500 g', 1, '600 g'],
    ['100 g', -1, '100 g'],
    ['1,5 kg', 1, '2 kg'],
    ['1,5 kg', -1, '1 kg'],
    ['2 · bio', -1, 'bio'],
    ['3 · bio', -1, '2 · bio'],
    ['bio', 1, '2 · bio'],
    ['bio', -1, 'bio'],
  ])('stepSpec(%j, %i) = %j', (spec, delta, out) => {
    expect(stepSpec(spec, delta)).toBe(out);
  });

  it('liest die Menge vorne aus der Angabe', () => {
    expect(specCount('3 · bio')).toBe(3);
    expect(specCount('bio')).toBe(1);
    expect(specCount('0,5 l')).toBe(0.5);
  });
});

describe.skipIf(!hasSqlite)('Mengen-Stepper (Server)', () => {
  let env: any;
  let broadcasts: any[];
  let listId: string;
  beforeEach(async () => {
    ({ env, broadcasts } = createEnv());
    await migrate(env.DB);
    await env.DB.prepare("INSERT INTO users (id, email, name, password_hash, role, created_at) VALUES ('u1', 'a@example.org', 'Ada', 'x', 'admin', 0)").run();
    listId = await createList(env, { ...user }, { name: 'Einkauf' });
  });

  it('zählt relativ: zwei Tipps ergeben +2', async () => {
    const [it0] = await addItems(env, user, listId, [{ name: 'Milch' }]);
    await stepItemQuantity(env, user, listId, it0.id, 1);
    const r = await stepItemQuantity(env, user, listId, it0.id, 1);
    expect(r?.spec).toBe('3');
    expect(broadcasts.at(-1)?.type).toBe('changed');
  });

  it('ignoriert eine Wiederholung mit gleichem Idempotenz-Schlüssel', async () => {
    const [it0] = await addItems(env, user, listId, [{ name: 'Eier', spec: '6' }]);
    await stepItemQuantity(env, user, listId, it0.id, 1, { idempotencyKey: 'q1' });
    await stepItemQuantity(env, user, listId, it0.id, 1, { idempotencyKey: 'q1' });
    await stepItemQuantity(env, user, listId, it0.id, -1, { idempotencyKey: 'q2' });
    expect((await listDetail(env, user.id, listId)).items[0].spec).toBe('6');
  });

  it('geht nicht unter 1 und lehnt Gäste/Fremde ab', async () => {
    const [it0] = await addItems(env, user, listId, [{ name: 'Brot' }]);
    const r = await stepItemQuantity(env, user, listId, it0.id, -1);
    expect(r?.spec).toBe('');
    await expect(stepItemQuantity(env, { id: 'nobody', name: 'X' }, listId, it0.id, 1)).rejects.toThrow();
    await expect(stepItemQuantity(env, user, listId, 'missing', 1)).rejects.toThrow(/nicht gefunden/);
  });
});
