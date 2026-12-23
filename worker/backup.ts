/**
 * Tägliche Sicherung nach R2 (nur mit Binding PHOTOS) und Wiederherstellen (KONZEPT §14).
 *
 * Format: `backups/<Name>.json.gz`, ein gzip-komprimiertes JSON-Dokument
 *   { format: 'kiepe-backup', version: 1, createdAt, tables: { <Tabelle>: { columns: [...], rows: [[...], ...] } } }
 * Gesichert werden alle Tabellen außer sessions, oauth_codes, app_logins, app_inbox, rate_limits, idempotency_keys, ai_usage, errors und d1_migrations,
 * bei settings ohne die Zähler (rev_…, darunter die D1-Tageszähler), bei photos nur die Verweise auf R2-Fotos (r2 = 1, ohne Inhalt).
 * Fotos selbst liegen in R2 (photos/…) und werden nicht kopiert; Fotos mit Inhalt in D1 (r2 = 0) sind nicht Teil der Sicherung.
 *
 * D1-Last: Eine Sicherung liest jede Zeile der gesicherten Tabellen einmal (plus ~150 Zeilen für das Schema) und schreibt nichts.
 * Die Abfragen laufen als Batch über alle Tabellen (eine Abfrage pro Seite von 2.000 Zeilen und Tabelle, ein Subrequest je Runde).
 * Gezippt wird im Speicher (CompressionStream), im Speicher liegt der Inhalt der Datenbank ohne Fotos.
 */
import type { Env } from './env';
import { HttpError, sha256 } from './util';

export const BACKUP_PREFIX = 'backups/';
export const KEEP_DAILY = 14;
export const KEEP_WEEKLY = 8;
const PAGE = 2000;
/** Hohe Zahl an gebundenen Werten je Anweisung vermeiden (D1: höchstens 100). */
const MAX_PARAMS = 90;

const SKIP_TABLES = new Set(['sessions', 'oauth_codes', 'app_logins', 'app_inbox', 'rate_limits', 'idempotency_keys', 'ai_usage', 'errors', 'd1_migrations']);
/** Einschränkung je Tabelle (gleich beim Sichern und beim Vergleichen). */
const FILTERS: Record<string, string> = { settings: "key NOT LIKE 'rev\\_%' ESCAPE '\\'", photos: 'r2 = 1' };
/** Beim Wiederherstellen nie Zeilen löschen, nur ergänzen und angleichen (Fotos: sonst gingen Verweise auf vorhandene R2-Bilder verloren; Protokoll: soll nicht „zurückgedreht“ werden). */
const MERGE_ONLY = new Set(['photos', 'audit_log']);

export type BackupKind = 'daily' | 'manual' | 'undo';
export interface TableData { columns: string[]; rows: unknown[][] }
export type Snapshot = Record<string, TableData>;
interface TableInfo { columns: string[]; pk: string[]; deps: string[] }
type Schema = Map<string, TableInfo>;

export const hasBackup = (env: Env): boolean => !!env.PHOTOS;
const q = (n: string) => `"${n.replace(/"/g, '""')}"`;

// ---------- Schema ----------
async function loadSchema(env: Env): Promise<Schema> {
  const filter = "m.type = 'table' AND m.name NOT LIKE 'sqlite\\_%' ESCAPE '\\' AND m.name NOT LIKE '\\_cf\\_%' ESCAPE '\\'";
  const schema: Schema = new Map();
  let cols: Array<{ t: string; c: string; pk: number }>;
  let fks: Array<{ t: string; ref: string }>;
  try {
    cols = (await env.DB.prepare(`SELECT m.name AS t, p.name AS c, p.pk AS pk FROM sqlite_master m, pragma_table_info(m.name) p WHERE ${filter} ORDER BY m.name, p.cid`).all<any>()).results;
    fks = (await env.DB.prepare(`SELECT m.name AS t, f."table" AS ref FROM sqlite_master m, pragma_foreign_key_list(m.name) f WHERE ${filter}`).all<any>()).results;
  } catch {
    // Rückfall ohne Tabellenfunktionen: PRAGMA je Tabelle, in einem Batch
    const names = (await env.DB.prepare(`SELECT m.name AS t FROM sqlite_master m WHERE ${filter} ORDER BY m.name`).all<{ t: string }>()).results.map((r) => r.t);
    const info = await env.DB.batch(names.map((n) => env.DB.prepare(`PRAGMA table_info(${q(n)})`)));
    const fk = await env.DB.batch(names.map((n) => env.DB.prepare(`PRAGMA foreign_key_list(${q(n)})`)));
    cols = names.flatMap((t, i) => (info[i].results as any[]).map((r) => ({ t, c: r.name, pk: r.pk })));
    fks = names.flatMap((t, i) => (fk[i].results as any[]).map((r) => ({ t, ref: r.table })));
  }
  const pkOrder = new Map<string, Array<[number, string]>>();
  for (const r of cols) {
    const s = schema.get(r.t) ?? { columns: [], pk: [], deps: [] };
    s.columns.push(r.c);
    schema.set(r.t, s);
    if (r.pk > 0) pkOrder.set(r.t, [...(pkOrder.get(r.t) ?? []), [r.pk, r.c]]);
  }
  for (const [t, list] of pkOrder) schema.get(t)!.pk = list.sort((a, b) => a[0] - b[0]).map((x) => x[1]);
  for (const f of fks) { const s = schema.get(f.t); if (s && f.ref !== f.t && !s.deps.includes(f.ref)) s.deps.push(f.ref); }
  return schema;
}

