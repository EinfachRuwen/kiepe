// Nachkauf-Vorschläge aus der Kaufhistorie. Reine Funktionen, keine Datenbank.
// Kern (seit Schritt 2, Beleg: scripts/backtest-report.md):
//  - Weibull-Überlebenszeit: aus den Abständen werden Form k (wie regelmäßig) und Skala λ (wie oft) geschätzt.
//    Vorgeschlagen wird, wenn der nächste Kauf mit mindestens 25 % in den nächsten 3 Tagen zu erwarten ist.
//  - Bayes-Glättung: bei wenigen Käufen zieht der Schätzer Richtung "unregelmäßig, etwa alle 20 Tage",
//    damit zwei, drei Zufälle keinen sicheren Rhythmus vortäuschen.
//  - TSB-Gate: eine geglättete Kaufwahrscheinlichkeit pro Tag; erlischt sie, ist der Artikel abgewandert.
//  - Muster-Labels (Wochentag, abwechselnd, regelmäßig) bleiben als Erklärtexte.
//  - Die ersten Wochen wird nur gelernt (keine Vorschläge).
const DAY = 86400000;

export interface RepurchaseConfig {
  minAccountDays: number; // so lange muss das Konto Kaufdaten haben, bevor Vorschläge kommen
  minPurchases: number; // so viele verschiedene Kauftage pro Artikel
  minConfidence: number;
  maxSuggestions: number;
}
export const DEFAULT_CFG: RepurchaseConfig = { minAccountDays: 21, minPurchases: 3, minConfidence: 0.5, maxSuggestions: 8 };

/** Bayes: so viele "virtuelle" Käufe ziehen die Schätzung Richtung Prior (k=1, Abstand etwa 20 Tage). */
export const PRIOR_STRENGTH = 1;
export const PRIOR_INTERVAL_DAYS = 20;
/** Vorschlag, wenn P(Kauf in den nächsten HORIZON_DAYS | noch nicht gekauft) mindestens so hoch ist. */
export const DUE_PROBABILITY = 0.25;
export const HORIZON_DAYS = 3;
/** Unter dieser Überlebenswahrscheinlichkeit gilt der Artikel als abgewandert. */
export const MIN_SURVIVAL = 0.02;
/** Unter diesem Anteil der üblichen TSB-Kaufwahrscheinlichkeit (1 / mittlerer Abstand) gilt der Bedarf als erloschen. */
export const MIN_ACTIVITY_RATIO = 0.1;

export type Pattern = 'weekly' | 'regular' | 'alternating' | 'irregular';
export interface Purchase { key: string; name: string; at: number }
export interface Suggestion {
  key: string; name: string; lastAt: number; expectedAt: number; intervalDays: number; spreadDays: number;
  confidence: number; pattern: Pattern; purchases: number; overdueDays: number; reason: string;
  /** Wahrscheinlichkeit, dass der Kauf in den nächsten HORIZON_DAYS Tagen fällig ist (0..1), für Statistik und MCP. */
  dueProbability?: number;
}
const ago = (days: number) => { const d = Math.round(days); return d <= 0 ? 'zuletzt heute' : d === 1 ? 'zuletzt gestern' : `zuletzt vor ${d} Tagen`; };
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

// Gamma-Funktion (Lanczos), für die Weibull-Skala.
function gamma(z: number): number {
  const c = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
  if (z < 0.5) return Math.PI / (Math.sin(Math.PI * z) * gamma(1 - z));
  z -= 1;
  let x = c[0];
  for (let i = 1; i < 9; i++) x += c[i] / (z + i);
  const t = z + 7.5;
  return Math.sqrt(2 * Math.PI) * Math.pow(t, z + 0.5) * Math.exp(-t) * x;
}

/** Weibull-Parameter (Form k, Skala λ in Tagen) aus Abständen, Bayes-geglättet. */
export function fitWeibull(iv: number[]): { k: number; lambda: number } {
  const n = iv.length;
  const mean = iv.reduce((a, b) => a + b, 0) / n;
  const sd = Math.sqrt(iv.reduce((a, b) => a + (b - mean) ** 2, 0) / n);
  const cv = sd / Math.max(mean, 0.1);
  const kHat = Math.min(Math.pow(Math.max(cv, 0.05), -1.086), 20);
  const lamHat = mean / gamma(1 + 1 / kHat);
  return { k: (n * kHat + PRIOR_STRENGTH) / (n + PRIOR_STRENGTH), lambda: (n * lamHat + PRIOR_STRENGTH * PRIOR_INTERVAL_DAYS) / (n + PRIOR_STRENGTH) };
}

/** TSB (Teunter-Syntetos-Babai): geglättete Kaufwahrscheinlichkeit pro Tag, 0..1. */
export function activity(stamps: number[], now: number): number {
  const bought = new Set(stamps.map((x) => Math.floor(x / DAY)));
  let p = 0;
  for (let d = Math.floor(stamps[0] / DAY); d <= Math.floor(now / DAY); d++) p = bought.has(d) ? 0.05 + 0.95 * p : 0.95 * p;
  return p;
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
    reason = pattern === 'irregular' ? 'unregelmäßig' : `etwa alle ${Math.round(m)} Tage`;
  }
  const expectedAt = last + m * DAY;
  const overdue = elapsed - m;
  let confidence: number;
  let dueProbability: number | undefined;
  if (alt) {
    // Abwechselnd kurz/lang: eine einzelne Weibull-Verteilung passt nicht, hier gilt der erwartete nächste Abstand.
    const dueFrom = m - Math.min(spread, 0.15 * m + 0.5);
    if (elapsed < dueFrom || elapsed > 2.2 * (m + spread)) return null;
    confidence = Math.round(Math.min(1, 0.5 + 0.5 * (1 - Math.exp(-(t.length - 1) / 3))) * 100) / 100;
  } else {
    const { k, lambda } = fitWeibull(iv);
    const S = Math.exp(-Math.pow(elapsed / lambda, k)); // Wahrscheinlichkeit, dass der Kauf noch nicht fällig war
    if (S < MIN_SURVIVAL) return null; // abgewandert
    const pDue = 1 - Math.exp(Math.pow(elapsed / lambda, k) - Math.pow((elapsed + HORIZON_DAYS) / lambda, k)); // P(Kauf in den nächsten Tagen | noch nicht gekauft)
    if (pDue < DUE_PROBABILITY) return null;
    const meanIv = iv.reduce((a, b) => a + b, 0) / iv.length;
    if (activity(t, now) * meanIv < MIN_ACTIVITY_RATIO) return null; // Bedarf erloschen (relativ zum eigenen Rhythmus)
    confidence = Math.round((0.5 + 0.5 * Math.min(1, (pDue - DUE_PROBABILITY) / 0.5)) * 100) / 100;
    dueProbability = Math.round(pDue * 100) / 100;
  }
  reason += `, ${ago(elapsed)}`;
  return { dueProbability, key, name, lastAt: last, expectedAt, intervalDays: Math.round(m * 10) / 10, spreadDays: Math.round(spread * 10) / 10, confidence, pattern, purchases: t.length, overdueDays: Math.round(overdue * 10) / 10, reason };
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
