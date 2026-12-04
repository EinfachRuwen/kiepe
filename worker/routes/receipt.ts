// Kassenbon scannen (Workers AI, Bild -> Positionen), zuordnen, übernehmen; gespeicherte Preise und Preisentwicklung.
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppEnv } from '../env';
import { actorFrom, auth, requireScope } from '../auth';
import { rateLimit, requireListRole } from '../db';
import { HttpError } from '../util';
import { parseBody } from '../validate';
import { hasAI, receiptAi, type Meter } from '../ai';
import { aiBudgetLeft, recordUsage } from '../aiusage';
import { applyReceipt, backfillReceipts, deleteReceipt, knownPrices, latestPrices, listReceipts, matchReceiptForList, priceTrends, receiptDetail, storeComparison } from '../receipt';

export const receiptRoutes = new Hono<AppEnv>();

receiptRoutes.post('/lists/:id/receipt', async (c) => {
  const a = requireScope(c, 'write');
  const listId = c.req.param('id');
  await requireListRole(c.env, a.user.id, listId, 'editor');
  if (!hasAI(c.env)) throw new HttpError(501, 'ai_off', 'Für den Kassenbon braucht Kiepe Workers AI (Block "ai" in wrangler.jsonc).');
  await rateLimit(c.env, `ai-receipt:${a.user.id}`, 20, 3600_000);
  const b = await parseBody(c, z.object({ image: z.string().regex(/^data:image\/(jpeg|png|webp);base64,/).max(4_000_000), storeId: z.string().max(40).optional() }));
  if (!(await aiBudgetLeft(c.env))) throw new HttpError(429, 'ai_quota', 'Das KI-Kontingent dieser Kiepe ist für heute aufgebraucht. Morgen geht es wieder.');
  const meter: Meter = { neurons: 0 };
  let read;
  try { read = await receiptAi(c.env, b.image, meter); } finally { await recordUsage(c.env, a.user.id, 'receipt', meter.neurons); }
  const matches = await matchReceiptForList(c.env, listId, read.lines);
  const lines = read.lines.map((l, i) => ({ text: l.text, priceCents: l.priceCents, quantity: l.quantity, match: matches[i] }));
  return c.json({ lines, total: read.totalCents ?? lines.reduce((s, l) => s + l.priceCents, 0), store: read.store, date: read.date });
});

receiptRoutes.post('/lists/:id/receipt/apply', async (c) => {
  const a = requireScope(c, 'write');
  const listId = c.req.param('id');
  await requireListRole(c.env, a.user.id, listId, 'editor');
  const b = await parseBody(c, z.object({
    lines: z.array(z.object({
      itemId: z.string().max(40).optional(), name: z.string().trim().min(1).max(120), priceCents: z.number().int().min(1).max(5_000_000),
      check: z.boolean(), quantity: z.number().int().min(1).max(99).nullable().optional(),
    })).min(1).max(150),
    storeId: z.string().max(40).nullable().optional(),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  }));
  return c.json(await applyReceipt(c.env, actorFrom(c, a), listId, a.user.id, b.lines, { storeId: b.storeId, date: b.date }));
});

receiptRoutes.get('/prices', async (c) => {
  const a = requireScope(c, 'read');
  const name = (c.req.query('name') ?? '').slice(0, 120);
  const catalogId = (c.req.query('catalogId') ?? '').slice(0, 80);
  if (!name && !catalogId) throw new HttpError(400, 'bad_request', 'name oder catalogId fehlt');
  return c.json({ prices: await latestPrices(c.env, a.user.id, { name, catalogId }) });
});

receiptRoutes.get('/prices/trends', async (c) => {
  const a = auth(c);
  const days = Math.min(365, Math.max(7, Number(c.req.query('days')) || 90));
  return c.json({ days, items: await priceTrends(c.env, a.user.id, days) });
});

// ---------- Einkäufe (Bons) und bekannte Preise ----------
receiptRoutes.get('/receipts', async (c) => {
  const a = requireScope(c, 'read');
  await backfillReceipts(c.env);
  return c.json({ receipts: await listReceipts(c.env, a.user.id, Number(c.req.query('limit')) || 30) });
});
receiptRoutes.get('/receipts/:id', async (c) => {
  const a = requireScope(c, 'read');
  return c.json(await receiptDetail(c.env, a.user.id, c.req.param('id')));
});
receiptRoutes.delete('/receipts/:id', async (c) => {
  const a = requireScope(c, 'write');
  await deleteReceipt(c.env, a.user.id, c.req.param('id'));
  return c.json({ ok: true });
});
receiptRoutes.get('/prices/known', async (c) => {
  const a = requireScope(c, 'read');
  return c.json({ prices: await knownPrices(c.env, a.user.id) }, 200, { 'cache-control': 'private, max-age=300' });
});
receiptRoutes.get('/prices/compare', async (c) => {
  const a = requireScope(c, 'read');
  return c.json({ items: await storeComparison(c.env, a.user.id, Number(c.req.query('limit')) || 10) });
});
