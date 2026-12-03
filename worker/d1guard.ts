/**
 * Schutzschaltung für das D1-Tageskontingent (Free: 5 Mio. gelesene, 100.000 geschriebene Zeilen pro Tag, kontoweit).
 *
 * 1. env.DB wird einmal umhüllt: jede Abfrage meldet rows_read / rows_written (result.meta) an einen Zähler im Isolate.
 * 2. Der Zähler wird gebündelt (alle ~30 s oder ab 50.000 Zeilen) in zwei Zeilen der Tabelle settings addiert (UTC-Tag).
 * 3. Aus Tagesstand (gecacht, höchstens alle 60 s aus D1 aufgefrischt) und Budget ergibt sich eine Stufe:
 *    0 normal, 1 Sparmodus (ab 70 %), 2 kritisch (ab 95 %). Die Prüfung pro Anfrage rechnet nur im Speicher.
 */
import { HttpError } from './util';

export const DEFAULT_READ_BUDGET = 4_000_000;
export const DEFAULT_WRITE_BUDGET = 80_000;
export const SAVER_AT = 0.7;
export const CRITICAL_AT = 0.95;
const FLUSH_MS = 30_000;
const FLUSH_ROWS = 50_000;
const REFRESH_MS = 60_000;

export type SaverLevel = 0 | 1 | 2;
export interface Budgets { read: number; write: number }
export interface GuardStatus {
  day: string; read: number; written: number; budget: Budgets; readPct: number; writePct: number; pct: number; level: SaverLevel;
  mode: 'normal' | 'saver' | 'critical';
}

export const utcDayKey = (t = Date.now()) => new Date(t).toISOString().slice(0, 10);
export const budgetsFrom = (s: Record<string, string>): Budgets => {
  const n = (v: string | undefined, d: number) => { const x = Number(v); return v !== undefined && v !== '' && Number.isFinite(x) && x >= 0 ? Math.floor(x) : d; };
  return { read: n(s.d1_daily_read_budget, DEFAULT_READ_BUDGET), write: n(s.d1_daily_write_budget, DEFAULT_WRITE_BUDGET) };
};

export class D1Guard {
  private day = utcDayKey();
  /** Stand aus D1 beim letzten Auffrischen (ohne lokal noch Ungebuchtes) */
  private baseRead = 0;
  private baseWritten = 0;
  /** lokal gezählt seit dem letzten Auffrischen (gebucht oder nicht) */
  private localRead = 0;
  private localWritten = 0;
  /** lokal gezählt, aber noch nicht nach D1 geschrieben */
  private pendRead = 0;
  private pendWritten = 0;
  private lastFlush = Date.now();
  private lastRefresh = 0;
  private busy: Promise<void> | null = null;

  constructor(private raw: D1Database, private clock: () => number = Date.now) {}

  add(read: number, written: number): void {
    this.rollDay();
    this.localRead += read; this.localWritten += written;
    this.pendRead += read; this.pendWritten += written;
  }

  private rollDay() {
    const d = utcDayKey(this.clock());
    if (d === this.day) return;
    // neuer UTC-Tag: alles auf null, Ungebuchtes gehört noch zum alten Tag und wird verworfen (wenige Zeilen)
    this.day = d; this.baseRead = this.baseWritten = this.localRead = this.localWritten = this.pendRead = this.pendWritten = 0; this.lastRefresh = 0;
  }

  status(budget: Budgets): GuardStatus {
    this.rollDay();
    const read = this.baseRead + this.localRead;
    const written = this.baseWritten + this.localWritten;
    const readPct = budget.read > 0 ? read / budget.read : 0;
    const writePct = budget.write > 0 ? written / budget.write : 0;
    const pct = Math.max(readPct, writePct);
    const level: SaverLevel = pct >= CRITICAL_AT ? 2 : pct >= SAVER_AT ? 1 : 0;
    return { day: this.day, read, written, budget, readPct, writePct, pct, level, mode: level === 2 ? 'critical' : level === 1 ? 'saver' : 'normal' };
  }

  private dueFlush(): boolean {
    if (!this.pendRead && !this.pendWritten) return false;
    return this.pendRead + this.pendWritten >= FLUSH_ROWS || this.clock() - this.lastFlush >= FLUSH_MS;
  }

