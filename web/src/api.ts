// Fetch-Wrapper mit CSRF-Token und Offline-Warteschlange für Änderungen.
let csrf = '';
export function setCsrf(token: string | null | undefined) { csrf = token ?? ''; }

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}

interface Queued { method: string; path: string; body?: unknown; at: number }
const QUEUE_KEY = 'kiepe.queue';
const listeners = new Set<() => void>();

export function queued(): Queued[] {
  try { return JSON.parse(localStorage.getItem(QUEUE_KEY) ?? '[]'); } catch { return []; }
}
function saveQueue(q: Queued[]) {
  localStorage.setItem(QUEUE_KEY, JSON.stringify(q));
  listeners.forEach((l) => l());
}
export function onQueueChange(fn: () => void) { listeners.add(fn); return () => listeners.delete(fn); }

async function raw(method: string, path: string, body?: unknown, extraHeaders: Record<string, string> = {}): Promise<Response> {
  const headers: Record<string, string> = { accept: 'application/json', ...extraHeaders };
  let payload: BodyInit | undefined;
  if (body instanceof Blob || body instanceof ArrayBuffer) payload = body as BodyInit;
  else if (body !== undefined) { headers['content-type'] = 'application/json'; payload = JSON.stringify(body); }
  if (method !== 'GET' && csrf) headers['x-csrf-token'] = csrf;
  return fetch(path, { method, headers, body: payload, credentials: 'same-origin' });
}

async function handle<T>(r: Response): Promise<T> {
  const data = r.status === 204 || r.status === 202 ? {} : await r.json().catch(() => ({}));
  if (!r.ok) throw new ApiError(r.status, (data as any).error ?? 'error', (data as any).message ?? `Fehler ${r.status}`);
  return data as T;
}

export async function api<T = any>(method: string, path: string, body?: unknown, opts: { queue?: boolean; headers?: Record<string, string> } = {}): Promise<T> {
  try {
    const r = await raw(method, path, body, opts.headers);
    return await handle<T>(r);
  } catch (e) {
    // Netzwerkfehler bei Änderungen: in die Warteschlange, später senden
    if (!(e instanceof ApiError) && opts.queue && method !== 'GET') {
      saveQueue([...queued(), { method, path, body, at: Date.now() }]);
      return {} as T;
    }
    throw e;
  }
}

let flushing = false;
export async function flushQueue(): Promise<number> {
  if (flushing || !navigator.onLine) return 0;
  flushing = true;
  let sent = 0;
  try {
    let q = queued();
    while (q.length) {
      const item = q[0];
      try {
        const r = await raw(item.method, item.path, item.body);
        if (r.status >= 500) break;
      } catch {
        break; // immer noch offline
      }
      q = q.slice(1);
      saveQueue(q);
      sent++;
    }
  } finally {
    flushing = false;
  }
  return sent;
}

export const get = <T = any>(p: string) => api<T>('GET', p);
export const post = <T = any>(p: string, b?: unknown, queue = false) => api<T>('POST', p, b ?? {}, { queue });
export const patch = <T = any>(p: string, b: unknown, queue = false) => api<T>('PATCH', p, b, { queue });
export const del = <T = any>(p: string, queue = false) => api<T>('DELETE', p, undefined, { queue });
