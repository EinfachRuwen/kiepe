// ALTES Median-Modell, nur noch als Vergleichsbasis für scripts/backtest.ts.
// Nachkauf-Vorschläge aus der Kaufhistorie. Reine Funktionen, keine Datenbank.
// Ideen: Median statt Durchschnitt, Streuung (MAD), Muster (Wochentag, abwechselnd, regelmäßig, unregelmäßig),
// neuere Abstände zählen mehr, Artikel ohne neuen Kauf werden als "nicht mehr gebraucht" abgewertet,
// und in den ersten Wochen wird nur gelernt (keine Vorschläge).
const DAY = 86400000;

export interface RepurchaseConfig {
  minAccountDays: number; // so lange muss das Konto Kaufdaten haben, bevor Vorschläge kommen
  minPurchases: number; // so viele verschiedene Kauftage pro Artikel
  minConfidence: number;
  maxSuggestions: number;
}
export const DEFAULT_CFG: RepurchaseConfig = { minAccountDays: 21, minPurchases: 3, minConfidence: 0.5, maxSuggestions: 8 };

export type Pattern = 'weekly' | 'regular' | 'alternating' | 'irregular';
export interface Purchase { key: string; name: string; at: number }
export interface Suggestion {
  key: string; name: string; lastAt: number; expectedAt: number; intervalDays: number; spreadDays: number;
  confidence: number; pattern: Pattern; purchases: number; overdueDays: number; reason: string;
}
export interface Analysis { learning: boolean; accountDays: number; reason?: string; suggestions: Suggestion[]; items: number }

const median = (a: number[]): number => { const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const mad = (a: number[], m: number): number => median(a.map((x) => Math.abs(x - m)));
function weightedMedian(v: number[], w: number[]): number {
  const p = v.map((x, i) => [x, w[i]] as const).sort((a, b) => a[0] - b[0]);
  const tot = p.reduce((s, x) => s + x[1], 0); let acc = 0;
  for (const [x, wt] of p) { acc += wt; if (acc >= tot / 2) return x; }
  return p[p.length - 1][0];
}

/** Kauftage (je Tag höchstens ein Kauf pro Artikel). */
function dayStamps(ts: number[]): number[] {
  const seen = new Set<number>(); const out: number[] = [];
  for (const t of [...ts].sort((a, b) => a - b)) { const d = Math.floor(t / DAY); if (!seen.has(d)) { seen.add(d); out.push(d * DAY + (t - d * DAY)); } }
  return out;
}

export function analyzeItem(name: string, key: string, times: number[], now: number, cfg = DEFAULT_CFG): Suggestion | null {
  const t = dayStamps(times);
  if (t.length < cfg.minPurchases) return null;
  const iv: number[] = [];
  for (let i = 1; i < t.length; i++) iv.push((t[i] - t[i - 1]) / DAY);
  const last = t[t.length - 1];
  const elapsed = (now - last) / DAY;
  const w = iv.map((_, i) => Math.pow(0.75, iv.length - 1 - i)); // neuere Abstände zählen mehr
  let m = weightedMedian(iv, w);
  let spread = Math.max(mad(iv, median(iv)) * 1.4826, 0.12 * m, 0.7);
  let pattern: Pattern = 'regular';
  let reason = '';

  // Abwechselnd kurz/lang: letzter Abstand ähnelt dem drittletzten, aber nicht dem vorletzten
  let alt = false;
  if (iv.length >= 4) {
    const [a, b, c] = [iv[iv.length - 1], iv[iv.length - 2], iv[iv.length - 3]];
    alt = Math.abs(a - c) <= 0.25 * Math.max(a, c) && Math.abs(a - b) >= 0.5 * Math.max(a, b);
    if (alt) {
      pattern = 'alternating';
      m = b; // als Nächstes kommt wieder der andere Abstand
      spread = Math.max(0.15 * m, 1);
      reason = `wechselt zwischen kurz (${Math.round(Math.min(a, b))} Tage) und lang (${Math.round(Math.max(a, b))} Tage)`;
    }
  }
  // Wochentags-Muster: alle Abstände fast genau Vielfache von 7
  const near7 = iv.every((d) => d >= 6 && Math.abs(d / 7 - Math.round(d / 7)) * 7 <= 0.5);
  if (!alt && near7 && iv.length >= 2) {
    pattern = 'weekly';
    m = Math.max(7, Math.round(m / 7) * 7);
    spread = 1.2;
    const wd = new Date(last).getUTCDay();
    reason = `meist am gleichen Wochentag (${['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'][wd]}), etwa alle ${m} Tage`;
  }
  const cv = spread / m;
  if (pattern === 'regular') {
    if (cv > 0.7) pattern = 'irregular';
    reason = pattern === 'irregular' ? 'sehr unregelmäßig' : `etwa alle ${Math.round(m)} Tage`;
  }
  // Vertrauen
  const nFactor = 1 - Math.exp(-(t.length - 1) / 3);
  const regularity = pattern === 'irregular' ? 0.25 : Math.max(0.2, 1 - Math.min(cv, 1) * 0.8);
  const patBonus = pattern === 'weekly' ? 1.1 : pattern === 'alternating' ? 0.9 : 1;
  // Abwanderung: lange kein Kauf, deutlich über dem Üblichen
  const lateRatio = elapsed / (m + spread);
  const churn = lateRatio <= 2.2 ? 1 : Math.max(0, 1 - (lateRatio - 2.2) / 1.5);
  const confidence = Math.min(1, nFactor * regularity * patBonus) * churn;
  const expectedAt = last + m * DAY;
  const overdue = elapsed - m;
  // fällig ab etwas vor dem erwarteten Tag
  const dueFrom = m - Math.min(spread, 0.15 * m + 0.5);
  if (elapsed < dueFrom) return null;
  return { key, name, lastAt: last, expectedAt, intervalDays: Math.round(m * 10) / 10, spreadDays: Math.round(spread * 10) / 10, confidence: Math.round(confidence * 100) / 100, pattern, purchases: t.length, overdueDays: Math.round(overdue * 10) / 10, reason };
}

export function analyze(purchases: Purchase[], now: number, cfg: Partial<RepurchaseConfig> = {}): Analysis {
  const c = { ...DEFAULT_CFG, ...cfg };
  if (!purchases.length) return { learning: true, accountDays: 0, reason: 'noch keine Käufe', suggestions: [], items: 0 };
  const first = Math.min(...purchases.map((p) => p.at));
  const accountDays = (now - first) / DAY;
  const by = new Map<string, { name: string; ts: number[] }>();
  for (const p of purchases) { const e = by.get(p.key) ?? { name: p.name, ts: [] }; e.ts.push(p.at); e.name = p.name; by.set(p.key, e); }
  if (accountDays < c.minAccountDays) return { learning: true, accountDays: Math.floor(accountDays), reason: `Kiepe lernt noch (${Math.floor(accountDays)} von ${c.minAccountDays} Tagen)`, suggestions: [], items: by.size };
  const out: Suggestion[] = [];
  for (const [key, e] of by) { const s = analyzeItem(e.name, key, e.ts, now, c); if (s && s.confidence >= c.minConfidence) out.push(s); }
  out.sort((a, b) => b.confidence - a.confidence || b.overdueDays - a.overdueDays);
  return { learning: false, accountDays: Math.floor(accountDays), suggestions: out.slice(0, c.maxSuggestions), items: by.size };
}
