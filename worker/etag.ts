import type { Context } from 'hono';
import { sha256 } from './util';

/** Schwacher ETag aus beliebigen Teilen (kurzer Hash, damit der Header klein bleibt). */
export async function makeEtag(...parts: unknown[]): Promise<string> {
  return `W/"${(await sha256(parts.join('|'))).slice(0, 20)}"`;
}

/** Hat der Client genau diesen Stand schon? (If-None-Match, auch Listen und schwache Schreibweise) */
export function etagMatches(c: Context, etag: string): boolean {
  const h = c.req.header('if-none-match');
  if (!h) return false;
  const strip = (s: string) => s.trim().replace(/^W\//, '');
  const want = strip(etag);
  return h.split(',').some((x) => x.trim() === '*' || strip(x) === want);
}

/**
 * Bibliotheks-Revision: wird nach jeder schreibenden Anfrage außerhalb der Einkaufslisten hochgezählt (siehe worker/index.ts).
 * Daraus entsteht der ETag der Rezept-Bibliothek: unverändert = 304 und keine einzige Rezeptzeile gelesen.
 */
const REV_KEY = 'rev_library';

/** Zähler in der Tabelle settings (immer frisch aus D1, eine Zeile). */
export async function getRev(env: { DB: D1Database }, key: string): Promise<string> {
  const r = await env.DB.prepare('SELECT value FROM settings WHERE key = ?').bind(key).first<{ value: string }>();
  return r?.value ?? '0';
}

export async function bumpRev(env: { DB: D1Database }, key: string): Promise<void> {
  await env.DB.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .bind(key, `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`).run();
}

export const libraryRev = (env: { DB: D1Database }) => getRev(env, REV_KEY);
export const bumpLibraryRev = (env: { DB: D1Database }) => bumpRev(env, REV_KEY);

/** Schreibende Anfragen, die die Bibliothek sicher nicht ändern (Listen, Gäste, Anmeldung, Karten, Geschäfte …). */
const NO_LIBRARY_CHANGE = /^\/api\/(lists|guest|auth|push|quickadd|learned|cards|stores|tokens|icons|icon-reset|photos)(\/|$)/;

export function mayChangeLibrary(method: string, path: string): boolean {
  return method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS' && !NO_LIBRARY_CHANGE.test(path);
}
