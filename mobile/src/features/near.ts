// Am Laden angekommen: Das Handy selbst merkt sich, wo deine Läden sind, und erinnert an den Zettel. Orte verlassen das Gerät nicht.
import { Platform } from 'react-native';
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { getState, itemLabel, refreshList } from '@web/store';
import { safeGet, safeSet } from '@web/lib/storage';
import { ensureNotify, tell } from './notify';
import { L } from './text';

const TASK = 'kiepe.near';
const KEY = 'kiepe.near';
const PAUSE = 2 * 3600_000;
export interface Place { name: string; lat: number; lon: number; label: string }
type Places = Record<string, Place>;
export const nearSupported = Platform.OS === 'ios' || Platform.OS === 'android';
const read = (): Places => { try { return JSON.parse(safeGet(KEY) ?? '{}') as Places; } catch { return {}; } };
export const placeOf = (storeId: string): Place | null => read()[storeId] ?? null;

/** Welcher Zettel gehört zu diesem Laden? Der mit dem Laden, sonst die Standardliste. */
export function listForStore(storeId: string) {
  const s = getState(); const shopping = s.lists.filter((l) => l.kind === 'shopping' && l.role !== 'viewer');
  return shopping.find((l) => l.storeId === storeId) ?? shopping.find((l) => l.id === s.me?.default_list_id) ?? shopping[0] ?? null;
}
export async function arrived(storeId: string) {
  const p = placeOf(storeId); const list = listForStore(storeId);
  const k = `kiepe.near.at.${storeId}`;
  if (!p || !list || Date.now() - Number(safeGet(k) ?? 0) < PAUSE) return;
  await refreshList(list.id).catch(() => undefined);
  const today = new Date().toLocaleDateString('sv');
  const open = (getState().details[list.id]?.items ?? []).filter((i) => i.status === 'open' && (!i.dueDate || i.dueDate <= today));
  if (!open.length) return;
  safeSet(k, String(Date.now()));
  const names = open.slice(0, 4).map(itemLabel).join(', ') + (open.length > 4 ? ' …' : '');
  await tell(`near-${storeId}`, p.name, `${open.length === 1 ? L('Eine Sache fehlt', 'One item missing') : L(`${open.length} Sachen fehlen`, `${open.length} items missing`)}: ${names}`, `/lists/${list.id}/shop`);
}
if (nearSupported) {
  TaskManager.defineTask<{ eventType: Location.GeofencingEventType; region: Location.LocationRegion }>(TASK, async ({ data, error }) => {
    if (error || data?.eventType !== Location.GeofencingEventType.Enter || !data.region.identifier) return;
    await arrived(data.region.identifier).catch(() => undefined);
  });
}
/** Überwachung an die gemerkten Orte anpassen (höchstens 20, mehr erlaubt iOS nicht) */
export async function watchNear(): Promise<void> {
  if (!nearSupported) return;
  try {
    const all = Object.entries(read()).slice(0, 20);
    if (!all.length || !(await Location.getBackgroundPermissionsAsync()).granted) { if (await Location.hasStartedGeofencingAsync(TASK)) await Location.stopGeofencingAsync(TASK); return; }
    await Location.startGeofencingAsync(TASK, all.map(([identifier, p]) => ({ identifier, latitude: p.lat, longitude: p.lon, radius: 150, notifyOnEnter: true, notifyOnExit: false })));
  } catch { /* z. B. auf dem Mac nicht vorhanden */ }
}
export type NearResult = 'ok' | 'location' | 'always' | 'notify' | 'notfound';
/** Ort merken: aus einer Adresse oder „ich bin gerade hier“ */
export async function rememberPlace(store: { id: string; name: string }, address?: string): Promise<NearResult> {
  if (!(await Location.requestForegroundPermissionsAsync()).granted) return 'location';
  let at: { latitude: number; longitude: number } | undefined;
  if (address) at = (await Location.geocodeAsync(address).catch(() => []))[0];
  else at = (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High })).coords;
  if (!at) return 'notfound';
  if (!(await Location.requestBackgroundPermissionsAsync()).granted) return 'always';
  if (!(await ensureNotify())) return 'notify';
  safeSet(KEY, JSON.stringify({ ...read(), [store.id]: { name: store.name, lat: at.latitude, lon: at.longitude, label: address ?? L('Standort gemerkt', 'Location saved') } satisfies Place }));
  // Wer gerade im Laden steht, soll nicht sofort erinnert werden
  if (!address) safeSet(`kiepe.near.at.${store.id}`, String(Date.now()));
  await watchNear();
  return 'ok';
}
export async function forgetPlace(storeId: string) { const p = read(); delete p[storeId]; safeSet(KEY, JSON.stringify(p)); await watchNear(); }
