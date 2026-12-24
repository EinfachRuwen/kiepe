import { useStore } from '@web/store';
import { t } from '@web/i18n';
import { safeGet } from '@web/lib/storage';
import { Button, Empty, Screen } from '@/ui';
import { ListScreen } from '@/screens/list';
import { lastList, newListOpen } from '@/features/signal';

/** Einkauf: die zuletzt geöffnete, sonst die Standardliste. */
export default function Lists() {
  const lists = useStore((s) => s.lists);
  const me = useStore((s) => s.me);
  const last = lastList.use() ?? safeGet('kiepe.lastList');
  const id = lists.find((l) => l.id === last)?.id ?? lists.find((l) => l.id === me?.default_list_id)?.id ?? lists.find((l) => l.kind === 'shopping')?.id ?? lists[0]?.id;
  if (!id) return <Screen tabs><Empty photo="apple" title={t('list.empty.title')} action={<Button variant="primary" icon="plus" onPress={() => newListOpen.set(true)}>{t('nav.newList')}</Button>} /></Screen>;
  return <ListScreen id={id} key={id} />;
}
