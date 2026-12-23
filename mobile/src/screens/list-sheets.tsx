import { useEffect, useRef, useState } from 'react';
import { Pressable, View } from 'react-native';
import { categoryName, errorToast, getState, refreshList, refreshLists, setState, shareListText, toast, updateList, useStore, type ListDetail, type ListSummary } from '@web/store';
import { getLang, t } from '@web/i18n';
import { del, get, patch, post } from '@/platform/api';
import { parseMoney } from '@/platform/device';
import { LIST_COLORS } from '@/theme/palettes';
import { useTheme } from '@/theme';
import { go } from '@/features/nav';
import { L } from '@/features/text';
import { Avatar, Button, Chip, Col, Field, Glyph, Icon, IconButton, IconPicker, Input, Line, Press, Row, SectionTitle, Segmented, Select, Sheet, Spinner, T, confirm, relTime } from '@/ui';
import { InvitePeople } from './invite-people';
import { LinkBox } from './code';

const THEME: Record<string, [string, string]> = {
  weide: ['Weide', 'Willow'], moos: ['Moos', 'Moss'], hafer: ['Hafer', 'Oat'], beere: ['Beere', 'Berry'],
  see: ['See', 'Lake'], kohle: ['Kohle', 'Charcoal'], paprika: ['Paprika', 'Paprika'], lavendel: ['Lavendel', 'Lavender'],
};

