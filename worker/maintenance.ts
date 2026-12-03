/** Tägliche Pflege im Cron: Kaufhistorie kürzen, Fehlerübersicht kürzen, Sicherung nach R2. Jeder Schritt für sich abgesichert. */
import type { Env } from './env';
import { dailyBackup } from './backup';
import { cleanupErrors, recordError } from './errors';

export const PURCHASE_RETENTION_DAYS = 3 * 365;
/** Höchstens so viele Zeilen je Lauf (jede gelöschte Zeile schreibt auch ihre Indizes): große Altbestände schrumpfen über mehrere Tage. */
const PURCHASE_BATCH = 500;
const PURCHASE_MAX_PER_RUN = 3000;

/** Käufe älter als drei Jahre löschen (Index idx_purchases_time), in Batches. Gibt die Zahl gelöschter Zeilen zurück. */
export async function prunePurchases(env: Env, t = Date.now()): Promise<number> {
  const cutoff = t - PURCHASE_RETENTION_DAYS * 864e5;
  let deleted = 0;
  while (deleted < PURCHASE_MAX_PER_RUN) {
    const r = await env.DB.prepare('DELETE FROM purchases WHERE id IN (SELECT id FROM purchases WHERE purchased_at < ? LIMIT ?)').bind(cutoff, PURCHASE_BATCH).run();
    const n = r.meta?.changes ?? 0;
    deleted += n;
    if (n < PURCHASE_BATCH) break;
  }
  return deleted;
}

export async function dailyMaintenance(env: Env, critical: boolean): Promise<void> {
  if (critical) return; // Tageslimit fast erreicht: heute nur das Nötigste
  const step = async (name: string, fn: () => Promise<unknown>) => {
    try { await fn(); } catch (e) {
      console.error(`Tägliche Pflege: ${name}`, e);
      await recordError(env, { kind: name === 'Sicherung' ? 'other' : 'd1', code: `daily_${name}`, message: String((e as Error)?.message ?? e), path: 'cron' });
    }
  };
  await step('Kaufhistorie', () => prunePurchases(env));
  await step('Fehlerübersicht', () => cleanupErrors(env));
  await step('Sicherung', () => dailyBackup(env, critical));
}
