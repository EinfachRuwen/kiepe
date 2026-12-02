import { describe, it, expect, beforeEach } from 'vitest';
import { createEnv, hasSqlite } from '../support/d1';
import { migrate } from '../../worker/schema';
import { createList } from '../../worker/lists';
import { hashPassword } from '../../worker/crypto';
import { sha256 } from '../../worker/util';
import { emailProvider, resendKey } from '../../worker/email';
import { getSettings } from '../../worker/db';
import worker from '../../worker/index';

const ctx = { waitUntil: () => undefined, passThroughOnException: () => undefined } as any;
const PW = 'richtig-langes-passwort';

async function setup() {
  const { env } = createEnv();
  await migrate(env.DB);
  const hash = await hashPassword(PW);
  const add = (id: string, email: string, name: string, role = 'user', verified = 1) =>
    env.DB.prepare('INSERT INTO users (id, email, name, password_hash, role, email_verified, created_at) VALUES (?, ?, ?, ?, ?, ?, 0)').bind(id, email, name, hash, role, verified).run();
  await add('ruwen', 'ruwen@example.org', 'Ruwen', 'admin');
  await add('nikita', 'nikita@example.org', 'Nikita');
  await add('zoe', 'zoe@example.org', 'Zoë', 'user', 0);
  const ruwen = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind('ruwen').first();
  const listA = await createList(env, ruwen, { name: 'Einkauf' });
  const listB = await createList(env, ruwen, { name: 'Drogerie' });
  const sessions: Record<string, string> = {};
  const login = async (userId: string) => {
    const token = `sess-${userId}`;
    await env.DB.prepare('INSERT INTO sessions (id, user_id, csrf, created_at, expires_at) VALUES (?, ?, ?, 0, ?)').bind(await sha256(token), userId, `c-${userId}`, Date.now() + 1e7).run();
    sessions[userId] = token;
  };
  /** Anfrage als angemeldete Person (Cookie + CSRF) oder ohne Anmeldung (as = undefined). */
  const call = (path: string, init: RequestInit & { as?: string; json?: unknown } = {}) => {
    const headers = new Headers(init.headers);
    if (init.as) { headers.set('cookie', `kiepe_session=${sessions[init.as]}`); headers.set('x-csrf-token', `c-${init.as}`); }
    if (init.json !== undefined) headers.set('content-type', 'application/json');
    return worker.fetch(new Request(`https://kiepe.example${path}`, { ...init, headers, body: init.json !== undefined ? JSON.stringify(init.json) : init.body }), env, ctx);
  };
  await login('ruwen');
  await login('nikita');
  await login('zoe');
  return { env, listA, listB, call };
}

const isMember = async (env: any, listId: string, userId: string) => !!(await env.DB.prepare('SELECT 1 FROM list_members WHERE list_id = ? AND user_id = ?').bind(listId, userId).first());

