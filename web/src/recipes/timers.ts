// Küchentimer: mehrere gleichzeitig, überleben Neuladen und Seitenwechsel, klingeln per Ton, Vibration und Mitteilung.
import { useEffect, useState } from 'preact/hooks';
import { rt } from './i18n';

export interface KitchenTimer {
  id: string;
  label: string;
  /** Rezept, aus dem der Timer stammt (für „zurück zum Schritt“) */
  recipeId?: string;
  step?: number;
  total: number;
  /** Ende in ms (läuft) */
  endsAt: number | null;
  /** Restzeit in ms (pausiert) */
  remaining: number | null;
  /** abgelaufen und noch nicht bestätigt */
  ringing: boolean;
}

const KEY = 'kiepe.timers';
let timers: KitchenTimer[] = (() => { try { return JSON.parse(localStorage.getItem(KEY) ?? '[]'); } catch { return []; } })();
const subs = new Set<() => void>();
let tick: number | null = null;

function save() {
  try { localStorage.setItem(KEY, JSON.stringify(timers)); } catch { /* egal */ }
  subs.forEach((s) => s());
  schedule();
}

export function remainingMs(t: KitchenTimer, now = Date.now()): number {
  if (t.endsAt !== null) return Math.max(0, t.endsAt - now);
  return t.remaining ?? 0;
}

function check() {
  const now = Date.now();
  let changed = false;
  for (const t of timers) {
    if (t.endsAt !== null && t.endsAt <= now && !t.ringing) {
      t.ringing = true;
      t.remaining = 0;
      t.endsAt = null;
      changed = true;
      ring(t);
    }
  }
  if (changed) save();
  else subs.forEach((s) => s());
  if (timers.some((t) => t.ringing)) beep();
}

function schedule() {
  const active = timers.some((t) => t.endsAt !== null || t.ringing);
  if (active && tick === null) tick = window.setInterval(check, 500);
  if (!active && tick !== null) { clearInterval(tick); tick = null; }
}
if (typeof window !== 'undefined') {
  schedule();
  window.addEventListener('storage', (e) => { if (e.key === KEY) { try { timers = JSON.parse(e.newValue ?? '[]'); } catch { /* egal */ } subs.forEach((s) => s()); schedule(); } });
}

export function startTimer(seconds: number, label: string, extra: { recipeId?: string; step?: number } = {}): KitchenTimer {
  unlockAudio();
  const t: KitchenTimer = { id: Math.random().toString(36).slice(2, 10), label, total: seconds * 1000, endsAt: Date.now() + seconds * 1000, remaining: null, ringing: false, ...extra };
  timers = [...timers, t];
  save();
  askNotify();
  return t;
}
export function pauseTimer(id: string) {
  timers = timers.map((t) => (t.id === id && t.endsAt !== null ? { ...t, remaining: remainingMs(t), endsAt: null } : t));
  save();
}
export function resumeTimer(id: string) {
  timers = timers.map((t) => (t.id === id && t.endsAt === null && !t.ringing ? { ...t, endsAt: Date.now() + (t.remaining ?? 0), remaining: null } : t));
  save();
}
export function addTime(id: string, seconds: number) {
  timers = timers.map((t) => {
    if (t.id !== id) return t;
    if (t.ringing) return { ...t, ringing: false, endsAt: Date.now() + seconds * 1000, remaining: null, total: t.total + seconds * 1000 };
    if (t.endsAt !== null) return { ...t, endsAt: t.endsAt + seconds * 1000, total: t.total + seconds * 1000 };
    return { ...t, remaining: (t.remaining ?? 0) + seconds * 1000, total: t.total + seconds * 1000 };
  });
  save();
}
export function removeTimer(id: string) {
  timers = timers.filter((t) => t.id !== id);
  save();
}
export function useTimers(): KitchenTimer[] {
  const [, force] = useState(0);
  useEffect(() => { const f = () => force((n) => n + 1); subs.add(f); return () => { subs.delete(f); }; }, []);
  return timers;
}

// ---------- Klingeln ----------
let audio: AudioContext | null = null;
let lastBeep = 0;
/** Muss bei einer Nutzeraktion passieren, sonst sperren Browser den Ton. */
export function unlockAudio() {
  try {
    audio ??= new (window.AudioContext || (window as any).webkitAudioContext)();
    if (audio.state === 'suspended') void audio.resume();
  } catch { /* ohne Ton */ }
}
function beep() {
  const now = Date.now();
  if (now - lastBeep < 1400 || !audio) return;
  lastBeep = now;
  const t0 = audio.currentTime;
  // drei kurze, warme Töne – eher Eieruhr als Alarmanlage
  [0, 0.18, 0.36].forEach((d, i) => {
    const o = audio!.createOscillator();
    const g = audio!.createGain();
    o.type = 'triangle';
    o.frequency.value = i === 2 ? 1046 : 880;
    g.gain.setValueAtTime(0.0001, t0 + d);
    g.gain.exponentialRampToValueAtTime(0.35, t0 + d + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + d + 0.16);
    o.connect(g).connect(audio!.destination);
    o.start(t0 + d);
    o.stop(t0 + d + 0.18);
  });
  try { navigator.vibrate?.([200, 100, 200]); } catch { /* egal */ }
}
function ring(t: KitchenTimer) {
  beep();
  try {
    if ('Notification' in window && Notification.permission === 'granted' && document.visibilityState !== 'visible') {
      new Notification(t.label, { body: rt('timer.done'), tag: `timer-${t.id}`, requireInteraction: true } as NotificationOptions);
    }
  } catch { /* egal */ }
}
function askNotify() {
  try { if ('Notification' in window && Notification.permission === 'default') void Notification.requestPermission(); } catch { /* egal */ }
}