const backedUp = (schema: Schema): string[] => [...schema.keys()].filter((n) => !SKIP_TABLES.has(n));

/** Eltern vor Kindern (nach Fremdschlüsseln); Zyklen werden hinten angehängt. */
function parentsFirst(schema: Schema, names: string[]): string[] {
  const left = new Set(names);
  const out: string[] = [];
  while (left.size) {
    const next = [...left].filter((n) => (schema.get(n)?.deps ?? []).every((d) => !left.has(d) || d === n));
    const take = next.length ? next : [...left];
    for (const n of take.sort()) { out.push(n); left.delete(n); }
  }
  return out;
}

// ---------- Lesen ----------
/** Alle gesicherten Tabellen lesen: je Runde ein Batch über alle noch nicht fertigen Tabellen, seitenweise nach rowid. */
async function readAll(env: Env, schema: Schema, names = backedUp(schema)): Promise<Snapshot> {
  const snap: Snapshot = {};
  const cursor = new Map<string, number>();
  for (const n of names) { snap[n] = { columns: schema.get(n)!.columns, rows: [] }; cursor.set(n, 0); }
  let active = [...names];
  while (active.length) {
    const results = await env.DB.batch(active.map((n) => env.DB.prepare(
      `SELECT rowid AS _rid, * FROM ${q(n)} WHERE rowid > ?${FILTERS[n] ? ` AND (${FILTERS[n]})` : ''} ORDER BY rowid LIMIT ${PAGE}`,
    ).bind(cursor.get(n))));
    const next: string[] = [];
    results.forEach((res, i) => {
      const n = active[i];
      const rows = res.results as Array<Record<string, unknown>>;
      for (const r of rows) snap[n].rows.push(snap[n].columns.map((c) => r[c] ?? null));
      if (rows.length === PAGE) { cursor.set(n, Number(rows[rows.length - 1]._rid)); next.push(n); }
    });
    active = next;
  }
  return snap;
}

// ---------- Format ----------
async function gzip(chunks: string[]): Promise<Uint8Array> {
  const cs = new CompressionStream('gzip');
  const out = new Response(cs.readable).arrayBuffer();
  const w = cs.writable.getWriter();
  const enc = new TextEncoder();
  for (const c of chunks) await w.write(enc.encode(c));
  await w.close();
  return new Uint8Array(await out);
}

async function gunzipText(buf: ArrayBuffer): Promise<string> {
  return new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
}

export async function serializeSnapshot(snap: Snapshot, createdAt: number): Promise<Uint8Array> {
  const chunks: string[] = [`{"format":"kiepe-backup","version":1,"createdAt":${createdAt},"tables":{`];
  let first = true;
  for (const [name, t] of Object.entries(snap)) {
    chunks.push(`${first ? '' : ','}${JSON.stringify(name)}:{"columns":${JSON.stringify(t.columns)},"rows":[`);
    first = false;
    for (let i = 0; i < t.rows.length; i += 500) chunks.push(`${i ? ',' : ''}${t.rows.slice(i, i + 500).map((r) => JSON.stringify(r)).join(',')}`);
    chunks.push(']}');
  }
  chunks.push('}}');
  return gzip(chunks);
}