describe.skipIf(!hasSqlite)('Einladungen', () => {
  let s: Awaited<ReturnType<typeof setup>>;
  beforeEach(async () => { s = await setup(); });

  it('nimmt die Einladung bei der Anmeldung mit an (privater Modus: zweite Liste, schon ein Konto)', async () => {
    // erste Liste: per Link beigetreten
    const l1: any = await (await s.call(`/api/lists/${s.listA}/invite`, { method: 'POST', as: 'ruwen', json: {} })).json();
    expect((await s.call(`/api/invites/${l1.code}/accept`, { method: 'POST', as: 'nikita', json: {} })).status).toBe(200);
    expect(await isMember(s.env, s.listA, 'nikita')).toBe(true);
    // zweite Liste: Link öffnen, ohne Sitzung anmelden – der Server nimmt die Einladung gleich an
    const l2: any = await (await s.call(`/api/lists/${s.listB}/invite`, { method: 'POST', as: 'ruwen', json: {} })).json();
    const r = await s.call('/api/auth/login', { method: 'POST', json: { email: 'nikita@example.org', password: PW, invite: l2.code } });
    expect(r.status).toBe(200);
    const body: any = await r.json();
    expect(body.invite).toMatchObject({ listId: s.listB, kind: 'list', path: `/lists/${s.listB}` });
    expect(await isMember(s.env, s.listB, 'nikita')).toBe(true);
    const act = await s.env.DB.prepare("SELECT COUNT(*) AS n FROM activity WHERE list_id = ? AND type = 'member_joined'").bind(s.listB).first();
    expect(act.n).toBe(1);
  });

  it('meldet trotz ungültiger Einladung an und nennt den Grund', async () => {
    const r = await s.call('/api/auth/login', { method: 'POST', json: { email: 'nikita@example.org', password: PW, invite: 'gibtsnicht' } });
    expect(r.status).toBe(200);
    const body: any = await r.json();
    expect(body.csrf).toBeTruthy();
    expect(body.invite.error).toBe('invalid_invite');
  });

  it('zeigt Einladungen an bestehende Konten in der App, statt sie ungefragt hinzuzufügen', async () => {
    const r: any = await (await s.call(`/api/lists/${s.listB}/invite`, { method: 'POST', as: 'ruwen', json: { email: 'Nikita@Example.org' } })).json();
    expect(r.invited).toBe(true);
    expect(r.name).toBe('Nikita');
    expect(await isMember(s.env, s.listB, 'nikita')).toBe(false);
    // doppelt einladen frischt nur auf
    await s.call(`/api/lists/${s.listB}/invite`, { method: 'POST', as: 'ruwen', json: { email: 'nikita@example.org' } });
    const inbox: any = await (await s.call('/api/invitations', { as: 'nikita' })).json();
    expect(inbox.invitations).toHaveLength(1);
    expect(inbox.invitations[0]).toMatchObject({ listId: s.listB, listName: 'Drogerie', inviter: 'Ruwen' });
    // andere sehen sie nicht und können sie nicht annehmen
    expect(((await (await s.call('/api/invitations', { as: 'zoe' })).json()) as any).invitations).toHaveLength(0);
    expect((await s.call(`/api/invitations/${inbox.invitations[0].id}/accept`, { method: 'POST', as: 'zoe', json: {} })).status).toBe(404);
    // Besitzer sieht die offene Einladung
    const pending: any = await (await s.call(`/api/lists/${s.listB}/invites`, { as: 'ruwen' })).json();
    expect(pending.invites[0]).toMatchObject({ name: 'Nikita', declined: false });
    const acc: any = await (await s.call(`/api/invitations/${inbox.invitations[0].id}/accept`, { method: 'POST', as: 'nikita', json: {} })).json();
    expect(acc.listId).toBe(s.listB);
    expect(await isMember(s.env, s.listB, 'nikita')).toBe(true);
    expect(((await (await s.call('/api/invitations', { as: 'nikita' })).json()) as any).invitations).toHaveLength(0);
    expect(((await (await s.call(`/api/lists/${s.listB}/invites`, { as: 'ruwen' })).json()) as any).invites).toHaveLength(0);
    // schon Mitglied: keine neue Einladung
    const again: any = await (await s.call(`/api/lists/${s.listB}/invite`, { method: 'POST', as: 'ruwen', json: { email: 'nikita@example.org' } })).json();
    expect(again.alreadyMember).toBe(true);
  });

  it('lässt Einladungen ablehnen', async () => {
    await s.call(`/api/lists/${s.listA}/invite`, { method: 'POST', as: 'ruwen', json: { email: 'nikita@example.org' } });
    const inbox: any = await (await s.call('/api/invitations', { as: 'nikita' })).json();
    expect((await s.call(`/api/invitations/${inbox.invitations[0].id}/decline`, { method: 'POST', as: 'nikita', json: {} })).status).toBe(200);
    expect(((await (await s.call('/api/invitations', { as: 'nikita' })).json()) as any).invitations).toHaveLength(0);
    expect(await isMember(s.env, s.listA, 'nikita')).toBe(false);
    const pending: any = await (await s.call(`/api/lists/${s.listA}/invites`, { as: 'ruwen' })).json();
    expect(pending.invites[0].declined).toBe(true);
  });

  it('zeigt Einladungen an eine bloße E-Mail-Adresse erst nach bestätigter Adresse', async () => {
    // Einladung an eine Adresse, zu der es noch kein Konto gab
    await s.call(`/api/lists/${s.listA}/invite`, { method: 'POST', as: 'ruwen', json: { email: 'neu@example.org' } });
    await s.env.DB.prepare("UPDATE users SET email = 'neu@example.org' WHERE id = 'zoe'").run();
    expect(((await (await s.call('/api/invitations', { as: 'zoe' })).json()) as any).invitations).toHaveLength(0);
    await s.env.DB.prepare("UPDATE users SET email_verified = 1 WHERE id = 'zoe'").run();
    expect(((await (await s.call('/api/invitations', { as: 'zoe' })).json()) as any).invitations).toHaveLength(1);
  });

  it('persönliche Einladung gilt nur für das gemeinte Konto', async () => {
    const r: any = await (await s.call(`/api/lists/${s.listA}/invite`, { method: 'POST', as: 'ruwen', json: { email: 'nikita@example.org' } })).json();
    const code = r.url.split('/invite/')[1];
    expect((await s.call(`/api/invites/${code}/accept`, { method: 'POST', as: 'zoe', json: {} })).status).toBe(403);
    expect((await s.call(`/api/invites/${code}/accept`, { method: 'POST', as: 'nikita', json: {} })).status).toBe(200);
  });

  it('Personensuche: nur wenn der Admin sie einschaltet', async () => {
    expect((await s.call('/api/users/search?q=nik', { as: 'ruwen' })).status).toBe(403);
    expect((await s.call(`/api/lists/${s.listA}/invite`, { method: 'POST', as: 'ruwen', json: { userId: 'nikita' } })).status).toBe(403);
    // Nutzer können das nicht selbst einschalten
    expect((await s.call('/api/admin/settings', { method: 'PATCH', as: 'nikita', json: { user_directory: 'true' } })).status).toBe(403);
    expect((await s.call('/api/admin/settings', { method: 'PATCH', as: 'ruwen', json: { user_directory: 'true' } })).status).toBe(200);
    const inst: any = await (await s.call('/api/instance')).json();
    expect(inst.userDirectory).toBe(true);
    const found: any = await (await s.call('/api/users/search?q=nik', { as: 'ruwen' })).json();
    expect(found.users).toEqual([{ id: 'nikita', name: 'Nikita', email: 'nikita@example.org', status: null }]);
    // die eigene Person taucht nicht auf, Platzhalter werden nicht ausgewertet
    expect(((await (await s.call('/api/users/search?q=ruw', { as: 'ruwen' })).json()) as any).users).toHaveLength(0);
    expect(((await (await s.call('/api/users/search?q=%25%25', { as: 'ruwen' })).json()) as any).users).toHaveLength(0);
    const inv: any = await (await s.call(`/api/lists/${s.listA}/invite`, { method: 'POST', as: 'ruwen', json: { userId: 'nikita' } })).json();
    expect(inv.invited).toBe(true);
    expect(((await (await s.call('/api/invitations', { as: 'nikita' })).json()) as any).invitations).toHaveLength(1);
  });

  it('Registrierung mit vorhandener Adresse verweist auf die Anmeldung', async () => {
    const l: any = await (await s.call(`/api/lists/${s.listA}/invite`, { method: 'POST', as: 'ruwen', json: {} })).json();
    const r = await s.call('/api/auth/register', { method: 'POST', json: { name: 'N', email: 'nikita@example.org', password: PW, invite: l.code } });
    expect(r.status).toBe(409);
    expect(((await r.json()) as any).message).toContain('Melde dich an');
  });
});

