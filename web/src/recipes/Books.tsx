// Kochbücher: anlegen, umbenennen, Farbe, Mitglieder und Rollen, Einladungslink mit QR-Code, verlassen, löschen.
import { InvitePeople } from '../views/InvitePeople';
import { t } from '../i18n';
import { useEffect, useState } from 'preact/hooks';
import { Button, Field, Glyph, IconButton, Segmented, Sheet, Spinner, confirmDialog, copyText } from '../ui';
import { del, get, patch, post } from '../api';
import { errorToast, toast, useStore } from '../store';
import { navigate } from '../router';
import { rt } from './i18n';
import { loadLibrary, setPrefs, useLibrary, type BookRole } from './data';
import { Qr } from './share';

const COLORS = ['weide', 'moos', 'hafer', 'beere', 'see', 'kohle', 'paprika', 'lavendel'];

export function NewBookSheet({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (id: string) => void }) {
  const [name, setName] = useState('');
  const [color, setColor] = useState('beere');
  return (
    <Sheet open={open} onClose={onClose} title={rt('books.new')}>
      <form class="form" onSubmit={async (e) => {
        e.preventDefault();
        try { const r = await post<{ id: string }>('/api/cookbooks', { name: name.trim(), color }); await loadLibrary(true); setName(''); onCreated(r.id); onClose(); } catch (err) { errorToast(err); }
      }}>
        <p class="hint">{rt('books.newHint')}</p>
        <Field label={rt('books.name')}><input class="input" required maxLength={60} value={name} placeholder={rt('books.namePh')} onInput={(e) => setName((e.target as HTMLInputElement).value)} /></Field>
        <ColorPick value={color} onChange={setColor} />
        <div class="sheet-actions"><Button variant="primary" type="submit" disabled={!name.trim()}>{rt('common.create')}</Button></div>
      </form>
    </Sheet>
  );
}

