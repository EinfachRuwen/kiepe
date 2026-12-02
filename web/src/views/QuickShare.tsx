// Besitzer: ein Tipp, kurzfristiger Gast-Link (24 h) mit QR-Code zum Scannen oder Teilen.
import { useEffect, useRef, useState } from 'preact/hooks';
import { errorToast, toast } from '../store';
import { t } from '../i18n';
import { Button, Segmented, Sheet, Spinner, copyText } from '../ui';
import { del, post } from '../api';
import { renderCode } from '../lib/barcode';

type Perm = 'check' | 'edit';
interface Made { id: string; url: string; expiresAt: number | null }

export function QuickShare({ open, listId, listName, onClose }: { open: boolean; listId: string; listName: string; onClose: () => void }) {
  const [perm, setPerm] = useState<Perm>('check');
  const [made, setMade] = useState<Made | null>(null);
  const [busy, setBusy] = useState(false);
  const last = useRef<string | null>(null);

  const make = async (p: Perm) => {
    setBusy(true);
    try {
      if (last.current) { const old = last.current; last.current = null; await del(`/api/lists/${listId}/guest-links/${old}`).catch(() => undefined); }
      const r = await post<Made>(`/api/lists/${listId}/guest-links`, { permission: p, expiry: '24h', label: t('quickshare.label') });
      last.current = r.id;
      setMade(r);
    } catch (e) { errorToast(e); } finally { setBusy(false); }
  };
  useEffect(() => {
    if (open) { setMade(null); last.current = null; void make(perm); }
  }, [open, listId]);

  const share = async (url: string) => {
    const text = t('guest.shareText', { list: listName });
    if (navigator.share) {
      try { await navigator.share({ title: listName, text, url }); return; } catch (e: any) { if (e?.name === 'AbortError') return; }
    }
    if (await copyText(url)) toast(t('list.copied'));
  };
  const qr = made ? renderCode('qr', made.url) : null;
  return (
    <Sheet open={open} onClose={onClose} title={t('quickshare.title')}>
      <div class="quickshare">
        <p class="hint">{t('quickshare.hint')}</p>
        <Segmented label={t('guest.permission')} value={perm} onChange={(p) => { setPerm(p); void make(p); }}
          options={[{ value: 'check', label: t('guest.perm.check') }, { value: 'edit', label: t('guest.perm.edit') }]} />
        {busy && !made ? <Spinner /> : made && (
          <div class="quickshare-body">
            {qr && <div class="code-view code-qr guest-qr" aria-label="QR-Code" dangerouslySetInnerHTML={{ __html: qr }} />}
            <code class="copyable" onClick={() => copyText(made.url).then((ok) => ok && toast(t('list.copied')))}>{made.url}</code>
            <div class="row-actions wrap">
              <Button variant="primary" icon="share" onClick={() => share(made.url)}>{t('list.share')}</Button>
              <Button icon="copy" onClick={() => copyText(made.url).then((ok) => ok && toast(t('list.copied')))}>{t('common.copy')}</Button>
            </div>
            <small class="muted">{t('quickshare.valid')}</small>
          </div>
        )}
      </div>
    </Sheet>
  );
}
