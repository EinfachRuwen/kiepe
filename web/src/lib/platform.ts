// Naht zwischen Kiepes Logik und dem Gerät. Im Browser steckt hier das DOM dahinter, in der App (mobile/)
// eine eigene Umsetzung mit denselben Namen (mobile/src/platform/platform.ts). So nutzen beide denselben Store.

export const isOnline = (): boolean => navigator.onLine;
export const isVisible = (): boolean => document.visibilityState === 'visible';

export function onConnectivity(fn: (online: boolean) => void): void {
  window.addEventListener('online', () => fn(true));
  window.addEventListener('offline', () => fn(false));
}
/** Zurück in der App (Tab wieder sichtbar oder aus dem Seiten-Cache geholt). */
export function onResume(fn: () => void): void {
  document.addEventListener('visibilitychange', () => { if (isVisible()) fn(); });
  window.addEventListener('pageshow', fn);
}

/** Echtzeit-Verbindung zu einem Pfad der eigenen Instanz. */
export function openLive(path: string): WebSocket {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  return new WebSocket(`${proto}://${location.host}${path}`);
}

export function applyLang(lang: string): void { document.documentElement.lang = lang; }
export function applyTheme(theme: string): void { document.documentElement.dataset.theme = theme; }
/** Akzentfarbe der Instanz gilt im Kiepe-Design; die anderen Designs bringen ihre eigene mit. */
export function applyAccent(accent: string): void { document.documentElement.style.setProperty('--brand-accent', accent); }

export function sessionStore(): Storage | undefined {
  try { return sessionStorage; } catch { return undefined; }
}

/** Vom Service Worker zwischengespeicherte API-Antworten gehören dem bisherigen Konto. */
export function clearApiCache(): void {
  if ('caches' in window) void caches.delete('kiepe-api').catch(() => undefined);
}

/** Text teilen: System-Teilen (Handy) oder Zwischenablage (Desktop). */
export async function shareText(title: string, text: string): Promise<'shared' | 'copied' | 'failed'> {
  const aborted = (e: any) => e?.name === 'AbortError';
  if (navigator.share && matchMedia('(pointer: coarse)').matches) {
    try { await navigator.share({ title, text }); return 'shared'; } catch (e) { if (aborted(e)) return 'shared'; }
  }
  if (await navigator.clipboard?.writeText(text).then(() => true, () => false)) return 'copied';
  if (navigator.share) { await navigator.share({ title, text }).catch(() => undefined); return 'shared'; }
  return 'failed';
}