function ColorPick({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  return (
    <div class="field">
      <span class="field-label">{rt('books.color')}</span>
      <div class="r-colors" role="radiogroup" aria-label={rt('books.color')}>
        {COLORS.map((c) => <button type="button" role="radio" aria-checked={value === c} aria-label={c} class={`theme-${c} ${value === c ? 'is-on' : ''}`} onClick={() => onChange(c)} />)}
      </div>
    </div>
  );
}

interface Members { members: Array<{ id: string; name: string; email?: string; role: BookRole }>; invites: Array<{ id: string; role: string; expiresAt: number | null; uses: number }> }

export function BookSheet({ id, onClose }: { id: string; onClose: () => void }) {
  const lib = useLibrary();
  const me = useStore((s) => s.me);
  const book = lib?.cookbooks.find((b) => b.id === id);
  const [data, setData] = useState<Members | null>(null);
  const [name, setName] = useState(book?.name ?? '');
  const [color, setColor] = useState(book?.color ?? 'weide');
  const [invite, setInvite] = useState<{ url: string } | null>(null);
  const [role, setRole] = useState<'editor' | 'viewer'>('editor');
  const load = () => get<Members>(`/api/cookbooks/${id}/members`).then(setData).catch(errorToast);
  useEffect(() => { void load(); }, [id]);
  if (!book) return null;
  const owner = book.role === 'owner';
  return (
    <Sheet open onClose={onClose} title={book.name} wide>
      <div class="form">
        {owner && (
          <form class="form" onSubmit={async (e) => { e.preventDefault(); await patch(`/api/cookbooks/${id}`, { name: name.trim(), color }).catch(errorToast); await loadLibrary(true); toast(rt('common.saved')); }}>
            <Field label={rt('books.name')}><input class="input" required maxLength={60} value={name} onInput={(e) => setName((e.target as HTMLInputElement).value)} /></Field>
            <ColorPick value={color} onChange={setColor} />
            <div class="sheet-actions"><Button type="submit">{rt('common.save')}</Button></div>
          </form>
        )}
        <section class="r-members">
          <h3><Glyph name="users" size={18} />{rt('books.members')}</h3>
          {!data ? <Spinner /> : (
            <ul class="plain-list">
              {data.members.map((m) => (
                <li class="r-member">
                  <span class="avatar">{m.name.slice(0, 1).toUpperCase()}</span>
                  <span class="grow"><strong>{m.name}</strong>{m.email && <small class="muted"> {m.email}</small>}</span>
                  {owner && m.role !== 'owner' ? (
                    <select class="input input-sm" value={m.role} aria-label={rt('books.role')} onChange={async (e) => { await patch(`/api/cookbooks/${id}/members/${m.id}`, { role: (e.target as HTMLSelectElement).value }).catch(errorToast); void load(); }}>
                      <option value="editor">{rt('role.editor')}</option><option value="viewer">{rt('role.viewer')}</option>
                    </select>
                  ) : <span class="muted">{rt(`role.${m.role}`)}</span>}
                  {owner && m.role !== 'owner' && <IconButton icon="close" label={rt('books.removeMember')} onClick={async () => { if (!confirmDialog(rt('books.removeConfirm', { n: m.name }))) return; await del(`/api/cookbooks/${id}/members/${m.id}`).catch(errorToast); void load(); void loadLibrary(true); }} />}
                </li>
              ))}
            </ul>
          )}
        </section>
        {owner && (
          <section class="r-invite">
            <h3><Glyph name="users" size={18} />{t('share.people')}</h3>
            <p class="hint">{t('share.peopleHintBook')}</p>
            <InvitePeople kind="cookbook" targetId={id} onChanged={load} />
          </section>
        )}
        {owner && (
          <section class="r-invite">
            <h3><Glyph name="link" size={18} />{rt('books.invite')}</h3>
            <p class="hint">{rt('books.inviteHint')}</p>
            {invite ? (
              <div class="r-invite-out">
                <Qr text={invite.url} size={150} />
                <div class="grow">
                  <input class="input" readOnly value={invite.url} onFocus={(e) => (e.target as HTMLInputElement).select()} aria-label={rt('books.invite')} />
                  <div class="row-actions">
                    <Button icon="copy" onClick={async () => toast((await copyText(invite.url)) ? rt('share.copied') : rt('share.copyFailed'))}>{rt('share.copy')}</Button>
                    {'share' in navigator && <Button icon="share" onClick={() => navigator.share({ title: book.name, text: rt('books.inviteText', { b: book.name }), url: invite.url }).catch(() => undefined)}>{rt('share.title')}</Button>}
                  </div>
                  <p class="hint">{rt('books.inviteOnce')}</p>
                </div>
              </div>
            ) : (
              <div class="row-actions">
                <Segmented label={rt('books.role')} value={role} onChange={setRole} options={[{ value: 'editor', label: rt('role.editor') }, { value: 'viewer', label: rt('role.viewer') }]} />
                <Button variant="primary" icon="link" onClick={async () => { const r = await post<{ url: string }>(`/api/cookbooks/${id}/invites`, { role }).catch(errorToast); if (r) { setInvite(r); void load(); } }}>{rt('books.makeInvite')}</Button>
              </div>
            )}
            {data && data.invites.length > 0 && (
              <ul class="plain-list r-invites">
                {data.invites.map((i) => <li><span class="grow">{rt(`role.${i.role as BookRole}`)} · {i.expiresAt ? rt('books.until', { d: new Date(i.expiresAt).toLocaleDateString() }) : rt('books.noExpiry')} · {rt('books.used', { n: i.uses })}</span><button type="button" class="link danger" onClick={async () => { await del(`/api/cookbook-invites/${i.id}`).catch(errorToast); void load(); }}>{rt('books.revoke')}</button></li>)}
              </ul>
            )}
          </section>
        )}
        <div class="sheet-actions split">
          {owner ? (
            <Button variant="danger" icon="trash" onClick={async () => {
              if (!confirmDialog(rt('books.deleteConfirm', { b: book.name, n: book.recipeCount }))) return;
              try { await del(`/api/cookbooks/${id}`); setPrefs({ book: 'all' }); await loadLibrary(true); onClose(); } catch (e) { errorToast(e); }
            }}>{rt('books.delete')}</Button>
          ) : (
            <Button variant="danger" onClick={async () => {
              if (!confirmDialog(rt('books.leaveConfirm', { b: book.name }))) return;
              await del(`/api/cookbooks/${id}/members/${me?.id}`).catch(errorToast); setPrefs({ book: 'all' }); await loadLibrary(true); onClose();
            }}>{rt('books.leave')}</Button>
          )}
          <span />
        </div>
      </div>
    </Sheet>
  );
}

/** /kochbuch/:token – Einladung annehmen. */
export function CookbookInvite({ token }: { token: string }) {
  const [info, setInfo] = useState<{ name: string; inviter: string | null; role: string; cookbookId: string } | null>(null);
  const [err, setErr] = useState(false);
  useEffect(() => { get(`/api/cookbook-invites/${token}`).then(setInfo).catch(() => setErr(true)); }, [token]);
  if (err) return <div class="page"><div class="r-empty"><h2>{rt('invite.invalid')}</h2><p>{rt('invite.invalidHint')}</p><a href="/recipes">{rt('recipe.backToLib')}</a></div></div>;
  if (!info) return <div class="page"><Spinner /></div>;
  return (
    <div class="page">
      <div class="r-empty r-invite-page">
        <Glyph name="book" size={40} />
        <h2>{rt('invite.title', { b: info.name })}</h2>
        <p>{info.inviter ? rt('invite.from', { n: info.inviter }) : ''} {rt(info.role === 'viewer' ? 'invite.asViewer' : 'invite.asEditor')}</p>
        <Button variant="primary" onClick={async () => {
          try { const r = await post<{ cookbookId: string }>(`/api/cookbook-invites/${token}/accept`, {}); setPrefs({ book: r.cookbookId }); await loadLibrary(true); toast(rt('invite.joined', { b: info.name })); navigate('/recipes', true); } catch (e) { errorToast(e); }
        }}>{rt('invite.join')}</Button>
      </div>
    </div>
  );
}
