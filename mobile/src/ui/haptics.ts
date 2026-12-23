import { Platform } from 'react-native';
import * as H from 'expo-haptics';
import { safeGet, safeSet } from '@web/lib/storage';

export const hapticsOn = () => safeGet('kiepe.haptics') !== '0';
export const setHaptics = (on: boolean) => safeSet('kiepe.haptics', on ? '1' : '0');
const run = (f: () => Promise<unknown>) => { if (Platform.OS !== 'web' && hapticsOn()) f().catch(() => undefined); };
export const buzz = {
  tap: () => run(() => H.selectionAsync()),
  light: () => run(() => H.impactAsync(H.ImpactFeedbackStyle.Light)),
  firm: () => run(() => H.impactAsync(H.ImpactFeedbackStyle.Medium)),
  done: () => run(() => H.notificationAsync(H.NotificationFeedbackType.Success)),
  warn: () => run(() => H.notificationAsync(H.NotificationFeedbackType.Warning)),
};
