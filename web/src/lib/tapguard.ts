// Tap oder Scroll? Trennt echtes Antippen von Wischgesten und langem Drücken.
// Hintergrund: Beim Scrollen auf dem Handy feuert der Browser pointercancel und der Finger
// bewegt sich weit. Beides muss den Long-Press-Timer stoppen und den anschließenden Klick
// sperren, sonst öffnet sich mitten beim Scrollen ein Artikel.

export interface TapGuardOptions {
  /** Zeit ab der ein Drücken als lang gilt (ms). */
  delay?: number;
  /** Bewegung ab der ein Kontakt als Wischen gilt (px). */
  slop?: number;
}

export interface TapGuard {
  down(x?: number, y?: number): void;
  move(x?: number, y?: number): void;
  up(): void;
  cancel(): void;
  /** Rechtsklick/Kontextmenü zählt als ausdrücklicher Long-Press. */
  contextMenu(): void;
  wasLong(): boolean;
  wasMoved(): boolean;
  destroy(): void;
}

export function createTapGuard(onLong: () => void, opts: TapGuardOptions = {}): TapGuard {
  const delay = opts.delay ?? 480;
  const slop = opts.slop ?? 12;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let startX = 0;
  let startY = 0;
  let active = false;
  let long = false;
  let moved = false;

  const stop = () => {
    if (timer !== undefined) { clearTimeout(timer); timer = undefined; }
    active = false;
  };

  return {
    down(x = 0, y = 0) {
      stop();
      long = false;
      moved = false;
      active = true;
      startX = x;
      startY = y;
      timer = setTimeout(() => {
        if (active) { long = true; active = false; onLong(); }
      }, delay);
    },
    move(x = 0, y = 0) {
      if (!active || moved) return;
      if (Math.hypot(x - startX, y - startY) > slop) { moved = true; stop(); }
    },
    up() { stop(); },
    cancel() { stop(); },
    contextMenu() { stop(); long = true; onLong(); },
    wasLong: () => long,
    wasMoved: () => moved,
    destroy: stop,
  };
}
