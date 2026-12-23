// Küchentimer der App: gleiche Schnittstelle wie web/src/recipes/timers.ts. Klingeln übernimmt eine geplante
// Mitteilung des Systems, darum läutet es auch bei gesperrtem Handy oder geschlossener App.
import { useEffect, useState } from 'react';
import { safeJson, safeSet } from '@web/lib/storage';
import { rt } from '@web/recipes/i18n';
import { onResume } from './online';
import { alarm } from '@/features/alarm';

export interface KitchenTimer {
  id: string; label: string; recipeId?: string; step?: number; total: number;
  endsAt: number | null; remaining: number | null; ringing: boolean;
}
const KEY = 'kiepe.timers';
let timers = safeJson<KitchenTimer[]>(KEY, []);
const subs = new Set<() => void>();
let tick: ReturnType<typeof setInterval> | null = null;

export function remainingMs(t: KitchenTimer, now = Date.now()): number { return t.endsAt !== null ? Math.max(0, t.endsAt - now) : t.remaining ?? 0; }

function save() {
  safeSet(KEY, JSON.stringify(timers));
  subs.forEach((s) => s());
  run();
  alarm.activity(timers);
}
function check() {
  const now = Date.now();
  const due = timers.filter((t) => t.endsAt !== null && t.endsAt <= now);
  if (due.length) { timers = timers.map((t) => (due.includes(t) ? { ...t, ringing: true, endsAt: null, remaining: 0 } : t)); save(); }
  alarm.ring(timers.some((t) => t.ringing));
}
function run() {
  const active = timers.some((t) => t.endsAt !== null || t.ringing);
  if (active && !tick) tick = setInterval(check, 500);
  if (!active && tick) { clearInterval(tick); tick = null; }
  if (!timers.some((t) => t.ringing)) alarm.ring(false);
}
run();
onResume(() => { if (timers.length) check(); });

const update = (id: string, fn: (t: KitchenTimer) => KitchenTimer) => {
  timers = timers.map((t) => (t.id === id ? fn(t) : t));
  const t = timers.find((x) => x.id === id);
  if (t) { if (t.endsAt) void alarm.schedule(t, rt('timer.done')); else void alarm.cancel(id); }
  save();
};
export function startTimer(seconds: number, label: string, extra: { recipeId?: string; step?: number } = {}): KitchenTimer {
  const t: KitchenTimer = { id: Math.random().toString(36).slice(2, 10), label, total: seconds * 1000, endsAt: Date.now() + seconds * 1000, remaining: null, ringing: false, ...extra };
  timers = [...timers, t];
  void alarm.schedule(t, rt('timer.done'));
  save();
  return t;
}
export const pauseTimer = (id: string) => update(id, (t) => (t.endsAt !== null ? { ...t, remaining: remainingMs(t), endsAt: null } : t));
export const resumeTimer = (id: string) => update(id, (t) => (t.endsAt === null && !t.ringing ? { ...t, endsAt: Date.now() + (t.remaining ?? 0), remaining: null } : t));
export const addTime = (id: string, seconds: number) => update(id, (t) => {
  const ms = seconds * 1000;
  if (t.ringing) return { ...t, ringing: false, endsAt: Date.now() + ms, remaining: null, total: t.total + ms };
  if (t.endsAt !== null) return { ...t, endsAt: t.endsAt + ms, total: t.total + ms };
  return { ...t, remaining: (t.remaining ?? 0) + ms, total: t.total + ms };
});
export function removeTimer(id: string) { timers = timers.filter((t) => t.id !== id); void alarm.cancel(id); save(); }
export const getTimers = () => timers;
export function useTimers(): KitchenTimer[] {
  const [, force] = useState(0);
  useEffect(() => {
    const f = () => force((n) => n + 1);
    subs.add(f);
    // Restzeit zählt sichtbar mit
    const i = setInterval(() => { if (timers.some((t) => t.endsAt !== null)) f(); }, 500);
    return () => { subs.delete(f); clearInterval(i); };
  }, []);
  return timers;
}
export function unlockAudio() { /* nur im Browser nötig */ }
