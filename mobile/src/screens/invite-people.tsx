import { useEffect, useState } from 'react';
import { errorToast, refreshInstance, toast, useStore } from '@web/store';
import { t } from '@web/i18n';
import { del, get, post } from '@/platform/api';
import { Avatar, Button, Col, IconButton, Input, Line, Press, Row, SectionTitle, Segmented, T, copyToast } from '@/ui';

export type InviteKind = 'list' | 'cookbook' | 'household';
interface Person { id: string; name: string; email: string; status?: 'member' | 'invited' | null }
interface Sent { id: string; name: string | null; email: string | null; link: boolean; declined: boolean }
interface Result { alreadyMember?: boolean; name?: string | null; mailed?: boolean | string; url?: string }
const EMAIL = /^\S+@\S+\.\S+$/;

/** Person über Name (wenn die Personensuche an ist) oder E-Mail wählen. */
export function PersonPicker({ kind, targetId, onPick, busy }: { kind?: InviteKind; targetId?: string; onPick: (p: { userId?: string; email?: string }) => void | Promise<void>; busy?: boolean }) {
  const directory = useStore((s) => !!s.instance?.userDirectory);
  const [q, setQ] = useState('');
  const [found, setFound] = useState<Person[]>([]);
  const [searched, setSearched] = useState(false);
  useEffect(() => { void refreshInstance(); }, []);
  useEffect(() => {
    const term = q.trim();
    setSearched(false);
    if (!directory || term.length < 2 || EMAIL.test(term)) { setFound([]); return; }
    let live = true;
    const timer = setTimeout(() => {
      const ctx = kind && targetId ? `&kind=${kind}&id=${encodeURIComponent(targetId)}` : '';
      get<{ users: Person[] }>(`/api/users/search?q=${encodeURIComponent(term)}${ctx}`).then((r) => { if (live) { setFound(r.users); setSearched(true); } }).catch(() => { if (live) { setFound([]); setSearched(true); } });
    }, 220);
    return () => { live = false; clearTimeout(timer); };
  }, [q, directory, kind, targetId]);
  const pick = async (p: { userId?: string; email?: string }) => { await onPick(p); setQ(''); setFound([]); };
  const submit = () => {
    const term = q.trim();
    const free = found.filter((u) => !u.status);
    if (free.length === 1 && !EMAIL.test(term)) return void pick({ userId: free[0].id });
    if (EMAIL.test(term)) return void pick({ email: term });
    toast(directory ? t('people.pickPerson') : t('settings.list.needEmail'));
  };
  return (
    <Col gap={8}>
      <Row gap={8}>
        <Input value={q} onChangeText={setQ} onSubmitEditing={submit} placeholder={directory ? t('settings.list.inviteSearch') : t('people.email')} keyboardType={directory ? 'default' : 'email-address'} autoCapitalize="none" autoCorrect={false} autoComplete="off" returnKeyType="send" style={{ flex: 1 }} />
        <Button variant="primary" disabled={busy || !q.trim()} onPress={submit}>{t('settings.list.inviteSend')}</Button>
      </Row>
      {found.map((u) => <Line key={u.id} lead={<Avatar name={u.name} />} title={u.name} sub={u.email} disabled={!!u.status || busy} end={u.status === 'member' ? t('people.isMember') : u.status === 'invited' ? t('people.isInvited') : t('settings.list.inviteSend')} onPress={() => void pick({ userId: u.id })} />)}
      {directory && searched && !found.length && <T size="sm" tone="ink2">{t('settings.list.noPerson')}</T>}
      {!directory && <T size="sm" tone="ink3">{t('people.noDirectory')}</T>}
    </Col>
  );
}
function message(r: Result, email?: string): string {
  if (r.alreadyMember) return t('settings.list.alreadyMember', { n: r.name ?? '' });
  const n = r.name ?? email ?? '';
  if (r.name) return `${t('settings.list.invitedInApp', { n })}${r.mailed === true ? ` ${t('settings.list.alsoMailed')}` : ''}`;
  return r.mailed === true ? t('people.mailSent', { n }) : t('people.mailFailed');
}
/** Einladen und offene Einladungen, gleich für Listen, Kochbücher und Haushalt. */
export function InvitePeople({ kind, targetId, onChanged }: { kind: InviteKind; targetId: string; onChanged?: () => void }) {
  const [role, setRole] = useState<'editor' | 'viewer'>('editor');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ text: string; url?: string } | null>(null);
  const [sent, setSent] = useState<Sent[]>([]);
  const load = () => get<{ invites: Sent[] }>(`/api/invitations/sent?kind=${kind}&id=${encodeURIComponent(targetId)}`).then((r) => setSent(r.invites.filter((i) => !i.link))).catch(() => undefined);
  useEffect(() => { void load(); setResult(null); }, [kind, targetId]);
  const invite = async (p: { userId?: string; email?: string }) => {
    setBusy(true);
    try {
      const r = await post<Result>('/api/invitations', { kind, targetId, role, ...p });
      // Mail ging nicht raus und das Konto ist neu: Link zum Weitergeben zeigen
      setResult({ text: message(r, p.email), url: !r.name && r.mailed !== true ? r.url : undefined });
      void load(); onChanged?.();
    } catch (e) { errorToast(e); } finally { setBusy(false); }
  };
  return (
    <Col gap={12}>
      {kind !== 'household' && <Segmented label={t('people.role')} value={role} onChange={setRole} options={[{ value: 'editor', label: t('people.canEdit') }, { value: 'viewer', label: t('people.canView') }]} />}
      <PersonPicker kind={kind} targetId={targetId} busy={busy} onPick={invite} />
      {result && <Col gap={4}><T size="sm" tone="ink2">{result.text}</T>{!!result.url && <Press onPress={() => void copyToast(result.url!)}><T size="sm" tone="accent">{result.url}</T></Press>}</Col>}
      {sent.length > 0 && (
        <Col>
          <SectionTitle>{t('settings.list.pending')}</SectionTitle>
          {sent.map((p) => <Line key={p.id} lead={<Avatar name={p.name ?? p.email ?? '?'} />} title={p.name ?? p.email ?? ''} sub={p.declined ? t('settings.list.declined') : t('settings.list.waiting')} end={<IconButton icon="close" label={t('settings.list.revoke')} onPress={async () => { await del(`/api/invitations/${p.id}`).catch(errorToast); void load(); }} />} />)}
        </Col>
      )}
    </Col>
  );
}
