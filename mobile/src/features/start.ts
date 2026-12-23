// Alles, was nur eine richtige App kann, wird hier nach der Anmeldung einmal gestartet.
import { AppState } from 'react-native';
import { getState } from '@web/store';
import { onResume } from '@/platform/platform';
import { registerBackground } from './background';
import { checkInbox, onNotificationTap } from './notify';
import { followWidgets, refreshWidgets, tripActivity } from './widgets';
import { watchNear } from './near';
import { startQuickActions } from './quick';
import { go, toPath } from './nav';
import { closeSheets } from '@/ui/sheet';
import { safeGet } from '@web/lib/storage';

export function startNative() {
  const tapped = { hit: false };
  onNotificationTap((url) => { const p = toPath(url); if (p) { tapped.hit = true; closeSheets(); go(p); } });
  startQuickActions();
  // „Beim Öffnen: zuletzt geöffnete Liste“
  if (!tapped.hit && safeGet('kiepe.start') === 'list' && getState().lists.length) setTimeout(() => go('/lists'), 0);
  void registerBackground();
  void checkInbox();
  tripActivity(null); // Reste eines Einkaufs, bei dem das System die App beendet hat
  void refreshWidgets();
  followWidgets();
  void watchNear();
  onResume(() => { void checkInbox(); void refreshWidgets(); });
  setInterval(() => { if (AppState.currentState === 'active') void checkInbox(); }, 60_000);
}
