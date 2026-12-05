// Meine Artikel: eigene Wörter, ihre Produkte, Zuordnen-Eingang und die Frage „Gehört das zusammen?“ nach einem Bon.
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppEnv } from '../env';
import { actorFrom, requireScope } from '../auth';
import { requireListRole } from '../db';
import { parseBody } from '../validate';
import { setItemStatus } from '../lists';
import { assignProducts, countUnassigned, deleteArticle, listArticles, mergeArticles, renameArticle, suggestWords, unassignProduct, unassignedProducts } from '../products';
import { migrateProducts } from '../products-backfill';

export const articleRoutes = new Hono<AppEnv>();
const ID = z.string().min(1).max(40);
const WORD = z.string().trim().min(1).max(80);

articleRoutes.get('/articles', async (c) => {
  const a = requireScope(c, 'read');
  await migrateProducts(c.env);
  const [articles, unassigned] = await Promise.all([listArticles(c.env, a.user.id), countUnassigned(c.env, a.user.id)]);
  return c.json({ articles, unassigned });
});
articleRoutes.get('/articles/inbox', async (c) => {
  const a = requireScope(c, 'read');
  await migrateProducts(c.env);
  const all = c.req.query('all') === '1';
  return c.json({ products: await unassignedProducts(c.env, a.user.id, { includeCatalog: all, minPurchases: Number(c.req.query('min')) || 2, limit: Number(c.req.query('limit')) || 60 }) });
});
articleRoutes.get('/products/:id/suggest', async (c) => {
  const a = requireScope(c, 'read');
  return c.json({ words: await suggestWords(c.env, a.user.id, c.req.param('id')) });
});
articleRoutes.post('/products/assign', async (c) => {
  const a = requireScope(c, 'write');
  const b = await parseBody(c, z.object({ productIds: z.array(ID).min(1).max(200), word: WORD }));
  return c.json(await assignProducts(c.env, a.user.id, b.productIds, b.word));
});
articleRoutes.delete('/products/:id/article', async (c) => {
  const a = requireScope(c, 'write');
  await unassignProduct(c.env, a.user.id, c.req.param('id'));
  return c.json({ ok: true });
});
articleRoutes.patch('/articles/:id', async (c) => {
  const a = requireScope(c, 'write');
  const b = await parseBody(c, z.object({ name: WORD }));
  return c.json(await renameArticle(c.env, a.user.id, c.req.param('id'), b.name));
});
articleRoutes.post('/articles/:id/merge', async (c) => {
  const a = requireScope(c, 'write');
  const b = await parseBody(c, z.object({ from: z.array(ID).min(1).max(50) }));
  return c.json(await mergeArticles(c.env, a.user.id, b.from, c.req.param('id')));
});
articleRoutes.delete('/articles/:id', async (c) => {
  const a = requireScope(c, 'write');
  await deleteArticle(c.env, a.user.id, c.req.param('id'));
  return c.json({ ok: true });
});
/** Nach dem Bon: Produkt gehört zu einem offenen Listeneintrag → zuordnen und abhaken. */
articleRoutes.post('/lists/:id/pairs', async (c) => {
  const a = requireScope(c, 'write');
  const listId = c.req.param('id');
  await requireListRole(c.env, a.user.id, listId, 'editor');
  const b = await parseBody(c, z.object({ pairs: z.array(z.object({ productId: ID, itemId: ID })).min(1).max(40) }));
  let checked = 0;
  for (const p of b.pairs) {
    const item = await c.env.DB.prepare("SELECT id, name, status FROM list_items WHERE id = ? AND list_id = ?").bind(p.itemId, listId).first<{ id: string; name: string; status: string }>();
    if (!item) continue;
    await assignProducts(c.env, a.user.id, [p.productId], item.name);
    if (item.status === 'open') {
      await setItemStatus(c.env, actorFrom(c, a), listId, item.id, 'done', { learn: false });
      // Der Kauf steht schon mit dem Bon im Verlauf (als Produkt): den zweiten vom Abhaken nicht mitzählen
      await c.env.DB.prepare('DELETE FROM purchases WHERE id = (SELECT id FROM purchases WHERE list_id = ? AND name = ? AND receipt_id IS NULL AND purchased_at > ? ORDER BY purchased_at DESC LIMIT 1)')
        .bind(listId, item.name, Date.now() - 120_000).run();
      checked++;
    }
  }
  return c.json({ checked });
});
