// Besitzer: Gast-Links erstellen, teilen (QR-Code, System-Teilen), auflisten und widerrufen.
import { useEffect, useState } from 'preact/hooks';
import { errorToast, toast } from '../store';
import { t, getLang } from '../i18n';
import { Button, Field, Segmented, copyText, relTime } from '../ui';
import { del, get, post } from '../api';
import { renderCode } from '../lib/barcode';

type Permission = 'read' | 'check' | 'edit';
type Expiry = '24h' | '7d' | '30d' | 'never';
interface GuestLink { id: string; label: string; permission: Permission; createdAt: number; expiresAt: number | null; lastUsedAt: number | null; active: boolean }

export function GuestLinks({ listId, listName }: { listId: string; listName: string }) {
  const [links, setLinks] = useState<GuestLink[] | null>(null);
  const [permission, setPermission] = useState<Permission>('check');
  const [expiry, setExpiry] = useState<Expiry>('24h');
  const [label, setLabel] = useState('');
  const [fresh, setFresh] = useState<{ url: string; permission: Permission; expiresAt: number | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const load = () => get<{ links: GuestLink[] }>(`/api/lists/${listId}/guest-links`).then((r) => setLinks(r.links)).catch(() => setLinks([]));
  useEffect(() => { void load(); setFresh(null); }, [listId]);

  const create = async () => {
    setBusy(true);
    try {
      const r = await post<{ url: string; permission: Permission; expiresAt: number | null }>(`/api/lists/${listId}/guest-links`, { permission, expiry, label: label.trim() || undefined });
      setFresh(r);
      setLabel('');
      void load();
    } catch (e) { errorToast(e); } finally { setBusy(false); }
  };

  const share = async (url: string) => {
    const text = t('guest.shareText', { list: listName });
    if (navigator.share) {
      try { await navigator.share({ title: listName, text, url }); return; } catch (e: any) { if (e?.name === 'AbortError') return; }
    }
    if (await copyText(url)) toast(t('list.copied'));
  };

  const until = (l: { expiresAt: number | null }) => (l.expiresAt ? t('guest.until', { date: new Date(l.expiresAt).toLocaleString(getLang(), { dateStyle: 'medium', timeStyle: 'short' }) }) : t('guest.forever'));
  const qr = fresh ? renderCode('qr', fresh.url) : null;

  return (
    <div class="invite-box guest-links">
      <h4>{t('guest.title')}</h4>
      <p class="hint">{t('guest.hint')}</p>
      <Field label={t('guest.permission')}>
        <Segmented label={t('guest.permission')} value={permission} onChange={setPermission}
          options={[{ value: 'read', label: t('guest.perm.read') }, { value: 'check', label: t('guest.perm.check') }, { value: 'edit', label: t('guest.perm.edit') }]} />
      </Field>
      <div class="row-actions wrap">
        <label class="field grow">
          <span class="field-label">{t('guest.expires')}</span>
          <select class="input" value={expiry} onChange={(e) => setExpiry((e.target as HTMLSelectElement).value as Expiry)}>
            <option value="24h">{t('guest.exp.24h')}</option><option value="7d">{t('guest.exp.7d')}</option>
            <option value="30d">{t('guest.exp.30d')}</option><option value="never">{t('guest.exp.never')}</option>
          </select>
        </label>
        <label class="field grow">
          <span class="field-label">{t('guest.label')}</span>
          <input class="input" maxLength={40} value={label} onInput={(e) => setLabel((e.target as HTMLInputElement).value)} />
        </label>
      </div>
      <div class="row-actions"><Button variant="primary" icon="share" disabled={busy} onClick={create}>{t('guest.create')}</Button></div>

      {fresh && (
        <div class="guest-fresh">
          {qr && <div class="code-view code-qr guest-qr" aria-label="QR-Code" dangerouslySetInnerHTML={{ __html: qr }} />}
          <div class="grow">
            <p class="hint">{t('guest.ready')} {t(`guest.badge.${fresh.permission}` as any)} · {until(fresh)}</p>
            <code class="copyable" onClick={() => copyText(fresh.url).then(() => toast(t('list.copied')))}>{fresh.url}</code>
            <div class="row-actions wrap">
              <Button variant="primary" icon="share" onClick={() => share(fresh.url)}>{t('list.share')}</Button>
              <Button icon="copy" onClick={() => copyText(fresh.url).then((ok) => ok && toast(t('list.copied')))}>{t('common.copy')}</Button>
            </div>
          </div>
        </div>
      )}

      <h4>{t('guest.active')}</h4>
      {!links ? null : !links.length ? <p class="hint">{t('guest.none')}</p> : (
        <ul class="plain-list">
          {links.map((l) => (
            <li key={l.id}>
              <span class="grow">
                <strong>{l.label || t(`guest.badge.${l.permission}` as any)}</strong>
                <small> {l.label ? `${t(`guest.badge.${l.permission}` as any)} · ` : ''}{until(l)} · {l.lastUsedAt ? t('guest.lastUsed', { when: relTime(l.lastUsedAt, getLang()) }) : t('guest.unused')}</small>
              </span>
              <Button variant="quiet" onClick={async () => { await del(`/api/lists/${listId}/guest-links/${l.id}`).catch(errorToast); void load(); }}>{t('guest.revoke')}</Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
