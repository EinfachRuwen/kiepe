import { describe, expect, it, vi } from 'vitest';
import { startServiceWorkerUpdates, SW_UPDATE_MIN_CHECK_MS, type SwEnv } from '../web/src/lib/swupdate';

const flush = () => new Promise((r) => setTimeout(r, 0));

function fakeEnv(over: Partial<SwEnv> = {}) {
  const calls = { register: 0, update: 0, reload: 0, visibleCbs: [] as Array<(v: boolean) => void>, controllerCbs: [] as Array<() => void>, intervalCbs: [] as Array<() => void> };
  let opts: unknown;
  const env: SwEnv = {
    register: vi.fn((_url: string, o: { updateViaCache: 'none' }) => {
      calls.register++; opts = o;
      return Promise.resolve({ update: () => { calls.update++; return Promise.resolve(); } });
    }),
    hasController: () => true,
    onVisibilityChange: (cb) => { calls.visibleCbs.push(cb); },
    onControllerChange: (cb) => { calls.controllerCbs.push(cb); },
    setIntervalFn: (cb) => { calls.intervalCbs.push(cb); },
    reload: () => { calls.reload++; },
    now: () => now,
    ...over,
  };
  let now = 1_000_000;
  return { env, calls, getOpts: () => opts, tick: (ms: number) => { now += ms; } };
}

describe('Update-Pfad (startServiceWorkerUpdates)', () => {
  it('registriert mit updateViaCache: none und prüft sofort auf Updates', async () => {
    const { env, calls, getOpts } = fakeEnv();
    startServiceWorkerUpdates(env);
    await flush();
    expect(calls.register).toBe(1);
    expect(getOpts()).toEqual({ updateViaCache: 'none' });
    expect(calls.update).toBe(1);
  });

  it('prüft erneut, wenn der Tab wieder sichtbar wird (gedrosselt)', async () => {
    const { env, calls, tick } = fakeEnv();
    startServiceWorkerUpdates(env);
    await flush();
    calls.visibleCbs[0](true); // sofort wieder sichtbar: gedrosselt
    expect(calls.update).toBe(1);
    tick(SW_UPDATE_MIN_CHECK_MS + 1);
    calls.visibleCbs[0](true);
    expect(calls.update).toBe(2);
    calls.visibleCbs[0](false); // unsichtbar: keine Prüfung
    tick(SW_UPDATE_MIN_CHECK_MS + 1);
    calls.visibleCbs[0](false);
    expect(calls.update).toBe(2);
  });

  it('lädt genau einmal neu, wenn ein neuer Worker die Kontrolle übernimmt', async () => {
    const { env, calls } = fakeEnv();
    startServiceWorkerUpdates(env);
    await flush();
    calls.controllerCbs[0]();
    calls.controllerCbs[0]();
    expect(calls.reload).toBe(1);
  });

  it('lädt bei der allerersten Installation nicht neu (kein Controller vorher)', async () => {
    const { env, calls } = fakeEnv({ hasController: () => false });
    startServiceWorkerUpdates(env);
    await flush();
    calls.controllerCbs[0]();
    expect(calls.reload).toBe(0);
  });
});
