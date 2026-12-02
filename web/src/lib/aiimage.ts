// KI-Bilder im Browser: Kontingent abfragen, Bild erstellen lassen, für Icons den weißen Hintergrund freistellen.
import { get, post } from '../api';
import { prepareIcon, type IconUpload } from './imageIcon';
import { removeBackground } from '../../../shared/imagebg';

export interface ImageQuota {
  enabled: boolean; unlimited: boolean; limit: number | null; used: number; remaining: number | null;
  mode: 'auto' | 'fixed' | 'none'; reason?: 'off' | 'personal' | 'instance'; resetsAt: number;
}
export type AiImageKind = 'icon' | 'recipe' | 'photo';

let cached: { at: number; q: ImageQuota | null } | null = null;
const listeners = new Set<(q: ImageQuota | null) => void>();

/** Kontingent (30 s zwischengespeichert). null = Workers AI nicht eingerichtet. */
export async function imageQuota(force = false): Promise<ImageQuota | null> {
  if (!force && cached && Date.now() - cached.at < 30_000) return cached.q;
  const r = await get<{ enabled: boolean; images: ImageQuota | null }>('/api/ai').catch(() => null);
  cached = { at: Date.now(), q: r?.enabled ? r.images : null };
  listeners.forEach((l) => l(cached!.q));
  return cached.q;
}
export function onQuota(fn: (q: ImageQuota | null) => void) { listeners.add(fn); return () => { listeners.delete(fn); }; }

/** Kurzer Text zum Kontingent, z. B. „noch 7 heute“. */
export function quotaLabel(q: ImageQuota | null, en = false): string {
  if (!q || !q.enabled) return '';
  if (q.unlimited) return en ? 'no limit' : 'ohne Limit';
  return en ? `${q.remaining} left today` : `noch ${q.remaining} heute`;
}

export async function generateAiImage(kind: AiImageKind, subject: string, details?: string): Promise<{ dataUrl: string; blob: Blob }> {
  const r = await post<{ image: string; quota: ImageQuota }>('/api/ai/image', { kind, subject, details });
  cached = { at: Date.now(), q: r.quota };
  listeners.forEach((l) => l(r.quota));
  const blob = await (await fetch(r.image)).blob();
  return { dataUrl: r.image, blob };
}

/**
 * Weißen Hintergrund eines erzeugten Icons transparent machen: Flutfüllung vom Rand aus, nur fast-weiße Pixel,
 * mit weicher Kante. Weiße Flächen im Motiv (nicht mit dem Rand verbunden) bleiben erhalten.
 */
export async function whiteToTransparent(src: Blob, size = 512): Promise<Blob> {
  const bmp = await createImageBitmap(src);
  const c = document.createElement('canvas'); c.width = size; c.height = size;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(bmp, 0, 0, size, size);
  bmp.close();
  const img = g.getImageData(0, 0, size, size);
  removeBackground(img.data, size, size);
  g.putImageData(img, 0, 0);
  const out: Blob | null = await new Promise((r) => c.toBlob(r, 'image/png'));
  if (!out) throw new Error('Bild konnte nicht umgewandelt werden');
  return out;
}

/** KI-Icon: Hintergrund freistellen und auf Icon-Format (256 px, WebP/PNG) bringen. */
export async function aiIconUpload(blob: Blob): Promise<IconUpload> {
  const png = await whiteToTransparent(blob);
  return prepareIcon(new File([png], 'ki-icon.png', { type: 'image/png' }));
}
