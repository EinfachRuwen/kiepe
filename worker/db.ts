import schema from '../migrations/0001_init.sql';
import type { Env } from './env';
import { HttpError, now, randomId } from './util';

let migrated = false;

/** Fallback: legt das Schema beim ersten Request an, falls die Migrationen nicht ausgeführt wurden. */
export async function ensureSchema(env: Env): Promise<void> {
  if (migrated) return;
  const row = await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='rate_limits'").first();
  if (!row) {
    const statements = schema
      .split('\n')
      .filter((l) => !l.trim().startsWith('--'))
      .join('\n')
      .split(';')
      .map((s) => s.trim())
      .filter(Boolean);
    await env.DB.batch(statements.map((s) => env.DB.prepare(s)));
  }
  migrated = true;
}

export const DEFAULT_SETTINGS: Record<string, string> = {
  instance_name: 'Kiepe',
  registration_open: 'false',
  require_email_verification: 'false',
  email_provider: 'auto',
  email_from: '',
  email_webhook_url: '',
  accent: '#2f6b4f',
  welcome_text: '',
};

export async function getSettings(env: Env): Promise<Record<string, string>> {
  const { results } = await env.DB.prepare('SELECT key, value FROM settings').all<{ key: string; value: string }>();
  const out = { ...DEFAULT_SETTINGS };
  for (const r of results) out[r.key] = r.value;
  return out;
}

export async function getSetting(env: Env, key: string): Promise<string | undefined> {
  const r = await env.DB.prepare('SELECT value FROM settings WHERE key = ?').bind(key).first<{ value: string }>();
  return r?.value ?? DEFAULT_SETTINGS[key];
}

export async function setSetting(env: Env, key: string, value: string): Promise<void> {
  await env.DB.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').bind(key, value).run();
}

export async function audit(env: Env, userId: string | null, action: string, target?: string, detail?: unknown, ip?: string): Promise<void> {
  await env.DB.prepare('INSERT INTO audit_log (id, user_id, action, target, detail, ip, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(randomId(), userId, action, target ?? null, detail === undefined ? null : JSON.stringify(detail), ip ?? null, now())
    .run();
}

/** Einfaches Fenster-Ratelimit in D1. Wirft 429, wenn das Limit erreicht ist. */
export async function rateLimit(env: Env, key: string, limit: number, windowMs: number): Promise<void> {
  const t = now();
  const row = await env.DB.prepare('SELECT count, reset_at FROM rate_limits WHERE key = ?').bind(key).first<{ count: number; reset_at: number }>();
  if (!row || row.reset_at < t) {
    await env.DB.prepare('INSERT INTO rate_limits (key, count, reset_at) VALUES (?, 1, ?) ON CONFLICT(key) DO UPDATE SET count = 1, reset_at = excluded.reset_at').bind(key, t + windowMs).run();
    return;
  }
  if (row.count >= limit) throw new HttpError(429, 'rate_limited', 'Zu viele Versuche. Bitte warte einen Moment.');
  await env.DB.prepare('UPDATE rate_limits SET count = count + 1 WHERE key = ?').bind(key).run();
}

export type ListRole = 'owner' | 'editor' | 'viewer';
const RANK: Record<ListRole, number> = { viewer: 1, editor: 2, owner: 3 };

/** Prüft die Mitgliedschaft in einer Liste mit Mindestrolle. */
export async function requireListRole(env: Env, userId: string, listId: string, min: ListRole): Promise<ListRole> {
  const m = await env.DB.prepare('SELECT role FROM list_members WHERE list_id = ? AND user_id = ?').bind(listId, userId).first<{ role: ListRole }>();
  if (!m) throw new HttpError(404, 'not_found', 'Liste nicht gefunden');
  if (RANK[m.role] < RANK[min]) throw new HttpError(403, 'forbidden', 'Dafür fehlen dir die Rechte in dieser Liste');
  return m.role;
}

export async function userCount(env: Env): Promise<number> {
  const r = await env.DB.prepare('SELECT COUNT(*) AS n FROM users').first<{ n: number }>();
  return r?.n ?? 0;
}
