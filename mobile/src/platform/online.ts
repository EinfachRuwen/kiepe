// Netz und Vordergrund: zentral, damit Store, Warteschlange und Oberfläche dasselbe sehen.
import { AppState } from 'react-native';
import * as Network from 'expo-network';

let online = true;
const netSubs = new Set<(online: boolean) => void>();
const resumeSubs = new Set<() => void>();

const apply = (s: Network.NetworkState) => {
  // Nur „kein Netz“ zählt als offline. Ob das Internet erreichbar ist, sagt nichts über eine Kiepe im Heimnetz.
  const now = s.isConnected !== false;
  if (now === online) return;
  online = now;
  netSubs.forEach((f) => f(now));
};
Network.getNetworkStateAsync().then(apply, () => undefined);
Network.addNetworkStateListener(apply);

let state = AppState.currentState;
AppState.addEventListener('change', (next) => {
  const back = state !== 'active' && next === 'active';
  state = next;
  if (back) resumeSubs.forEach((f) => f());
});

export const isOnline = () => online;
export const isVisible = () => AppState.currentState !== 'background';
export const onConnectivity = (fn: (online: boolean) => void) => { netSubs.add(fn); return () => { netSubs.delete(fn); }; };
export const onResume = (fn: () => void) => { resumeSubs.add(fn); return () => { resumeSubs.delete(fn); }; };
