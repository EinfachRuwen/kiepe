// Mitteilungen: Unter SideStore gibt es keinen Apple-Push. Die App holt ihren Posteingang (/api/app/inbox) selbst ab,
// solange sie offen ist sofort, sonst im Hintergrund in den Abständen, die das System erlaubt.
import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { get } from '@/platform/api';
import { getSession } from '@/platform/session';
import { safeGet, safeSet } from '@web/lib/storage';
import { t } from '@web/i18n';

const native = Platform.OS !== 'web';
export type NotifyState = 'on' | 'off' | 'denied' | 'unsupported';

if (native) {
  Notifications.setNotificationHandler({
    handleNotification: async (n) => {
      // Der Timer klingelt in der offenen App schon selbst
      const timer = n.request.identifier.startsWith('timer-');
      return { shouldShowBanner: !timer, shouldShowList: true, shouldPlaySound: !timer, shouldSetBadge: false };
    },
  });
  if (Platform.OS === 'android') {
    void Notifications.setNotificationChannelAsync('default', { name: 'Kiepe', importance: Notifications.AndroidImportance.DEFAULT });
    void Notifications.setNotificationChannelAsync('timer', { name: 'Küchentimer', importance: Notifications.AndroidImportance.MAX, sound: 'timer.wav', vibrationPattern: [0, 400, 300, 400, 300, 400], bypassDnd: false });
  }
}

let asked: Promise<boolean> | null = null;
/** Einmal fragen, wenn es gebraucht wird (erster Timer, Einschalten in den Einstellungen). */
export function ensureNotify(): Promise<boolean> {
  if (!native) return Promise.resolve(false);
  return (asked ??= (async () => {
    const cur = await Notifications.getPermissionsAsync();
    if (cur.granted) return true;
    if (!cur.canAskAgain) return false;
    return (await Notifications.requestPermissionsAsync({ ios: { allowAlert: true, allowSound: true, allowBadge: false } })).granted;
  })().catch(() => false).finally(() => { asked = null; }));
}
export const notifyWanted = () => safeGet('kiepe.notify') === '1';
export async function notifyState(): Promise<NotifyState> {
  if (!native) return 'unsupported';
  const p = await Notifications.getPermissionsAsync();
  if (!p.granted && !p.canAskAgain) return 'denied';
  return p.granted && notifyWanted() ? 'on' : 'off';
}
export async function setNotify(on: boolean): Promise<NotifyState> {
  if (on && !(await ensureNotify())) return notifyState();
  safeSet('kiepe.notify', on ? '1' : '0');
  if (on) await checkInbox();
  return notifyState();
}

let running: Promise<number> | null = null;
/** Neue Mitteilungen holen und anzeigen. Gibt zurück, wie viele es waren. */
export function checkInbox(): Promise<number> {
  if (!getSession()) return Promise.resolve(0);
  return (running ??= (async () => {
    const seq = safeGet('kiepe.inboxSeq');
    const r = await get<{ last: number; messages: Array<{ seq: number; at: number; title: string; body: string; url?: string; tag?: string }> }>(`/api/app/inbox${seq ? `?after=${seq}` : ''}`);
    safeSet('kiepe.inboxSeq', String(r.last));
    if (!native || !notifyWanted()) return r.messages.length;
    for (const m of r.messages) {
      await Notifications.scheduleNotificationAsync({ identifier: m.tag || `kiepe-${m.seq}`, content: { title: m.title, body: m.body, data: { url: m.url ?? '/' }, sound: 'default' }, trigger: Platform.OS === 'android' ? { channelId: 'default' } : null }).catch(() => undefined);
    }
    return r.messages.length;
  })().catch(() => 0).finally(() => { running = null; }));
}
/** Hinweis der App selbst (z. B. am Laden angekommen) */
export async function tell(id: string, title: string, body: string, url: string) {
  if (native) await Notifications.scheduleNotificationAsync({ identifier: id, content: { title, body, data: { url }, sound: 'default' }, trigger: Platform.OS === 'android' ? { channelId: 'default' } : null }).catch(() => undefined);
}
export const testNotify = () => tell('kiepe-test', 'Kiepe', t('common.done'), '/');
/** Tipp auf eine Mitteilung → Adresse in der App */
export function onNotificationTap(open: (url: string) => void): () => void {
  if (!native) return () => undefined;
  const last = Notifications.getLastNotificationResponse();
  const handle = (r: Notifications.NotificationResponse | null) => { const u = r?.notification.request.content.data?.url; if (typeof u === 'string') open(u); };
  if (last) { handle(last); Notifications.clearLastNotificationResponse(); }
  const s = Notifications.addNotificationResponseReceivedListener((r) => { handle(r); Notifications.clearLastNotificationResponse(); });
  return () => s.remove();
}
