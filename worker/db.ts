import type { Env } from './env';
import { HttpError, now, randomId } from './util';
import { migrate } from './schema';
import { LEGAL_DEFAULTS } from './legal';
import { unwrapDb } from './d1guard';

let migrated = false;

/**
 * Fallback: legt das Schema beim ersten Request an bzw. zieht neue Migrationen nach (siehe worker/schema.ts).
 * Im Normalfall kostet das pro Isolate-Start eine Abfrage des Schemas (je Anfrage, bis eine durch ist).
 */
export async function ensureSchema(env: Env): Promise<void> {
  if (migrated) return;
  // Kein gemeinsames Promise über Anfragen hinweg: Workers lassen ein Promise nur in der Anfrage auflösen, die es
  // erzeugt hat (sonst „promise created by a request that has since ended“). Jede Anfrage prüft beim Isolate-Start
  // selbst; migrate() ist idempotent. Kollidieren zwei parallele Läufe (z. B. doppelte Spalte), hilft ein zweiter Lauf.
  try {
    await migrate(env.DB);
  } catch {
    if (!migrated) await migrate(env.DB);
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
  /** API-Schlüssel von resend.com, im Admin-Bereich eingetragen (hat Vorrang vor RESEND_API_KEY) */
  resend_api_key: '',
  /** Personensuche: Nutzer finden sich beim Einladen per Name. Nur der Admin kann sie einschalten. */
  user_directory: 'false',
  /** Eigene Erweiterungen (docs/ERWEITERUNGEN.md): Mitglieder dürfen sie installieren; „false“ sperrt Installation, Tokens und Webhooks */
  extensions_enabled: 'true',
  accent: '#2f6b4f',
  welcome_text: '',
  /** KI-Bilder (Workers AI): an/aus, Limit-Modus auto|fixed|none, Anteil am Freikontingent in %, feste Bilder pro Person und Tag */
  ai_images: 'true',
  ai_image_limit: 'auto',
  ai_image_share: '50',
  ai_image_per_user: '10',
  /** über das tägliche Freikontingent hinaus (nur mit Workers Paid sinnvoll) */
  ai_image_beyond_free: 'false',
  /** Admins ohne Limit */
  ai_image_admin_exempt: 'true',
  /** D1-Schutzschaltung: Tagesbudget gelesener/geschriebener Zeilen (0 = aus), siehe worker/d1guard.ts */
  d1_daily_read_budget: '4000000',
  d1_daily_write_budget: '80000',
  ...LEGAL_DEFAULTS,
};

/**
 * Einstellungen werden pro Isolate kurz zwischengespeichert: sie ändern sich fast nie, wurden aber bei vielen
 * Anfragen (Katalog, Gast-Links, Startseite, E-Mail) jedes Mal komplett aus D1 gelesen (rund 30 Zeilen).
 * Änderungen über setSetting() wirken sofort in diesem Isolate, in anderen spätestens nach SETTINGS_TTL.
 */
export const SETTINGS_TTL = 60_000;
const settingsCache = new WeakMap<object, { at: number; data: Record<string, string> }>();

export function invalidateSettings(env: Env): void {
  settingsCache.delete(unwrapDb(env.DB));
}

export async function getSettings(env: Env): Promise<Record<string, string>> {
  const hit = settingsCache.get(unwrapDb(env.DB));
  if (hit && Date.now() - hit.at < SETTINGS_TTL) return { ...hit.data };
  const { results } = await env.DB.prepare('SELECT key, value FROM settings').all<{ key: string; value: string }>();
  const out = { ...DEFAULT_SETTINGS };
  // Zähler für ETags (rev_…) sind keine Einstellungen
  for (const r of results) if (!r.key.startsWith('rev_')) out[r.key] = r.value;
  settingsCache.set(unwrapDb(env.DB), { at: Date.now(), data: out });
  return { ...out };
}

export async function getSetting(env: Env, key: string): Promise<string | undefined> {
  return (await getSettings(env))[key];
}

export async function setSetting(env: Env, key: string, value: string): Promise<void> {
  await env.DB.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').bind(key, value).run();
  invalidateSettings(env);
}

export async function audit(env: Env, userId: string | null, action: string, target?: string, detail?: unknown, ip?: string): Promise<void> {
  await env.DB.prepare('INSERT INTO audit_log (id, user_id, action, target, detail, ip, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(randomId(), userId, action, target ?? null, detail === undefined ? null : JSON.stringify(detail), ip ?? null, now())
    .run();
}

/** Einfaches Fenster-Ratelimit in D1 (eine einzige Anweisung). Wirft 429, wenn das Limit erreicht ist. */
export async function rateLimit(env: Env, key: string, limit: number, windowMs: number): Promise<void> {
  const t = now();
  const row = await env.DB.prepare(
    `INSERT INTO rate_limits (key, count, reset_at) VALUES (?, 1, ?)
     ON CONFLICT(key) DO UPDATE SET count = CASE WHEN reset_at < ? THEN 1 ELSE count + 1 END, reset_at = CASE WHEN reset_at < ? THEN excluded.reset_at ELSE reset_at END
     RETURNING count`,
  ).bind(key, t + windowMs, t, t).first<{ count: number }>();
  if ((row?.count ?? 1) > limit) throw new HttpError(429, 'rate_limited', 'Zu viele Versuche. Bitte warte einen Moment.');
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
