// "Icons zurücksetzen": Vorschau, Ausführen und Rückgängig. Die Regeln selbst liegen im Worker (worker/iconreset.ts).
import { get, post } from '../api';
import { getState, refreshList, refreshLists, toast } from '../store';
import { t } from '../i18n';

export interface IconPreview { auto: number; manual: number; uncertain: number; total: number; changeable: number }
export interface IconBackup { id: string; icon: string | null; iconManual: number | null }
export interface ResetOpts { itemIds?: string[]; includeUncertain?: boolean; includeManual?: boolean }

export const previewIconReset = () => get<IconPreview>('/api/icon-reset/preview');

async function reload() {
  await refreshLists();
  await Promise.all(getState().lists.map((l) => refreshList(l.id).catch(() => undefined)));
}

/** Setzt zurück und bietet Rückgängig an. Gibt die Zahl der geänderten Artikel zurück. */
export async function runIconReset(opts: ResetOpts): Promise<number> {
  const r = await post<{ changed: number; backup: IconBackup[] }>('/api/icon-reset', opts);
  await reload();
  if (r.changed) {
    toast(t('iconreset.done').replace('{n}', String(r.changed)), {
      label: t('undo.button'),
      run: () => { void post('/api/icon-reset/restore', { backup: r.backup }).then(reload).then(() => toast(t('iconreset.undone'))).catch(() => toast(t('common.error'))); },
    });
  } else toast(t('iconreset.none'));
  return r.changed;
}
