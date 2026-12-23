// Schriften und Bilder für das Rezept-PDF, im Browser geladen und umgerechnet.
// Die App ersetzt dieses Modul durch mobile/src/platform/pdfassets.ts.

export async function pdfFont(name: string): Promise<ArrayBuffer | Uint8Array> {
  const r = await fetch(`/fonts/pdf/${name}.woff`);
  if (!r.ok) throw new Error('font');
  return r.arrayBuffer();
}

async function fetchBlob(src: string): Promise<Blob | null> {
  try {
    const url = src.startsWith('http') ? `/api/recipes/image-proxy?url=${encodeURIComponent(src)}` : src;
    return await fetch(url, { credentials: 'same-origin' }).then((r) => (r.ok ? r.blob() : null));
  } catch { return null; }
}
/** Bild laden und auf das Seitenformat zuschneiden (JPEG, da pdf-lib kein WebP kann). */
export async function coverJpeg(src: string, w: number, h: number): Promise<Uint8Array | null> {
  try {
    const blob = await fetchBlob(src);
    if (!blob) return null;
    const bmp = await createImageBitmap(blob);
    const scale = Math.min(3, 1700 / w); // ~200 dpi, aber nicht größer als nötig
    const cw = Math.round(w * scale);
    const ch = Math.round(h * scale);
    const canvas = document.createElement('canvas');
    canvas.width = cw;
    canvas.height = ch;
    const ctx = canvas.getContext('2d')!;
    ctx.imageSmoothingQuality = 'high';
    const s = Math.max(cw / bmp.width, ch / bmp.height);
    const dw = bmp.width * s;
    const dh = bmp.height * s;
    ctx.drawImage(bmp, (cw - dw) / 2, (ch - dh) / 2, dw, dh);
    bmp.close();
    const out = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', 0.88));
    return out ? new Uint8Array(await out.arrayBuffer()) : null;
  } catch { return null; }
}
/** Zutatenbild (WebP mit Transparenz) als PNG; pdf-lib kann kein WebP. */
export async function ingredientPng(id: string): Promise<Uint8Array | null> {
  try {
    const blob = await fetchBlob(`/ingredients/${id}.webp`);
    if (!blob) return null;
    const bmp = await createImageBitmap(blob);
    const S = 128;
    const canvas = document.createElement('canvas');
    canvas.width = S;
    canvas.height = S;
    const ctx = canvas.getContext('2d')!;
    ctx.imageSmoothingQuality = 'high';
    const s = Math.min(S / bmp.width, S / bmp.height);
    ctx.drawImage(bmp, (S - bmp.width * s) / 2, (S - bmp.height * s) / 2, bmp.width * s, bmp.height * s);
    bmp.close();
    const out = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/png'));
    return out ? new Uint8Array(await out.arrayBuffer()) : null;
  } catch { return null; }
}
