/**
 * Fehlerübersicht für Admins (KONZEPT §14): fehlgeschlagene Importe, KI-Fehler, D1-Sparmodus, E-Mail- und Push-Fehler
 * landen gedrosselt in der Tabelle `errors`, damit das nie zur D1-Last wird:
 *  - Gleiche Fehler (kind + code + path) innerhalb von 10 Minuten zählen nur `count` hoch statt neue Zeilen anzulegen.
 *  - Im selben Isolate werden Wiederholungen binnen 60 Sekunden gar nicht erst geschrieben, sondern im Speicher gezählt
 *    und beim nächsten Schreiben nachgetragen.
 *  - Höchstens 200 Schreibvorgänge pro Tag und Isolate; danach wird verworfen.
 *  - Aufbewahrung 30 Tage (täglicher Cron, `cleanupErrors`).
 * recordError wirft nie: ein Fehler beim Protokollieren darf keine Anfrage kaputtmachen.
 */
import type { Env } from './env';
import { now, randomId } from './util';

export const ERROR_KINDS = ['import', 'ai', 'd1', 'email', 'push', 'other'] as const;
export type ErrorKind = (typeof ERROR_KINDS)[number];

export const ERROR_WINDOW_MS = 10 * 60_000;
export const ERROR_MEMO_MS = 60_000;
export const ERROR_DAILY_MAX = 200;
export const ERROR_RETENTION_DAYS = 30;

export interface ErrorRecord { kind: ErrorKind; code: string; message?: string; path?: string; userId?: string | null }

const memo = new Map<string, { at: number; pending: number }>();
let budgetDay = '';
let budgetUsed = 0;

/** Nur für Tests: Zustand im Isolate zurücksetzen. */
export function resetErrorState(): void { memo.clear(); budgetDay = ''; budgetUsed = 0; }

/** IDs in Pfaden durch :id ersetzen, Query abschneiden (damit gleiche Fehler zusammenfallen). */
export function normalizePath(p: string): string {
  return p.split('?')[0].split('/').map((s) => (/^[0-9a-f-]{8,}$/i.test(s) || /^[A-Za-z0-9_-]{16,}$/.test(s) || /^\d+$/.test(s) ? ':id' : s)).join('/').slice(0, 120);
}

const clean = (s: unknown, n: number) => String(s ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);

export async function recordError(env: Env, e: ErrorRecord): Promise<void> {
  try {
    const t = now();
    const kind: ErrorKind = ERROR_KINDS.includes(e.kind) ? e.kind : 'other';
    const code = clean(e.code, 60);
    const path = clean(e.path, 120);
    const key = `${kind}|${code}|${path}`;
    const seen = memo.get(key);
    if (seen && t - seen.at < ERROR_MEMO_MS) { seen.pending++; return; }
    const day = new Date(t).toISOString().slice(0, 10);
    if (day !== budgetDay) { budgetDay = day; budgetUsed = 0; }
    if (budgetUsed >= ERROR_DAILY_MAX) return;
    budgetUsed++;
    const extra = seen?.pending ?? 0;
    if (memo.size > 300) memo.clear();
    memo.set(key, { at: t, pending: 0 });
    const message = clean(e.message, 300);
    const up = await env.DB.prepare(
      `UPDATE errors SET count = count + ?, at = ?, message = ? WHERE id = (SELECT id FROM errors WHERE kind = ? AND code = ? AND path = ? AND at > ? ORDER BY at DESC LIMIT 1)`,
    ).bind(1 + extra, t, message, kind, code, path, t - ERROR_WINDOW_MS).run();
    if (!(up.meta?.changes ?? 0)) {
      await env.DB.prepare('INSERT INTO errors (id, at, kind, code, message, path, user_id, count) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(randomId(12), t, kind, code, message, path, e.userId ?? null, 1 + extra).run();
    }
  } catch { /* Protokollieren darf nie stören */ }
}

export interface ErrorRow { id: string; at: number; kind: ErrorKind; code: string; message: string; path: string; userId: string | null; count: number }

export async function listErrors(env: Env, days: number): Promise<ErrorRow[]> {
  const d = Math.min(Math.max(Math.floor(days) || 7, 1), ERROR_RETENTION_DAYS);
  const { results } = await env.DB.prepare('SELECT id, at, kind, code, message, path, user_id, count FROM errors WHERE at > ? ORDER BY at DESC LIMIT 300').bind(now() - d * 864e5).all<any>();
  return results.map((r) => ({ id: r.id, at: r.at, kind: r.kind, code: r.code, message: r.message, path: r.path, userId: r.user_id, count: r.count }));
}

/** Täglich im Cron: Einträge älter als 30 Tage löschen (Index idx_errors_at). */
export async function cleanupErrors(env: Env): Promise<void> {
  await env.DB.prepare('DELETE FROM errors WHERE at < ?').bind(now() - ERROR_RETENTION_DAYS * 864e5).run();
}

/** Aus einer Ausnahme der Fehlerart zuordnen (D1-/SQLite-Meldungen als "d1"). */
export function kindOfException(err: unknown): ErrorKind {
  const m = String((err as Error)?.message ?? err);
  return /D1_|SQLITE_|sqlite|database is locked|too many SQL variables|D1 DB/i.test(m) ? 'd1' : 'other';
}