export async function parseBackup(buf: ArrayBuffer): Promise<{ createdAt: number; tables: Snapshot }> {
  let j: any;
  try { j = JSON.parse(await gunzipText(buf)); } catch { throw new HttpError(422, 'backup_unreadable', 'Diese Sicherung lässt sich nicht lesen.'); }
  if (j?.format !== 'kiepe-backup' || !j.tables || typeof j.tables !== 'object') throw new HttpError(422, 'backup_unreadable', 'Das ist keine Kiepe-Sicherung.');
  return { createdAt: Number(j.createdAt) || 0, tables: j.tables as Snapshot };
}

// ---------- Namen ----------
const pad = (n: number) => String(n).padStart(2, '0');
const day = (t: number) => new Date(t).toISOString().slice(0, 10);
const stamp = (t: number) => { const d = new Date(t); return `${day(t)}-${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}`; };

export function backupName(kind: BackupKind, t: number): string {
  return kind === 'daily' ? `${day(t)}.json.gz` : `${stamp(t)}-${kind === 'manual' ? 'manuell' : 'vor-wiederherstellung'}.json.gz`;
}
export function kindOfName(name: string): BackupKind | null {
  if (/^\d{4}-\d{2}-\d{2}\.json\.gz$/.test(name)) return 'daily';
  if (/^\d{4}-\d{2}-\d{2}-\d{6}-manuell\.json\.gz$/.test(name)) return 'manual';
  if (/^\d{4}-\d{2}-\d{2}-\d{6}-vor-wiederherstellung\.json\.gz$/.test(name)) return 'undo';
  return null;
}
export function checkName(name: string): string {
  if (!kindOfName(name)) throw new HttpError(400, 'bad_name', 'Ungültiger Name der Sicherung.');
  return name;
}

function needBucket(env: Env): R2Bucket {
  if (!env.PHOTOS) throw new HttpError(409, 'no_r2', 'Für Sicherungen braucht Kiepe einen R2-Bucket (Binding PHOTOS). Siehe DEPLOY.md.');
  return env.PHOTOS;
}

// ---------- Sichern ----------
export interface BackupInfo { name: string; kind: BackupKind; size: number; at: number }
export interface BackupResult extends BackupInfo { tables: number; rows: number }

async function writeBackup(env: Env, snap: Snapshot, kind: BackupKind, t: number): Promise<BackupResult> {
  const bucket = needBucket(env);
  const bytes = await serializeSnapshot(snap, t);
  const name = backupName(kind, t);
  await bucket.put(BACKUP_PREFIX + name, bytes, { httpMetadata: { contentType: 'application/gzip' } });
  return { name, kind, size: bytes.length, at: t, tables: Object.keys(snap).length, rows: Object.values(snap).reduce((n, x) => n + x.rows.length, 0) };
}

export async function createBackup(env: Env, kind: BackupKind, t = Date.now()): Promise<BackupResult> {
  needBucket(env);
  const schema = await loadSchema(env);
  return writeBackup(env, await readAll(env, schema), kind, t);
}

export async function listBackups(env: Env): Promise<BackupInfo[]> {
  const bucket = needBucket(env);
  const out: BackupInfo[] = [];
  let cursor: string | undefined;
  do {
    const page: R2Objects = await bucket.list({ prefix: BACKUP_PREFIX, cursor });
    for (const o of page.objects) {
      const name = o.key.slice(BACKUP_PREFIX.length);
      const kind = kindOfName(name);
      if (kind) out.push({ name, kind, size: o.size, at: o.uploaded instanceof Date ? o.uploaded.getTime() : Number(o.uploaded) || 0 });
    }
    cursor = page.truncated ? (page as any).cursor : undefined;
  } while (cursor);
  return out.sort((a, b) => (a.name < b.name ? 1 : -1));
}

/** Aufbewahrung: 14 tägliche, dazu die 8 jüngsten Sonntage davor; handgemachte und Rückgängig-Sicherungen 14 Tage. */
export function planPrune(list: BackupInfo[], t = Date.now()): string[] {
  const daily = list.filter((b) => b.kind === 'daily').map((b) => b.name).sort().reverse();
  const keep = new Set(daily.slice(0, KEEP_DAILY));
  let weekly = 0;
  for (const n of daily.slice(KEEP_DAILY)) {
    if (new Date(`${n.slice(0, 10)}T12:00:00Z`).getUTCDay() === 0 && weekly < KEEP_WEEKLY) { keep.add(n); weekly++; }
  }
  const drop = daily.filter((n) => !keep.has(n));
  for (const b of list) if (b.kind !== 'daily' && t - b.at > KEEP_DAILY * 864e5) drop.push(b.name);
  return drop;
}

