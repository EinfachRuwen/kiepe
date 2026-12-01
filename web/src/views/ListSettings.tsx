import { useEffect, useState } from 'preact/hooks';
import { categoryName, errorToast, itemLabel, refreshList, refreshLists, toast, updateList, useStore, getState, setState, type ListDetail, type ListSummary } from '../store';
import { t, getLang } from '../i18n';
import { Button, Field, Glyph, Icon, IconButton, IconPicker, Segmented, Sheet, copyText, confirmDialog, relTime } from '../ui';
import { del, get, patch, post } from '../api';
import { navigate } from '../router';
import { formatMoney, parseMoney } from '../lib/device';
import { GuestLinks } from './GuestLinks';

export const THEMES = ['weide', 'moos', 'hafer', 'beere', 'see', 'kohle', 'paprika', 'lavendel'] as const;
const THEME_LABEL: Record<string, [string, string]> = {
  weide: ['Weide', 'Willow'], moos: ['Moos', 'Moss'], hafer: ['Hafer', 'Oat'], beere: ['Beere', 'Berry'],
  see: ['See', 'Lake'], kohle: ['Kohle', 'Charcoal'], paprika: ['Paprika', 'Paprika'], lavendel: ['Lavendel', 'Lavender'],
};

export function ListSettings({ open, detail, lists, onClose }: { open: boolean; detail: ListDetail; lists: ListSummary[]; onClose: () => void }) {
  const { list } = detail;
  const me = useStore((s) => s.me);
  const categories = useStore((s) => s.catalog.categories);
  const [name, setName] = useState(list.name);
  const [stores, setStores] = useState<Array<{ id: string; name: string; sectionOrder: string[] }>>([]);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteResult, setInviteResult] = useState<{ url?: string; text: string } | null>(null);
  const [pickIcon, setPickIcon] = useState(false);
  const [budget, setBudget] = useState(list.budgetCents ? String(list.budgetCents / 100).replace('.', ',') : '');
  const isOwner = list.role === 'owner';

  useEffect(() => { if (open) { setName(list.name); get('/api/stores').then((r) => setStores(r.stores)).catch(() => undefined); } }, [open, list.id]);

  const order = (() => {
    const own = list.store?.sectionOrder?.length ? list.store.sectionOrder : list.sectionOrder;
    return [...own.filter((c) => categories.some((x) => x.id === c)), ...categories.map((c) => c.id).filter((c) => !own.includes(c))];
  })();
  const move = async (idx: number, dir: -1 | 1) => {
    const next = [...order];
    const j = idx + dir;
    if (j < 0 || j >= next.length) return;
    [next[idx], next[j]] = [next[j], next[idx]];
    if (list.store) {
      await patch(`/api/stores/${list.store.id}`, { sectionOrder: next });
      await refreshList(list.id);
    } else await updateList(list.id, { sectionOrder: next });
  };

  const shareText = () => {
    const open = detail.items.filter((i) => i.status === 'open');
    const text = `${list.name}\n${open.map((i) => `• ${itemLabel(i)}${i.spec ? ` (${i.spec})` : ''}`).join('\n')}`;
    if (navigator.share) void navigator.share({ title: list.name, text }).catch(() => undefined);
    else void copyText(text).then(() => toast(t('list.copied')));
  };

  const invite = async () => {
    try {
      const r = await post<{ url?: string; mailed?: boolean | string; added?: boolean }>(`/api/lists/${list.id}/invite`, inviteEmail ? { email: inviteEmail } : {});
      if (r.added) { setInviteResult({ text: t('settings.list.added') }); await refreshList(list.id); }
      else if (r.mailed === true) setInviteResult({ text: t('settings.list.mailSent'), url: r.url });
      else if (inviteEmail) setInviteResult({ text: t('settings.list.mailFailed'), url: r.url });
      else { await copyText(r.url!); setInviteResult({ text: t('settings.list.linkReady'), url: r.url }); }
      setInviteEmail('');
    } catch (e) { errorToast(e); }
  };

  return (
    <Sheet open={open} onClose={onClose} title={t('list.settings')} wide>
      <div class="settings-stack">
        <section>
          <Field label={t('settings.list.name')}>
            <input class="input" value={name} disabled={list.role === 'viewer'} onInput={(e) => setName((e.target as HTMLInputElement).value)} onBlur={() => name.trim() && name !== list.name && updateList(list.id, { name: name.trim() }).catch(errorToast)} />
          </Field>
          <Field label={t('settings.list.theme')}>
            <div class="swatches" role="radiogroup">
              {THEMES.map((th) => (
                <button type="button" role="radio" aria-checked={list.theme === th} class={`swatch theme-${th} ${list.theme === th ? 'is-on' : ''}`} title={THEME_LABEL[th][getLang() === 'en' ? 1 : 0]} aria-label={THEME_LABEL[th][getLang() === 'en' ? 1 : 0]} onClick={() => updateList(list.id, { theme: th }).catch(errorToast)} />
              ))}
            </div>
          </Field>
          <Field label={t('settings.list.icon')}>
            <button type="button" class="icon-choose small" onClick={() => setPickIcon(!pickIcon)}><Icon name={list.icon} size={36} /></button>
          </Field>
          {pickIcon && <IconPicker value={list.icon} onPick={(k) => { setPickIcon(false); void updateList(list.id, { icon: k }); }} />}
        </section>

        <section>
          <h3>{t('settings.list.sort')}</h3>
          <Segmented label={t('settings.list.sort')} value={list.sortMode as any} onChange={(v) => updateList(list.id, { sortMode: v }).catch(errorToast)}
            options={[{ value: 'section', label: t('sort.section') }, { value: 'alpha', label: t('sort.alpha') }, { value: 'added', label: t('sort.added') }]} />
          {list.sortMode === 'section' && (
            <>
              <Field label={t('settings.list.store')}>
                <select class="input" value={list.storeId ?? ''} onChange={(e) => updateList(list.id, { storeId: (e.target as HTMLSelectElement).value || null }).catch(errorToast)}>
                  <option value="">{t('settings.list.noStore')}</option>
                  {stores.map((s) => <option value={s.id}>{s.name}</option>)}
                </select>
              </Field>
              <p class="field-hint">{t('settings.list.sectionsHint')}</p>
              <ol class="order-list">
                {order.map((c, i) => (
                  <li key={c}>
                    <Icon name={categories.find((x) => x.id === c)?.icon} size={24} />
                    <span>{categoryName(c)}</span>
                    <IconButton icon="up" label={t('common.up')} disabled={i === 0} onClick={() => move(i, -1)} />
                    <IconButton icon="down" label={t('common.down')} disabled={i === order.length - 1} onClick={() => move(i, 1)} />
                  </li>
                ))}
              </ol>
            </>
          )}
        </section>

        {list.kind === 'shopping' && (
          <section>
            <Field label={t('settings.list.budget')}>
              <input class="input" inputMode="decimal" placeholder="250" value={budget} onInput={(e) => setBudget((e.target as HTMLInputElement).value)}
                onBlur={() => updateList(list.id, { budgetCents: budget ? parseMoney(budget) : null }).catch(errorToast)} />
            </Field>
          </section>
        )}

        <section>
          <h3>{t('list.members')}</h3>
          <ul class="members">
            {detail.members.map((m) => (
              <li key={m.id}>
                <span class="avatar" aria-hidden="true">{m.name.slice(0, 1).toUpperCase()}</span>
                <span class="grow"><strong>{m.name}</strong><small>{m.email}</small></span>
                {isOwner && m.id !== me?.id ? (
                  <>
                    <select class="input input-sm" value={m.role} aria-label={m.name} onChange={async (e) => { await patch(`/api/lists/${list.id}/members/${m.id}`, { role: (e.target as HTMLSelectElement).value }).catch(errorToast); await refreshList(list.id); }}>
                      <option value="owner">{t('role.owner')}</option><option value="editor">{t('role.editor')}</option><option value="viewer">{t('role.viewer')}</option>
                    </select>
                    <IconButton icon="close" label={t('common.remove')} onClick={async () => { await del(`/api/lists/${list.id}/members/${m.id}`).catch(errorToast); await refreshList(list.id); }} />
                  </>
                ) : <small class="role">{t(`role.${m.role}` as any)}</small>}
              </li>
            ))}
          </ul>
          {isOwner && (
            <div class="invite-box">
              <h4>{t('settings.list.invite')}</h4>
              <div class="row-actions">
                <input class="input grow" type="email" placeholder={t('settings.list.inviteEmail')} value={inviteEmail} onInput={(e) => setInviteEmail((e.target as HTMLInputElement).value)} />
                <Button variant="primary" onClick={invite}>{inviteEmail ? t('common.add') : t('settings.list.inviteLink')}</Button>
              </div>
              {inviteResult && (
                <p class="hint">{inviteResult.text}{inviteResult.url && <><br /><code class="copyable" onClick={() => copyText(inviteResult.url!).then(() => toast(t('list.copied')))}>{inviteResult.url}</code></>}</p>
              )}
            </div>
          )}
          {isOwner && open && <GuestLinks listId={list.id} listName={list.name} />}
        </section>

        <section class="row-actions wrap">
          <Button icon="share" onClick={shareText}>{t('list.shareText')}</Button>
          {list.kind === 'shopping' && list.role !== 'viewer' && <Button icon="trash" variant="quiet" onClick={async () => { await post(`/api/lists/${list.id}/bulk`, { action: 'clear_recent' }); await refreshList(list.id); }}>{t('list.clearRecent')}</Button>}
          <ApplyFrom listId={list.id} lists={lists} />
        </section>

        <section class="danger-zone">
          <Button variant="danger" icon="trash" onClick={async () => {
            if (!confirmDialog(isOwner ? t('settings.list.confirmDelete', { name: list.name }) : `${t('settings.list.leave')}?`)) return;
            await del(`/api/lists/${list.id}`).catch(errorToast);
            const { [list.id]: _x, ...rest } = getState().details;
            setState({ details: rest });
            await refreshLists();
            onClose();
            navigate('/');
          }}>{isOwner ? t('settings.list.delete') : t('settings.list.leave')}</Button>
        </section>
      </div>
    </Sheet>
  );
}

