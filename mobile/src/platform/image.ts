// Umsetzung von web/src/recipes/image.ts: Bilder verkleinern, bis sie zum Server passen.
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { download } from './api';
import { readBytes, writeDataUrl, writeTemp, type Upload } from './files';

const MAX_EDGE = 1600;
const MAX_BYTES = 1_050_000;

export async function prepareImage(src: Upload | string, maxEdge = MAX_EDGE, maxBytes = MAX_BYTES): Promise<Upload | null> {
  const uri = typeof src === 'string' ? src : src.uri;
  try {
    const probe = await ImageManipulator.manipulate(uri).renderAsync();
    const { width: w, height: h } = probe;
    let edge = Math.min(maxEdge, Math.max(w, h));
    let quality = 0.82;
    for (let i = 0; i < 5; i++) {
      const size = w >= h ? { width: Math.round(edge) } : { height: Math.round(edge) };
      const img = await ImageManipulator.manipulate(uri).resize(size).renderAsync();
      const out = await img.saveAsync({ compress: quality, format: SaveFormat.JPEG });
      if ((await readBytes(out.uri)).length <= maxBytes) return { uri: out.uri, type: 'image/jpeg', width: out.width, height: out.height };
      edge *= 0.78; quality = Math.max(0.65, quality - 0.05);
    }
  } catch { /* kein lesbares Bild */ }
  return null;
}

/** Datei auf dem Gerät, data:-URL oder fremde Adresse (die holt der Server). */
export async function prepareSource(src: Upload | string): Promise<Upload | null> {
  if (typeof src !== 'string') return prepareImage(src);
  if (src.startsWith('data:')) return prepareImage(writeDataUrl(src, `bild-${Date.now()}`));
  if (/^https?:/.test(src)) {
    const r = await download(`/api/recipes/image-proxy?url=${encodeURIComponent(src)}`).catch(() => null);
    return r ? prepareImage(writeTemp(`bild-${Date.now()}`, new Uint8Array(r.data), r.type)) : null;
  }
  return prepareImage(src);
}

/** Öffentliches Bild einer anderen Kiepe holen, um es als eigenes Foto zu speichern. */
export async function fetchImage(url: string): Promise<Upload | null> {
  try {
    const r = await fetch(url, { credentials: 'omit' });
    if (!r.ok) return null;
    return await prepareImage(writeTemp(`bild-${Date.now()}`, new Uint8Array(await r.arrayBuffer()), r.headers.get('content-type')?.split(';')[0] ?? 'image/jpeg'));
  } catch { return null; }
}