  /** Ungebuchtes nach D1 schreiben (zwei kleine Upserts, werden selbst nicht mitgezählt). */
  async flush(): Promise<void> {
    this.rollDay();
    const r = this.pendRead, w = this.pendWritten, day = this.day;
    if (!r && !w) return;
    this.pendRead = this.pendWritten = 0;
    this.lastFlush = this.clock();
    const up = (key: string, n: number) => this.raw.prepare(
      'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = CAST(CAST(value AS INTEGER) + ? AS TEXT)',
    ).bind(key, String(n), n);
    try {
      await this.raw.batch([up(`rev_d1r:${day}`, r), up(`rev_d1w:${day}`, w)]);
    } catch {
      this.pendRead += r; this.pendWritten += w; // beim nächsten Mal erneut versuchen
    }
  }

  /** Alle ~60 s den gemeinsamen Tagesstand (alle Isolates) aus D1 holen. */
  async refresh(force = false): Promise<void> {
    this.rollDay();
    if (!force && this.clock() - this.lastRefresh < REFRESH_MS) return;
    // Läuft schon ein Abgleich (evtl. aus einer anderen Anfrage), nicht darauf warten: Promises dürfen nur in ihrer
    // eigenen Anfrage aufgelöst werden. Diese Anfrage arbeitet einfach mit dem bisherigen Stand weiter.
    if (this.busy) return;
    this.busy = (async () => {
      try {
        await this.flush();
        const { results } = await this.raw.prepare('SELECT key, value FROM settings WHERE key IN (?, ?)').bind(`rev_d1r:${this.day}`, `rev_d1w:${this.day}`).all<{ key: string; value: string }>();
        const v = (k: string) => Number(results.find((x) => x.key === k)?.value) || 0;
        // Was zwischenzeitlich lokal dazukam (noch nicht gebucht), bleibt dabei erhalten
        this.baseRead = v(`rev_d1r:${this.day}`); this.baseWritten = v(`rev_d1w:${this.day}`);
        this.localRead = this.pendRead; this.localWritten = this.pendWritten;
        this.lastRefresh = this.clock();
      } catch {
        this.lastRefresh = this.clock(); // nicht bei jeder Anfrage erneut versuchen
      } finally {
        this.busy = null;
      }
    })();
    return this.busy;
  }

  /** Nach einer Anfrage: wenn fällig, im Hintergrund buchen. */
  flushIfDue(waitUntil?: (p: Promise<unknown>) => void): void {
    if (!this.dueFlush()) return;
    const p = this.flush();
    if (waitUntil) waitUntil(p); else void p;
  }
}

// ---------- D1-Hülle ----------
const guards = new WeakMap<object, D1Guard>();
const wrapped = new WeakMap<object, D1Database>();
const raws = new WeakMap<object, object>();
/** Die ursprüngliche Datenbank hinter der Hülle (stabiler Schlüssel für Zwischenspeicher). */
export const unwrapDb = (db: unknown): object => raws.get(db as object) ?? (db as object);
export const guardOf = (db: unknown): D1Guard | undefined => guards.get(db as object);

type Meta = { rows_read?: number; rows_written?: number; changes?: number } | undefined;
function count(g: D1Guard, meta: Meta, rows: number) {
  g.add(meta?.rows_read ?? rows, meta?.rows_written ?? meta?.changes ?? 0);
}

class GuardedStmt {
  constructor(readonly inner: D1PreparedStatement, private g: D1Guard) {}
  bind(...v: unknown[]) { return new GuardedStmt(this.inner.bind(...v), this.g); }
  async run<T = Record<string, unknown>>() { const r = await this.inner.run<T>(); count(this.g, r.meta, 0); return r; }
  async all<T = Record<string, unknown>>() { const r = await this.inner.all<T>(); count(this.g, r.meta, r.results?.length ?? 0); return r; }
  /** first() liefert in D1 keine Meta-Angaben: über all() ausführen, damit die Zeilen mitgezählt werden. */
  async first<T = Record<string, unknown>>(col?: string): Promise<T | null> {
    const r = await this.inner.all<Record<string, unknown>>();
    count(this.g, r.meta, r.results?.length ?? 0);
    const row = r.results?.[0] ?? null;
    if (!row) return null;
    return (col ? row[col] : row) as T;
  }
  async raw(opts?: { columnNames?: boolean }) { const r = await (this.inner as any).raw(opts); this.g.add(Array.isArray(r) ? r.length : 0, 0); return r; }
}