function ApplyFrom({ listId, lists }: { listId: string; lists: ListSummary[] }) {
  const templates = lists.filter((l) => l.id !== listId && l.kind === 'template');
  if (!templates.length) return null;
  return (
    <select class="input input-sm" value="" aria-label={t('list.useTemplate')} onChange={async (e) => {
      const src = (e.target as HTMLSelectElement).value;
      if (!src) return;
      const r = await post<{ added: number }>(`/api/lists/${listId}/apply`, { sourceListId: src, onlyOpen: true }).catch(errorToast);
      if (r) { toast(`+${r.added}`); await refreshList(listId); }
    }}>
      <option value="">{getLang() === 'en' ? 'Copy from template …' : 'Aus Vorlage übernehmen …'}</option>
      {templates.map((l) => <option value={l.id}>{l.name}</option>)}
    </select>
  );
}

export function NotifySheet({ open, listId, onClose }: { open: boolean; listId: string; onClose: () => void }) {
  const [msg, setMsg] = useState('');
  const send = async (type: string, message?: string) => {
    try {
      const r = await post<{ recipients: number }>(`/api/lists/${listId}/notify`, { type, message });
      toast(r.recipients ? t('notify.sent', { n: r.recipients }) : t('notify.none'));
      onClose();
      setMsg('');
    } catch (e) { errorToast(e); }
  };
  return (
    <Sheet open={open} onClose={onClose} title={t('list.notify')}>
      <div class="notify-grid">
        {(['going', 'done', 'add_request', 'changed'] as const).map((k) => (
          <button type="button" class="notify-btn" onClick={() => send(k)}>
            <Icon name={{ going: 'shopping-cart', done: 'shopping-bags', add_request: 'memo', changed: 'spiral-notepad' }[k]} size={36} />
            <span>{t(`notify.${k}`)}</span>
          </button>
        ))}
      </div>
      <Field label={t('notify.message')}>
        <div class="row-actions">
          <input class="input grow" maxLength={200} value={msg} onInput={(e) => setMsg((e.target as HTMLInputElement).value)} />
          <Button variant="primary" disabled={!msg.trim()} onClick={() => send('message', msg.trim())}><Glyph name="bell" /></Button>
        </div>
      </Field>
    </Sheet>
  );
}

