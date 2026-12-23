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
import m0012 from '../migrations/0012_indizes.sql';
import m0013 from '../migrations/0013_preise.sql';
import m0014 from '../migrations/0014_fehler_und_kaufhistorie.sql';
import m0015 from '../migrations/0015_einstieg_erneut.sql';
import m0016 from '../migrations/0016_erweiterungen.sql';
import m0017 from '../migrations/0017_einkaeufe.sql';
import m0018 from '../migrations/0018_artikel_und_produkte.sql';
import m0019 from '../migrations/0019_app_anmeldung.sql';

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

/**
 * Abbild von sqlite_master (Typ+Name -> SQL). D1 zählt jede gelesene Zeile, und sqlite_master hat über hundert Einträge:
 * eine einzige Abfrage statt zwei Dutzend einzelner Suchen spart beim Prüfen viele tausend gelesene Zeilen.
 */
let snapshot: Map<string, string> | null = null;

async function schemaSnapshot(db: D1Database): Promise<Map<string, string>> {
  if (snapshot) return snapshot;
  const { results } = await db.prepare("SELECT type, name, sql FROM sqlite_master WHERE type IN ('table', 'index')").all<{ type: string; name: string; sql: string | null }>();
  snapshot = new Map(results.map((r) => [`${r.type}:${r.name}`, r.sql ?? '']));
  return snapshot;
}

async function tableSql(db: D1Database, table: string): Promise<string | null> {
  return (await schemaSnapshot(db)).get(`table:${table}`) ?? null;
}

async function indexExists(db: D1Database, ...names: string[]): Promise<boolean> {
  const s = await schemaSnapshot(db);
  return names.every((n) => s.has(`index:${n}`));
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
  {
    name: '0012_indizes.sql',
    sql: m0012,
    applied: (db) => indexExists(db, 'idx_items_list_upd', 'idx_items_photo', 'idx_recipe_photos_photo', 'idx_photos_cleanup', 'idx_photos_user', 'idx_recipes_source', 'idx_meal_recipe', 'idx_meal_day', 'idx_meal_cookbook', 'idx_stores_user', 'idx_activity_time', 'idx_idempotency_time', 'idx_cookbook_invites_book'),
  },
  {
    name: '0013_preise.sql',
    sql: m0013,
    applied: (db) => indexExists(db, 'idx_prices_user_norm', 'idx_prices_store'),
  },
  {
    name: '0014_fehler_und_kaufhistorie.sql',
    sql: m0014,
    applied: async (db) => (await tableSql(db, 'errors')) !== null && (await indexExists(db, 'idx_purchases_time')),
  },
  {
    name: '0015_einstieg_erneut.sql',
    sql: m0015,
    applied: async (db) => /\bshow_intro\b/.test((await tableSql(db, 'users')) ?? ''),
  },
  {
    name: '0016_erweiterungen.sql',
    sql: m0016,
    applied: async (db) => (await tableSql(db, 'extensions')) !== null && /\bextension_id\b/.test((await tableSql(db, 'api_tokens')) ?? '') && (await indexExists(db, 'idx_api_tokens_extension')),
  },  {
    name: '0017_einkaeufe.sql',
    sql: m0017,
    applied: async (db) => /\bwarranty_until\b/.test((await tableSql(db, 'receipts')) ?? '') && (await tableSql(db, 'receipt_lines')) !== null && /\breceipt_id\b/.test((await tableSql(db, 'purchases')) ?? '') && /\breceipt_id\b/.test((await tableSql(db, 'prices')) ?? '') && (await indexExists(db, 'idx_purchases_receipt', 'idx_prices_receipt', 'idx_receipts_external', 'idx_receipt_lines_receipt')),
  },
  {
    name: '0018_artikel_und_produkte.sql',
    sql: m0018,
    applied: async (db) => (await tableSql(db, 'product_aliases')) !== null && /\bnet_cents\b/.test((await tableSql(db, 'receipt_lines')) ?? '') && /\bproduct_id\b/.test((await tableSql(db, 'purchases')) ?? '') && /\bproduct_id\b/.test((await tableSql(db, 'prices')) ?? '') && (await indexExists(db, 'idx_articles_owner_norm', 'idx_products_article', 'idx_purchases_product', 'idx_prices_product', 'idx_receipt_lines_product')),
  },
  {
    name: '0019_app_anmeldung.sql',
    sql: m0019,
    applied: async (db) => (await tableSql(db, 'oauth_codes')) !== null && (await tableSql(db, 'app_logins')) !== null && (await tableSql(db, 'app_inbox')) !== null && (await indexExists(db, 'idx_app_logins_refresh', 'idx_app_inbox_time')),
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

/** Schnellweg: Ist die neueste Migration verbucht (Wrangler oder frühere Selbst-Migration), ist nichts zu tun. Kostet 1 gelesene Zeile. */
async function upToDate(db: D1Database): Promise<boolean> {
  try {
    const last = MIGRATIONS[MIGRATIONS.length - 1].name;
    return !!(await db.prepare('SELECT 1 AS ok FROM d1_migrations WHERE name = ?').bind(last).first());
  } catch {
    return false; // Tabelle d1_migrations gibt es noch nicht
  }
}

export async function migrate(db: D1Database): Promise<string[]> {
  if (await upToDate(db)) return [];
  const ran: string[] = [];
  snapshot = null;
  try {
    for (const m of MIGRATIONS) {
      if (await m.applied(db)) continue;
      try {
        await runMigration(db, m);
      } catch (e) {
        // Gleichzeitiger Start in zwei Isolates: die andere Instanz war schneller.
        snapshot = null;
        if (!(await m.applied(db))) throw e;
      }
      snapshot = null;
      ran.push(m.name);
    }
  } finally {
    snapshot = null;
  }
  // Immer verbuchen (auch wenn nichts lief), damit der nächste Start über den Schnellweg geht.
  try {
    await db.prepare('CREATE TABLE IF NOT EXISTS d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL)').run();
    await db.batch(MIGRATIONS.map((m) => db.prepare('INSERT OR IGNORE INTO d1_migrations (name) VALUES (?)').bind(m.name)));
  } catch {
    /* Buchführung ist nur ein Hinweis für Wrangler */
  }
  return ran;
}
