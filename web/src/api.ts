import { safeJson, safeSet } from './lib/storage';
// Fetch-Wrapper mit CSRF-Token und Offline-Warteschlange für Änderungen.
let csrf = '';

/** Kennung dieses Browser-Tabs: Der Server schickt sie im Echtzeit-Echo mit, so erkennt der Tab seine eigenen Änderungen. */
export const CLIENT_ID = (() => {
  try { return crypto.randomUUID().replace(/-/g, ''); } catch { return Math.random().toString(36).slice(2) + Date.now().toString(36); }
})();
/** Zufälliger Idempotenz-Schlüssel für eine einzelne Änderung (bleibt beim erneuten Senden aus der Warteschlange gleich). */
export const newIdempotencyKey = () => `${CLIENT_ID.slice(0, 8)}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
export function setCsrf(token: string | null | undefined) { csrf = token ?? ''; }

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}

interface Queued { method: string; path: string; body?: unknown; at: number; headers?: Record<string, string> }
const QUEUE_KEY = 'kiepe.queue';
const listeners = new Set<() => void>();

export function queued(): Queued[] {
  return safeJson<Queued[]>(QUEUE_KEY, []);
}
function saveQueue(q: Queued[]) {
  safeSet(QUEUE_KEY, JSON.stringify(q));
  listeners.forEach((l) => l());
}
export function onQueueChange(fn: () => void) { listeners.add(fn); return () => listeners.delete(fn); }

async function raw(method: string, path: string, body?: unknown, extraHeaders: Record<string, string> = {}): Promise<Response> {
  const headers: Record<string, string> = { accept: 'application/json', 'x-kiepe-client': CLIENT_ID, ...extraHeaders };
  let payload: BodyInit | undefined;
  if (body instanceof Blob || body instanceof ArrayBuffer) payload = body as BodyInit;
  else if (body !== undefined) { headers['content-type'] = 'application/json'; payload = JSON.stringify(body); }
  if (method !== 'GET' && csrf) headers['x-csrf-token'] = csrf;
  // Lesende Anfragen: nach 20 s abbrechen statt ewig zu warten; kurze Störungen (Netz, 5xx) zweimal still wiederholen
  const res = method === 'GET' ? await getWithRetry(path, headers) : await fetch(path, { method, headers, body: payload, credentials: 'same-origin' });
  // Sparmodus des Servers (Tageskontingent der Datenbank wird knapp): 0 aus, 1 sparen, 2 kritisch
  saverLevel = Number(res.headers.get('x-kiepe-saver')) || 0;
  return res;
}
let saverLevel = 0;

const GET_TIMEOUT_MS = 20_000;
const RETRY_DELAYS = [400, 1500];
async function getWithRetry(path: string, headers: Record<string, string>): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctl ? setTimeout(() => ctl.abort(), GET_TIMEOUT_MS) : 0;
    try {
      const res = await fetch(path, { method: 'GET', headers, credentials: 'same-origin', signal: ctl?.signal });
      // 500/502/504: meist eine kurze Störung beim Server – nochmal versuchen (503 = Sparmodus/offline: nicht)
      if ((res.status === 500 || res.status === 502 || res.status === 504) && attempt < RETRY_DELAYS.length) { await sleep(RETRY_DELAYS[attempt]); continue; }
      return res;
    } catch (e) {
      if (attempt >= RETRY_DELAYS.length || (typeof navigator !== 'undefined' && navigator.onLine === false)) throw e;
      await sleep(RETRY_DELAYS[attempt]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Stufe des Server-Sparmodus aus der letzten Antwort (Hintergrund-Abgleich fragt dann seltener). */
export const getSaverLevel = () => saverLevel;

async function handle<T>(r: Response, read = false): Promise<T> {
  // Beim Laden zählt nur eine vollständige Antwort: Bricht sie mittendrin ab, ist das wie „offline“. Als leerer Stand
  // gespeichert, ließe sie die App bei jedem Start abstürzen.
  const data = r.status === 204 || r.status === 202 ? {} : await r.json().catch((e) => { if (read && r.ok) throw e; return {}; });
  if (!r.ok) throw new ApiError(r.status, (data as any).error ?? 'error', (data as any).message ?? `Fehler ${r.status}`);
  return data as T;
}

export async function api<T = any>(method: string, path: string, body?: unknown, opts: { queue?: boolean; headers?: Record<string, string> } = {}): Promise<T> {
  try {
    const r = await raw(method, path, body, opts.headers);
    return await handle<T>(r, method === 'GET');
  } catch (e) {
    // Netzwerkfehler bei Änderungen: in die Warteschlange, später senden
    if (!(e instanceof ApiError) && opts.queue && method !== 'GET') {
      saveQueue([...queued(), { method, path, body, at: Date.now(), headers: opts.headers }]);
      return {} as T;
    }
    throw e;
  }
}

let flushing = false;
/**
 * Sendet die Offline-Warteschlange. Mehrere offene Tabs teilen sich dieselbe Warteschlange (localStorage):
 * per Web Locks sendet immer nur ein Tab, sonst gingen Änderungen doppelt raus. Zusätzlich tragen Artikel-Anlagen
 * einen Idempotenz-Schlüssel, den der Server bei Wiederholungen erkennt.
 */
export async function flushQueue(): Promise<number> {
  if (flushing || !navigator.onLine) return 0;
  const locks = (navigator as any).locks as { request: (name: string, opts: unknown, cb: () => Promise<number>) => Promise<number> } | undefined;
  if (locks?.request) return locks.request('kiepe-queue', { ifAvailable: false }, flushNow);
  return flushNow();
}
async function flushNow(): Promise<number> {
  if (flushing) return 0;
  flushing = true;
  let sent = 0;
  try {
    while (true) {
      const q = queued();
      if (!q.length) break;
      const item = q[0];
      try {
        const r = await raw(item.method, item.path, item.body, item.headers);
        if (r.status >= 500) break;
      } catch {
        break; // immer noch offline
      }
      // erst nach dem Senden entfernen und dabei den aktuellen Stand lesen (ein anderer Tab kann etwas angehängt haben)
      const now = queued();
      saveQueue(now.length && now[0].at === item.at && now[0].path === item.path ? now.slice(1) : now.filter((x) => !(x.at === item.at && x.path === item.path)));
      sent++;
    }
  } finally {
    flushing = false;
  }
  return sent;
}

/** Beim Abmelden: Warteschlange verwerfen, damit sie nicht mit dem nächsten Konto gesendet wird. */
export function clearQueue() { saveQueue([]); }

export const get = <T = any>(p: string) => api<T>('GET', p);

/**
 * Bedingtes Laden: mit dem ETag des letzten Stands fragen, der Server antwortet bei Unverändertem mit 304
 * und liest dafür kaum Zeilen aus der Datenbank (D1-Kontingent). Gedacht für das Nachladen im Hintergrund.
 */
export async function getIfChanged<T = any>(path: string, etag?: string | null): Promise<{ changed: false } | { changed: true; data: T; etag: string | null }> {
  const r = await raw('GET', path, undefined, etag ? { 'if-none-match': etag } : {});
  if (r.status === 304) return { changed: false };
  const data = await handle<T>(r, true);
  return { changed: true, data, etag: r.headers.get('etag') };
}
export const post = <T = any>(p: string, b?: unknown, queue = false, headers?: Record<string, string>) => api<T>('POST', p, b ?? {}, { queue, headers });
export const patch = <T = any>(p: string, b: unknown, queue = false) => api<T>('PATCH', p, b, { queue });
export const del = <T = any>(p: string, queue = false) => api<T>('DELETE', p, undefined, { queue });
