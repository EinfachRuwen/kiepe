// Web Push (RFC 8291, aes128gcm) mit VAPID (RFC 8292), nur mit WebCrypto.
import type { Env } from './env';
import { getSetting, setSetting } from './db';
import { b64url, fromB64url } from './util';
import { recordError } from './errors';
import { toAppInbox } from './oauth';

interface VapidKeys { publicKey: string; privateJwk: JsonWebKey }

let cached: VapidKeys | null = null;

/** VAPID-Schlüssel aus Secrets oder – falls nicht gesetzt – einmalig erzeugt und in D1 gespeichert. */
export async function getVapidKeys(env: Env): Promise<VapidKeys> {
  if (cached) return cached;
  if (env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY) {
    const pub = fromB64url(env.VAPID_PUBLIC_KEY);
    cached = {
      publicKey: env.VAPID_PUBLIC_KEY,
      privateJwk: { kty: 'EC', crv: 'P-256', d: env.VAPID_PRIVATE_KEY, x: b64url(pub.slice(1, 33)), y: b64url(pub.slice(33, 65)), ext: true },
    };
    return cached;
  }
  const stored = await getSetting(env, 'vapid_keys');
  if (stored) return (cached = JSON.parse(stored) as VapidKeys);
  const pair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair;
  const raw = (await crypto.subtle.exportKey('raw', pair.publicKey)) as ArrayBuffer;
  const jwk = (await crypto.subtle.exportKey('jwk', pair.privateKey)) as JsonWebKey;
  cached = { publicKey: b64url(raw), privateJwk: jwk };
  await setSetting(env, 'vapid_keys', JSON.stringify(cached));
  return cached;
}

async function vapidJwt(keys: VapidKeys, audience: string, subject: string): Promise<string> {
  const enc = (o: unknown) => b64url(new TextEncoder().encode(JSON.stringify(o)));
  const unsigned = `${enc({ typ: 'JWT', alg: 'ES256' })}.${enc({ aud: audience, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: subject })}`;
  const key = await crypto.subtle.importKey('jwk', keys.privateJwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(unsigned));
  return `${unsigned}.${b64url(sig)}`;
}

async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, bits: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, bits));
}

function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

async function encrypt(payload: Uint8Array, p256dh: string, authSecret: string): Promise<Uint8Array> {
  const uaPublic = fromB64url(p256dh);
  const auth = fromB64url(authSecret);
  const local = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair;
  const asPublic = new Uint8Array((await crypto.subtle.exportKey('raw', local.publicKey)) as ArrayBuffer);
  const uaKey = await crypto.subtle.importKey('raw', uaPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey } as unknown as SubtleCryptoDeriveKeyAlgorithm, local.privateKey, 256));
  const te = new TextEncoder();
  const ikm = await hkdf(auth, shared, concat(te.encode('WebPush: info\0'), uaPublic, asPublic), 256);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, te.encode('Content-Encoding: aes128gcm\0'), 128);
  const nonce = await hkdf(salt, ikm, te.encode('Content-Encoding: nonce\0'), 96);
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, concat(payload, new Uint8Array([2]))));
  const header = new Uint8Array(21);
  header.set(salt, 0);
  new DataView(header.buffer).setUint32(16, 4096);
  header[20] = asPublic.length;
  return concat(header, asPublic, cipher);
}

export interface PushSubscriptionRow { id: string; endpoint: string; p256dh: string; auth: string }

/** Ergebnis eines Versands an ein Gerät. reason: Begründung des Push-Dienstes (z. B. Apples „BadJwtToken“). */
export interface PushResult { ok: boolean; gone: boolean; status: number; reason: string; service: string }

/**
 * Absenderangabe (VAPID „sub“). Apple lehnt Push mit 403 ab, wenn sie nicht stimmt – reservierte Beispiel-Domains
 * gelten als verdächtig. Reihenfolge: Secret VAPID_SUBJECT, sonst die eigene Adresse der Instanz (beim Anmelden eines
 * Geräts gemerkt), sonst eine Notlösung.
 */
export async function vapidSubject(env: Env): Promise<string> {
  return env.VAPID_SUBJECT || (await getSetting(env, 'push_subject')) || 'mailto:admin@example.org';
}

