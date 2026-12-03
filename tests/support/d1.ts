/// <reference types="node" />
// Minimaler D1-Nachbau auf Basis von node:sqlite (Node 22.5+), damit Worker-Logik mit echtem SQL getestet werden kann.
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
let sqlite: any = null;
try {
  process.removeAllListeners('warning');
  sqlite = require('node:sqlite');
} catch { /* ältere Node-Version: Tests werden übersprungen */ }

export const hasSqlite = !!sqlite;

class Stmt {
  constructor(private db: any, public sql: string, public params: unknown[] = []) {}
  bind(...params: unknown[]) { return new Stmt(this.db, this.sql, params); }
  private p() { return this.params.map((v) => (typeof v === 'boolean' ? (v ? 1 : 0) : v)); }
  async first<T = any>(col?: string): Promise<T | null> {
    const row = this.db.prepare(this.sql).get(...this.p());
    if (!row) return null;
    return (col ? row[col] : { ...row }) as T;
  }
  async all<T = any>() { return { results: this.db.prepare(this.sql).all(...this.p()).map((r: any) => ({ ...r })) as T[], success: true, meta: {} }; }
  async run() { const r = this.db.prepare(this.sql).run(...this.p()); return { success: true, results: [], meta: { changes: Number(r.changes) } }; }
  runSync() {
    // Lesende Anweisungen in einem Batch liefern ihre Zeilen (wie D1)
    if (/^\s*(select|with)\b|^\s*pragma\s+\w+\s*\(/i.test(this.sql)) return { success: true, results: this.db.prepare(this.sql).all(...this.p()).map((r: any) => ({ ...r })), meta: {} };
    const r = this.db.prepare(this.sql).run(...this.p()); return { success: true, results: [], meta: { changes: Number(r.changes) } }; }
}

export function createD1(): any {
  const db = new sqlite.DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON');
  return {
    raw: db,
    prepare: (sql: string) => new Stmt(db, sql),
    async batch(stmts: Stmt[]) {
      db.exec('BEGIN');
      try {
        const out = stmts.map((s) => s.runSync());
        db.exec('COMMIT');
        return out;
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
    },
    async exec(sql: string) { db.exec(sql); return { count: 1 }; },
  };
}

/** Env mit D1 und einem Durable-Object-Stub, der Broadcasts mitschreibt. */
export function createEnv() {
  const broadcasts: any[] = [];
  const env: any = {
    DB: createD1(),
    LIST_HUB: {
      idFromName: (n: string) => n,
      get: () => ({ fetch: async (_url: string, init: any) => { broadcasts.push(JSON.parse(init.body)); return new Response(null, { status: 204 }); } }),
    },
    ASSETS: { fetch: async () => new Response('not found', { status: 404 }) },
  };
  return { env, broadcasts };
}
