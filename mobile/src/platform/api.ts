// Gleiche Schnittstelle wie web/src/api.ts, aber mit App-Anmeldung, Offline-Kopien und beharrlicher Warteschlange.
import * as Crypto from 'expo-crypto';
import { safeJson, safeSet } from '@web/lib/storage';
import { accessToken, baseUrl, currentAccess, getSession } from './session';
import { isOnline, isVisible, onConnectivity, onResume } from './online';
import { cacheGet, cacheSet } from './cache';
import { isUpload, readUpload } from './files';

export const CLIENT_ID = Crypto.randomUUID().replace(/-/g, '');
export const newIdempotencyKey = () => `${CLIENT_ID.slice(0, 8)}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
export function setCsrf(_token: string | null | undefined) { /* nur im Browser nötig */ }

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}
/** Netz weg oder Server nicht erreichbar: eigene Klasse, damit die Oberfläche verständlich antwortet. */
export class OfflineError extends Error { constructor(public cause?: unknown) { super('Keine Verbindung zu deiner Kiepe'); } }

interface Queued { method: string; path: string; body?: unknown; at: number; headers?: Record<string, string> }
const QUEUE_KEY = 'kiepe.queue';
const listeners = new Set<() => void>();
export const queued = (): Queued[] => safeJson<Queued[]>(QUEUE_KEY, []);
function saveQueue(q: Queued[]) { safeSet(QUEUE_KEY, JSON.stringify(q)); listeners.forEach((l) => l()); }
export function onQueueChange(fn: () => void) { listeners.add(fn); return () => listeners.delete(fn); }

const GET_TIMEOUT = 20_000;
/** Änderungen dürfen länger dauern: Fotos und KI brauchen ihre Zeit. */
const WRITE_TIMEOUT = 90_000;
const QUEUE_TIMEOUT = 15_000;
const RETRY = [400, 1500];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let saverLevel = 0;
export const getSaverLevel = () => saverLevel;

async function once(method: string, path: string, body: unknown, extra: Record<string, string>, timeout: number): Promise<Response> {
  const headers: Record<string, string> = { accept: 'application/json', 'x-kiepe-client': CLIENT_ID, ...extra };
  let payload: BodyInit | undefined;
  if (isUpload(body)) { const f = await readUpload(body); payload = f.data as unknown as BodyInit; headers['content-type'] = f.type; }
  else if (body !== undefined) { headers['content-type'] = 'application/json'; payload = JSON.stringify(body); }
  const send = async (token: string | null) => {
    if (!token) throw new ApiError(401, 'unauthorized', 'Bitte neu anmelden');
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeout);
    // credentials: 'omit' – sonst mischt sich ein Cookie aus dem Anmeldefenster ein
    try { return await fetch(baseUrl() + path, { method, headers: { ...headers, authorization: `Bearer ${token}` }, body: payload, signal: ctl.signal, credentials: 'omit' }); }
    finally { clearTimeout(timer); }
  };
  try {
    let res = await send(await accessToken());
    if (res.status === 401 && getSession()) res = await send(await accessToken(true));
    saverLevel = Number(res.headers.get('x-kiepe-saver')) || 0;
    return res;
  } catch (e) {
    if (e instanceof ApiError) throw e;
    throw new OfflineError(e);
  }
}

/**
 * Funkloch im Laden: Balken sind da, aber nichts geht durch. Liegt eine Kopie auf dem Gerät, gilt nach kurzer Zeit sie.
 * Kommt die Antwort doch noch, landet sie im Speicher und ist beim nächsten Mal da.
 */
const PATIENCE = 4000;
const IMPATIENT = 1200;
const WHOLE = /^\/api\/(instance|lists|catalog|learned|invitations)(\/|\?|$)/;
let shaky = 0;
// Nach einer eigenen Änderung ist die Kopie überholt: Dann lieber warten als Neues kurz verschwinden lassen.
let writes = 0;
const readAt = new Map<string, number>();
const current = (path: string) => (readAt.get(path) ?? 0) === writes;
async function orCopy<T>(path: string, fresh: Promise<T>): Promise<T> {
  const first = await Promise.race([
    fresh.then((v) => ({ v }), (e) => ({ e })),
    sleep(Date.now() < shaky ? IMPATIENT : PATIENCE).then(() => null),
  ]);
  if (first && 'v' in first) { shaky = 0; return first.v; }
  const copy = (first === null ? current(path) : first.e instanceof OfflineError) ? cacheGet<T>(path) : undefined;
  if (first && copy === undefined) throw first.e;
  if (copy === undefined) return fresh;
  shaky = Date.now() + 20_000;
  return copy;
}

async function raw(method: string, path: string, body?: unknown, extra: Record<string, string> = {}, timeout?: number): Promise<Response> {
  if (method !== 'GET') return once(method, path, body, extra, timeout ?? WRITE_TIMEOUT).finally(() => { writes++; });
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await once(method, path, undefined, extra, GET_TIMEOUT);
      if ([500, 502, 504].includes(res.status) && attempt < RETRY.length) { await sleep(RETRY[attempt]); continue; }
      return res;
    } catch (e) {
      if (!(e instanceof OfflineError) || attempt >= RETRY.length || !isOnline()) throw e;
      await sleep(RETRY[attempt]);
    }
  }
}

async function handle<T>(r: Response, read = false): Promise<T> {
  // Beim Laden zählt nur eine vollständige Antwort: Bricht sie mittendrin ab, ist das wie „offline“. Als leerer Stand
  // gespeichert, ließe sie die App bei jedem Start abstürzen.
  const data = r.status === 204 || r.status === 202 ? {} : await r.json().catch((e) => { if (read && r.ok) throw new OfflineError(e); return {}; });
  if (!r.ok) throw new ApiError(r.status, (data as any).error ?? 'error', (data as any).message ?? `Fehler ${r.status}`);
  return data as T;
}

/** Einmalige oder geheime Antworten nicht auf dem Gerät ablegen. Das Konto selbst merkt sich der Store (kiepe.me). */
const cacheable = (path: string) => !/^\/api\/(me$|oauth|admin|tokens|app\/|users|me\/export)/.test(path);

export async function api<T = any>(method: string, path: string, body?: unknown, opts: { queue?: boolean; headers?: Record<string, string> } = {}): Promise<T> {
  // Wartet schon etwas, muss Neues hinten anstehen: sonst überholt es die Offline-Änderungen
  if (opts.queue && method !== 'GET' && queued().length) { enqueue(method, path, body, opts.headers); void flushQueue(); return {} as T; }
  const load = async () => {
    const state = writes;
    const data = await handle<T>(await raw(method, path, body, opts.headers, opts.queue ? QUEUE_TIMEOUT : undefined), method === 'GET');
    if (method === 'GET' && cacheable(path)) { cacheSet(path, data); readAt.set(path, state); }
    return data;
  };
  try {
    return await (method === 'GET' && WHOLE.test(path) ? orCopy(path, load()) : load());
  } catch (e) {
    if (e instanceof OfflineError || (e instanceof ApiError && [502, 503, 504].includes(e.status))) {
      if (method === 'GET') { const hit = cacheable(path) ? cacheGet<T>(path) : undefined; if (hit !== undefined) return hit; }
      else if (opts.queue) { enqueue(method, path, body, opts.headers); return {} as T; }
    }
    throw e;
  }
}
function enqueue(method: string, path: string, body: unknown, headers?: Record<string, string>) {
  saveQueue([...queued(), { method, path, body, at: Date.now() + Math.random(), headers }]);
  retryLater();
}

let flushing: Promise<number> | null = null;
let retryTimer: ReturnType<typeof setTimeout> | undefined;
let wait = 5000;
/** Netz da, aber Server nicht erreichbar (Funkloch im Laden): von selbst weiter versuchen, mit wachsendem Abstand. */
function retryLater() {
  if (retryTimer || !queued().length) return;
  retryTimer = setTimeout(() => { retryTimer = undefined; if (isVisible()) void flushQueue().finally(retryLater); }, wait);
  wait = Math.min(wait * 1.6, 60_000);
}
onResume(() => { wait = 5000; if (queued().length) void flushQueue(); });
onConnectivity((on) => { if (on) wait = 5000; });

/** Läuft schon ein Durchgang, wartet jeder weitere Aufruf auf dessen Ergebnis. */
export function flushQueue(): Promise<number> {
  if (!isOnline() || !getSession()) return Promise.resolve(0);
  return (flushing ??= sendAll().finally(() => { flushing = null; }));
}
async function sendAll(): Promise<number> {
  let sent = 0;
  for (;;) {
    const item = queued()[0];
    if (!item) break;
    try {
      const r = await raw(item.method, item.path, item.body, item.headers, QUEUE_TIMEOUT);
      if (r.status >= 500 || r.status === 429 || r.status === 401) break; // später nochmal, nichts verlieren
    } catch { break; }
    saveQueue(queued().filter((x) => !(x.at === item.at && x.path === item.path)));
    sent++;
  }
  if (!queued().length) wait = 5000;
  retryLater();
  return sent;
}
export function clearQueue() { saveQueue([]); }

export const get = <T = any>(p: string) => api<T>('GET', p);
/** Letzter Stand vom Gerät, ohne zu warten. Für die erste Anzeige einer Seite; `get` bringt danach den neuen. */
export const copyOf = <T = any>(p: string): T | undefined => (cacheable(p) ? cacheGet<T>(p) : undefined);
/** Für setState: Ist die Antwort gleich, bleibt der alte Stand liegen und es wird nichts neu gezeichnet. */
export const keep = <T>(next: T) => (old: T): T => (JSON.stringify(old) === JSON.stringify(next) ? old : next);
export async function getIfChanged<T = any>(path: string, etag?: string | null): Promise<{ changed: false } | { changed: true; data: T; etag: string | null }> {
  // Solange eigene Änderungen warten, würde der Server-Stand sie optisch zurückdrehen: erst senden, dann laden
  if (queued().length) { await flushQueue(); if (queued().length) throw new OfflineError(); }
  const r = await raw('GET', path, undefined, etag ? { 'if-none-match': etag } : {});
  if (r.status === 304) return { changed: false };
  return { changed: true, data: await handle<T>(r, true), etag: r.headers.get('etag') };
}
export const post = <T = any>(p: string, b?: unknown, queue = false, headers?: Record<string, string>) => api<T>('POST', p, b ?? {}, { queue, headers });
export const patch = <T = any>(p: string, b: unknown, queue = false) => api<T>('PATCH', p, b, { queue });
export const del = <T = any>(p: string, queue = false) => api<T>('DELETE', p, undefined, { queue });

/** Datei oder Bild vom eigenen Server als Quelle für expo-image (mit Anmeldung). */
export const remote = (path: string) => ({ uri: baseUrl() + path, headers: { authorization: `Bearer ${currentAccess()}` } });
/** Roh laden, z. B. Dateien zum Teilen. */
export async function download(path: string): Promise<{ data: ArrayBuffer; type: string }> {
  const r = await raw('GET', path);
  if (!r.ok) await handle(r);
  return { data: await r.arrayBuffer(), type: r.headers.get('content-type') ?? 'application/octet-stream' };
}
/** Öffentliche Adressen (Gastliste, geteiltes Rezept) auch ohne Anmeldung und auf fremden Kiepen. */
export async function publicFetch<T = any>(url: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const r = await fetch(url, { method: init?.method ?? 'GET', headers: { accept: 'application/json', ...(init?.body !== undefined ? { 'content-type': 'application/json' } : {}) }, body: init?.body !== undefined ? JSON.stringify(init.body) : undefined, credentials: 'omit' })
    .catch((e) => { throw new OfflineError(e); });
  return handle<T>(r);
}
