/**
 * Liste teilen – alles an einem Ort: Personen einladen (Suche oder E-Mail), Einladungslink,
 * Gast-Link mit QR-Code und als Text teilen. Öffnet sich über den Teilen-Knopf oben in der Liste.
 */
import { useState } from 'preact/hooks';
import { errorToast, shareListText, toast, type ListDetail } from '../store';
import { t } from '../i18n';
import { Button, Glyph, Sheet, copyText } from '../ui';
import { post } from '../api';
import { InvitePeople } from './InvitePeople';

export function InviteLink({ listId, listName }: { listId: string; listName: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const make = async () => {
    try {
      const r = await post<{ url: string }>(`/api/lists/${listId}/invite`, {});
      setUrl(r.url);
      if (await copyText(r.url)) toast(t('settings.list.linkReady'));
    } catch (e) { errorToast(e); }
  };
  const share = async () => {
    if (!url) return;
    if (navigator.share) { try { await navigator.share({ title: listName, text: t('share.inviteText', { list: listName }), url }); return; } catch (e: any) { if (e?.name === 'AbortError') return; } }
    if (await copyText(url)) toast(t('list.copied'));
  };
  return url ? (
    <div class="invite-people">
      <code class="copyable" onClick={() => copyText(url).then((ok) => ok && toast(t('list.copied')))}>{url}</code>
      <div class="row-actions wrap">
        <Button variant="primary" icon="share" onClick={share}>{t('list.share')}</Button>
        <Button icon="copy" onClick={() => copyText(url).then((ok) => ok && toast(t('list.copied')))}>{t('common.copy')}</Button>
      </div>
      <small class="muted">{t('share.linkHint')}</small>
    </div>
  ) : <Button icon="link" onClick={make}>{t('settings.list.inviteLink')}</Button>;
}

export function ShareList({ open, detail, onClose, onGuest, onNotify }: { open: boolean; detail: ListDetail; onClose: () => void; onGuest: () => void; onNotify?: () => void }) {
  const { list } = detail;
  const owner = list.role === 'owner';
  return (
    <Sheet open={open} onClose={onClose} title={t('share.title', { list: list.name })}>
      {open && (
        <div class="share-sheet">
          {owner ? (
            <>
              <section>
                <h3><Glyph name="users" size={18} />{t('share.people')}</h3>
                <p class="hint">{t('share.peopleHint')}</p>
                <InvitePeople kind="list" targetId={list.id} />
              </section>
              <section>
                <h3><Glyph name="link" size={18} />{t('share.link')}</h3>
                <p class="hint">{t('share.linkLead')}</p>
                <InviteLink listId={list.id} listName={list.name} />
              </section>
              <section>
                <h3><Glyph name="qr" size={18} />{t('share.guestTitle')}</h3>
                <p class="hint">{t('quickshare.hint')}</p>
                <Button icon="qr" onClick={onGuest}>{t('share.guest')}</Button>
              </section>
            </>
          ) : <p class="hint">{t('share.notOwner')}</p>}
          <section>
            <h3><Glyph name="share" size={18} />{t('list.shareText')}</h3>
            <Button icon="share" onClick={() => void shareListText(detail).catch(errorToast)}>{t('list.shareText')}</Button>
          </section>
          {onNotify && (
            <section>
              <h3><Glyph name="bell" size={18} />{t('list.notify')}</h3>
              <Button icon="bell" onClick={onNotify}>{t('share.notify')}</Button>
            </section>
          )}
        </div>
      )}
    </Sheet>
  );
}