export function ListSettings({ open, detail, lists, onClose }: { open: boolean; detail: ListDetail; lists: ListSummary[]; onClose: () => void }) {
  const { list } = detail;
  const { c } = useTheme();
  const me = useStore((s) => s.me);
  const categories = useStore((s) => s.catalog.categories);
  const [name, setName] = useState(list.name);
  const [stores, setStores] = useState<Array<{ id: string; name: string }>>([]);
  const [icon, setIcon] = useState(false);
  const [sections, setSections] = useState(false);
  const [budget, setBudget] = useState(list.budgetCents ? String(list.budgetCents / 100).replace('.', ',') : '');
  const owner = list.role === 'owner';
  const canEdit = list.role !== 'viewer';
  const change = (p: Parameters<typeof updateList>[1]) => void updateList(list.id, p).catch(errorToast);
  useEffect(() => { if (open) { setName(list.name); get<{ stores: typeof stores }>('/api/stores').then((r) => setStores(r.stores)).catch(() => undefined); } }, [open, list.id]);
  const own = list.store?.sectionOrder?.length ? list.store.sectionOrder : list.sectionOrder;
  const order = [...own.filter((k) => categories.some((x) => x.id === k)), ...categories.map((x) => x.id as string).filter((k) => !own.includes(k))];
  const move = async (i: number, d: -1 | 1) => {
    const next = [...order];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    try { if (list.store) { await patch(`/api/stores/${list.store.id}`, { sectionOrder: next }); await refreshList(list.id); } else await updateList(list.id, { sectionOrder: next }); } catch (e) { errorToast(e); }
  };
  const saveName = () => { if (name.trim() && name.trim() !== list.name) change({ name: name.trim() }); };
  const templates = lists.filter((l) => l.id !== list.id && l.kind === 'template');
  const leave = async () => {
    if (!(await confirm(owner ? t('settings.list.confirmDelete', { name: list.name }) : `${t('settings.list.leave')}?`, { danger: true, ok: owner ? t('settings.list.delete') : t('settings.list.leave') }))) return;
    try {
      await del(`/api/lists/${list.id}`);
      const { [list.id]: _x, ...rest } = getState().details;
      setState({ details: rest });
      await refreshLists(); onClose(); go('/');
    } catch (e) { errorToast(e); }
  };
  return (
    <Sheet open={open} onClose={() => { saveName(); onClose(); }} title={t('list.settings')} wide>
      <Row gap={16} top>
        <Press onPress={() => setIcon(true)} disabled={!canEdit} accessibilityLabel={t('settings.list.icon')} style={{ paddingTop: 20 }}><Icon name={list.icon} size={56} /></Press>
        <Col flex><Field label={t('settings.list.name')}><Input value={name} editable={canEdit} onChangeText={setName} onBlur={saveName} maxLength={60} returnKeyType="done" /></Field></Col>
      </Row>
      <Field label={t('settings.list.theme')}>
        <Row wrap gap={8}>
          {Object.entries(LIST_COLORS).map(([k, color]) => (
            <Pressable key={k} accessibilityRole="radio" accessibilityState={{ checked: list.theme === k }} accessibilityLabel={THEME[k]?.[getLang() === 'en' ? 1 : 0] ?? k} onPress={() => change({ theme: k })}
              style={{ width: 44, height: 44, borderRadius: 22, borderWidth: 2, borderColor: list.theme === k ? c.ink : 'transparent', alignItems: 'center', justifyContent: 'center' }}><View style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: color }} /></Pressable>
          ))}
        </Row>
      </Field>
      <IconPicker open={icon} onClose={() => setIcon(false)} value={list.icon} onPick={(k) => { setIcon(false); change({ icon: k }); }} />
      <Col gap={12}>
        <SectionTitle>{t('settings.list.sort')}</SectionTitle>
        <Row wrap gap={8}>{(['section', 'alpha', 'added', 'recipe', 'manual'] as const).map((s) => <Chip key={s} on={list.sortMode === s} onPress={() => change({ sortMode: s })}>{t(`sort.${s}`)}</Chip>)}</Row>
        {list.sortMode === 'section' && (
          <>
            <Field label={t('settings.list.store')}><Select label={t('settings.list.store')} value={list.storeId ?? ''} onChange={(v) => change({ storeId: v || null })} options={[{ value: '', label: t('settings.list.noStore') }, ...stores.map((s) => ({ value: s.id, label: s.name }))]} /></Field>
            <SectionTitle open={sections} onToggle={() => setSections(!sections)}>{L('Reihenfolge der Bereiche', 'Order of the aisles')}</SectionTitle>
            {sections && <><T size="sm" tone="ink2">{t('settings.list.sectionsHint')}</T><Col>{order.map((k, i) => <Line key={k} minHeight={48} lead={<Icon name={categories.find((x) => x.id === k)?.icon} size={28} />} title={categoryName(k)} end={<Row><IconButton icon="up" label={`${t('common.up')}: ${categoryName(k)}`} disabled={!i} onPress={() => void move(i, -1)} /><IconButton icon="down" label={`${t('common.down')}: ${categoryName(k)}`} disabled={i === order.length - 1} onPress={() => void move(i, 1)} /></Row>} />)}</Col></>}
          </>
        )}
      </Col>
      {list.kind === 'shopping' && <Field label={t('settings.list.budget')}><Input value={budget} onChangeText={setBudget} keyboardType="decimal-pad" placeholder="250" onBlur={() => change({ budgetCents: budget ? parseMoney(budget) : null })} /></Field>}
      <Col gap={8}>
        <SectionTitle n={detail.members.length}>{t('list.members')}</SectionTitle>
        {detail.members.map((m) => (
          <Line key={m.id} lead={<Avatar name={m.name} />} title={m.name} sub={m.email} end={owner && m.id !== me?.id ? (
            <Row>
              <View style={{ width: 150 }}><Select label={m.name} value={m.role as string} onChange={async (role) => { await patch(`/api/lists/${list.id}/members/${m.id}`, { role }).catch(errorToast); await refreshList(list.id); }} options={(['owner', 'editor', 'viewer'] as const).map((r) => ({ value: r as string, label: t(`role.${r}`) }))} /></View>
              <IconButton icon="close" label={`${t('common.remove')}: ${m.name}`} onPress={async () => { if (!(await confirm(`${m.name}: ${t('common.remove')}?`, { danger: true, ok: t('common.remove') }))) return; await del(`/api/lists/${list.id}/members/${m.id}`).catch(errorToast); await refreshList(list.id); }} />
            </Row>
          ) : t(`role.${m.role}` as 'role.owner')} />
        ))}
        {owner && open && <Col gap={16} style={{ marginTop: 8 }}><T w={500}>{t('settings.list.invite')}</T><InvitePeople kind="list" targetId={list.id} /><InviteLink listId={list.id} listName={list.name} /><GuestLinks listId={list.id} listName={list.name} /></Col>}
      </Col>
      <Row wrap gap={4}>
        <Button icon="share" onPress={() => void shareListText(detail).catch(errorToast)}>{t('list.shareText')}</Button>
        {list.kind === 'shopping' && canEdit && <Button icon="trash" variant="quiet" onPress={async () => { await post(`/api/lists/${list.id}/bulk`, { action: 'clear_recent' }).catch(errorToast); await refreshList(list.id); }}>{t('list.clearRecent')}</Button>}
      </Row>
      {templates.length > 0 && canEdit && <Select label={t('list.useTemplate')} value="" placeholder={L('Aus Vorlage übernehmen …', 'Copy from template …')} options={templates.map((l) => ({ value: l.id, label: l.name }))} onChange={async (src) => { try { const r = await post<{ added: number }>(`/api/lists/${list.id}/apply`, { sourceListId: src, onlyOpen: true }); toast(`+${r.added}`); await refreshList(list.id); } catch (e) { errorToast(e); } }} />}
      <Row wrap gap={4}>
        {owner && <Button variant="quiet" icon="folder" onPress={async () => { try { await updateList(list.id, { archived: true }); await refreshLists(); onClose(); go('/'); toast(L('Liste archiviert. Zurückholen über die Listenauswahl.', 'List archived. Restore it from the list picker.')); } catch (e) { errorToast(e); } }}>{L('Liste archivieren', 'Archive list')}</Button>}
        <Button variant="danger" icon="trash" onPress={leave}>{owner ? t('settings.list.delete') : t('settings.list.leave')}</Button>
      </Row>
    </Sheet>
  );
}

