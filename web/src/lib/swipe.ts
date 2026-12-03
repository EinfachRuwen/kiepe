// Wischgesten auf Zeilen (DESIGN.md §7): rechts = abhaken, links = Details.
// Pointer Events; die Entscheidungslogik ist rein und ohne DOM testbar. Zurück geht es mit der einen Kurve des Systems
// (ease-out, kein Überschwingen); bei „Bewegung reduzieren“ springt die Zeile ohne Animation zurück.

/** Anteil der Zeilenbreite, ab dem eine Wischgeste gilt */
export const SWIPE_THRESHOLD = 0.35;
/** Ab so vielen Pixeln wird entschieden, ob waagerecht gewischt oder senkrecht gescrollt wird */
export const SWIPE_SLOP = 10;

export type SwipeIntent = 'right' | 'left' | null;

/** Welche Aktion löst die Geste aus? Rechts über die Schwelle = abhaken, links = Details. */
export function swipeIntent(dx: number, width: number, threshold = SWIPE_THRESHOLD): SwipeIntent {
  if (!(width > 0)) return null;
  if (dx >= width * threshold) return 'right';
  if (dx <= -width * threshold) return 'left';
  return null;
}

/** 'h' = waagerechte Geste, 'v' = Scrollen (Geste ignorieren), null = noch offen */
export function swipeAxis(dx: number, dy: number, slop = SWIPE_SLOP): 'h' | 'v' | null {
  const ax = Math.abs(dx), ay = Math.abs(dy);
  if (ax < slop && ay < slop) return null;
  return ax > ay * 1.5 ? 'h' : 'v';
}

/** Versatz der Zeile: folgt dem Finger, bleibt aber innerhalb der Zeilenbreite (kein Überschwingen). */
export function swipeOffset(dx: number, width: number): number {
  return Math.max(-width, Math.min(width, dx));
}

export interface SwipeOptions {
  /** Das Element, das mitwandert */
  move: HTMLElement;
  onRight?: () => void;
  onLeft?: () => void;
}

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Hängt die Geste an eine Zeile. Gibt die Aufräumfunktion zurück. */
export function attachSwipe(root: HTMLElement, o: SwipeOptions): () => void {
  let id = -1, x0 = 0, y0 = 0, w = 1, axis: 'h' | 'v' | null = null, swiped = false;

  const reset = (animate: boolean) => {
    const m = o.move;
    if (animate && !reduced()) {
      m.style.transition = 'transform var(--dur-2) var(--ease)';
      m.style.transform = 'translateX(0)';
      const done = () => { m.style.transition = ''; m.style.transform = ''; };
      m.addEventListener('transitionend', done, { once: true });
      setTimeout(done, 300);
    } else { m.style.transition = ''; m.style.transform = ''; }
    root.classList.remove('is-swiping', 'swipe-right', 'swipe-left', 'swipe-armed');
  };

  const down = (e: PointerEvent) => {
    if (id !== -1 || (e.pointerType === 'mouse' && e.button !== 0)) return;
    if (e.pointerType === 'mouse') return; // Maus: Tippen und „…“-Knopf genügen
    id = e.pointerId; x0 = e.clientX; y0 = e.clientY; axis = null; swiped = false;
    w = root.getBoundingClientRect().width || 1;
    o.move.style.transition = '';
  };
  const move = (e: PointerEvent) => {
    if (e.pointerId !== id) return;
    const dx = e.clientX - x0, dy = e.clientY - y0;
    if (axis === null) {
      axis = swipeAxis(dx, dy);
      if (axis === 'h') { try { root.setPointerCapture(id); } catch { /* ignorieren */ } root.classList.add('is-swiping'); }
    }
    if (axis !== 'h') return;
    const off = swipeOffset(dx, w);
    o.move.style.transform = `translateX(${off}px)`;
    root.classList.toggle('swipe-right', off > 0);
    root.classList.toggle('swipe-left', off < 0);
    root.classList.toggle('swipe-armed', swipeIntent(off, w) !== null);
  };
  const end = (e: PointerEvent, cancelled: boolean) => {
    if (e.pointerId !== id) return;
    const dx = e.clientX - x0;
    const was = axis === 'h';
    id = -1; axis = null;
    if (!was) return;
    swiped = true;
    setTimeout(() => { swiped = false; }, 60);
    const intent = cancelled ? null : swipeIntent(swipeOffset(dx, w), w);
    reset(true);
    if (intent === 'right') o.onRight?.();
    else if (intent === 'left') o.onLeft?.();
  };
  const up = (e: PointerEvent) => end(e, false);
  const cancel = (e: PointerEvent) => end(e, true);
  // Nach einer Wischgeste darf der folgende Klick die Zeile nicht zusätzlich antippen
  const click = (e: Event) => { if (swiped) { e.stopPropagation(); e.preventDefault(); } };

  root.addEventListener('pointerdown', down);
  root.addEventListener('pointermove', move);
  root.addEventListener('pointerup', up);
  root.addEventListener('pointercancel', cancel);
  root.addEventListener('click', click, true);
  return () => {
    root.removeEventListener('pointerdown', down);
    root.removeEventListener('pointermove', move);
    root.removeEventListener('pointerup', up);
    root.removeEventListener('pointercancel', cancel);
    root.removeEventListener('click', click, true);
  };
}
