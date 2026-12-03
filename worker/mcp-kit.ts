// Gemeinsamer Unterbau der MCP-Werkzeuge: Typ, Schema-Helfer und der Weg zu den REST-Routen.
// Neue Werkzeuge rufen möglichst die vorhandene Route auf (rest()), damit Prüfungen, Rechte, Ereignisse und
// Live-Abgleich genau wie in der App laufen und keine Logik doppelt entsteht.
import type { Context, Hono } from 'hono';
import type { AppEnv, AuthInfo } from './env';
import { HttpError } from './util';

export interface McpTool {
  name: string;
  /** Anzeigename für Clients (MCP "title") */
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  scope: 'read' | 'write';
  /** löscht oder überschreibt etwas endgültig */
  destructive?: boolean;
  /** greift auf fremde Webseiten zu */
  openWorld?: boolean;
  run: (a: AuthInfo, args: any, c: Context<AppEnv>) => Promise<unknown>;
}

export const str = (description: string) => ({ type: 'string', description });
export const num = (description: string) => ({ type: 'number', description });
export const bool = (description: string) => ({ type: 'boolean', description });
export const arr = (description: string) => ({ type: 'array', items: { type: 'string' }, description });
export const obj = (properties: Record<string, unknown>, required?: string[]) => ({ type: 'object', properties, ...(required ? { required } : {}) });
export const DAY = str('Datum JJJJ-MM-TT');

let app: Hono<AppEnv> | null = null;
/** index.ts meldet die App an (vermeidet einen Import-Kreis mcp ↔ index). */
export function setRestApp(a: Hono<AppEnv>) { app = a; }

/** Entfernt undefined-Werte (Teil-Updates). */
export const defined = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));

/**
 * Ruft eine REST-Route der eigenen App mit demselben Token auf. path beginnt mit /api.
 * Fehler kommen als HttpError mit der Meldung der Route zurück.
 */
export async function rest<T = any>(c: Context<AppEnv>, method: string, path: string, body?: unknown, query?: Record<string, unknown>): Promise<T> {
  if (!app) throw new HttpError(500, 'internal', 'MCP ist nicht mit der App verbunden');
  const url = new URL(path, c.req.url);
  for (const [k, v] of Object.entries(query ?? {})) if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
  const headers: Record<string, string> = { authorization: c.req.header('authorization') ?? '', accept: 'application/json' };
  let payload: BodyInit | undefined;
  if (body instanceof Uint8Array) { payload = body; headers['content-type'] = 'application/octet-stream'; }
  else if (body !== undefined) { payload = JSON.stringify(body); headers['content-type'] = 'application/json'; }
  const res = await app.fetch(new Request(url, { method, headers, body: payload }), c.env, c.executionCtx);
  const text = await res.text();
  let data: any = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!res.ok) throw new HttpError(res.status, data?.error ?? 'error', data?.message ?? `Fehler ${res.status}`);
  return data as T;
}

/** Base64 (auch als data:-URL) → Bytes */
export const fromBase64 = (s: string) => Uint8Array.from(atob(String(s).replace(/^data:[^,]+,/, '')), (ch) => ch.charCodeAt(0));
/** Euro-Betrag (Zahl oder "2,49") → Cent */
export const cents = (v: unknown): number | null | undefined => v === undefined ? undefined : v === null ? null : Math.round(Number(String(v).replace(',', '.')) * 100);
