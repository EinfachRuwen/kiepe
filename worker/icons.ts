// Eigene Icons: Prüfung (Bild und SVG), Speichern, Zuordnung zu Artikelnamen.
import type { Env } from './env';
import { HttpError, now, randomId } from './util';
import { itemKey } from './lists';

export const ICON_MAX_BYTES = 150_000;
export const SVG_MAX_BYTES = 40_000;
export const ICON_MAX_PER_USER = 300;
export type IconMime = 'image/webp' | 'image/png' | 'image/jpeg' | 'image/svg+xml';

const b64ToBytes = (s: string): Uint8Array => { const bin = atob(s.replace(/^data:[^,]*,/, '').replace(/\s/g, '')); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; };
const ascii = (u: Uint8Array, from: number, len: number) => String.fromCharCode(...u.slice(from, from + len));

/** Prüft die Bytes selbst (nicht nur den angegebenen Typ) und gibt den echten Typ zurück. */
export function sniffRaster(u: Uint8Array): IconMime | null {
  if (u.length > 12 && ascii(u, 0, 4) === 'RIFF' && ascii(u, 8, 4) === 'WEBP') return 'image/webp';
  if (u.length > 24 && u[0] === 0x89 && ascii(u, 1, 3) === 'PNG') {
    const w = (u[16] << 24) | (u[17] << 16) | (u[18] << 8) | u[19]; const h = (u[20] << 24) | (u[21] << 16) | (u[22] << 8) | u[23];
    if (w < 16 || h < 16 || w > 1024 || h > 1024) throw new HttpError(400, 'bad_icon', 'PNG: Kantenlänge muss zwischen 16 und 1024 Pixeln liegen');
    if (Math.max(w, h) / Math.min(w, h) > 1.5) throw new HttpError(400, 'bad_icon', 'PNG: Bild sollte quadratisch sein');
    return 'image/png';
  }
  if (u.length > 4 && u[0] === 0xff && u[1] === 0xd8 && u[2] === 0xff) return 'image/jpeg';
  return null;
}

