/**
 * Verbrauch von Workers AI zählen und daraus Limits für KI-Bilder ableiten, die sich selbst anpassen.
 *
 * Workers AI rechnet in „Neurons“ ab: 10.000 pro Tag sind frei (Neustart 00:00 UTC). Kiepe zählt deshalb jeden
 * Aufruf (Texte und Bilder) pro Tag, Person und Art mit und verteilt das Bildbudget so, dass
 *  1. die ganze Instanz deutlich unter dem Freikontingent bleibt (Sicherheitsabstand, auch mit Rezept-Scans usw.),
 *  2. jede Person einen fairen Anteil bekommt, der sich danach richtet, wie viele andere gerade Bilder erstellen
 *     und wie viel sie üblicherweise brauchen. Wer allein ist, bekommt viel, bei vielen aktiven Leuten weniger.
 * Admins können das Ganze abschalten, feste Werte setzen oder die Limits aufheben.
 */
import type { Env } from './env';
import { getSettings } from './db';

/** Freikontingent von Workers AI pro Tag (Neurons). */
export const FREE_NEURONS = 10_000;
/** Höchstens so viel vom Freikontingent darf die ganze Instanz an einem Tag verbrauchen, bevor Bilder pausieren. */
export const SAFE_SHARE = 0.8;
/** Ein Bild mit flux-1-schnell: 1024×1024 = 4 Kacheln à 4,8 Neurons + 4 Schritte à 9,6 Neurons, aufgerundet. */
export const NEURONS_PER_IMAGE = 58;
/** Hilfstext (Bildbeschreibung auf Englisch) vor jedem Bild, grob. */
export const NEURONS_PER_PROMPT = 15;
/** Nie mehr als so viele Bilder pro Person und Tag im Automatik-Modus. */
export const AUTO_MAX_PER_USER = 50;
/** Mindestens so viele Bilder pro Person und Tag, solange das Gesamtbudget reicht. */
export const AUTO_MIN_PER_USER = 3;

export type UsageKind = 'image' | 'scan' | 'nutrition' | 'translate' | 'prompt' | 'import' | 'receipt';

/** UTC-Tag wie bei Workers AI (Neustart 00:00 UTC). */
export const utcDay = (t = Date.now()) => new Date(t).toISOString().slice(0, 10);
const nextReset = (t = Date.now()) => { const d = new Date(t); d.setUTCHours(24, 0, 0, 0); return d.getTime(); };

/** Grobe Neurons-Schätzung für Sprachmodelle (Llama 4 Scout: 24.545 Neurons/Mio. Eingabe, 77.273/Mio. Ausgabe). */
export function textNeurons(res: unknown, inputChars = 0, images = 0): number {
  const u = (res as any)?.usage;
  const inTok = Number(u?.prompt_tokens) || Math.ceil(inputChars / 3.5) + images * 1600;
  const outTok = Number(u?.completion_tokens) || Math.ceil(String((res as any)?.response ?? '').length / 3.5);
  return Math.round(((inTok * 24_545 + outTok * 77_273) / 1_000_000) * 10) / 10;
}

export async function recordUsage(env: Env, userId: string, kind: UsageKind, neurons: number, calls = 1): Promise<void> {
  if (!neurons && !calls) return;
  await env.DB.prepare(
    `INSERT INTO ai_usage (day, user_id, kind, calls, neurons) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(day, user_id, kind) DO UPDATE SET calls = MAX(0, calls + excluded.calls), neurons = MAX(0, neurons + excluded.neurons)`,
  ).bind(utcDay(), userId, kind, calls, neurons).run().catch(() => undefined);
}

export interface ImageSettings {
  enabled: boolean;
  mode: 'auto' | 'fixed' | 'none';
  /** Anteil des Freikontingents für Bilder (Prozent, Automatik) */
  share: number;
  /** feste Bilder pro Person und Tag */
  perUser: number;
  /** Freikontingent überschreiten erlauben (nur sinnvoll mit Workers Paid) */
  beyondFree: boolean;
  adminExempt: boolean;
}

