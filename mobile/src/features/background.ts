// Abgleich im Hintergrund: Posteingang holen, Wartendes senden, Widgets auffrischen. Muss beim Start definiert sein.
import * as BackgroundTask from 'expo-background-task';
import * as TaskManager from 'expo-task-manager';
import { getSession } from '@/platform/session';

import './near'; // meldet die Aufgabe „am Laden angekommen“ an

const NAME = 'kiepe.sync';
TaskManager.defineTask(NAME, async () => {
  try {
    if (getSession()) {
      const { flushQueue } = await import('@/platform/api');
      const { checkInbox } = await import('./notify');
      const { refreshWidgets } = await import('./widgets');
      await flushQueue();
      await checkInbox();
      await refreshWidgets(true);
    }
    return BackgroundTask.BackgroundTaskResult.Success;
  } catch { return BackgroundTask.BackgroundTaskResult.Failed; }
});
export async function registerBackground() {
  try {
    if ((await BackgroundTask.getStatusAsync()) !== BackgroundTask.BackgroundTaskStatus.Available) return;
    if (!(await TaskManager.isTaskRegisteredAsync(NAME))) await BackgroundTask.registerTaskAsync(NAME, { minimumInterval: 15 });
  } catch { /* z. B. auf dem Mac nicht vorhanden */ }
}