/** SVG nur ohne Skripte, fremde Verweise und Stil-Importe. Wir lassen nur eine kleine Menge an Elementen zu. */
export function sanitizeSvg(src: string): string {
  const s = src.trim().replace(/^<\?xml[^>]*\?>\s*/i, '');
  if (s.length > SVG_MAX_BYTES) throw new HttpError(400, 'bad_icon', `SVG zu groß (höchstens ${SVG_MAX_BYTES / 1000} KB)`);
  if (!/^<svg[\s>]/i.test(s) || !/<\/svg>\s*$/i.test(s)) throw new HttpError(400, 'bad_icon', 'Das ist kein einzelnes <svg>-Element');
  if (/<!doctype|<!entity|<\?|<!\[cdata/i.test(s)) throw new HttpError(400, 'bad_icon', 'SVG enthält nicht erlaubte Deklarationen');
  const tags = [...s.matchAll(/<\/?\s*([a-zA-Z][\w:-]*)/g)].map((m) => m[1].toLowerCase());
  const ok = new Set(['svg', 'g', 'path', 'circle', 'ellipse', 'rect', 'line', 'polyline', 'polygon', 'defs', 'lineargradient', 'radialgradient', 'stop', 'clippath', 'mask', 'title', 'desc', 'use', 'text', 'tspan']);
  const bad = tags.find((t) => !ok.has(t));
  if (bad) throw new HttpError(400, 'bad_icon', `SVG-Element <${bad}> ist nicht erlaubt`);
  if (/\son[a-z]+\s*=/i.test(s)) throw new HttpError(400, 'bad_icon', 'SVG enthält Ereignis-Attribute');
  if (/javascript:|data:|@import|expression\(/i.test(s)) throw new HttpError(400, 'bad_icon', 'SVG enthält nicht erlaubte Inhalte');
  for (const m of s.matchAll(/(?:xlink:)?href\s*=\s*["']([^"']*)["']/gi)) if (!m[1].startsWith('#')) throw new HttpError(400, 'bad_icon', 'SVG darf nur auf Elemente im Bild verweisen');
  for (const m of s.matchAll(/url\(\s*["']?([^)"']*)/gi)) if (!m[1].startsWith('#')) throw new HttpError(400, 'bad_icon', 'SVG darf nur auf Elemente im Bild verweisen');
  return /xmlns\s*=/.test(s.slice(0, 200)) ? s : s.replace(/^<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
}

export interface NewIcon { label: string; forName?: string | null; svg?: string; base64?: string; mime?: string; source?: string }

export async function createIcon(env: Env, userId: string, d: NewIcon) {
  const label = d.label.trim().slice(0, 60);
  if (!label) throw new HttpError(400, 'bad_icon', 'Name fehlt');
  const count = (await env.DB.prepare('SELECT COUNT(*) AS n FROM custom_icons WHERE user_id = ?').bind(userId).first<{ n: number }>())?.n ?? 0;
  if (count >= ICON_MAX_PER_USER) throw new HttpError(400, 'too_many_icons', `Höchstens ${ICON_MAX_PER_USER} eigene Icons`);
  let mime: IconMime; let data: string; let bytes: number;
  if (d.svg !== undefined && d.svg !== '') {
    const svg = sanitizeSvg(d.svg); mime = 'image/svg+xml'; const u = new TextEncoder().encode(svg); bytes = u.length;
    data = btoa(String.fromCharCode(...u));
  } else if (d.base64) {
    let u: Uint8Array;
    try { u = b64ToBytes(d.base64); } catch { throw new HttpError(400, 'bad_icon', 'Bild-Daten sind kein gültiges Base64'); }
    if (u.length > ICON_MAX_BYTES) throw new HttpError(400, 'bad_icon', `Bild zu groß (höchstens ${ICON_MAX_BYTES / 1000} KB, am besten 256×256 WebP)`);
    if (d.mime === 'image/svg+xml') { return createIcon(env, userId, { ...d, svg: new TextDecoder().decode(u), base64: undefined }); }
    const real = sniffRaster(u);
    if (!real) throw new HttpError(400, 'bad_icon', 'Nur PNG, JPEG, WebP oder SVG');
    mime = real; bytes = u.length; data = btoa(String.fromCharCode(...u));
  } else throw new HttpError(400, 'bad_icon', 'svg oder base64 fehlt');
  const id = 'ci_' + randomId(12);
  const forName = d.forName?.trim() ? itemKey(d.forName.trim().slice(0, 120)) : null;
  await env.DB.prepare('INSERT INTO custom_icons (id, user_id, label, norm, mime, data, bytes, source, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').bind(id, userId, label, forName, mime, data, bytes, d.source ?? 'app', now()).run();
  let applied = 0;
  if (forName) {
    // gleiche Zuordnung nur einmal: ältere Icons für denselben Namen lösen
    await env.DB.prepare('UPDATE custom_icons SET norm = NULL WHERE user_id = ? AND norm = ? AND id != ?').bind(userId, forName, id).run();
    const r = await env.DB.prepare('UPDATE list_items SET icon = ? WHERE norm = ? AND list_id IN (SELECT list_id FROM list_members WHERE user_id = ?)').bind(id, forName, userId).run();
    applied = r.meta.changes ?? 0;
  }
  return { id, label, forName, mime, bytes, appliedToOpenItems: applied };
}

export async function listIcons(env: Env, userId: string) {
  const { results } = await env.DB.prepare('SELECT id, label, norm, mime, bytes, source, created_at FROM custom_icons WHERE user_id = ? ORDER BY created_at DESC').bind(userId).all<{ id: string; label: string; norm: string | null; mime: string; bytes: number; source: string; created_at: number }>();
  return results.map((r) => ({ id: r.id, label: r.label, forItem: r.norm, mime: r.mime, bytes: r.bytes, source: r.source, createdAt: r.created_at, url: `/api/icons/${r.id}` }));
}

export async function deleteIcon(env: Env, userId: string, id: string) {
  const r = await env.DB.prepare('DELETE FROM custom_icons WHERE id = ? AND user_id = ?').bind(id, userId).run();
  if (!r.meta.changes) throw new HttpError(404, 'not_found', 'Icon nicht gefunden');
  await env.DB.prepare('UPDATE list_items SET icon = NULL WHERE icon = ?').bind(id).run();
}

/** Zuordnung Artikelname -> eigenes Icon für diesen Nutzer. */
export async function iconMapFor(env: Env, userId: string | null): Promise<Map<string, string>> {
  const m = new Map<string, string>();
  if (!userId) return m;
  const { results } = await env.DB.prepare('SELECT id, norm FROM custom_icons WHERE user_id = ? AND norm IS NOT NULL').bind(userId).all<{ id: string; norm: string }>();
  for (const r of results) m.set(r.norm, r.id);
  return m;
}

export async function iconResponse(env: Env, id: string): Promise<Response> {
  const r = await env.DB.prepare('SELECT mime, data FROM custom_icons WHERE id = ?').bind(id).first<{ mime: string; data: string }>();
  if (!r) return new Response('Not found', { status: 404 });
  const u = b64ToBytes(r.data);
  return new Response(u, { headers: { 'content-type': r.mime, 'cache-control': 'public, max-age=31536000, immutable', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox" } });
}

export const ICON_STYLE = {
  note: 'Kiepe-Icons: weiche, glänzende Cartoon-Illustration, ein Gegenstand mittig, transparenter Hintergrund, 128×128 (viewBox 0 0 128 128), ohne Text. Nutze, falls die Nutzerin oder der Nutzer keinen anderen Stil verlangt, genau diesen Stil.',
  canvas: { width: 128, height: 128, viewBox: '0 0 128 128', background: 'transparent', padding: 'mind. 8 px Rand, Motiv füllt etwa 80 bis 90 % der Fläche' },
  outline: 'kein harter Umriss: Flächen in zwei Tönen (Grundton und dunklerer Schattenton), oben links ein heller Glanzstreifen (weiß, 35 % Deckkraft), Ecken rund (rx 8 bis 16)',
  palette: { green: '#2f6b4f', greenLight: '#dfeadf', wicker: '#c9a46a', wickerDark: '#a9824a', ink: '#221c15', cream: '#f3efe6', red: '#c4452d', yellow: '#f2b83d', orange: '#e8802a', blue: '#4a86c5', brown: '#8a5a3c' },
  rules: ['nur einfache Formen: path, circle, ellipse, rect, polygon, linearGradient, radialGradient', 'keine Schrift, keine Bilder, keine Skripte, keine externen Verweise', 'höchstens 40 KB', 'Verläufe sparsam: höchstens ein linearGradient je Fläche'],
  exampleSvg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f2b83d"/><stop offset="1" stop-color="#e8802a"/></linearGradient></defs><rect x="22" y="40" width="84" height="64" rx="14" fill="url(#g)"/><rect x="22" y="40" width="84" height="18" rx="9" fill="#fff" opacity=".35"/><rect x="34" y="24" width="60" height="22" rx="8" fill="#c9a46a"/></svg>',
  upload: 'Mit create_icon als svg (Text) oder png_base64/webp_base64 senden. Raster bitte schon als 256×256 WebP oder PNG (höchstens 150 KB) schicken, der Server verkleinert nicht. Mit for_item den Artikelnamen angeben, dann nutzt Kiepe das Icon automatisch.',
};