export function imageSettings(s: Record<string, string>): ImageSettings {
  const num = (v: string | undefined, d: number, lo: number, hi: number) => { const n = Number(v); return Number.isFinite(n) && v !== '' && v !== undefined ? Math.min(hi, Math.max(lo, Math.round(n))) : d; };
  return {
    enabled: s.ai_images !== 'false',
    mode: s.ai_image_limit === 'fixed' || s.ai_image_limit === 'none' ? s.ai_image_limit : 'auto',
    share: num(s.ai_image_share, 50, 5, 80),
    perUser: num(s.ai_image_per_user, 10, 1, 500),
    beyondFree: s.ai_image_beyond_free === 'true',
    adminExempt: s.ai_image_admin_exempt !== 'false',
  };
}

export interface QuotaInput {
  settings: ImageSettings;
  isAdmin: boolean;
  /** Neurons heute insgesamt (alle Arten, alle Personen) */
  neuronsToday: number;
  /** Neurons heute nur für Bilder (alle Personen) */
  imageNeuronsToday: number;
  /** Bilder dieser Person heute */
  mineToday: number;
  /** andere Personen, die in den letzten 7 Tagen Bilder erstellt haben: heute und Schnitt pro aktivem Tag */
  others: Array<{ today: number; avg: number }>;
}

export interface Quota {
  enabled: boolean;
  unlimited: boolean;
  /** Tageslimit für diese Person (null = ohne Limit) */
  limit: number | null;
  used: number;
  /** noch möglich heute (null = ohne Limit) */
  remaining: number | null;
  mode: ImageSettings['mode'];
  /** warum gerade nichts geht */
  reason?: 'off' | 'personal' | 'instance';
  resetsAt: number;
}

/** Reine Rechnung, damit sie sich testen lässt. */
export function computeQuota(q: QuotaInput, t = Date.now()): Quota {
  const base = { used: q.mineToday, mode: q.settings.mode, resetsAt: nextReset(t) };
  if (!q.settings.enabled) return { ...base, enabled: false, unlimited: false, limit: 0, remaining: 0, reason: 'off' };
  if (q.settings.mode === 'none' || (q.isAdmin && q.settings.adminExempt)) return { ...base, enabled: true, unlimited: true, limit: null, remaining: null };

  const cost = NEURONS_PER_IMAGE + NEURONS_PER_PROMPT;
  // Was die Instanz heute noch für Bilder ausgeben darf, ohne in die Nähe des Freikontingents zu kommen.
  const imageBudget = q.settings.mode === 'auto' ? FREE_NEURONS * (q.settings.share / 100) : Infinity;
  const left = q.settings.beyondFree
    ? imageBudget - q.imageNeuronsToday
    : Math.min(imageBudget - q.imageNeuronsToday, FREE_NEURONS * SAFE_SHARE - q.neuronsToday);
  const instanceLeft = Number.isFinite(left) ? Math.max(0, Math.floor(left / cost)) : Infinity;

  let limit: number;
  if (q.settings.mode === 'fixed') limit = q.settings.perUser;
  else {
    const budgetImages = Math.floor(imageBudget / cost);
    const people = q.others.length + 1;
    const fair = Math.max(AUTO_MIN_PER_USER, Math.floor(budgetImages / people));
    // Für die anderen zurückhalten, was sie üblicherweise noch brauchen (höchstens ihren fairen Anteil).
    const othersUsed = q.others.reduce((s, o) => s + o.today, 0);
    const reserved = q.others.reduce((s, o) => s + Math.max(0, Math.min(fair, Math.ceil(o.avg)) - o.today), 0);
    limit = Math.min(AUTO_MAX_PER_USER, Math.max(fair, budgetImages - othersUsed - reserved));
  }
  const remaining = Math.max(0, Math.min(limit - q.mineToday, instanceLeft));
  const reason = remaining > 0 ? undefined : q.mineToday >= limit ? 'personal' : 'instance';
  return { ...base, enabled: true, unlimited: false, limit, remaining, ...(reason ? { reason } : {}) };
}

