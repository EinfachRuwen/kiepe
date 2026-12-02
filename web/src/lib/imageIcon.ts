// Bild im Browser auf Icon-Format bringen: quadratisch 256 x 256, transparent, als WebP (sonst PNG).
export const ICON_PX = 256;

export interface IconUpload { svg?: string; base64?: string; mime?: string; preview: string; bytes: number }

const toB64 = (buf: ArrayBuffer): string => { let s = ''; const u = new Uint8Array(buf); for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };

export async function prepareIcon(file: File): Promise<IconUpload> {
  if (file.type === 'image/svg+xml' || /\.svg$/i.test(file.name)) {
    const svg = await file.text();
    if (svg.length > 40000) throw new Error('SVG ist zu groß (höchstens 40 KB)');
    return { svg, preview: URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' })), bytes: svg.length };
  }
  const bmp = await createImageBitmap(file);
  const side = Math.max(bmp.width, bmp.height);
  const scale = Math.min(1, ICON_PX / side) * (side < ICON_PX ? 1 : 1);
  const w = Math.max(1, Math.round(bmp.width * (ICON_PX / side))); const h = Math.max(1, Math.round(bmp.height * (ICON_PX / side)));
  void scale;
  const c = document.createElement('canvas'); c.width = ICON_PX; c.height = ICON_PX;
  const g = c.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  g.drawImage(bmp, (ICON_PX - w) / 2, (ICON_PX - h) / 2, w, h);
  bmp.close();
  let blob: Blob | null = await new Promise((r) => c.toBlob(r, 'image/webp', 0.85));
  if (!blob || blob.type !== 'image/webp') blob = await new Promise((r) => c.toBlob(r, 'image/png'));
  if (!blob) throw new Error('Bild konnte nicht umgewandelt werden');
  return { base64: toB64(await blob.arrayBuffer()), mime: blob.type, preview: URL.createObjectURL(blob), bytes: blob.size };
}
