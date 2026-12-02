// Abrufe fremder Seiten und Bilder (ohne Bindings, auch in Tests und im Browser-Typcheck nutzbar).
import { HttpError } from './util';

/** Rasterbild an den echten Bytes erkennen (Content-Type allein ist nicht vertrauenswürdig). */
export function sniffImage(b: Uint8Array): string | null {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (b.length > 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'image/webp';
  if (b.length > 6 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return 'image/gif';
  if (b.length > 12 && b[4] === 0x66 && b[5] === 0x74 && b[6] === 0x79 && b[7] === 0x70 && /^(avif|avis)$/.test(String.fromCharCode(b[8], b[9], b[10], b[11]))) return 'image/avif';
  return null;
}

const BROWSER_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15';
export const FETCH_HEADERS = { 'user-agent': BROWSER_UA, 'accept-language': 'de-DE,de;q=0.9,en;q=0.8' };

/** Nur öffentliche http(s)-Adressen abrufen (keine IP-Literale aus privaten Netzen, kein localhost). */
export function assertPublicUrl(raw: string): URL {
  let u: URL;
  try { u = new URL(raw); } catch { throw new HttpError(400, 'bad_url', 'Ungültige Adresse'); }
  if (!/^https?:$/.test(u.protocol)) throw new HttpError(400, 'bad_url', 'Nur http(s)-Adressen');
  const h = u.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal') || /^(127\.|10\.|192\.168\.|169\.254\.|0\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h) || h === '::1' || /^f[cd]/.test(h) || /^fe80/.test(h)) {
    throw new HttpError(400, 'bad_url', 'Diese Adresse ist nicht erreichbar');
  }
  return u;
}

/** Lädt ein Bild aus dem Netz (höchstens `max` Bytes). */
export async function fetchImage(raw: string, max = 15_000_000): Promise<{ bytes: Uint8Array; mime: string }> {
  const u = assertPublicUrl(raw);
  const r = await fetch(u.toString(), { headers: { ...FETCH_HEADERS, accept: 'image/avif,image/webp,image/*;q=0.8' }, redirect: 'follow' });
  if (!r.ok || !r.body) throw new HttpError(422, 'fetch_failed', `Das Bild antwortet mit ${r.status}`);
  const len = Number(r.headers.get('content-length') ?? 0);
  if (len > max) throw new HttpError(413, 'too_large', 'Das Bild ist zu groß');
  const reader = r.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) { await reader.cancel(); throw new HttpError(413, 'too_large', 'Das Bild ist zu groß'); }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let o = 0;
  for (const c of chunks) { bytes.set(c, o); o += c.byteLength; }
  const mime = sniffImage(bytes);
  if (!mime) throw new HttpError(415, 'unsupported', 'Kein unterstütztes Bildformat');
  return { bytes, mime };
}
