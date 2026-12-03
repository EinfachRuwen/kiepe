// Erweiterungen: Manifest prüfen, Rechte der Erweiterungs-Tokens durchsetzen, Webhooks zustellen.
// Beschreibung für Entwicklerinnen und Entwickler: docs/ERWEITERUNGEN.md
import { AsyncLocalStorage } from 'node:async_hooks';
import { z } from 'zod';
import type { AuthInfo, Env } from './env';
import { HttpError, now, randomId } from './util';
import { assertPublicUrl } from './net';
import { getSetting } from './db';
import {
  EXT_EVENTS, EXT_PERMISSIONS, LINK_PLACES, SUBSCRIBABLE_EVENTS, allowedLinkUrl, templateVars,
  type ExtEvent, type ExtManifest, type ExtPermission, type LinkPlace,
} from '../shared/extensions';

export const MANIFEST_MAX_BYTES = 64_000;
const DELIVERY_TIMEOUT_MS = 8000;

// ---------- Manifest ----------
const httpsUrl = z.string().trim().max(2000).refine((u) => { try { return new URL(u).protocol === 'https:'; } catch { return false; } }, 'Nur https-Adressen');

const manifestSchema = z.object({
  kiepe: z.literal(1, { message: 'Feld „kiepe“ muss 1 sein (Manifest-Version)' }),
  id: z.string().regex(/^[a-z0-9][a-z0-9-]{1,48}$/, 'id: 2–49 Zeichen, nur a–z, 0–9 und Bindestrich'),
  name: z.string().trim().min(1).max(60),
  version: z.string().trim().min(1).max(20),
  description: z.string().trim().max(500).optional(),
  author: z.string().trim().max(80).optional(),
  homepage: httpsUrl.optional(),
  icon: z.string().trim().max(8).optional(),
  permissions: z.array(z.enum(EXT_PERMISSIONS)).max(EXT_PERMISSIONS.length).default([]),
  webhook: z.object({ url: httpsUrl, events: z.array(z.enum(SUBSCRIBABLE_EVENTS as [ExtEvent, ...ExtEvent[]])).min(1).max(20) }).optional(),
  connect: z.object({ url: httpsUrl }).optional(),
  links: z.array(z.object({
    place: z.enum(Object.keys(LINK_PLACES) as [LinkPlace, ...LinkPlace[]]),
    label: z.string().trim().min(1).max(40),
    url: z.string().trim().min(1).max(2000),
  })).max(20).optional(),
});

/** Prüft ein Manifest (Objekt oder JSON-Text) und gibt es bereinigt zurück. Wirft HttpError 422 mit verständlicher Meldung. */
export function parseManifest(input: unknown): ExtManifest {
  let raw = input;
  if (typeof raw === 'string') {
    if (raw.length > MANIFEST_MAX_BYTES) throw new HttpError(413, 'manifest_too_large', 'Das Manifest ist zu groß (höchstens 64 KB).');
    try { raw = JSON.parse(raw); } catch { throw new HttpError(422, 'manifest_invalid', 'Das ist kein gültiges JSON.'); }
  }
  const r = manifestSchema.safeParse(raw);
  if (!r.success) {
    const f = r.error.issues[0];
    throw new HttpError(422, 'manifest_invalid', `Manifest ungültig: ${f.message}${f.path.length ? ` (${f.path.join('.')})` : ''}`);
  }
  const m = r.data as ExtManifest;
  m.permissions = [...new Set(m.permissions)];
  if (m.webhook) {
    m.webhook.events = [...new Set(m.webhook.events)];
    assertPublicUrl(m.webhook.url);
    for (const e of m.webhook.events) {
      const need = EXT_EVENTS[e];
      if (need && !m.permissions.includes(need)) throw new HttpError(422, 'manifest_invalid', `Manifest ungültig: Ereignis „${e}“ braucht das Recht „${need}“`);
    }
  }
  if (m.connect) assertPublicUrl(m.connect.url);
  for (const l of m.links ?? []) {
    const allowed = LINK_PLACES[l.place] as readonly string[];
    const bad = templateVars(l.url).find((v) => !allowed.includes(v));
    if (bad) throw new HttpError(422, 'manifest_invalid', `Manifest ungültig: Platzhalter {${bad}} gibt es bei „${l.place}“ nicht (möglich: ${allowed.map((v) => `{${v}}`).join(', ')})`);
    const sample = l.url.replace(/\{[a-z.]+\}/g, 'x');
    if (!allowedLinkUrl(sample)) throw new HttpError(422, 'manifest_invalid', `Manifest ungültig: Link „${l.label}“ braucht eine https-Adresse`);
  }
  return m;
}

/** Manifest von einer Adresse laden (öffentlich, https, höchstens 64 KB). */
export async function fetchManifest(url: string): Promise<ExtManifest> {
  const u = assertPublicUrl(url);
  if (u.protocol !== 'https:') throw new HttpError(400, 'bad_url', 'Nur https-Adressen');
  let r: Response;
  try {
    r = await fetch(u.toString(), { headers: { accept: 'application/json', 'user-agent': 'Kiepe-Extensions/1' }, redirect: 'follow', signal: AbortSignal.timeout(DELIVERY_TIMEOUT_MS) });
  } catch { throw new HttpError(422, 'fetch_failed', 'Die Adresse ist nicht erreichbar.'); }
  if (!r.ok) throw new HttpError(422, 'fetch_failed', `Die Adresse antwortet mit ${r.status}.`);
  const text = await r.text();
  return parseManifest(text);
}

