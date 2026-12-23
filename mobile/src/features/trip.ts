// Der laufende Einkauf auf dem Sperrbildschirm (iOS Live Activity). Wird in widgets.ts verdrahtet.
import { tripActivity } from './widgets';
export { onTripCheck } from '@/widgets/native';
export interface TripState { open: number; total: number; next: string; aisle: string }
let head: { list: string; store: string } | null = null;
let last: TripState | null = null;
export function startTrip(list: string, store: string) { head = { list, store }; }
export function updateTrip(s: TripState) { last = s; if (head) tripActivity(s.open ? { ...head, ...s } : null); }
export function endTrip() { if (head) tripActivity(null); head = null; last = null; }
export const currentTrip = () => (head && last ? { ...head, ...last } : null);
