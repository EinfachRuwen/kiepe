// "Icons zurücksetzen": entfernt gespeicherte Icon-Überschreibungen, sodass wieder der gewählte Icon-Stil gilt.
// Von Hand gewählte Icons bleiben, solange der Nutzer sie nicht ausdrücklich mit freigibt. Mit Rückgängig.
import type { Env } from './env';
import { loadCatalog } from './catalog';
import { classifyIcon, autoIcon, type IconContext, type IconKind } from '../shared/iconrules';
import picData from '../shared/pics.json';

const pics = picData as Record<string, string>;

async function ctxFor(env: Env): Promise<IconContext> {
  const cat = await loadCatalog(env);
  return { catalogIcon: (id) => cat.byId.get(id)?.i, guess: (name) => cat.matcher.guessIcon(name), classic: (i) => pics[i] };
}

interface Row { id: string; list_id: string; name: string; catalog_id: string | null; icon: string | null; icon_manual: number | null }

async function editableRows(env: Env, uid: string, itemIds?: string[]): Promise<Row[]> {
  const { results } = await env.DB.prepare(
    `SELECT i.id, i.list_id, i.name, i.catalog_id, i.icon, i.icon_manual FROM list_items i
     JOIN list_members m ON m.list_id = i.list_id AND m.user_id = ? AND m.role IN ('owner', 'editor')`,
  ).bind(uid).all<Row>();
  return itemIds ? results.filter((r) => itemIds.includes(r.id)) : results;
}

export interface IconPreview { auto: number; manual: number; uncertain: number; total: number; changeable: number }

/** Zählt, was ein Zurücksetzen täte. changeable = automatische Artikel, deren gespeicherter Wert vom Stil abweicht (das ändert der Standard-Reset wirklich). */
export async function previewReset(env: Env, uid: string): Promise<IconPreview> {
  const ctx = await ctxFor(env);
  const out: IconPreview = { auto: 0, manual: 0, uncertain: 0, total: 0, changeable: 0 };
  for (const r of await editableRows(env, uid)) {
    const item = { name: r.name, catalogId: r.catalog_id, icon: r.icon, iconManual: r.icon_manual };
    const k: IconKind = classifyIcon(item, ctx);
    out[k]++; out.total++;
    if (k === 'auto' && (r.icon !== autoIcon(item, ctx) || r.icon_manual !== 0)) out.changeable++;
  }
  return out;
}

export interface IconBackup { id: string; icon: string | null; iconManual: number | null }

/**
 * Setzt Artikel auf automatische Icons zurück.
 * Standard: nur auto und uncertain-frei, das heißt nur Artikel mit eindeutig automatischem Icon.
 * includeUncertain: auch unklaren Bestand. includeManual: auch bewusst gewählte (nur bei ausdrücklicher Auswahl einzelner Artikel).
 */
export async function resetIcons(env: Env, uid: string, opts: { itemIds?: string[]; includeUncertain?: boolean; includeManual?: boolean }): Promise<{ changed: number; backup: IconBackup[] }> {
  const ctx = await ctxFor(env);
  const backup: IconBackup[] = [];
  const stmts: D1PreparedStatement[] = [];
  for (const r of await editableRows(env, uid, opts.itemIds)) {
    const item = { name: r.name, catalogId: r.catalog_id, icon: r.icon, iconManual: r.icon_manual };
    const k = classifyIcon(item, ctx);
    if (k === 'manual' && !opts.includeManual) continue;
    if (k === 'uncertain' && !opts.includeUncertain) continue;
    const want = autoIcon(item, ctx);
    if (k === 'auto' && r.icon === want && r.icon_manual === 0) continue;
    backup.push({ id: r.id, icon: r.icon, iconManual: r.icon_manual });
    stmts.push(env.DB.prepare('UPDATE list_items SET icon = ?, icon_manual = 0, updated_at = ? WHERE id = ?').bind(want, Date.now(), r.id));
  }
  for (let i = 0; i < stmts.length; i += 90) await env.DB.batch(stmts.slice(i, i + 90));
  return { changed: backup.length, backup };
}

/** Rückgängig: stellt Icon und Vermerk wieder her (nur für Artikel, die der Nutzer bearbeiten darf). */
export async function restoreIcons(env: Env, uid: string, backup: IconBackup[]): Promise<number> {
  const allowed = new Set((await editableRows(env, uid, backup.map((b) => b.id))).map((r) => r.id));
  const stmts = backup.filter((b) => allowed.has(b.id)).map((b) => env.DB.prepare('UPDATE list_items SET icon = ?, icon_manual = ?, updated_at = ? WHERE id = ?').bind(b.icon, b.iconManual, Date.now(), b.id));
  for (let i = 0; i < stmts.length; i += 90) await env.DB.batch(stmts.slice(i, i + 90));
  return stmts.length;
}
