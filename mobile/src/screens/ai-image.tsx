import { useEffect, useState } from 'react';
import { errorToast } from '@web/store';
import { getLang, t } from '@web/i18n';
import { generateAiImage, imageQuota, onQuota, quotaLabel, type AiImageKind, type ImageQuota } from '@/platform/aiimage';
import type { Upload } from '@/platform/files';
import { Button, Col, T } from '@/ui';

export function useImageQuota(): ImageQuota | null {
  const [q, setQ] = useState<ImageQuota | null>(null);
  useEffect(() => { void imageQuota().then(setQ); return onQuota(setQ); }, []);
  return q;
}
/** Nur sichtbar, wenn KI-Bilder auf dieser Kiepe eingeschaltet sind. */
export function AiImageButton({ kind, subject, details, onImage, label }: { kind: AiImageKind; subject: string; details?: string; label?: string; onImage: (img: Upload) => void | Promise<void> }) {
  const q = useImageQuota();
  const [busy, setBusy] = useState(false);
  if (!q?.enabled) return null;
  const empty = !q.unlimited && !q.remaining;
  const run = async () => {
    if (!subject.trim()) { errorToast(new Error(t('aiimg.needSubject'))); return; }
    setBusy(true);
    try { await onImage(await generateAiImage(kind, subject, details)); } catch (e) { errorToast(e); void imageQuota(true); } finally { setBusy(false); }
  };
  const hint = empty ? (q.reason === 'personal' ? t('aiimg.emptyPersonal') : t('aiimg.emptyInstance')) : quotaLabel(q, getLang() === 'en');
  return <Col><Button icon="sparkles" busy={busy} disabled={empty} onPress={run}>{busy ? t('aiimg.busy') : label ?? t('aiimg.create')}</Button>{!!hint && <T size="xs" tone="ink3" center>{hint}</T>}</Col>;
}