export async function pruneBackups(env: Env, t = Date.now()): Promise<string[]> {
  const bucket = needBucket(env);
  const drop = planPrune(await listBackups(env), t);
  for (let i = 0; i < drop.length; i += 100) await bucket.delete(drop.slice(i, i + 100).map((n) => BACKUP_PREFIX + n));
  return drop;
}

/** Täglicher Cron: sichern und aufräumen. Ohne R2 oder bei kritischem Stand der D1-Schutzschaltung passiert nichts. */
export async function dailyBackup(env: Env, critical: boolean, t = Date.now()): Promise<BackupResult | null> {
  if (!hasBackup(env) || critical) return null;
  const r = await createBackup(env, 'daily', t);
  await pruneBackups(env, t);
  return r;
}

// ---------- Wiederherstellen ----------
export interface TablePlan { table: string; now: number; backup: number; add: number; change: number; remove: number }
interface RestorePlan {
  tables: TablePlan[]; skipped: string[]; token: string; createdAt: number;
  work: Array<{ table: string; cols: string[]; pk: string[]; upserts: unknown[][]; deletes: unknown[][]; replaceAll: boolean }>;
  snapshot: Snapshot;
}

const keyOf = (row: unknown[], idx: number[]) => JSON.stringify(idx.map((i) => row[i]));

async function planRestore(env: Env, name: string): Promise<RestorePlan> {
  const bucket = needBucket(env);
  const obj = await bucket.get(BACKUP_PREFIX + checkName(name));
  if (!obj) throw new HttpError(404, 'not_found', 'Diese Sicherung gibt es nicht (mehr).');
  const backup = await parseBackup(await obj.arrayBuffer());
  const schema = await loadSchema(env);
  const eligible = backedUp(schema);
  const snapshot = await readAll(env, schema, eligible);
  const tables: TablePlan[] = [];
  const work: RestorePlan['work'] = [];
  const skipped: string[] = [];
  for (const table of parentsFirst(schema, eligible)) {
    const b = backup.tables[table];
    const info = schema.get(table)!;
    if (!b || !Array.isArray(b.columns) || !Array.isArray(b.rows)) { skipped.push(table); continue; }
    const cols = b.columns.filter((c) => info.columns.includes(c));
    const bIdx = cols.map((c) => b.columns.indexOf(c));
    const cur = snapshot[table];
    const cIdx = cols.map((c) => cur.columns.indexOf(c));
    const bRows = b.rows.map((r) => bIdx.map((i) => r[i] ?? null));
    const cRows = cur.rows.map((r) => cIdx.map((i) => r[i]));
    const pk = info.pk.length && info.pk.every((c) => cols.includes(c)) ? info.pk : [];
    let add = 0, change = 0, remove = 0;
    const upserts: unknown[][] = [];
    const deletes: unknown[][] = [];
    if (pk.length) {
      const pkIdx = pk.map((c) => cols.indexOf(c));
      const have = new Map(cRows.map((r) => [keyOf(r, pkIdx), JSON.stringify(r)]));
      const seen = new Set<string>();
      for (const r of bRows) {
        const k = keyOf(r, pkIdx);
        seen.add(k);
        const was = have.get(k);
        if (was === undefined) { add++; upserts.push(r); } else if (was !== JSON.stringify(r)) { change++; upserts.push(r); }
      }
      if (!MERGE_ONLY.has(table)) for (const r of cRows) if (!seen.has(keyOf(r, pkIdx))) { remove++; deletes.push(pkIdx.map((i) => r[i])); }
    } else {
      // ohne Primärschlüssel: alles ersetzen, wenn sich etwas unterscheidet
      const a = JSON.stringify(cRows), z = JSON.stringify(bRows);
      if (a !== z) { remove = cRows.length; add = bRows.length; upserts.push(...bRows); }
    }
    tables.push({ table, now: cRows.length, backup: bRows.length, add, change, remove });
    if (add || change || remove) work.push({ table, cols, pk, upserts, deletes, replaceAll: !pk.length });
  }
  const token = (await sha256(`restore|${name}|${(obj as any).etag ?? ''}|${JSON.stringify(tables)}`)).slice(0, 24);
  return { tables, skipped, token, createdAt: backup.createdAt, work, snapshot };
}

