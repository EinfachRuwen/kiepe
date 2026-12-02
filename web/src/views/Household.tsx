// Haushalt: Wer drin ist, teilt automatisch alle Listen, Kochbücher und damit auch den Essensplan.
import { useEffect, useState } from 'preact/hooks';
import { Button, Field, Glyph, IconButton, Spinner, confirmDialog, copyText } from '../ui';
import { del, get, post } from '../api';
import { errorToast, refreshLists, toast, useStore } from '../store';
import { navigate } from '../router';
import { t } from '../i18n';
import { Qr } from '../recipes/share';
import { InvitePeople } from './InvitePeople';
import { loadLibrary } from '../recipes/data';

interface H { id: string; name: string; ownerId: string; isOwner: boolean; members: Array<{ id: string; name: string }> }

export function HouseholdSection() {
  const me = useStore((s) => s.me);
  const [h, setH] = useState<H | null | undefined>(undefined);
  const [name, setName] = useState('');
  const [link, setLink] = useState<string | null>(null);
  const load = () => get<{ household: H | null }>('/api/household').then((r) => setH(r.household)).catch(() => setH(null));
  useEffect(() => { void load(); }, []);
  const refresh = () => { void refreshLists(); void loadLibrary(true).catch(() => undefined); void load(); };
  return (
    <section>
      <h2><span class="sec-ico"><Glyph name="users" size={18} /></span><span>{t('household.title')}</span></h2>
      <p class="hint">{t('household.hint')}</p>
      {h === undefined ? <Spinner /> : !h ? (
        <form class="row-actions wrap" onSubmit={async (e) => { e.preventDefault(); await post('/api/household', { name: name.trim() }).catch(errorToast); refresh(); }}>
          <input class="input grow" required maxLength={60} value={name} placeholder={t('household.namePh')} aria-label={t('household.name')} onInput={(e) => setName((e.target as HTMLInputElement).value)} />
          <Button variant="primary" type="submit">{t('household.create')}</Button>
        </form>
      ) : (
        <>
          <p><strong>{h.name}</strong></p>
          <ul class="plain-list">
            {h.members.map((m) => (
              <li class="r-member"><span class="avatar">{m.name.slice(0, 1).toUpperCase()}</span><span class="grow">{m.name}{m.id === h.ownerId ? ` · ${t('household.owner')}` : ''}</span>
                {h.isOwner && m.id !== me?.id && <IconButton icon="close" label={t('household.remove')} onClick={async () => { if (confirmDialog(t('household.removeConfirm', { n: m.name }))) { await del(`/api/household/members/${m.id}`).catch(errorToast); refresh(); } }} />}
              </li>
            ))}
          </ul>
          {h.isOwner && (
            <>
              <h3>{t('share.people')}</h3>
              <InvitePeople kind="household" targetId={h.id} />
            </>
          )}
          {h.isOwner && (link ? (
            <div class="r-invite-out">
              <Qr text={link} size={140} />
              <div class="grow">
                <input class="input" readOnly value={link} onFocus={(e) => (e.target as HTMLInputElement).select()} aria-label={t('household.invite')} />
                <div class="row-actions"><Button icon="copy" onClick={async () => toast((await copyText(link)) ? t('list.copied') : link)}>{t('household.copy')}</Button></div>
                <p class="hint">{t('household.linkHint')}</p>
              </div>
            </div>
          ) : <Button icon="link" onClick={async () => { const r = await post<{ url: string }>('/api/household/invite', {}).catch(errorToast); if (r) setLink(r.url); }}>{t('household.invite')}</Button>)}
          <div class="row-actions"><button type="button" class="link danger" onClick={async () => {
            if (!confirmDialog(h.isOwner ? t('household.dissolveConfirm') : t('household.leaveConfirm'))) return;
            await del(`/api/household/members/${me?.id}`).catch(errorToast); refresh();
          }}>{h.isOwner ? t('household.dissolve') : t('household.leave')}</button></div>
        </>
      )}
    </section>
  );
}

/** /haushalt/:token */
export function HouseholdInvite({ token }: { token: string }) {
  const [info, setInfo] = useState<{ name: string; inviter: string | null } | null>(null);
  const [err, setErr] = useState(false);
  useEffect(() => { get(`/api/household-invites/${token}`).then(setInfo).catch(() => setErr(true)); }, [token]);
  if (err) return <div class="page"><div class="r-empty"><h2>{t('household.invalid')}</h2></div></div>;
  if (!info) return <div class="page"><Spinner /></div>;
  return (
    <div class="page"><div class="r-empty r-invite-page">
      <Glyph name="users" size={40} />
      <h2>{t('household.joinTitle', { n: info.name })}</h2>
      <p>{info.inviter ? t('household.from', { n: info.inviter }) : ''} {t('household.joinHint')}</p>
      <Field label=""><Button variant="primary" onClick={async () => {
        try { await post(`/api/household-invites/${token}/accept`, {}); await refreshLists(); toast(t('household.joined', { n: info.name })); navigate('/', true); } catch (e) { errorToast(e); }
      }}>{t('household.join')}</Button></Field>
    </div></div>
  );
}
