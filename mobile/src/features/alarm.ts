// Küchentimer: geplante Mitteilung (klingelt auch bei gesperrtem Handy), im Vordergrund zusätzlich Dauerton und Vibration.
import { AppState, Platform, Vibration } from 'react-native';
import * as Notifications from 'expo-notifications';
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import type { KitchenTimer } from '@/platform/timers';
import { ensureNotify } from './notify';

const native = Platform.OS !== 'web';
let player: AudioPlayer | null = null;
let ringing = false;

export const alarm = {
  async schedule(t: KitchenTimer, title: string) {
    if (!native || !t.endsAt) return;
    const at = t.endsAt;
    if (!(await ensureNotify())) return;
    await Notifications.scheduleNotificationAsync({
      identifier: `timer-${t.id}`,
      content: { title, body: t.label, sound: 'timer.wav', interruptionLevel: 'timeSensitive', data: { url: t.recipeId ? `/recipes/${t.recipeId}` : '/', timer: t.id } },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: Math.max(at, Date.now() + 1000), channelId: 'timer', delivery: 'alarmClock' },
    }).catch(() => undefined);
  },
  async cancel(id: string) {
    if (!native) return;
    await Notifications.cancelScheduledNotificationAsync(`timer-${id}`).catch(() => undefined);
    await Notifications.dismissNotificationAsync(`timer-${id}`).catch(() => undefined);
  },
  ring(on: boolean) {
    if (on === ringing) return;
    if (on && native && AppState.currentState !== 'active') return; // im Hintergrund übernimmt die Mitteilung
    ringing = on;
    if (on) {
      try {
        void setAudioModeAsync({ playsInSilentMode: true, interruptionMode: 'duckOthers' }).catch(() => undefined);
        player ??= createAudioPlayer(require('../../assets/timer.wav'));
        player.loop = true;
        void player.seekTo(0);
        player.play();
      } catch { /* ohne Ton bleiben Vibration und Anzeige */ }
      if (native) Vibration.vibrate([0, 400, 600], true);
    } else {
      player?.pause();
      if (native) Vibration.cancel();
    }
  },
  /** Live-Aktivität auf dem Sperrbildschirm (iOS), siehe features/widgets.ts */
  activity(timers: KitchenTimer[]) { activityHook?.(timers); },
};
let activityHook: ((t: KitchenTimer[]) => void) | null = null;
export const onTimers = (f: (t: KitchenTimer[]) => void) => { activityHook = f; };