const PING = { going: 'shopping-cart', done: 'shopping-bags', add_request: 'memo', changed: 'spiral-notepad' } as const;
export function NotifySheet({ open, listId, onClose }: { open: boolean; listId: string; onClose: () => void }) {
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const send = async (type: string, text?: string) => {
    setBusy(true);
    try {
      const r = await post<{ recipients: number; message?: string }>(`/api/lists/${listId}/notify`, { type, message: text });
      toast(r.message ?? (r.recipients ? t('notify.sent', { n: r.recipients }) : t('notify.none')));
      setMsg(''); onClose();
    } catch (e) { errorToast(e); } finally { setBusy(false); }
  };
  return (
    <Sheet open={open} onClose={onClose} title={t('list.notify')}>
      <Col>{(Object.keys(PING) as Array<keyof typeof PING>).map((k) => <Line key={k} lead={<Icon name={PING[k]} size={36} />} title={t(`notify.${k}`)} lines={2} disabled={busy} onPress={() => void send(k)} />)}</Col>
      <Field label={t('notify.message')}><Row gap={8}><Input value={msg} onChangeText={setMsg} maxLength={200} style={{ flex: 1 }} returnKeyType="send" onSubmitEditing={() => msg.trim() && void send('message', msg.trim())} /><Button variant="primary" busy={busy} disabled={!msg.trim()} label={t('list.notify')} icon="bell" onPress={() => void send('message', msg.trim())} /></Row></Field>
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
  useEffect(() => { if (open) get<{ activity: any[] }>(`/api/lists/${listId}/activity`).then((r) => setRows(r.activity)).catch(() => setRows([])); }, [open, listId]);
  const who = (r: any) => r.userName ?? (r.payload?.guest ? (r.payload.guest === true ? t('guest.someone') : `${r.payload.guest} (${t('guest.word')})`) : '–');
  const what = (r: any) => [r.payload?.names?.join(', '), r.type.startsWith('item') ? r.payload?.name : '', r.payload?.message ? `„${r.payload.message}“` : ''].filter(Boolean).join(' ');
  return (
    <Sheet open={open} onClose={onClose} title={t('list.activity')}>
      {!rows ? <Spinner /> : !rows.length ? <T tone="ink2">{L('Hier ist noch nichts passiert.', 'Nothing has happened here yet.')}</T> : <Col>{rows.map((r) => <Line key={r.id} title={<T><T w={500}>{who(r)}</T> {ACT[r.type]?.[getLang() === 'en' ? 1 : 0] ?? r.type}</T>} sub={what(r)} end={relTime(r.createdAt)} />)}</Col>}
    </Sheet>
  );
}

type Perm = 'read' | 'check' | 'edit';
/** Ein Tipp, kurzfristiger Gast-Link (24 h) mit QR-Code. */
export function QuickShare({ open, listId, listName, onClose }: { open: boolean; listId: string; listName: string; onClose: () => void }) {
  const [perm, setPerm] = useState<Perm>('check');
  const [made, setMade] = useState<{ id: string; url: string } | null>(null);
  const last = useRef<string | null>(null);
  const make = async (permission: Perm) => {
    try {
      if (last.current) { const old = last.current; last.current = null; await del(`/api/lists/${listId}/guest-links/${old}`).catch(() => undefined); }
      const r = await post<{ id: string; url: string }>(`/api/lists/${listId}/guest-links`, { permission, expiry: '24h', label: t('quickshare.label') });
      last.current = r.id; setMade(r);
    } catch (e) { errorToast(e); }
  };
  useEffect(() => { if (open) { setMade(null); last.current = null; void make(perm); } }, [open, listId]);
  return (
    <Sheet open={open} onClose={onClose} title={t('quickshare.title')}>
      <T tone="ink2">{t('quickshare.hint')}</T>
      <Segmented label={t('guest.permission')} value={perm} onChange={(p) => { setPerm(p); void make(p); }} options={[{ value: 'check', label: t('guest.perm.check') }, { value: 'edit', label: t('guest.perm.edit') }]} />
      {made ? <LinkBox qr url={made.url} title={listName} text={t('guest.shareText', { list: listName })} hint={t('quickshare.valid')} /> : <Spinner />}
    </Sheet>
  );
}

export function InviteLink({ listId, listName }: { listId: string; listName: string }) {
  const [url, setUrl] = useState<string | null>(null);
  if (url) return <LinkBox url={url} title={listName} text={t('share.inviteText', { list: listName })} hint={t('share.linkHint')} />;
  return <Button icon="link" style={{ alignSelf: 'flex-start' }} onPress={async () => { try { setUrl((await post<{ url: string }>(`/api/lists/${listId}/invite`, {})).url); } catch (e) { errorToast(e); } }}>{t('settings.list.inviteLink')}</Button>;
}

export function ShareList({ open, detail, onClose, onGuest, onNotify }: { open: boolean; detail: ListDetail; onClose: () => void; onGuest: () => void; onNotify?: () => void }) {
  const { list } = detail;
  const Part = ({ icon, title, hint }: { icon: string; title: string; hint?: string }) => <Col gap={2}><Row gap={8}><Glyph name={icon} /><T w={500}>{title}</T></Row>{!!hint && <T size="sm" tone="ink2">{hint}</T>}</Col>;
  return (
    <Sheet open={open} onClose={onClose} title={t('share.title', { list: list.name })}>
      {list.role === 'owner' ? (
        <>
          <Col gap={12}><Part icon="users" title={t('share.people')} hint={t('share.peopleHint')} /><InvitePeople kind="list" targetId={list.id} /></Col>
          <Col gap={12}><Part icon="link" title={t('share.link')} hint={t('share.linkLead')} /><InviteLink listId={list.id} listName={list.name} /></Col>
          <Line lead="qr" title={t('share.guestTitle')} sub={t('quickshare.hint')} chevron onPress={onGuest} />
        </>
      ) : <T tone="ink2">{t('share.notOwner')}</T>}
      <Col>
        {onNotify && <Line lead="bell" title={t('share.notify')} chevron onPress={onNotify} />}
        <Line lead="share" title={t('list.shareText')} last onPress={() => void shareListText(detail).catch(errorToast)} />
      </Col>
    </Sheet>
  );
}

interface GuestLink { id: string; label: string; permission: Perm; expiresAt: number | null; lastUsedAt: number | null }
export function GuestLinks({ listId, listName }: { listId: string; listName: string }) {
  const [links, setLinks] = useState<GuestLink[] | null>(null);
  const [permission, setPermission] = useState<Perm>('check');
  const [expiry, setExpiry] = useState<'24h' | '7d' | '30d' | 'never'>('24h');
  const [label, setLabel] = useState('');
  const [fresh, setFresh] = useState<{ url: string; permission: Perm; expiresAt: number | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const load = () => get<{ links: GuestLink[] }>(`/api/lists/${listId}/guest-links`).then((r) => setLinks(r.links)).catch(() => setLinks([]));
  useEffect(() => { void load(); setFresh(null); }, [listId]);
  const create = async () => {
    setBusy(true);
    try { setFresh(await post(`/api/lists/${listId}/guest-links`, { permission, expiry, label: label.trim() || undefined })); setLabel(''); void load(); } catch (e) { errorToast(e); } finally { setBusy(false); }
  };
  const until = (l: { expiresAt: number | null }) => (l.expiresAt ? t('guest.until', { date: new Date(l.expiresAt).toLocaleString(getLang() === 'en' ? 'en-GB' : 'de-DE', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) }) : t('guest.forever'));
  const badge = (p: Perm) => t(`guest.badge.${p}`);
  return (
    <Col gap={12}>
      <Col gap={2}><T w={500}>{t('guest.title')}</T><T size="sm" tone="ink2">{t('guest.hint')}</T></Col>
      <Field label={t('guest.permission')}><Segmented label={t('guest.permission')} value={permission} onChange={setPermission} options={(['read', 'check', 'edit'] as const).map((p) => ({ value: p, label: t(`guest.perm.${p}`) }))} /></Field>
      <Row gap={12} top>
        <Col flex><Field label={t('guest.expires')}><Select label={t('guest.expires')} value={expiry} onChange={setExpiry} options={(['24h', '7d', '30d', 'never'] as const).map((e) => ({ value: e, label: t(`guest.exp.${e}`) }))} /></Field></Col>
        <Col flex><Field label={t('guest.label')}><Input value={label} onChangeText={setLabel} maxLength={40} /></Field></Col>
      </Row>
      <Button icon="share" busy={busy} onPress={create} style={{ alignSelf: 'flex-start' }}>{t('guest.create')}</Button>
      {fresh && <LinkBox qr url={fresh.url} title={listName} text={t('guest.shareText', { list: listName })} hint={`${t('guest.ready')} ${badge(fresh.permission)} · ${until(fresh)}`} />}
      <SectionTitle n={links?.length || undefined}>{t('guest.active')}</SectionTitle>
      {links && !links.length && <T size="sm" tone="ink2">{t('guest.none')}</T>}
      {links?.map((l) => <Line key={l.id} title={l.label || badge(l.permission)} sub={`${l.label ? `${badge(l.permission)} · ` : ''}${until(l)} · ${l.lastUsedAt ? t('guest.lastUsed', { when: relTime(l.lastUsedAt) }) : t('guest.unused')}`} end={<Button variant="quiet" onPress={async () => { await del(`/api/lists/${listId}/guest-links/${l.id}`).catch(errorToast); void load(); }}>{t('guest.revoke')}</Button>} />)}
    </Col>
  );
}