/** Eigene Adresse als Absenderangabe merken (nur echte https-Adressen, nicht localhost). */
export async function rememberPushSubject(env: Env, requestUrl: string): Promise<void> {
  const u = new URL(requestUrl);
  if (u.protocol !== 'https:' || /^(localhost|127\.|\[::1\])/.test(u.hostname)) return;
  if ((await getSetting(env, 'push_subject')) !== u.origin) await setSetting(env, 'push_subject', u.origin);
}

/** Sendet eine Push-Nachricht an ein Gerät und meldet, was der Push-Dienst geantwortet hat. */
export async function sendPushDetailed(env: Env, sub: PushSubscriptionRow, message: unknown): Promise<PushResult> {
  const keys = await getVapidKeys(env);
  const audience = new URL(sub.endpoint).origin;
  const service = audience.replace(/^https:\/\//, '');
  const jwt = await vapidJwt(keys, audience, await vapidSubject(env));
  const body = await encrypt(new TextEncoder().encode(JSON.stringify(message)), sub.p256dh, sub.auth);
  const r = await fetch(sub.endpoint, {
    method: 'POST',
    headers: {
      authorization: `vapid t=${jwt}, k=${keys.publicKey}`,
      'content-encoding': 'aes128gcm',
      'content-type': 'application/octet-stream',
      ttl: '86400',
      urgency: 'high',
    },
    body,
  });
  if (r.status < 400) return { ok: true, gone: false, status: r.status, reason: '', service };
  const text = (await r.text().catch(() => '')).slice(0, 300);
  let reason = text;
  try { reason = (JSON.parse(text) as { reason?: string }).reason ?? text; } catch { /* Klartext */ }
  const gone = r.status === 404 || r.status === 410;
  if (!gone) await recordError(env, { kind: 'push', code: `push_${r.status}`, message: `Push-Dienst antwortete mit ${r.status}${reason ? `: ${reason}` : ''}`, path: service });
  return { ok: false, gone, status: r.status, reason, service };
}

/** Sendet eine Push-Nachricht. Gibt false zurück, wenn das Abo nicht mehr existiert (404/410). */
export async function sendPush(env: Env, sub: PushSubscriptionRow, message: unknown): Promise<boolean> {
  return !(await sendPushDetailed(env, sub, message)).gone;
}

/** inbox: Personen, deren Kiepe-App die Mitteilung selbst abholt */
export interface PushReport { devices: number; sent: number; inbox: number; failed: { status: number; reason: string; service: string }[] }

/** Push an alle Geräte mehrerer Nutzer mit Bericht; abgelaufene Abos werden entfernt. */
export async function pushReport(env: Env, userIds: string[], message: unknown): Promise<PushReport> {
  const rep: PushReport = { devices: 0, sent: 0, inbox: 0, failed: [] };
  if (!userIds.length) return rep;
  try {
    rep.inbox = await toAppInbox(env, userIds, message);
  } catch (e) {
    await recordError(env, { kind: 'push', code: 'inbox_failed', message: String((e as Error)?.message ?? e), path: 'inbox' });
  }
  const placeholders = userIds.map(() => '?').join(',');
  const { results } = await env.DB.prepare(
    `SELECT p.id, p.endpoint, p.p256dh, p.auth FROM push_subscriptions p JOIN users u ON u.id = p.user_id WHERE p.user_id IN (${placeholders}) AND u.notify_push = 1 AND u.disabled = 0`,
  ).bind(...userIds).all<PushSubscriptionRow>();
  rep.devices = results.length;
  await Promise.all(
    results.map(async (s) => {
      try {
        const r = await sendPushDetailed(env, s, message);
        if (r.ok) rep.sent++;
        else {
          if (r.gone) await env.DB.prepare('DELETE FROM push_subscriptions WHERE id = ?').bind(s.id).run();
          rep.failed.push({ status: r.status, reason: r.gone ? 'abgelaufen' : r.reason, service: r.service });
        }
      } catch (e) {
        const message = String((e as Error)?.message ?? e);
        rep.failed.push({ status: 0, reason: message, service: '' });
        await recordError(env, { kind: 'push', code: 'push_failed', message, path: 'send' });
      }
    }),
  );
  return rep;
}

/** Push an alle Geräte mehrerer Nutzer, abgelaufene Abos werden entfernt. Gibt die Zahl erreichter Geräte zurück. */
export async function pushToUsers(env: Env, userIds: string[], message: unknown): Promise<number> {
  return (await pushReport(env, userIds, message)).sent;
}