// ---------- Rechte der Erweiterungs-Tokens ----------
type Area = 'profile' | 'recipes' | 'mealplan' | 'lists' | 'self';
/** Was Erweiterungen nie dürfen, auch nicht mit Schreibrecht: Teilen, Mitglieder, Einladungen, Gast-Links, Kalender-Links, KI. */
const NEVER = [
  /^\/api\/cookbooks\/[^/]+\/(members|invites)/, /^\/api\/cookbook-invites/, /^\/api\/recipes\/[^/]+\/(share-person|shares)$/,
  /^\/api\/lists\/[^/]+\/(invite|invites|members|guest-links|receipt)(\/|$)/, /^\/api\/mealplan\/(calendar|ai-week)/,
];
const AREAS: Array<[RegExp, Area]> = [
  [/^\/api\/extensions\/self$/, 'self'],
  [/^\/api\/me$/, 'profile'],
  [/^\/api\/mealplan(\/|$)/, 'mealplan'],
  [/^\/api\/(recipes|recipe-folders|recipe-tags|recipe-photos|cookbooks)(\/|$)/, 'recipes'],
  [/^\/api\/(lists|add|catalog)(\/|$)/, 'lists'],
];

/** Wirft 403, wenn das Erweiterungs-Token diese Anfrage nicht stellen darf. Für normale Tokens und Sitzungen: nichts. */
export function checkExtensionAccess(a: AuthInfo, method: string, path: string): void {
  const ext = a.extension;
  if (!ext) return;
  const deny = (need: string) => { throw new HttpError(403, 'extension_permission', `Diese Erweiterung hat dafür kein Recht (${need}).`); };
  if (NEVER.some((re) => re.test(path))) deny('nicht für Erweiterungen');
  const area = AREAS.find(([re]) => re.test(path))?.[1];
  if (!area) deny('nicht für Erweiterungen');
  if (area === 'self') return;
  const write = !/^(GET|HEAD|OPTIONS)$/.test(method);
  if (area === 'profile') { if (write) deny('nur lesen'); if (!ext.permissions.includes('profile:read')) deny('profile:read'); return; }
  const need = `${area}:${write ? 'write' : 'read'}` as ExtPermission;
  if (!ext.permissions.includes(need)) deny(need);
  // Zutaten auf eine Liste setzen: braucht zusätzlich das Listen-Schreibrecht
  if (/^\/api\/(recipes\/[^/]+|mealplan)\/to-list$/.test(path) && !ext.permissions.includes('lists:write')) deny('lists:write');
}

export function tokenScopes(perms: string[]): string[] {
  return perms.some((p) => p.endsWith(':write')) ? ['read', 'write'] : ['read'];
}

export async function extensionsAllowed(env: Env): Promise<boolean> {
  return (await getSetting(env, 'extensions_enabled')) !== 'false';
}

// ---------- Anfrage-Kontext: wer handelt, und wohin mit den Zustellungen ----------
interface RequestCtx { extensionId?: string; tasks: Promise<unknown>[] }
const als = new AsyncLocalStorage<RequestCtx>();
/** Laufende Zustellungen (für Tests und den Cron, die kein waitUntil haben). */
const inflight = new Set<Promise<unknown>>();

export function withRequestContext<T>(fn: () => Promise<T>): { ctx: RequestCtx; run: Promise<T> } {
  const ctx: RequestCtx = { tasks: [] };
  return { ctx, run: als.run(ctx, fn) };
}
export function setActingExtension(id: string | undefined) {
  const c = als.getStore();
  if (c) c.extensionId = id;
}
/** Wartet auf alle laufenden Zustellungen (Tests). */
export async function settleDeliveries(): Promise<void> {
  while (inflight.size) await Promise.allSettled([...inflight]);
}
function track(p: Promise<unknown>) {
  const q = p.catch((e) => console.error('Erweiterung: Zustellung', e)).finally(() => inflight.delete(q));
  inflight.add(q);
  als.getStore()?.tasks.push(q);
}

// ---------- Abonnenten (pro Isolate kurz gemerkt, damit Instanzen ohne Erweiterungen keine Zeilen lesen) ----------
interface Sub { id: string; user_id: string; ext_id: string; events: string; webhook: string; secret: string | null }
let subsCache: { at: number; rows: Sub[] } | null = null;
export function invalidateSubscribers() { subsCache = null; }

async function subscribers(env: Env): Promise<Sub[]> {
  if (subsCache && now() - subsCache.at < 60_000) return subsCache.rows;
  const { results } = await env.DB.prepare(
    `SELECT e.id, e.user_id, e.ext_id, e.events, json_extract(e.manifest, '$.webhook.url') AS webhook, e.secret FROM extensions e
     WHERE e.enabled = 1 AND e.events != '' AND EXISTS (SELECT 1 FROM api_tokens t WHERE t.extension_id = e.id AND t.revoked = 0)`,
  ).all<Sub>();
  subsCache = { at: now(), rows: results };
  return results;
}

