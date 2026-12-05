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
import { knownPrices, latestPrices, matchReceiptForList, priceTrends, storeComparison } from '../receipt';
import { applyReceipt, backfillReceipts, bonCsv, bonFileId, bonSummary, deleteReceipt, listReceipts, receiptDetail, saveBon, setBonFile, setBonLines, updateBon } from '../bons';
import { photoResponse, storePhoto } from '../photos';
import { parseReceiptText } from '../../shared/receipt-text';
import { migrateProducts } from '../products-backfill';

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
      itemId: z.string().max(40).optional(), name: z.string().trim().min(1).max(120), priceCents: z.number().int().min(-5_000_000).max(5_000_000),
      check: z.boolean(), quantity: z.number().int().min(1).max(99).nullable().optional(),
      raw: z.string().trim().max(120).nullable().optional(), product: z.string().trim().max(120).nullable().optional(), article: z.string().trim().max(80).nullable().optional(),
    })).min(1).max(150),
    storeId: z.string().max(40).nullable().optional(),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
    file: z.string().max(14_000_000).optional(),
  }));
  // Original ist hier nur Beigabe: zu groß oder kaputt → Bon trotzdem übernehmen
  const fileId = b.file ? await storePhoto(c.env, a.user.id, decodeDataUrl(b.file), bonMaxBytes(c.env), { pdf: true }).catch(() => null) : null;
  return c.json(await applyReceipt(c.env, actorFrom(c, a), listId, a.user.id, b.lines, { storeId: b.storeId, date: b.date, fileId, source: a.via === 'session' ? 'scan' : 'api' }));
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

// ---------- Bon-Ablage ----------
const DAY = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const LINE = z.object({
  name: z.string().trim().min(1).max(120), priceCents: z.number().int().min(-5_000_000).max(5_000_000), quantity: z.number().int().min(1).max(99).nullable().optional(),
  raw: z.string().trim().max(120).nullable().optional(), product: z.string().trim().max(120).nullable().optional(), article: z.string().trim().max(80).nullable().optional(),
});
const META = {
  merchant: z.string().trim().max(80).optional(), date: DAY.optional(), kind: z.enum(['groceries', 'other']).optional(),
  returnUntil: DAY.nullable().optional(), warrantyUntil: DAY.nullable().optional(), note: z.string().max(500).optional(),
  totalCents: z.number().int().min(0).max(50_000_000).optional(), storeId: z.string().max(40).nullable().optional(),
};

