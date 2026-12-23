// Bilder im Browser verkleinern: lange Kante höchstens 1600 px, WebP (oder JPEG, wo WebP nicht geht), unter 1 MB.
const MAX_EDGE = 1600;
const MAX_BYTES = 1_050_000;

async function decode(blob: Blob): Promise<ImageBitmap | HTMLImageElement> {
  try { return await createImageBitmap(blob, { imageOrientation: 'from-image' } as ImageBitmapOptions); } catch { /* Fallback über <img> */ }
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    return img;
  } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
}

function toBlob(canvas: HTMLCanvasElement, type: string, q: number): Promise<Blob | null> {
  return new Promise((res) => canvas.toBlob(res, type, q));
}

export async function prepareImage(src: Blob, maxEdge = MAX_EDGE): Promise<Blob | null> {
  let bmp: ImageBitmap | HTMLImageElement;
  try { bmp = await decode(src); } catch { return null; }
  const w0 = 'naturalWidth' in bmp ? bmp.naturalWidth : bmp.width;
  const h0 = 'naturalHeight' in bmp ? bmp.naturalHeight : bmp.height;
  if (!w0 || !h0) return null;
  let edge = Math.min(maxEdge, Math.max(w0, h0));
  for (let attempt = 0; attempt < 4; attempt++) {
    const s = edge / Math.max(w0, h0);
    const w = Math.max(1, Math.round(w0 * s));
    const h = Math.max(1, Math.round(h0 * s));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bmp, 0, 0, w, h);
    let out = await toBlob(canvas, 'image/webp', 0.8);
    if (!out || out.type !== 'image/webp') out = await toBlob(canvas, 'image/jpeg', 0.84);
    if (out && out.size <= MAX_BYTES) { if ('close' in bmp) bmp.close(); return out; }
    edge = Math.round(edge * 0.75);
  }
  if ('close' in bmp) bmp.close();
  return null;
}

/** Wie prepareImage, aber auch für data:-URLs und fremde Adressen (die holt der Server, sonst sperrt der Browser). */
export async function prepareSource(src: Blob | string): Promise<Blob | null> {
  if (typeof src !== 'string') return prepareImage(src);
  if (src.startsWith('data:')) return prepareImage(await (await fetch(src)).blob());
  const r = await fetch(`/api/recipes/image-proxy?url=${encodeURIComponent(src)}`, { credentials: 'same-origin' });
  return r.ok ? prepareImage(await r.blob()) : null;
}