/** Umhüllt eine D1-Datenbank (einmal pro Isolate, die Hülle bleibt dieselbe Instanz). */
export function guardDb(db: D1Database): D1Database {
  const known = wrapped.get(db as object);
  if (known) return known;
  const g = new D1Guard(db);
  const w = {
    prepare: (sql: string) => new GuardedStmt(db.prepare(sql), g),
    async batch(stmts: unknown[]) {
      const rs = await db.batch(stmts.map((s) => (s instanceof GuardedStmt ? s.inner : s)) as D1PreparedStatement[]);
      for (const r of rs) count(g, r.meta, r.results?.length ?? 0);
      return rs;
    },
    exec: (sql: string) => db.exec(sql),
    dump: () => db.dump(),
    withSession: (...a: unknown[]) => (db as any).withSession?.(...a),
  } as unknown as D1Database;
  guards.set(w as object, g);
  raws.set(w as object, db as object);
  wrapped.set(db as object, w);
  return w;
}

// ---------- Regeln je Stufe ----------
const MSG_SAVER = 'Diese Funktion ist heute pausiert, damit das Tageskontingent der Datenbank reicht. Ab 1 Uhr nachts (MEZ) geht sie wieder.';
const MSG_CRITICAL = 'Tageslimit fast erreicht, ab 1 Uhr (MEZ) ist wieder alles verfügbar. Bis dahin kannst du deine Listen und Rezepte lesen und Listen ändern.';

/** Teure Endpunkte: ab Sparmodus gesperrt. */
const EXPENSIVE: Array<[RegExp, RegExp]> = [
  [/^(GET|POST)$/, /^\/api\/recipes\/bulk$/],
  [/^POST$/, /^\/api\/me\/import$/],
  [/^GET$/, /^\/api\/me\/export$/],
  [/^GET$/, /^\/api\/stats$/],
  [/^GET$/, /^\/api\/repurchase$/],
  [/^GET$/, /^\/api\/recipe-feeds$/],
  [/^POST$/, /^\/api\/recipe-feeds$/],
  [/^GET$/, /^\/api\/admin\/(stats|audit)$/],
];
/** Kassenbon-Scan (KI, Bild): schon im Sparmodus und in der kritischen Stufe gesperrt, obwohl /api/lists/… sonst erlaubt bleibt. */
const RECEIPT: [RegExp, RegExp] = [/^POST$/, /^\/api\/lists\/[^/]+\/receipt$/];
/** In der kritischen Stufe weiter erlaubt: Anmeldung/Grunddaten, Lesen der eigenen Listen und Rezepte, Listenänderungen. */
const CRITICAL_OK: Array<[RegExp, RegExp]> = [
  [/./, /^\/api\/(health|me|instance|auth\/.*|legal\/.*|invites\/[^/]+)$/],
  [/./, /^\/api\/admin\/(d1|settings)$/],
  [/^(GET|HEAD)$/, /^\/api\/(lists(\/.*)?|recipes(\/[^/]+(\/image)?)?|recipe-photos\/.*|catalog\/.*|learned|stores|icons(\/.*)?|photos\/.*|cards|public\/.*|guest(\/.*)?|mealplan)$/],
  [/./, /^\/api\/(lists(\/.*)?|quickadd(\/.*)?|guest(\/.*)?|learned(\/.*)?)$/],
  [/./, /^\/(?!api\/|mcp).*/], // Seite, Assets, /r/…
];

/** Liefert eine Meldung, wenn die Anfrage in dieser Stufe nicht bearbeitet werden soll, sonst null. */
export function blockedAt(level: SaverLevel, method: string, path: string): string | null {
  if (level === 0) return null;
  const hit = (rules: Array<[RegExp, RegExp]>) => rules.some(([m, p]) => m.test(method) && p.test(path));
  if (hit([RECEIPT])) return MSG_SAVER;
  if (level === 2) return hit(CRITICAL_OK) ? null : MSG_CRITICAL;
  return hit(EXPENSIVE) ? MSG_SAVER : null;
}

export function guardError(level: SaverLevel, message: string) {
  return new HttpError(503, level === 2 ? 'limit_critical' : 'saver_mode', message);
}
