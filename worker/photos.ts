import type { Env } from './env';
import { HttpError, now, randomId } from './util';
import { sniffImage } from './net';

export { sniffImage, fetchImage, assertPublicUrl, FETCH_HEADERS } from './net';

/** Speichert ein Foto (R2, falls eingerichtet, sonst Base64 in D1) und liefert die ID. */
/** opts.pdf: auch PDF annehmen (Kassenbons, Rechnungen). */
export async function storePhoto(env: Env, userId: string, buf: ArrayBuffer | Uint8Array, maxBytes: number, opts: { pdf?: boolean } = {}): Promise<string> {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  if (bytes.byteLength > maxBytes) throw new HttpError(413, 'too_large', `Das Bild ist zu groß (max. ${(maxBytes / 1e6).toLocaleString('de-DE')} MB)`);
  const isPdf = bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46; // %PDF
  const mime = sniffImage(bytes) ?? (opts.pdf && isPdf ? 'application/pdf' : null);
  if (!mime) throw new HttpError(415, 'unsupported', opts.pdf ? 'Nur JPEG, PNG, WebP oder PDF' : 'Nur JPEG, PNG, WebP, GIF oder AVIF');
  const id = randomId(20);
  if (env.PHOTOS) {
    await env.PHOTOS.put(`photos/${id}`, bytes, { httpMetadata: { contentType: mime } });
    await env.DB.prepare('INSERT INTO photos (id, user_id, mime, data, r2, created_at) VALUES (?, ?, ?, NULL, 1, ?)').bind(id, userId, mime, now()).run();
  } else {
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    await env.DB.prepare('INSERT INTO photos (id, user_id, mime, data, r2, created_at) VALUES (?, ?, ?, ?, 0, ?)').bind(id, userId, mime, btoa(s), now()).run();
  }
  return id;
}

export async function deletePhoto(env: Env, id: string | null | undefined): Promise<void> {
  if (!id) return;
  const p = await env.DB.prepare('SELECT r2 FROM photos WHERE id = ?').bind(id).first<{ r2: number }>();
  if (!p) return;
  if (p.r2 && env.PHOTOS) await env.PHOTOS.delete(`photos/${id}`).catch(() => undefined);
  await env.DB.prepare('DELETE FROM photos WHERE id = ?').bind(id).run();
}

/** Antwort mit den Bildbytes (ohne Rechteprüfung, das macht der Aufrufer). */
export async function photoResponse(env: Env, id: string, cache = 'private, max-age=31536000, immutable'): Promise<Response> {
  const p = await env.DB.prepare('SELECT mime, data, r2 FROM photos WHERE id = ?').bind(id).first<{ mime: string; data: string | null; r2: number }>();
  if (!p) throw new HttpError(404, 'not_found', 'Bild nicht gefunden');
  // PDFs ohne CSP, sonst zeigt der Browser-Viewer sie nicht an; Bilder streng
  const headers: Record<string, string> = p.mime === 'application/pdf'
    ? { 'content-type': p.mime, 'cache-control': cache, 'x-content-type-options': 'nosniff' }
    : { 'content-type': p.mime, 'cache-control': cache, 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'" };
  if (p.r2 && env.PHOTOS) {
    const obj = await env.PHOTOS.get(`photos/${id}`);
    if (!obj) throw new HttpError(404, 'not_found', 'Bild nicht gefunden');
    return new Response(obj.body, { headers });
  }
  const bin = atob(p.data ?? '');
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Response(bytes, { headers });
}
