import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { errorToast, toast, useStore } from '@web/store';
import { t } from '@web/i18n';
import { rt } from '@web/recipes/i18n';
import { loadLibrary, setPrefs, useLibrary, type BookRole } from '@web/recipes/data';
import { copyOf, del, get, patch, post } from '@/platform/api';
import { LIST_COLORS } from '@/theme/palettes';
import { useTheme } from '@/theme';
import { go } from '@/features/nav';
import { Avatar, Button, Col, Empty, Field, IconButton, Input, Line, Row, Screen, SectionTitle, Segmented, Select, Sheet, Spinner, T, confirm } from '@/ui';
import { InvitePeople } from './invite-people';
import { LinkBox } from './code';

export function ColorPick({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  const { c } = useTheme();
  return (
    <Field label={rt('books.color')}>
      <Row wrap gap={8}>{Object.entries(LIST_COLORS).map(([k, color]) => <Pressable key={k} accessibilityRole="radio" accessibilityState={{ checked: value === k }} accessibilityLabel={k} onPress={() => onChange(k)} style={{ width: 44, height: 44, borderRadius: 22, borderWidth: 2, borderColor: value === k ? c.ink : 'transparent', alignItems: 'center', justifyContent: 'center' }}><View style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: color }} /></Pressable>)}</Row>
    </Field>
  );
}
export function NewBookSheet({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (id: string) => void }) {
  const [name, setName] = useState('');
  const [color, setColor] = useState('beere');
  const [busy, setBusy] = useState(false);
  const create = async () => {
    if (!name.trim() || busy) return;
    setBusy(true);
    try { const r = await post<{ id: string }>('/api/cookbooks', { name: name.trim(), color }); await loadLibrary(true); setName(''); onCreated(r.id); onClose(); } catch (e) { errorToast(e); } finally { setBusy(false); }
  };
  return (
    <Sheet open={open} onClose={onClose} title={rt('books.new')} footer={<Button variant="primary" full busy={busy} disabled={!name.trim()} onPress={create}>{rt('common.create')}</Button>}>
      <T size="sm" tone="ink2">{rt('books.newHint')}</T>
      <Field label={rt('books.name')}><Input value={name} onChangeText={setName} maxLength={60} placeholder={rt('books.namePh')} onSubmitEditing={create} /></Field>
      <ColorPick value={color} onChange={setColor} />
    </Sheet>
  );
}