describe.skipIf(!hasSqlite)('Einladungen: einheitlich für Kochbücher und Haushalt', () => {
  let s: Awaited<ReturnType<typeof setup>>;
  beforeEach(async () => {
    s = await setup();
    await s.call('/api/admin/settings', { method: 'PATCH', as: 'ruwen', json: { user_directory: 'true' } });
  });

  it('lädt per Personensuche in ein Kochbuch ein', async () => {
    const book: any = await (await s.call('/api/cookbooks', { method: 'POST', as: 'ruwen', json: { name: 'Mit Nikita' } })).json();
    // Suche kennt den Status pro Ziel
    let found: any = await (await s.call(`/api/users/search?q=nik&kind=cookbook&id=${book.id}`, { as: 'ruwen' })).json();
    expect(found.users[0].status).toBeNull();
    // nur Besitz darf einladen
    expect((await s.call('/api/invitations', { method: 'POST', as: 'zoe', json: { kind: 'cookbook', targetId: book.id, userId: 'nikita' } })).status).toBe(404);
    const r: any = await (await s.call('/api/invitations', { method: 'POST', as: 'ruwen', json: { kind: 'cookbook', targetId: book.id, userId: 'nikita' } })).json();
    expect(r.invited).toBe(true);
    found = await (await s.call(`/api/users/search?q=nik&kind=cookbook&id=${book.id}`, { as: 'ruwen' })).json();
    expect(found.users[0].status).toBe('invited');
    const sent: any = await (await s.call(`/api/invitations/sent?kind=cookbook&id=${book.id}`, { as: 'ruwen' })).json();
    expect(sent.invites[0].name).toBe('Nikita');
    const inbox: any = await (await s.call('/api/invitations', { as: 'nikita' })).json();
    expect(inbox.invitations[0]).toMatchObject({ kind: 'cookbook', targetId: book.id, targetName: 'Mit Nikita', inviter: 'Ruwen' });
    const acc: any = await (await s.call(`/api/invitations/${inbox.invitations[0].id}/accept`, { method: 'POST', as: 'nikita', json: {} })).json();
    expect(acc.kind).toBe('cookbook');
    expect(await s.env.DB.prepare('SELECT role FROM cookbook_members WHERE cookbook_id = ? AND user_id = ?').bind(book.id, 'nikita').first()).toMatchObject({ role: 'editor' });
    found = await (await s.call(`/api/users/search?q=nik&kind=cookbook&id=${book.id}`, { as: 'ruwen' })).json();
    expect(found.users[0].status).toBe('member');
  });

  it('lädt in den Haushalt ein und teilt danach alles', async () => {
    await s.call('/api/household', { method: 'POST', as: 'ruwen', json: { name: 'Zuhause' } });
    const h: any = await (await s.call('/api/household', { as: 'ruwen' })).json();
    const r: any = await (await s.call('/api/invitations', { method: 'POST', as: 'ruwen', json: { kind: 'household', targetId: h.household.id, email: 'nikita@example.org' } })).json();
    expect(r.invited).toBe(true);
    expect(await isMember(s.env, s.listA, 'nikita')).toBe(false);
    const inbox: any = await (await s.call('/api/invitations', { as: 'nikita' })).json();
    expect(inbox.invitations[0]).toMatchObject({ kind: 'household', targetName: 'Zuhause' });
    await s.call(`/api/invitations/${inbox.invitations[0].id}/accept`, { method: 'POST', as: 'nikita', json: {} });
    // Haushalt: alle Listen werden automatisch geteilt
    expect(await isMember(s.env, s.listA, 'nikita')).toBe(true);
    expect(await isMember(s.env, s.listB, 'nikita')).toBe(true);
  });

  it('neue Adresse: Registrierung über den Link nimmt die Kochbuch-Einladung an', async () => {
    const book: any = await (await s.call('/api/cookbooks', { method: 'POST', as: 'ruwen', json: { name: 'Familie' } })).json();
    const r: any = await (await s.call('/api/invitations', { method: 'POST', as: 'ruwen', json: { kind: 'cookbook', targetId: book.id, email: 'oma@example.org' } })).json();
    const code = r.url.split('/invite/')[1];
    const info: any = await (await s.call(`/api/invites/${code}`)).json();
    expect(info).toMatchObject({ kind: 'cookbook', targetName: 'Familie', email: 'oma@example.org' });
    const reg = await s.call('/api/auth/register', { method: 'POST', json: { name: 'Oma', email: 'oma@example.org', password: PW, invite: code } });
    expect(reg.status).toBe(200);
    expect(((await reg.json()) as any).path).toBe(`/recipes?book=${book.id}`);
    const oma = await s.env.DB.prepare("SELECT id FROM users WHERE email = 'oma@example.org'").first();
    expect(await s.env.DB.prepare('SELECT 1 AS x FROM cookbook_members WHERE cookbook_id = ? AND user_id = ?').bind(book.id, oma.id).first()).toBeTruthy();
  });

  it('Rezept mit einer Person teilen: legt „Mit …“ an, lädt ein und nutzt es beim nächsten Mal wieder', async () => {
    const rec: any = await (await s.call('/api/recipes', { method: 'POST', as: 'ruwen', json: { title: 'Linsencurry', ingredients: ['200 g Linsen'], steps: ['Kochen.'] } })).json();
    const r1: any = await (await s.call(`/api/recipes/${rec.recipe.id}/share-person`, { method: 'POST', as: 'ruwen', json: { userId: 'nikita' } })).json();
    expect(r1).toMatchObject({ cookbookName: 'Mit Nikita', created: true, invited: true });
    expect(await s.env.DB.prepare('SELECT 1 AS x FROM recipe_links WHERE recipe_id = ? AND cookbook_id = ?').bind(rec.recipe.id, r1.cookbookId).first()).toBeTruthy();
    const inbox: any = await (await s.call('/api/invitations', { as: 'nikita' })).json();
    expect(inbox.invitations[0]).toMatchObject({ kind: 'cookbook', targetName: 'Mit Nikita' });
    await s.call(`/api/invitations/${inbox.invitations[0].id}/accept`, { method: 'POST', as: 'nikita', json: {} });
    const rec2: any = await (await s.call('/api/recipes', { method: 'POST', as: 'ruwen', json: { title: 'Pfannkuchen' } })).json();
    const r2: any = await (await s.call(`/api/recipes/${rec2.recipe.id}/share-person`, { method: 'POST', as: 'ruwen', json: { email: 'nikita@example.org' } })).json();
    expect(r2).toMatchObject({ cookbookId: r1.cookbookId, created: false, invited: false });
  });

  it('Einladung zurückziehen: nur wer einladen darf', async () => {
    const r: any = await (await s.call('/api/invitations', { method: 'POST', as: 'ruwen', json: { kind: 'list', targetId: s.listA, userId: 'nikita' } })).json();
    expect((await s.call(`/api/invitations/${r.inviteId}`, { method: 'DELETE', as: 'nikita' })).status).toBe(404);
    expect((await s.call(`/api/invitations/${r.inviteId}`, { method: 'DELETE', as: 'ruwen' })).status).toBe(200);
    expect(((await (await s.call('/api/invitations', { as: 'nikita' })).json()) as any).invitations).toHaveLength(0);
  });
});