const ACT: Record<string, [string, string]> = {
  items_added: ['hat hinzugefügt', 'added'], item_done: ['hat gekauft', 'bought'], item_reopened: ['braucht wieder', 'needs again'],
  notify_going: ['geht einkaufen', 'is going shopping'], notify_done: ['hat den Einkauf erledigt', 'finished shopping'],
  notify_add_request: ['fragt, ob noch was fehlt', 'asks if anything is missing'], notify_changed: ['hat die Liste geändert', 'changed the list'],
  notify_message: ['schreibt', 'writes'], member_joined: ['ist beigetreten', 'joined'], member_added: ['hat jemanden hinzugefügt', 'added someone'],
  member_left: ['hat die Liste verlassen', 'left the list'], member_removed: ['hat jemanden entfernt', 'removed someone'],
};

export function ActivitySheet({ open, listId, onClose }: { open: boolean; listId: string; onClose: () => void }) {
  const [rows, setRows] = useState<any[] | null>(null);
  useEffect(() => { if (open) get(`/api/lists/${listId}/activity`).then((r) => setRows(r.activity)).catch(() => setRows([])); }, [open, listId]);
  const en = getLang() === 'en';
  return (
    <Sheet open={open} onClose={onClose} title={t('list.activity')}>
      {!rows ? null : !rows.length ? <p class="hint">{en ? 'Nothing has happened here yet.' : 'Hier ist noch nichts passiert.'}</p> : (
        <ul class="activity">
          {rows.map((r) => (
            <li key={r.id}>
              <strong>{r.userName ?? (r.payload?.guest ? (r.payload.guest === true ? t('guest.someone') : `${r.payload.guest} (${t('guest.word')})`) : '–')}</strong> {ACT[r.type]?.[en ? 1 : 0] ?? r.type}
              {r.payload?.names && <> <span class="muted">{r.payload.names.join(', ')}</span></>}
              {r.payload?.name && r.type.startsWith('item') && <> <span class="muted">{r.payload.name}</span></>}
              {r.payload?.message && <>: „{r.payload.message}“</>}
              <time>{relTime(r.createdAt, getLang())}</time>
            </li>
          ))}
        </ul>
      )}
    </Sheet>
  );
}

export { formatMoney };
