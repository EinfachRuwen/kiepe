// Umsetzung von web/src/lib/platform.ts für die App.
import { Share } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { baseUrl, currentAccess } from './session';
import { cacheClear } from './cache';
import { setAccent, setThemeMode } from '@/theme/mode';

export { isOnline, isVisible, onConnectivity, onResume } from './online';

export function openLive(path: string): WebSocket {
  const url = baseUrl().replace(/^http/, 'ws') + path;
  // React Native erlaubt hier Kopfzeilen, der Browser nicht (dort greift der Rückfall auf Nachfragen)
  return new (WebSocket as any)(url, undefined, { headers: { authorization: `Bearer ${currentAccess()}` } });
}
export function applyLang(_lang: string): void { /* Texte kommen aus i18n.ts */ }
export function applyTheme(theme: string): void { setThemeMode(theme === 'light' || theme === 'dark' ? theme : 'system'); }
export function applyAccent(accent: string): void { setAccent(accent); }
export function sessionStore(): Storage | undefined { return (globalThis as any).sessionStorage; }
export function clearApiCache(): void { cacheClear(); }

export async function shareText(title: string, text: string): Promise<'shared' | 'copied' | 'failed'> {
  try { await Share.share({ message: text, title }, { subject: title, dialogTitle: title }); return 'shared'; } catch { /* z. B. Mac ohne Ziel */ }
  try { await Clipboard.setStringAsync(text); return 'copied'; } catch { return 'failed'; }
}
