// Benachrichtigungen: Absenderangabe (Apple), verständlicher Bericht statt stillem Scheitern, Satz für Toast/Siri.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createEnv, hasSqlite } from '../support/d1';
import { migrate } from '../../worker/schema';
import { createList, notifySummary } from '../../worker/lists';
import { sha256, b64url } from '../../worker/util';
import worker from '../../worker/index';

const ctx = { waitUntil: () => undefined, passThroughOnException: () => undefined } as any;

describe('notifySummary', () => {
  it('sagt, ob und bei wem die Nachricht ankommt', () => {
    expect(notifySummary({ recipients: 0, reachable: 0, pushed: 0 }, 'de', 'Einkauf')).toMatch(/sonst noch niemand.*Lade jemanden ein/);
    expect(notifySummary({ recipients: 2, reachable: 0, pushed: 0 }, 'de', 'Einkauf')).toMatch(/Niemand auf „Einkauf“ hat Benachrichtigungen eingeschaltet/);
    expect(notifySummary({ recipients: 2, reachable: 1, pushed: 0 }, 'de', 'Einkauf')).toMatch(/Push-Dienst hat die Zustellung abgelehnt/);
    expect(notifySummary({ recipients: 1, reachable: 1, pushed: 1 }, 'de', 'Einkauf')).toBe('An 1 Person gesendet.');
    expect(notifySummary({ recipients: 3, reachable: 1, pushed: 2 }, 'de', 'Einkauf')).toBe('An 1 Person gesendet. 2 Personen ohne Benachrichtigungen sehen es im Verlauf.');
    expect(notifySummary({ recipients: 2, reachable: 2, pushed: 2 }, 'en', 'Groceries')).toBe('Sent to 2 people.');
  });
});

describe.skipIf(!hasSqlite)('Push', () => {
  let env: any;
  let call: (path: string, as: string, json?: unknown) => Promise<Response>;
  let listId: string;
  let sent: { url: string; auth: string }[];
  let answer: (url: string) => Response;

  /** Echter Geräteschlüssel (P-256), damit die Verschlüsselung wie im Browser läuft. */
  const device = async () => {
    const pair = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair;
    return { p256dh: b64url(await crypto.subtle.exportKey('raw', pair.publicKey) as ArrayBuffer), auth: b64url(crypto.getRandomValues(new Uint8Array(16))) };
  };

  beforeEach(async () => {
    ({ env } = createEnv());
    await migrate(env.DB);
    for (const [id, name] of [['ada', 'Ada'], ['bo', 'Bo'], ['cy', 'Cy']]) {
      await env.DB.prepare('INSERT INTO users (id, email, name, password_hash, role, email_verified, created_at) VALUES (?, ?, ?, ?, ?, 1, 0)').bind(id, `${id}@example.org`, name, 'x', 'user').run();
      await env.DB.prepare('INSERT INTO sessions (id, user_id, csrf, created_at, expires_at) VALUES (?, ?, ?, 0, ?)').bind(await sha256(`sess-${id}`), id, `c-${id}`, Date.now() + 1e7).run();
    }
    const ada = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind('ada').first();
    listId = await createList(env, ada, { name: 'Einkauf' });
    for (const id of ['bo', 'cy']) await env.DB.prepare("INSERT INTO list_members (list_id, user_id, role, joined_at) VALUES (?, ?, 'editor', 0)").bind(listId, id).run();
    call = async (path, as, json) => worker.fetch(new Request(`https://kiepe.example${path}`, {
      method: 'POST', body: JSON.stringify(json ?? {}),
      headers: { cookie: `kiepe_session=sess-${as}`, 'x-csrf-token': `c-${as}`, 'content-type': 'application/json' },
    }), env, ctx);
    sent = [];
    answer = () => new Response(null, { status: 201 });
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      sent.push({ url: String(url), auth: String((init.headers as Record<string, string>).authorization) });
      return answer(String(url));
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  const subscribe = async (as: string, endpoint: string) => {
    const r = await call('/api/push/subscribe', as, { endpoint, keys: await device() });
    expect(r.status).toBe(200);
  };
  const claims = (auth: string) => JSON.parse(Buffer.from(auth.match(/t=[^.]+\.([^.]+)\./)![1], 'base64url').toString());

  it('merkt sich die eigene Adresse als Absender (Apple lehnt Beispiel-Adressen ab)', async () => {
    await subscribe('ada', 'https://web.push.apple.com/abc');
    const r = await (await call('/api/push/test', 'ada')).json() as any;
    expect(r).toMatchObject({ sent: 1, devices: 1, registered: true });
    expect(claims(sent[0].auth)).toMatchObject({ sub: 'https://kiepe.example', aud: 'https://web.push.apple.com' });
  });

  it('Test senden meldet die Ablehnung des Push-Dienstes im Klartext', async () => {
    await subscribe('ada', 'https://web.push.apple.com/abc');
    answer = () => new Response(JSON.stringify({ reason: 'BadJwtToken' }), { status: 403 });
    const r = await (await call('/api/push/test', 'ada')).json() as any;
    expect(r).toMatchObject({ sent: 0, devices: 1, failed: [{ status: 403, reason: 'BadJwtToken', service: 'web.push.apple.com' }] });
  });

  it('Test senden für ein Gerät, das der Server nicht kennt', async () => {
    const r = await (await call('/api/push/test', 'ada', { endpoint: 'https://web.push.apple.com/unbekannt' })).json() as any;
    expect(r).toMatchObject({ sent: 0, registered: false });
  });

  it('„Ich gehe einkaufen“: erreicht nur Mitglieder mit Benachrichtigungen und sagt das', async () => {
    await subscribe('bo', 'https://fcm.googleapis.com/fcm/send/bo');
    const r = await (await call(`/api/lists/${listId}/notify`, 'ada', { type: 'going' })).json() as any;
    expect(r).toMatchObject({ recipients: 2, reachable: 1, pushed: 1 });
    expect(r.message).toBe('An 1 Person gesendet. 1 Person ohne Benachrichtigungen sieht es im Verlauf.');
    expect(sent.map((s) => s.url)).toEqual(['https://fcm.googleapis.com/fcm/send/bo']);
  });

  it('abgelaufene Geräte werden entfernt', async () => {
    await subscribe('bo', 'https://fcm.googleapis.com/fcm/send/alt');
    answer = () => new Response(null, { status: 410 });
    const r = await (await call(`/api/lists/${listId}/notify`, 'ada', { type: 'going' })).json() as any;
    expect(r).toMatchObject({ reachable: 0, pushed: 0 });
    expect(await env.DB.prepare('SELECT COUNT(*) AS n FROM push_subscriptions').first()).toMatchObject({ n: 0 });
  });
});