/** Datei aus data:-URL (Bild oder PDF) in Bytes. */
export function decodeDataUrl(s: string): Uint8Array {
  const m = /^data:(image\/(?:jpeg|png|webp)|application\/pdf);base64,(.+)$/s.exec(s);
  if (!m) throw new HttpError(400, 'bad_file', 'Bitte ein Foto (JPEG, PNG, WebP) oder PDF senden.');
  const bin = atob(m[2]);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
/** Ohne R2 liegt das Original in D1 (Zeile höchstens 2 MB, Base64 +33 %). */
export const bonMaxBytes = (env: AppEnv['Bindings']) => (env.PHOTOS ? 10_000_000 : 1_200_000);

receiptRoutes.post('/receipts', async (c) => {
  const a = requireScope(c, 'write');
  const b = await parseBody(c, z.object({
    ...META, file: z.string().max(14_000_000).optional(), read: z.boolean().optional(), lines: z.array(LINE).max(300).optional(),
    externalId: z.string().trim().min(1).max(120).optional(), listId: z.string().max(40).optional(), source: z.string().max(20).optional(),
    text: z.string().max(200_000).optional(),
  }));
  if (b.listId) await requireListRole(c.env, a.user.id, b.listId, 'editor');
  let lines = b.lines ?? [];
  let meta = { merchant: b.merchant, date: b.date, totalCents: b.totalCents };
  // Text des Bons (PDF-Textebene, Kurzbefehl „Text aus PDF“, Importskript): ohne KI lesen
  if (b.text && !lines.length) {
    const p = parseReceiptText(b.text);
    lines = p.lines;
    meta = { merchant: meta.merchant || p.merchant || undefined, date: meta.date ?? p.date ?? undefined, totalCents: meta.totalCents ?? p.totalCents ?? undefined };
  }
  // Original zuerst prüfen (Größe), dann ggf. von der Kiepe-KI lesen lassen
  const bytes = b.file ? decodeDataUrl(b.file) : null;
  if (bytes && bytes.byteLength > bonMaxBytes(c.env)) throw new HttpError(413, 'too_large', `Die Datei ist zu groß (max. ${(bonMaxBytes(c.env) / 1e6).toLocaleString('de-DE')} MB).`);
  if (b.read && b.file?.startsWith('data:image/') && !lines.length) {
    if (!hasAI(c.env)) throw new HttpError(501, 'ai_off', 'Zum Lesen braucht Kiepe Workers AI. Ohne KI: Bon speichern und Positionen später eintragen (oder per Assistent).');
    await rateLimit(c.env, `ai-receipt:${a.user.id}`, 20, 3600_000);
    if (!(await aiBudgetLeft(c.env))) throw new HttpError(429, 'ai_quota', 'Das KI-Kontingent dieser Kiepe ist für heute aufgebraucht. Morgen geht es wieder.');
    const meter: Meter = { neurons: 0 };
    try {
      const read = await receiptAi(c.env, b.file, meter);
      lines = read.lines.map((l) => ({ name: l.text, priceCents: l.priceCents, quantity: l.quantity }));
      meta = { merchant: meta.merchant || read.store || undefined, date: meta.date ?? read.date ?? undefined, totalCents: meta.totalCents ?? read.totalCents ?? undefined };
    } finally { await recordUsage(c.env, a.user.id, 'receipt', meter.neurons); }
  }
  const fileId = bytes ? await storePhoto(c.env, a.user.id, bytes, bonMaxBytes(c.env), { pdf: true }) : null;
  const r = await saveBon(c.env, actorFrom(c, a), a.user.id, b.listId ?? null, lines.map((l) => ({ ...l, check: false })), {
    ...meta, kind: b.kind, storeId: b.storeId, fileId, externalId: b.externalId, returnUntil: b.returnUntil, warrantyUntil: b.warrantyUntil, note: b.note,
    source: b.source ?? (a.via === 'session' ? 'app' : 'api'),
  });
  return c.json({ ...(await receiptDetail(c.env, a.user.id, r.receiptId)), duplicate: !!r.duplicate }, r.duplicate ? 200 : 201);
});
receiptRoutes.get('/receipts', async (c) => {
  const a = requireScope(c, 'read');
  await backfillReceipts(c.env);
  await migrateProducts(c.env);
  const q = c.req.query();
  const kind = q.kind === 'groceries' || q.kind === 'other' || q.kind === 'warranty' ? q.kind : undefined;
  return c.json({ receipts: await listReceipts(c.env, a.user.id, { q: q.q, kind, from: q.from, to: q.to, limit: Number(q.limit) || 30, offset: Number(q.offset) || 0 }) });
});
receiptRoutes.get('/receipts/summary', async (c) => {
  const a = requireScope(c, 'read');
  return c.json(await bonSummary(c.env, a.user.id, Math.min(24, Math.max(1, Number(c.req.query('months')) || 12))));
});
receiptRoutes.get('/receipts/export.csv', async (c) => {
  const a = requireScope(c, 'read');
  const csv = await bonCsv(c.env, a.user.id, { from: c.req.query('from'), to: c.req.query('to') });
  return new Response(csv, { headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="kiepe-bons.csv"', 'cache-control': 'no-store' } });
});
receiptRoutes.get('/receipts/:id', async (c) => {
  const a = requireScope(c, 'read');
  return c.json(await receiptDetail(c.env, a.user.id, c.req.param('id')));
});
receiptRoutes.get('/receipts/:id/file', async (c) => {
  const a = requireScope(c, 'read');
  return photoResponse(c.env, await bonFileId(c.env, a.user.id, c.req.param('id')), 'private, max-age=86400');
});
receiptRoutes.put('/receipts/:id/file', async (c) => {
  const a = requireScope(c, 'write');
  const b = await parseBody(c, z.object({ file: z.string().max(14_000_000) }));
  const bytes = decodeDataUrl(b.file);
  if (bytes.byteLength > bonMaxBytes(c.env)) throw new HttpError(413, 'too_large', `Die Datei ist zu groß (max. ${(bonMaxBytes(c.env) / 1e6).toLocaleString('de-DE')} MB).`);
  await receiptDetail(c.env, a.user.id, c.req.param('id')); // 404 vor dem Speichern
  const fileId = await storePhoto(c.env, a.user.id, bytes, bonMaxBytes(c.env), { pdf: true });
  return c.json(await setBonFile(c.env, a.user.id, c.req.param('id'), fileId));
});
receiptRoutes.patch('/receipts/:id', async (c) => {
  const a = requireScope(c, 'write');
  const b = await parseBody(c, z.object(META));
  return c.json(await updateBon(c.env, actorFrom(c, a), a.user.id, c.req.param('id'), b));
});
receiptRoutes.put('/receipts/:id/lines', async (c) => {
  const a = requireScope(c, 'write');
  const b = await parseBody(c, z.object({ lines: z.array(LINE).max(300) }));
  return c.json(await setBonLines(c.env, actorFrom(c, a), a.user.id, c.req.param('id'), b.lines));
});
receiptRoutes.delete('/receipts/:id', async (c) => {
  const a = requireScope(c, 'write');
  await deleteReceipt(c.env, a.user.id, c.req.param('id'));
  return c.json({ ok: true });
});
receiptRoutes.get('/prices/known', async (c) => {
  const a = requireScope(c, 'read');
  await migrateProducts(c.env);
  return c.json({ prices: await knownPrices(c.env, a.user.id) }, 200, { 'cache-control': 'private, max-age=300' });
});
receiptRoutes.get('/prices/compare', async (c) => {
  const a = requireScope(c, 'read');
  return c.json({ items: await storeComparison(c.env, a.user.id, Number(c.req.query('limit')) || 10) });
});