export interface RestorePreview { name: string; createdAt: number; tables: TablePlan[]; unchanged: number; skipped: string[]; total: { add: number; change: number; remove: number }; token: string }

export async function previewRestore(env: Env, name: string): Promise<RestorePreview> {
  const p = await planRestore(env, name);
  const changed = p.tables.filter((t) => t.add || t.change || t.remove);
  return {
    name, createdAt: p.createdAt, tables: changed, unchanged: p.tables.length - changed.length, skipped: p.skipped, token: p.token,
    total: { add: sum(changed, 'add'), change: sum(changed, 'change'), remove: sum(changed, 'remove') },
  };
}
const sum = (l: TablePlan[], k: 'add' | 'change' | 'remove') => l.reduce((n, x) => n + x[k], 0);

function statementsFor(env: Env, w: RestorePlan['work'][number]): D1PreparedStatement[] {
  const t = q(w.table);
  const st: D1PreparedStatement[] = [env.DB.prepare('PRAGMA defer_foreign_keys = ON')];
  if (w.replaceAll) st.push(env.DB.prepare(`DELETE FROM ${t}`));
  else if (w.pk.length === 1) {
    for (let i = 0; i < w.deletes.length; i += MAX_PARAMS) {
      const part = w.deletes.slice(i, i + MAX_PARAMS);
      st.push(env.DB.prepare(`DELETE FROM ${t} WHERE ${q(w.pk[0])} IN (${part.map(() => '?').join(',')})`).bind(...part.map((r) => r[0])));
    }
  } else {
    for (const r of w.deletes) st.push(env.DB.prepare(`DELETE FROM ${t} WHERE ${w.pk.map((c) => `${q(c)} = ?`).join(' AND ')}`).bind(...r));
  }
  const per = Math.max(1, Math.floor(MAX_PARAMS / Math.max(1, w.cols.length)));
  const nonPk = w.cols.filter((c) => !w.pk.includes(c));
  const conflict = w.replaceAll ? '' : nonPk.length ? ` ON CONFLICT (${w.pk.map(q).join(', ')}) DO UPDATE SET ${nonPk.map((c) => `${q(c)} = excluded.${q(c)}`).join(', ')}` : ' ON CONFLICT DO NOTHING';
  const one = `(${w.cols.map(() => '?').join(',')})`;
  for (let i = 0; i < w.upserts.length; i += per) {
    const part = w.upserts.slice(i, i + per);
    st.push(env.DB.prepare(`INSERT INTO ${t} (${w.cols.map(q).join(', ')}) VALUES ${part.map(() => one).join(',')}${conflict}`).bind(...part.flat()));
  }
  return st;
}

export interface RestoreResult { undo: string; tables: TablePlan[]; total: { add: number; change: number; remove: number } }

/**
 * Wiederherstellen: je Tabelle ein Batch (= eine Transaktion), Eltern vor Kindern. Verglichen wird mit dem Stand jetzt,
 * geschrieben werden nur Unterschiede (spart D1-Schreibzeilen). Vorher entsteht automatisch eine frische Sicherung als Rückgängig-Punkt.
 * Der Bestätigungs-Token stammt aus der Vorschau und gilt nur, solange sich der Vergleich nicht geändert hat.
 */
export async function restoreBackup(env: Env, name: string, token: string): Promise<RestoreResult> {
  const p = await planRestore(env, name);
  if (!token || token !== p.token) throw new HttpError(409, 'stale_preview', 'Die Daten haben sich seit der Vorschau geändert. Bitte die Vorschau neu öffnen und bestätigen.');
  const undo = await writeBackup(env, p.snapshot, 'undo', Date.now());
  for (const w of p.work) {
    try { await env.DB.batch(statementsFor(env, w)); }
    catch (e) { throw new HttpError(500, 'restore_failed', `Wiederherstellen bei Tabelle „${w.table}“ abgebrochen (${String((e as Error)?.message ?? e).slice(0, 160)}). Diese Tabelle blieb unverändert; Rückgängig-Punkt: ${undo.name}.`); }
  }
  const changed = p.tables.filter((t) => t.add || t.change || t.remove);
  return { undo: undo.name, tables: changed, total: { add: sum(changed, 'add'), change: sum(changed, 'change'), remove: sum(changed, 'remove') } };
}
