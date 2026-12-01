import type { Context } from 'hono';
import type { z } from 'zod';
import { HttpError } from './util';

export async function parseBody<T extends z.ZodType>(c: Context<any>, schema: T): Promise<z.infer<T>> {
  let data: unknown;
  try {
    data = await c.req.json();
  } catch {
    throw new HttpError(400, 'invalid_json', 'Ungültige Anfrage');
  }
  const r = schema.safeParse(data);
  if (!r.success) {
    const first = r.error.issues[0];
    throw new HttpError(400, 'validation', first ? `${first.message}${first.path.length ? ` (${first.path.join('.')})` : ''}` : 'Ungültige Eingabe');
  }
  return r.data;
}
