// /add?list=…&item=…: aus Kurzbefehlen, Widgets und dem Teilen-Menü. Kommt der Link von außen, fragt Kiepe vorher.
import { useEffect, useRef, useState } from 'react';
import { entryToInput, errorToast, getMatcher, toast, useStore } from '@web/store';
import { getLang, t } from '@web/i18n';
import { parseInput } from '@shared/parser';
import { collectEntries, quickAddMessage, resolveListRef } from '@shared/quickadd';
import { go } from '@/features/nav';
import { focusAdd } from '@/features/signal';
import { Button, Col, Empty, Field, Header, Input, Screen, Select, Spinner, T } from '@/ui';
import { addAndNotify } from './add-bar';

const arr = (v?: string | string[]) => (v === undefined ? [] : Array.isArray(v) ? v : [v]);
export default function QuickAdd({ list, item, items, text, sure }: { list?: string; item?: string | string[]; items?: string | string[]; text?: string; /** aus der App selbst, z. B. dem eigenen Widget */ sure?: boolean }) {
  const all = useStore((s) => s.lists);
  const lists = all.filter((l) => l.role !== 'viewer');
  const me = useStore((s) => s.me)!;
  const [raw, setRaw] = useState(() => collectEntries({ item: arr(item), items: arr(items), text }));
  const found = resolveListRef(lists, list ?? null, me.default_list_id);
  const [to, setTo] = useState(found?.id ?? '');
  const target = lists.find((l) => l.id === to) ?? found;
  const [busy, setBusy] = useState(false);
  const once = useRef(false);
  const entries = parseInput(raw, getMatcher()).slice(0, 100);
  const names = entries.map((e) => (e.spec ? `${e.spec} ${e.name}` : e.name));
  const run = async () => {
    if (once.current || !target) return;
    once.current = true; setBusy(true);
    try { if (entries.length) { await addAndNotify(target.id, entries.map(entryToInput)); toast(quickAddMessage(names, target.name, getLang())); } go(`/lists/${target.id}`, true); if (!entries.length) setTimeout(() => focusAdd.set(focusAdd.get() + 1), 400); } catch (e) { errorToast(e); once.current = false; setBusy(false); }
  };
  useEffect(() => { if (sure || !raw) void run(); }, [target?.id]);
  if (!target) return <Screen><Header title={t('common.add')} back="/" /><Empty icon="basket" title={t('quick.noList', { name: list ?? '' })}>{t('quick.noListHint')}</Empty></Screen>;
  if (sure || !raw) return <Screen><Spinner center /></Screen>;
  return (
    <Screen max={560}>
      <Header title={t('quick.confirm', { list: target.name })} back="/" />
      <Col gap={20}>
        {lists.length > 1 && <Field label={t('siri.list')}><Select label={t('siri.list')} value={target.id} onChange={setTo} options={lists.map((l) => ({ value: l.id, label: l.name }))} /></Field>}
        <Input multiline value={raw} onChangeText={setRaw} accessibilityLabel={t('add.placeholder')} style={{ minHeight: 120 }} />
        <T tone="ink2">{names.join(', ') || '–'}</T>
        <Button variant="primary" full busy={busy} disabled={!names.length} onPress={run}>{t('common.add')}</Button>
      </Col>
    </Screen>
  );
}