describe.skipIf(!hasSqlite)('Resend-Schlüssel im Admin-Bereich', () => {
  let s: Awaited<ReturnType<typeof setup>>;
  beforeEach(async () => { s = await setup(); });

  it('speichert den Schlüssel, gibt ihn aber nie heraus', async () => {
    expect(await emailProvider(s.env)).toBeNull();
    expect((await s.call('/api/admin/settings', { method: 'PATCH', as: 'ruwen', json: { resend_api_key: 'falsch' } })).status).toBe(400);
    expect((await s.call('/api/admin/settings', { method: 'PATCH', as: 'ruwen', json: { resend_api_key: 're_geheimer_schluessel_1234' } })).status).toBe(200);
    const st: any = await (await s.call('/api/admin/settings', { as: 'ruwen' })).json();
    expect(JSON.stringify(st)).not.toContain('re_geheimer');
    expect(st.email).toMatchObject({ resendConfigured: true, resendKeySource: 'admin', resendKeyHint: '…1234', provider: 'resend' });
    const settings = await getSettings(s.env);
    expect(resendKey(s.env, settings)).toBe('re_geheimer_schluessel_1234');
    // hat Vorrang vor dem Secret
    expect(resendKey({ ...s.env, RESEND_API_KEY: 're_aus_dem_secret_xyz' }, settings)).toBe('re_geheimer_schluessel_1234');
    const audit = await s.env.DB.prepare("SELECT detail FROM audit_log WHERE action = 'settings_updated' ORDER BY created_at DESC LIMIT 1").first();
    expect(audit.detail).not.toContain('re_geheimer');
    // entfernen: zurück zum Secret
    await s.call('/api/admin/settings', { method: 'PATCH', as: 'ruwen', json: { resend_api_key: '' } });
    expect(resendKey({ ...s.env, RESEND_API_KEY: 're_aus_dem_secret_xyz' }, await getSettings(s.env))).toBe('re_aus_dem_secret_xyz');
  });
});
