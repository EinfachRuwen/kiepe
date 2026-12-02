import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTapGuard } from '../web/src/lib/tapguard';

// Reproduziert den Fehler „Artikel öffnet sich beim Scrollen": Der Browser feuert beim
// Starten einer Wischgeste pointercancel bzw. der Finger bewegt sich weit. In beiden
// Fällen darf danach weder der Long-Press feuern noch der Klick als Tippen durchgehen.

describe('TapGuard', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('lässt ein normales Antippen durch', () => {
    const onLong = vi.fn();
    const g = createTapGuard(onLong);
    g.down(100, 200);
    vi.advanceTimersByTime(80);
    g.up();
    expect(onLong).not.toHaveBeenCalled();
    expect(g.wasLong()).toBe(false);
    expect(g.wasMoved()).toBe(false);
  });

  it('löst bei ruhigem langem Drücken weiterhin den Long-Press aus', () => {
    const onLong = vi.fn();
    const g = createTapGuard(onLong);
    g.down(100, 200);
    vi.advanceTimersByTime(500);
    expect(onLong).toHaveBeenCalledTimes(1);
    expect(g.wasLong()).toBe(true);
    g.up();
  });

  it('stoppt den Long-Press bei pointercancel (Scroll-Start auf dem Handy)', () => {
    const onLong = vi.fn();
    const g = createTapGuard(onLong);
    g.down(100, 200);
    vi.advanceTimersByTime(100); // Finger liegt schon 100 ms auf der Kachel
    g.cancel(); // Browser übernimmt das Scrollen
    vi.advanceTimersByTime(1000);
    expect(onLong).not.toHaveBeenCalled();
    expect(g.wasLong()).toBe(false);
  });

  it('stoppt den Long-Press bei Bewegung über der Schwelle (Wischen)', () => {
    const onLong = vi.fn();
    const g = createTapGuard(onLong);
    g.down(100, 200);
    g.move(100, 220); // 20 px: Wischen
    vi.advanceTimersByTime(1000);
    expect(onLong).not.toHaveBeenCalled();
    expect(g.wasMoved()).toBe(true); // Klick danach muss gesperrt werden
  });

  it('ignoriert kleines Zittern unter der Schwelle', () => {
    const onLong = vi.fn();
    const g = createTapGuard(onLong);
    g.down(100, 200);
    g.move(103, 205); // 5 px: normaler Finger-Jitter
    vi.advanceTimersByTime(500);
    expect(onLong).toHaveBeenCalledTimes(1);
    expect(g.wasMoved()).toBe(false);
  });

  it('setzt sich beim nächsten Kontakt sauber zurück', () => {
    const onLong = vi.fn();
    const g = createTapGuard(onLong);
    g.down(100, 200);
    g.move(100, 230);
    g.up();
    expect(g.wasMoved()).toBe(true);
    g.down(100, 200); // neuer Kontakt: ruhiges Tippen
    vi.advanceTimersByTime(50);
    g.up();
    expect(g.wasMoved()).toBe(false);
    expect(g.wasLong()).toBe(false);
    vi.advanceTimersByTime(1000);
    expect(onLong).not.toHaveBeenCalled();
  });

  it('Kontextmenü bleibt ein Long-Press (Desktop-Rechtsklick)', () => {
    const onLong = vi.fn();
    const g = createTapGuard(onLong);
    g.contextMenu();
    expect(onLong).toHaveBeenCalledTimes(1);
    expect(g.wasLong()).toBe(true);
  });
});
