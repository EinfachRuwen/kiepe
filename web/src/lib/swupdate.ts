// Service-Worker-Registrierung und Update-Pfad.
// Behobene Schwächen:
// 1. updateViaCache: 'none' – ein HTTP-Cache darf sw.js nie festhalten.
// 2. Update-Prüfung bei jeder Rückkehr in den sichtbaren Tab (gedrosselt) und stündlich,
//    nicht nur einmal beim Laden: Eine auf dem Handy dauerhaft offene App bekommt Updates mit.
// 3. Genau ein Reload, wenn ein neuer Service Worker die Kontrolle übernimmt. Ohne das läuft
//    im geöffneten Tab der alte Code weiter, bis jemand von Hand neu lädt (alte Icons trotz
//    neuer Version). Beim allerersten Install (vorher kein Controller) wird nicht neu geladen.

export interface SwRegistrationLike { update(): Promise<unknown> }

export interface SwEnv {
  register(url: string, opts: { updateViaCache: 'none' }): Promise<SwRegistrationLike>;
  hasController(): boolean;
  onVisibilityChange(cb: (visible: boolean) => void): void;
  onControllerChange(cb: () => void): void;
  setIntervalFn(cb: () => void, ms: number): void;
  reload(): void;
  now(): number;
}

export const SW_UPDATE_MIN_CHECK_MS = 60_000;
export const SW_UPDATE_INTERVAL_MS = 60 * 60 * 1000;

export function startServiceWorkerUpdates(env: SwEnv, url = '/sw.js'): void {
  const hadController = env.hasController();
  let reloaded = false;
  let lastCheck = 0;
  env.onControllerChange(() => {
    if (hadController && !reloaded) { reloaded = true; env.reload(); }
  });
  void env.register(url, { updateViaCache: 'none' }).then((reg) => {
    const check = () => {
      const t = env.now();
      if (t - lastCheck >= SW_UPDATE_MIN_CHECK_MS) { lastCheck = t; void reg.update().catch(() => { /* offline o. ä. */ }); }
    };
    check();
    env.onVisibilityChange((visible) => { if (visible) check(); });
    env.setIntervalFn(check, SW_UPDATE_INTERVAL_MS);
  }).catch(() => { /* Registrierung fehlgeschlagen: App läuft ohne SW weiter */ });
}
