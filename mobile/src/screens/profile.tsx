import { useState } from 'react';
import { createList, errorToast, useStore, type ListSummary } from '@web/store';
import { getLang, t } from '@web/i18n';
import { newListOpen, profileOpen } from '@/features/signal';
import { go } from '@/features/nav';
import { Button, Col, Field, Icon, Input, Line, SectionTitle, Segmented, Sheet, T } from '@/ui';

export function ProfileSheet() {
  const open = profileOpen.use();
  const me = useStore((s) => s.me);
  const lists = useStore((s) => s.lists);
  const close = () => profileOpen.set(false);
  const to = (p: string) => () => { close(); go(p); };
  const pantry = lists.filter((l) => l.kind === 'pantry');
  const others = lists.filter((l) => l.kind !== 'pantry');
  const rows = (ls: ListSummary[]) => ls.map((l, i) => <Line key={l.id} lead={<Icon name={l.icon} size={32} />} title={l.name} end={l.openCount || undefined} last={i === ls.length - 1} onPress={to(`/lists/${l.id}`)} />);
  return (
    <Sheet open={open} onClose={close} title={t('profile.title')}>
      {me && <Col><T size="lg" w={500}>{me.name}</T><T size="sm" tone="ink2">{me.email}</T></Col>}
      <Col>
        <Line lead="card" title={t('nav.cards')} chevron onPress={to('/cards')} />
        <Line lead="chart" title={t('nav.stats')} chevron onPress={to('/stats')} />
        <Line lead="file" title={getLang() === 'en' ? 'Receipts' : 'Bons'} chevron onPress={to('/bons')} />
        <Line lead="gear" title={t('nav.settings')} chevron last={me?.role !== 'admin'} onPress={to('/settings')} />
        {me?.role === 'admin' && <Line lead="shield" title={t('nav.admin')} chevron last onPress={to('/admin')} />}
      </Col>
      {others.length > 0 && <Col><SectionTitle>{t('profile.lists')}</SectionTitle>{rows(others)}</Col>}
      {pantry.length > 0 && <Col><SectionTitle>{t('profile.pantry')}</SectionTitle>{rows(pantry)}</Col>}
      <Line lead="plus" title={t('nav.newList')} last onPress={() => { close(); newListOpen.set(true); }} />
    </Sheet>
  );
}

export function NewListSheet() {
  const open = newListOpen.use();
  const [name, setName] = useState('');
  const [kind, setKind] = useState<ListSummary['kind']>('shopping');
  const [busy, setBusy] = useState(false);
  const close = () => newListOpen.set(false);
  const create = async () => {
    if (!name.trim() || busy) return;
    setBusy(true);
    try { const id = await createList(name.trim(), kind); setName(''); close(); go(`/lists/${id}`); } catch (e) { errorToast(e); } finally { setBusy(false); }
  };
  return (
    <Sheet open={open} onClose={close} title={t('nav.newList')} footer={<Button variant="primary" full busy={busy} disabled={!name.trim()} onPress={create}>{t('common.create')}</Button>}>
      <Field label={t('settings.list.name')}><Input value={name} onChangeText={setName} maxLength={60} autoFocus returnKeyType="done" onSubmitEditing={create} placeholder={kind === 'pantry' ? 'Vorratsschrank' : kind === 'template' ? 'Wocheneinkauf' : 'Drogerie'} /></Field>
      <Field label={t('settings.list.kind')}><Segmented label={t('settings.list.kind')} value={kind} onChange={setKind} options={[{ value: 'shopping', label: t('kind.shopping') }, { value: 'pantry', label: t('kind.pantry') }, { value: 'template', label: t('kind.template') }]} /></Field>
    </Sheet>
  );
}
