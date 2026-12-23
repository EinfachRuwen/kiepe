import { Platform } from 'react-native';
import * as QuickActions from 'expo-quick-actions';
import { focusAdd } from './signal';
import { go } from './nav';
import { L } from './text';
import { closeSheets } from '@/ui/sheet';

/** Langes Drücken auf das App-Symbol. */
export function startQuickActions() {
  if (Platform.OS === 'web') return;
  const run = (a: QuickActions.Action | null | undefined) => {
    if (!a) return;
    closeSheets();
    if (a.id === 'add') { go('/lists'); setTimeout(() => focusAdd.set(focusAdd.get() + 1), 350); }
    else if (typeof a.params?.href === 'string') go(a.params.href);
  };
  const ios = Platform.OS === 'ios';
  void QuickActions.setItems([
    { id: 'add', title: L('Artikel hinzufügen', 'Add an item'), icon: ios ? 'symbol:plus' : undefined },
    { id: 'list', title: L('Einkaufsliste', 'Shopping list'), icon: ios ? 'symbol:basket' : undefined, params: { href: '/lists' } },
    { id: 'import', title: L('Rezept importieren', 'Import a recipe'), icon: ios ? 'symbol:link' : undefined, params: { href: '/recipes/import' } },
    { id: 'cards', title: L('Kundenkarten', 'Loyalty cards'), icon: ios ? 'symbol:creditcard' : undefined, params: { href: '/cards' } },
  ]).catch(() => undefined);
  run(QuickActions.initial);
  QuickActions.addListener(run);
}
