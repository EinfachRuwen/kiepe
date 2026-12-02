import m0001 from '../migrations/0001_init.sql';
import m0002 from '../migrations/0002_gastlinks_und_duplikatschutz.sql';
import m0003 from '../migrations/0003_laden_reihenfolge_lernen.sql';
import m0004 from '../migrations/0004_eigene_icons.sql';
import m0005 from '../migrations/0005_icon_manuell.sql';
import m0006 from '../migrations/0006_kochbuecher.sql';
import m0007 from '../migrations/0007_rezepte_haushalt.sql';
import m0008 from '../migrations/0008_rezept_in_mehreren_kochbuechern.sql';
import m0009 from '../migrations/0009_einladungen_in_der_app.sql';
import m0010 from '../migrations/0010_ki_bilder.sql';
import m0011 from '../migrations/0011_einladungen_einheitlich.sql';

/**
 * Selbst-Migration: Kiepe legt sein Schema beim ersten Aufruf selbst an bzw. zieht neue Migrationen nach,
 * falls "wrangler d1 migrations apply" nicht gelaufen ist (z. B. weil der Deploy-Befehl angepasst wurde).
 *
 * Ob eine Migration nötig ist, wird am tatsächlichen Schema erkannt (nicht nur an der Buchführung), damit sich
 * beide Wege nicht in die Quere kommen. Angewendete Migrationen werden zusätzlich in der Tabelle "d1_migrations"
 * eingetragen, die auch Wrangler benutzt – so überspringt ein späteres "wrangler d1 migrations apply" sie.
 */
export interface Migration {
  /** Dateiname wie in migrations/, so verbucht ihn auch Wrangler */
  name: string;
  sql: string;
  /** true, wenn das Schema dieser Migration schon vorhanden ist */
  applied: (db: D1Database) => Promise<boolean>;
}

async function tableSql(db: D1Database, table: string): Promise<string | null> {
  const r = await db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?").bind(table).first<{ sql: string }>();
  return r?.sql ?? null;
}

export const MIGRATIONS: Migration[] = [
  {
    name: '0001_init.sql',
    sql: m0001,
    applied: async (db) => (await tableSql(db, 'rate_limits')) !== null,
  },
  {
    name: '0002_gastlinks_und_duplikatschutz.sql',
    sql: m0002,
    applied: async (db) => /\bnorm\b/.test((await tableSql(db, 'list_items')) ?? '') && (await tableSql(db, 'guest_links')) !== null,
  },
  {
    name: '0003_laden_reihenfolge_lernen.sql',
    sql: m0003,
    applied: async (db) => /\bstore_id\b/.test((await tableSql(db, 'purchases')) ?? '') && /\blearn\b/.test((await tableSql(db, 'stores')) ?? '') && (await tableSql(db, 'store_category_pairs')) !== null,
  },
  {
    name: '0004_eigene_icons.sql',
    sql: m0004,
    applied: async (db) => (await tableSql(db, 'custom_icons')) !== null,
  },
  {
    name: '0005_icon_manuell.sql',
    sql: m0005,
    applied: async (db) => /\bicon_manual\b/.test((await tableSql(db, 'list_items')) ?? ''),
  },
  {
    name: '0006_kochbuecher.sql',
    sql: m0006,
    applied: async (db) => /\blast_cooked_at\b/.test((await tableSql(db, 'recipes')) ?? '') && /\bnote\b/.test((await tableSql(db, 'meal_plan')) ?? '') && (await tableSql(db, 'recipe_shares')) !== null,
  },
  {
    name: '0007_rezepte_haushalt.sql',
    sql: m0007,
    applied: async (db) => (await tableSql(db, 'recipe_photos')) !== null && (await tableSql(db, 'household_invites')) !== null,
  },
  {
    name: '0008_rezept_in_mehreren_kochbuechern.sql',
    sql: m0008,
    applied: async (db) => (await tableSql(db, 'recipe_links')) !== null,
  },
  {
    name: '0009_einladungen_in_der_app.sql',
    sql: m0009,
    applied: async (db) => /\bdeclined_at\b/.test((await tableSql(db, 'invites')) ?? ''),
  },
  {
    name: '0010_ki_bilder.sql',
    sql: m0010,
    applied: async (db) => (await tableSql(db, 'ai_usage')) !== null,
  },
  {
    name: '0011_einladungen_einheitlich.sql',
    sql: m0011,
    applied: async (db) => /\bhousehold_id\b/.test((await tableSql(db, 'invites')) ?? ''),
  },
];

/** Zerlegt eine Migrationsdatei in einzelne Anweisungen (Kommentarzeilen werden entfernt). */
export function splitStatements(sql: string): string[] {
  return sql
    .split('\n')
    .filter((l) => !l.trim().startsWith('--'))
    .join('\n')
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Bei ALTER TABLE ADD COLUMN gibt es kein IF NOT EXISTS: bereits vorhandene Spalten überspringen. */
async function runMigration(db: D1Database, m: Migration): Promise<void> {
  const statements: string[] = [];
  for (const s of splitStatements(m.sql)) {
    const add = /^ALTER\s+TABLE\s+(\w+)\s+ADD\s+COLUMN\s+(\w+)/i.exec(s);
    if (add) {
      const existing = (await tableSql(db, add[1])) ?? '';
      if (new RegExp(`\\b${add[2]}\\b`).test(existing)) continue;
    }
    statements.push(s);
  }
  if (statements.length) await db.batch(statements.map((s) => db.prepare(s)));
}

export async function migrate(db: D1Database): Promise<string[]> {
  const ran: string[] = [];
  for (const m of MIGRATIONS) {
    if (await m.applied(db)) continue;
    try {
      await runMigration(db, m);
    } catch (e) {
      // Gleichzeitiger Start in zwei Isolates: die andere Instanz war schneller.
      if (!(await m.applied(db))) throw e;
    }
    ran.push(m.name);
  }
  if (!ran.length) return ran;
  try {
    await db.prepare('CREATE TABLE IF NOT EXISTS d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL)').run();
    await db.batch(MIGRATIONS.map((m) => db.prepare('INSERT OR IGNORE INTO d1_migrations (name) VALUES (?)').bind(m.name)));
  } catch {
    /* Buchführung ist nur ein Hinweis für Wrangler */
  }
  return ran;
}
