// Umsetzung von web/src/lib/aiimage.ts: gleiche Abfragen, Bilder aber als Datei auf dem Gerät.
import { get, post } from './api';
import { writeDataUrl, type Upload } from './files';
import { prepareIcon, type IconUpload } from './imageIcon';

export interface ImageQuota {
  enabled: boolean; unlimited: boolean; limit: number | null; used: number; remaining: number | null;
  mode: 'auto' | 'fixed' | 'none'; reason?: 'off' | 'personal' | 'instance'; resetsAt: number;
}
export type AiImageKind = 'icon' | 'recipe' | 'photo';
let cached: { at: number; q: ImageQuota | null } | null = null;
const listeners = new Set<(q: ImageQuota | null) => void>();
const publish = (q: ImageQuota | null) => { cached = { at: Date.now(), q }; listeners.forEach((l) => l(q)); };

export async function imageQuota(force = false): Promise<ImageQuota | null> {
  if (!force && cached && Date.now() - cached.at < 30_000) return cached.q;
  const r = await get<{ enabled: boolean; images: ImageQuota | null }>('/api/ai').catch(() => null);
  publish(r?.enabled ? r.images : null);
  return cached!.q;
}
export function onQuota(fn: (q: ImageQuota | null) => void) { listeners.add(fn); return () => { listeners.delete(fn); }; }
export function quotaLabel(q: ImageQuota | null, en = false): string {
  if (!q || !q.enabled) return '';
  if (q.unlimited) return en ? 'no limit' : 'ohne Limit';
  return en ? `${q.remaining} left today` : `noch ${q.remaining} heute`;
}
export async function generateAiImage(kind: AiImageKind, subject: string, details?: string): Promise<Upload> {
  const r = await post<{ image: string; quota: ImageQuota }>('/api/ai/image', { kind, subject, details });
  publish(r.quota);
  return writeDataUrl(r.image, `ki-${Date.now()}`);
}
/** KI-Icon: weißen Hintergrund freistellen, auf Icon-Format bringen. */
export const aiIconUpload = (img: Upload): Promise<IconUpload> => prepareIcon(img, true);