interface Members { members: Array<{ id: string; name: string; email?: string; role: BookRole }>; invites: Array<{ id: string; role: BookRole; expiresAt: number | null; uses: number }> }
export function BookSheet({ id, onClose }: { id: string | null; onClose: () => void }) {
  const lib = useLibrary();
  const me = useStore((s) => s.me);
  const book = lib?.cookbooks.find((b) => b.id === id);
  const [data, setData] = useState<Members | null>(() => copyOf<Members>(`/api/cookbooks/${id}/members`) ?? null);
  const [name, setName] = useState('');
  const [color, setColor] = useState('weide');
  const [url, setUrl] = useState('');
  const [role, setRole] = useState<'editor' | 'viewer'>('editor');
  const load = () => get<Members>(`/api/cookbooks/${id}/members`).then(setData).catch(errorToast);
  useEffect(() => { if (id) { setData(null); setUrl(''); setName(book?.name ?? ''); setColor(book?.color ?? 'weide'); void load(); } }, [id]);
  const owner = book?.role === 'owner';
  const run = async (f: () => Promise<unknown>, done?: () => void) => { try { await f(); await loadLibrary(true); done?.(); } catch (e) { errorToast(e); } };
  return (
    <Sheet open={!!id && !!book} onClose={onClose} title={book?.name ?? ''} wide>
      {book && (
        <>
          {owner && <><Field label={rt('books.name')}><Input value={name} onChangeText={setName} maxLength={60} /></Field><ColorPick value={color} onChange={setColor} />{(name.trim() !== book.name || color !== book.color) && <Button variant="primary" disabled={!name.trim()} onPress={() => void run(() => patch(`/api/cookbooks/${id}`, { name: name.trim(), color }), () => toast(rt('common.saved')))}>{rt('common.save')}</Button>}</>}
          <Col>
            <SectionTitle n={data?.members.length}>{rt('books.members')}</SectionTitle>
            {!data ? <Spinner /> : data.members.map((m) => (
              <Line key={m.id} lead={<Avatar name={m.name} />} title={m.name} sub={m.email} end={owner && m.role !== 'owner' ? (
                <Row><View style={{ width: 150 }}><Select label={rt('books.role')} value={m.role} onChange={async (r) => { await patch(`/api/cookbooks/${id}/members/${m.id}`, { role: r }).catch(errorToast); void load(); }} options={[{ value: 'editor' as BookRole, label: rt('role.editor') }, { value: 'viewer' as BookRole, label: rt('role.viewer') }]} /></View>
                  <IconButton icon="close" label={rt('books.removeMember')} onPress={async () => { if (await confirm(rt('books.removeConfirm', { n: m.name }), { danger: true })) await run(() => del(`/api/cookbooks/${id}/members/${m.id}`), () => void load()); }} /></Row>
              ) : rt(`role.${m.role}`)} />
            ))}
          </Col>
          {owner && (
            <>
              <Col gap={12}><Col gap={2}><T w={500}>{t('share.people')}</T><T size="sm" tone="ink2">{t('share.peopleHintBook')}</T></Col><InvitePeople kind="cookbook" targetId={book.id} onChanged={load} /></Col>
              <Col gap={12}>
                <Col gap={2}><T w={500}>{rt('books.invite')}</T><T size="sm" tone="ink2">{rt('books.inviteHint')}</T></Col>
                {url ? <LinkBox qr url={url} title={book.name} text={rt('books.inviteText', { b: book.name })} hint={rt('books.inviteOnce')} /> : (
                  <><Segmented label={rt('books.role')} value={role} onChange={setRole} options={[{ value: 'editor', label: rt('role.editor') }, { value: 'viewer', label: rt('role.viewer') }]} /><Button icon="link" style={{ alignSelf: 'flex-start' }} onPress={async () => { try { setUrl((await post<{ url: string }>(`/api/cookbooks/${id}/invites`, { role })).url); void load(); } catch (e) { errorToast(e); } }}>{rt('books.makeInvite')}</Button></>
                )}
                {data?.invites.map((i) => <Line key={i.id} title={rt(`role.${i.role}`)} sub={`${i.expiresAt ? rt('books.until', { d: new Date(i.expiresAt).toLocaleDateString('de-DE') }) : rt('books.noExpiry')} · ${rt('books.used', { n: i.uses })}`} end={<Button variant="quiet" onPress={async () => { await del(`/api/cookbooks/${id}/invites/${i.id}`).catch(errorToast); void load(); }}>{t('guest.revoke')}</Button>} />)}
              </Col>
            </>
          )}
          {owner ? <Button variant="danger" icon="trash" onPress={async () => { if (await confirm(rt('books.deleteConfirm', { b: book.name, n: book.recipeCount }), { danger: true, ok: rt('books.delete') })) await run(async () => { await del(`/api/cookbooks/${id}`); setPrefs({ book: 'all' }); }, onClose); }}>{rt('books.delete')}</Button>
            : <Button variant="danger" onPress={async () => { if (await confirm(rt('books.leaveConfirm', { b: book.name }), { danger: true, ok: rt('books.leave') })) await run(async () => { await del(`/api/cookbooks/${id}/members/${me?.id}`); setPrefs({ book: 'all' }); }, onClose); }}>{rt('books.leave')}</Button>}
        </>
      )}
    </Sheet>
  );
}

/** /kochbuch/:token – Einladung annehmen */
export function CookbookInvite({ token }: { token: string }) {
  const [info, setInfo] = useState<{ name: string; inviter: string | null; role: string } | null>(null);
  const [err, setErr] = useState(false);
  useEffect(() => { get<typeof info>(`/api/cookbook-invites/${encodeURIComponent(token)}`).then(setInfo).catch(() => setErr(true)); }, [token]);
  return (
    <Screen room="book">
      {err ? <Empty photo="basil" title={rt('invite.invalid')} action={<Button onPress={() => go('/recipes')}>{rt('recipe.backToLib')}</Button>}>{rt('invite.invalidHint')}</Empty> : !info ? <Spinner center /> : (
        <Empty photo="tomato" title={rt('invite.title', { b: info.name })} action={<Button variant="primary" onPress={async () => {
          try { const r = await post<{ cookbookId: string }>(`/api/cookbook-invites/${encodeURIComponent(token)}/accept`, {}); setPrefs({ book: r.cookbookId }); await loadLibrary(true); toast(rt('invite.joined', { b: info.name })); go('/recipes'); } catch (e) { errorToast(e); }
        }}>{rt('invite.join')}</Button>}>{`${info.inviter ? rt('invite.from', { n: info.inviter }) : ''} ${rt(info.role === 'viewer' ? 'invite.asViewer' : 'invite.asEditor')}`.trim()}</Empty>
      )}
    </Screen>
  );
}
