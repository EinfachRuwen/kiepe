import { Hono } from 'hono';
import { z } from 'zod';
import type { AppEnv } from '../env';
import { actorFrom, idempotencyKey, requireScope } from '../auth';
import { quickAdd } from '../quickadd';
import { parseBody } from '../validate';
import { HttpError } from '../util';

export const quickAddRoutes = new Hono<AppEnv>();

const body = z.object({
  list: z.string().trim().max(80).optional(),
  text: z.string().max(4000).optional(),
  items: z.union([z.array(z.string().max(200)).max(100), z.string().max(4000)]).optional(),
  item: z.union([z.array(z.string().max(200)).max(100), z.string().max(200)]).optional(),
});

/**
 * Für Siri und Kurzbefehle (Bearer-Token) und die App selbst: Artikel per Freitext zu einer Liste hinzufügen,
 * Liste per ID oder Name. Mit ?format=text kommt nur der Satz zurück, den Siri vorlesen kann.
 */
quickAddRoutes.post('/add', async (c) => {
  const a = requireScope(c, 'write');
  const q = c.req.query();
  const fromQuery = { list: q.list, text: q.text, item: c.req.queries('item') };
  const ct = c.req.header('content-type') ?? '';
  // JSON (empfohlen) oder Formular ("Inhalte von URL abrufen" → Formular in Kurzbefehle)
  const b = ct.includes('json') ? await parseBody(c, body)
    : ct.includes('form') ? parseForm(await c.req.parseBody({ all: true }))
    : {};
  const r = await quickAdd(c.env, a.user, actorFrom(c, a), { ...fromQuery, ...Object.fromEntries(Object.entries(b).filter(([, v]) => v !== undefined)) }, { idempotencyKey: idempotencyKey(c), source: a.via === 'token' ? 'shortcut' : 'app' });
  if (q.format === 'text' || (c.req.header('accept') ?? '').startsWith('text/plain')) return c.text(r.message);
  return c.json(r);
});

function parseForm(form: Record<string, unknown>) {
  const r = body.safeParse(Object.fromEntries(Object.entries(form).map(([k, v]) => [k, Array.isArray(v) ? v.map(String) : String(v)])));
  if (!r.success) throw new HttpError(400, 'validation', 'Ungültige Eingabe');
  return r.data;
}
