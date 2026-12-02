// Knopf „Mit KI erstellen“: zeigt das Kontingent, ist nur da, wenn KI-Bilder eingeschaltet sind.
import { useEffect, useState } from 'preact/hooks';
import { Button } from '../ui';
import { errorToast } from '../store';
import { t, getLang } from '../i18n';
import { generateAiImage, imageQuota, onQuota, quotaLabel, type AiImageKind, type ImageQuota } from '../lib/aiimage';

export function useImageQuota(): ImageQuota | null {
  const [q, setQ] = useState<ImageQuota | null>(null);
  useEffect(() => { void imageQuota().then(setQ); return onQuota(setQ); }, []);
  return q;
}

export function AiImageButton({ kind, subject, details, onImage, label }: {
  kind: AiImageKind; subject: string; details?: string; label?: string;
  onImage: (img: { dataUrl: string; blob: Blob }) => void | Promise<void>;
}) {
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
  return (
    <span class="ai-img-btn">
      <Button variant="plain" icon="sparkles" disabled={busy || empty} onClick={run}>{busy ? t('aiimg.busy') : (label ?? t('aiimg.create'))}</Button>
      {hint && <small class="muted">{hint}</small>}
    </span>
  );
}