/** Kontingent für eine Person aus der Datenbank berechnen. */
export async function imageQuota(env: Env, user: { id: string; role: string }, settings?: Record<string, string>): Promise<Quota> {
  const s = imageSettings(settings ?? (await getSettings(env)));
  const day = utcDay();
  const weekAgo = utcDay(Date.now() - 6 * 864e5);
  const [tot, img, others] = await Promise.all([
    env.DB.prepare('SELECT COALESCE(SUM(neurons), 0) AS n FROM ai_usage WHERE day = ?').bind(day).first<{ n: number }>(),
    env.DB.prepare("SELECT COALESCE(SUM(neurons), 0) AS n, COALESCE(SUM(CASE WHEN user_id = ? THEN calls ELSE 0 END), 0) AS mine FROM ai_usage WHERE day = ? AND kind = 'image'").bind(user.id, day).first<{ n: number; mine: number }>(),
    env.DB.prepare(
      `SELECT user_id, SUM(CASE WHEN day = ? THEN calls ELSE 0 END) AS today, SUM(calls) * 1.0 / COUNT(DISTINCT day) AS avg
       FROM ai_usage WHERE kind = 'image' AND day >= ? AND user_id != ? GROUP BY user_id`,
    ).bind(day, weekAgo, user.id).all<{ user_id: string; today: number; avg: number }>(),
  ]);
  // Neurons der Bild-Beschreibungen zählen zum Bildbudget
  const prompt = await env.DB.prepare("SELECT COALESCE(SUM(neurons), 0) AS n FROM ai_usage WHERE day = ? AND kind = 'prompt'").bind(day).first<{ n: number }>();
  return computeQuota({
    settings: s, isAdmin: user.role === 'admin',
    neuronsToday: tot?.n ?? 0, imageNeuronsToday: (img?.n ?? 0) + (prompt?.n ?? 0), mineToday: img?.mine ?? 0,
    others: others.results.map((o) => ({ today: Number(o.today) || 0, avg: Number(o.avg) || 0 })),
  });
}

/** Übersicht für den Admin-Bereich. */
export async function usageOverview(env: Env) {
  const day = utcDay();
  const weekAgo = utcDay(Date.now() - 6 * 864e5);
  const [byKind, byDay, users] = await Promise.all([
    env.DB.prepare('SELECT kind, SUM(calls) AS calls, SUM(neurons) AS neurons FROM ai_usage WHERE day = ? GROUP BY kind').bind(day).all<{ kind: string; calls: number; neurons: number }>(),
    env.DB.prepare('SELECT day, SUM(neurons) AS neurons, SUM(CASE WHEN kind = \'image\' THEN calls ELSE 0 END) AS images FROM ai_usage WHERE day >= ? GROUP BY day ORDER BY day').bind(weekAgo).all<{ day: string; neurons: number; images: number }>(),
    env.DB.prepare(
      `SELECT a.user_id, u.name, SUM(CASE WHEN a.day = ? THEN a.calls ELSE 0 END) AS today, SUM(a.calls) AS week
       FROM ai_usage a LEFT JOIN users u ON u.id = a.user_id WHERE a.kind = 'image' AND a.day >= ? GROUP BY a.user_id ORDER BY week DESC LIMIT 20`,
    ).bind(day, weekAgo).all<{ user_id: string; name: string | null; today: number; week: number }>(),
  ]);
  const neuronsToday = byKind.results.reduce((s, r) => s + (Number(r.neurons) || 0), 0);
  return {
    day, freeNeurons: FREE_NEURONS, safeNeurons: FREE_NEURONS * SAFE_SHARE, neuronsPerImage: NEURONS_PER_IMAGE + NEURONS_PER_PROMPT,
    neuronsToday: Math.round(neuronsToday), byKind: byKind.results.map((r) => ({ kind: r.kind, calls: Number(r.calls), neurons: Math.round(Number(r.neurons)) })),
    week: byDay.results.map((r) => ({ day: r.day, neurons: Math.round(Number(r.neurons)), images: Number(r.images) })),
    users: users.results.map((r) => ({ id: r.user_id, name: r.name ?? '–', today: Number(r.today), week: Number(r.week) })),
  };
}

/** Darf ein Text-KI-Aufruf (z. B. beim Rezept-Import) heute noch laufen, ohne das Freikontingent zu gefährden? */
export async function aiBudgetLeft(env: Env): Promise<boolean> {
  const s = imageSettings(await getSettings(env));
  if (s.beyondFree) return true;
  const r = await env.DB.prepare('SELECT COALESCE(SUM(neurons), 0) AS n FROM ai_usage WHERE day = ?').bind(utcDay()).first<{ n: number }>().catch(() => null);
  return (r?.n ?? 0) < FREE_NEURONS * SAFE_SHARE;
}
