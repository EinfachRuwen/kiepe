// Haushalt: Wer drin ist, teilt Listen, Kochbücher und Essensplan. Dazu die Annahmeseiten für Einladungen.
import { useEffect, useState } from 'react';
import { errorToast, refreshLists, toast, useStore } from '@web/store';
import { t } from '@web/i18n';
import { loadLibrary } from '@web/recipes/data';
import { copyOf, del, get, post } from '@/platform/api';
import { go } from '@/features/nav';
import { Avatar, Button, Col, Empty, Header, IconButton, Input, Line, Screen, SectionTitle, Spinner, T, buzz, confirm } from '@/ui';
import { LinkBox } from './code';
import { InvitePeople } from './invite-people';

interface H { id: string; name: string; ownerId: string; isOwner: boolean; members: Array<{ id: string; name: string }> }

export function Household() {
  const me = useStore((s) => s.me);
  const [h, setH] = useState<H | null | undefined>(() => copyOf<{ household: H | null }>('/api/household')?.household);
  const [name, setName] = useState('');
  const [link, setLink] = useState<string | null>(null);
  const load = () => get<{ household: H | null }>('/api/household').then((r) => setH(r.household)).catch((e) => { errorToast(e); setH((x) => x ?? null); });
  useEffect(() => { void load(); }, []);
  const run = async (fn: () => Promise<unknown>) => { try { await fn(); } catch (e) { errorToast(e); } void refreshLists().catch(() => undefined); void loadLibrary(true).catch(() => undefined); await load(); };
  return (
    <Col gap={12}>
      <SectionTitle>{t('household.title')}</SectionTitle>
      <T size="sm" tone="ink2">{t('household.hint')}</T>
      {h === undefined ? <Spinner /> : !h ? (
        <>
          <Input value={name} onChangeText={setName} maxLength={60} placeholder={t('household.namePh')} accessibilityLabel={t('household.name')} />
          <Button disabled={!name.trim()} onPress={() => run(() => post('/api/household', { name: name.trim() }))}>{t('household.create')}</Button>
        </>
      ) : (
        <>
          <T size="lg" w={500}>{h.name}</T>
          <Col>{h.members.map((m, i) => <Line key={m.id} last={i === h.members.length - 1} lead={<Avatar name={m.name} />} title={m.name} sub={m.id === h.ownerId ? t('household.owner') : undefined} end={h.isOwner && m.id !== me?.id ? <IconButton icon="close" label={t('household.remove')} onPress={async () => { if (await confirm(t('household.removeConfirm', { n: m.name }), { danger: true })) await run(() => del(`/api/household/members/${m.id}`)); }} /> : undefined} />)}</Col>
          {h.isOwner && <><T w={500}>{t('share.people')}</T><InvitePeople kind="household" targetId={h.id} />
            {link ? <LinkBox qr url={link} title={h.name} hint={t('household.linkHint')} /> : <Button icon="link" onPress={async () => { const r = await post<{ url: string }>('/api/household/invite', {}).catch(errorToast); if (r) setLink(r.url); }}>{t('household.invite')}</Button>}</>}
          <Button variant="danger" onPress={async () => { if (await confirm(h.isOwner ? t('household.dissolveConfirm') : t('household.leaveConfirm'), { danger: true })) await run(() => del(`/api/household/members/${me?.id}`)); }}>{h.isOwner ? t('household.dissolve') : t('household.leave')}</Button>
        </>
      )}
    </Col>
  );
}

export function HouseholdInvite({ token }: { token: string }) {
  const [info, setInfo] = useState<{ name: string; inviter: string | null } | null>(null);
  const [err, setErr] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => { get(`/api/household-invites/${encodeURIComponent(token)}`).then(setInfo).catch(() => setErr(true)); }, [token]);
  return (
    <Screen max={480}>
      <Header title="" back="/" />
      {err ? <Empty icon="key" title={t('household.invalid')} /> : !info ? <Spinner center /> : (
        <Empty icon="home" title={t('household.joinTitle', { n: info.name })} action={<Button variant="primary" busy={busy} onPress={async () => {
          setBusy(true);
          try { await post(`/api/household-invites/${encodeURIComponent(token)}/accept`, {}); await refreshLists(); buzz.done(); toast(t('household.joined', { n: info.name })); go('/', true); } catch (e) { errorToast(e); setBusy(false); }
        }}>{t('household.join')}</Button>}>{`${info.inviter ? t('household.from', { n: info.inviter }) : ''} ${t('household.joinHint')}`.trim()}</Empty>
      )}
    </Screen>
  );
}

/** /invite/:code, wenn man schon angemeldet ist (sonst führt die Anmeldeseite durch die Einladung) */
export function Invite({ code }: { code: string }) {
  const me = useStore((s) => s.me);
  const instance = useStore((s) => s.instance);
  const [info, setInfo] = useState<{ inviter: string | null; targetName?: string | null; listName: string | null } | null>(null);
  const [err, setErr] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (me) get(`/api/invites/${encodeURIComponent(code)}`).then(setInfo).catch(() => setErr(true)); else go('/login', true); }, [code, !!me]);
  return (
    <Screen max={480}>
      <Header title="" back="/" />
      {err ? <Empty icon="key" title={t('invite.invalid')}>{t('invite.invalidHint')}</Empty> : !info || !me ? <Spinner center /> : (
        <Empty icon="basket" title={t('invite.title', { inviter: info.inviter ?? instance?.name ?? '' })} action={<Col gap={8}><Button variant="primary" busy={busy} onPress={async () => {
          setBusy(true);
          try { const r = await post<{ path: string }>(`/api/invites/${encodeURIComponent(code)}/accept`); await refreshLists().catch(() => undefined); void loadLibrary(true).catch(() => undefined); buzz.done(); toast(t('invite.joined')); go(r.path || '/', true); } catch (e) { errorToast(e); setBusy(false); }
        }}>{t('invite.accept')}</Button><Button variant="quiet" onPress={() => go('/', true)}>{t('invite.later')}</Button></Col>}>{[info.targetName ?? info.listName, t('invite.signedInAs', { email: me.email })].filter(Boolean).join(' · ')}</Empty>
      )}
    </Screen>
  );
}