/**
 * Ereignis an alle Erweiterungen der betroffenen Personen schicken (im Hintergrund).
 * `audience`: Personen, die das Ereignis sehen dürfen, oder eine Funktion, die sie erst bei Bedarf ermittelt.
 * Die Erweiterung, die die Änderung selbst ausgelöst hat, bekommt kein Echo.
 */
export function emit(env: Env, type: ExtEvent, data: Record<string, unknown>, audience: string[] | (() => Promise<string[]>)): void {
  const acting = als.getStore()?.extensionId;
  track((async () => {
    const subs = (await subscribers(env)).filter((s) => s.id !== acting && s.events.split(',').includes(type));
    if (!subs.length) return;
    if (!(await extensionsAllowed(env))) return;
    const users = new Set(typeof audience === 'function' ? await audience() : audience);
    const base = (env.PUBLIC_URL ?? '').replace(/\/$/, '') || undefined;
    await Promise.all(subs.filter((s) => users.has(s.user_id)).map((s) => deliver(env, s, type, data, base)));
  })());
}

async function hmacHex(secret: string, msg: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(msg)));
  return [...sig].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Signatur wie im Header x-kiepe-signature: "sha256=" + HMAC-SHA256(secret, timestamp + "." + body) als Hex. */
export async function signPayload(secret: string, timestamp: string, body: string): Promise<string> {
  return `sha256=${await hmacHex(secret, `${timestamp}.${body}`)}`;
}

export interface DeliveryResult { ok: boolean; status: number | null; error: string | null }

/** Eine Zustellung (mit einem zweiten Versuch bei Netzfehler oder 5xx). Ergebnis wird an der Erweiterung vermerkt. */
export async function deliver(env: Env, s: { id: string; user_id: string; ext_id: string; webhook: string; secret: string | null }, type: ExtEvent, data: Record<string, unknown>, kiepe?: string): Promise<DeliveryResult> {
  if (!s.webhook || !s.secret) return { ok: false, status: null, error: 'nicht verbunden' };
  const body = JSON.stringify({ id: randomId(20), type, createdAt: new Date().toISOString(), extension: s.ext_id, user: { id: s.user_id }, kiepe: kiepe ?? null, data });
  let result: DeliveryResult = { ok: false, status: null, error: null };
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      assertPublicUrl(s.webhook);
      const ts = String(Math.floor(now() / 1000));
      const r = await fetch(s.webhook, {
        method: 'POST',
        redirect: 'manual',
        signal: AbortSignal.timeout(DELIVERY_TIMEOUT_MS),
        headers: {
          'content-type': 'application/json', 'user-agent': 'Kiepe-Webhook/1',
          'x-kiepe-event': type, 'x-kiepe-delivery': JSON.parse(body).id, 'x-kiepe-timestamp': ts,
          'x-kiepe-signature': await signPayload(s.secret, ts, body),
        },
        body,
      });
      await r.body?.cancel().catch(() => undefined);
      result = { ok: r.status >= 200 && r.status < 300, status: r.status, error: r.status >= 200 && r.status < 300 ? null : `Antwort ${r.status}` };
      if (result.ok || r.status < 500) break;
    } catch (e) {
      result = { ok: false, status: null, error: String((e as Error)?.message ?? e).slice(0, 200) };
    }
    if (attempt === 0) await new Promise((res) => setTimeout(res, 1500));
  }
  await env.DB.prepare('UPDATE extensions SET last_delivery_at = ?, last_status = ?, last_error = ?, failures = CASE WHEN ? THEN 0 ELSE failures + 1 END WHERE id = ?')
    .bind(now(), result.status, result.error, result.ok ? 1 : 0, s.id).run().catch(() => undefined);
  return result;
}

// ---------- Wer sieht was (Empfänger der Ereignisse) ----------
export const bookAudience = (env: Env, cookbookId: string | null | undefined, ownerId: string) => async () => {
  if (!cookbookId) return [ownerId];
  const { results } = await env.DB.prepare('SELECT user_id FROM cookbook_members WHERE cookbook_id = ?').bind(cookbookId).all<{ user_id: string }>();
  return [ownerId, ...results.map((r) => r.user_id)];
};
export const listAudience = (env: Env, listId: string) => async () => {
  const { results } = await env.DB.prepare('SELECT user_id FROM list_members WHERE list_id = ?').bind(listId).all<{ user_id: string }>();
  return results.map((r) => r.user_id);
};

/** Essensplan-Eintrag so, wie Webhooks und GET /api/mealplan ihn beschreiben. */
export function mealPayload(m: { id: string; day: string; slot: string; recipe_id: string | null; title: string; servings: number; note?: string | null; cookbook_id?: string | null }) {
  return { id: m.id, day: m.day, slot: m.slot, recipeId: m.recipe_id, title: m.title, servings: m.servings, note: m.note ?? '', cookbookId: m.cookbook_id ?? null };
}
