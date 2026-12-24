// Flüssige Bedienung: Ein Tipp darf nur das Geänderte neu zeichnen und nicht auf den Speicher warten.
import { Fragment, createElement as h, act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { LazyStorage } from '../src/platform/lazy-storage';
import { reuse } from '@web/lib/merge';

const disk = () => {
  const m = new Map<string, string>(); const log: string[] = [];
  return { m, log, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { log.push(k); m.set(k, v); }, removeItem: (k: string) => { log.push(`-${k}`); m.delete(k); }, clear: () => m.clear(), key: (i: number) => [...m.keys()][i] ?? null, get length() { return m.size; } };
};
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

test('Zwischenspeicher: sofort lesbar, geschrieben wird später und nur der letzte Stand', () => {
  const d = disk(); const s = new LazyStorage(d);
  for (let i = 0; i < 20; i++) s.setItem('kiepe.details', `v${i}`);
  expect(s.getItem('kiepe.details')).toBe('v19'); expect(d.log).toEqual([]);
  vi.advanceTimersByTime(1000);
  expect(d.log).toEqual(['kiepe.details']); expect(d.m.get('kiepe.details')).toBe('v19');
});
test('Wartende Änderungen und Anmeldung werden sofort gesichert', () => {
  const d = disk(); const s = new LazyStorage(d);
  s.setItem('kiepe.queue', '[1]'); s.setItem('kiepe.session', 'x');
  expect(d.log).toEqual(['kiepe.queue', 'kiepe.session']);
});
test('Beim Verlassen der App ist alles gesichert, auch Gelöschtes', () => {
  const d = disk(); d.m.set('weg', '1'); const s = new LazyStorage(d);
  s.setItem('a', '1'); s.removeItem('weg'); expect(s.getItem('weg')).toBeNull();
  s.flush();
  expect([...d.m]).toEqual([['a', '1']]);
  s.setItem('a', '1'); s.flush(); expect(d.log).toEqual(['a', '-weg']); // Gleiches nicht noch einmal
});
test('Ein voller Speicher hält die übrigen Werte nicht auf', () => {
  const d = disk(); const set = d.setItem; d.setItem = (k, v) => { if (k === 'groß') throw new Error('voll'); set(k, v); };
  const s = new LazyStorage(d); s.setItem('groß', '1'); s.setItem('b', '2');
  vi.advanceTimersByTime(1000); expect(d.m.get('b')).toBe('2');
});
test('Unveränderte Artikel behalten ihre Identität', () => {
  const old = [{ id: '1', n: 'a' }, { id: '2', n: 'b' }];
  expect(reuse(old, structuredClone(old))).toBe(old);
  const next = reuse(old, [{ id: '1', n: 'a' }, { id: '2', n: 'neu' }]);
  expect(next[0]).toBe(old[0]); expect(next[1]).toEqual({ id: '2', n: 'neu' });
  expect(reuse(old, [old[1], old[0]])).not.toBe(old); // andere Reihenfolge zählt als Änderung
});

test('Nur wer Geändertes zeigt, zeichnet neu; verdeckte Reiter holen es beim Öffnen nach', async () => {
  // Die Testbauteile zeichnen nichts, deshalb genügt ein leerer Behälter statt eines ganzen Browsers
  const none = () => undefined;
  const doc: any = { nodeType: 9, addEventListener: none, removeEventListener: none, activeElement: null };
  const box: any = { nodeType: 1, nodeName: 'DIV', tagName: 'DIV', namespaceURI: 'http://www.w3.org/1999/xhtml', ownerDocument: doc, addEventListener: none, removeEventListener: none, childNodes: [], textContent: '' };
  vi.stubGlobal('window', { document: doc, addEventListener: none, removeEventListener: none, HTMLIFrameElement: class {} }); vi.stubGlobal('document', doc); vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.resetModules();
  const s = await import('@web/store');
  s.leanStore();
  const n = { lists: 0, toasts: 0, hidden: 0, undo: 0 };
  let seen = -1, open = false; let wake = () => {};
  const Lists = () => { n.lists++; s.useStore((x) => x.lists); return null; };
  const Toasts = () => { n.toasts++; s.useStore((x) => x.toasts); return null; };
  const Undo = () => { n.undo++; s.useStore(() => s.undoCount('L')); return null; };
  const Hidden = () => { n.hidden++; seen = s.useStore((x) => x.queue); return null; };
  const gate = { active: () => open, onActive: (f: () => void) => { wake = f; return () => {}; } };
  const root = createRoot(box);
  await act(async () => { root.render(h(Fragment, null, h(Lists), h(Toasts), h(Undo), h(s.StoreGate.Provider, { value: gate }, h(Hidden)))); });
  const start = { ...n };
  await act(async () => { s.setState({ toasts: [{ id: 1, text: 'x' }] }); });
  expect(n).toEqual({ ...start, toasts: start.toasts + 1 });
  await act(async () => { s.recordUndo('L', { kind: 'bulk', ids: [] }); });
  expect(n).toEqual({ ...start, toasts: start.toasts + 1, undo: start.undo + 1 });
  await act(async () => { s.setState({ queue: 3 }); s.setState({ queue: 4 }); });
  expect(n.hidden).toBe(start.hidden);
  open = true; await act(async () => { wake(); });
  expect(n.hidden).toBe(start.hidden + 1); expect(seen).toBe(4);
  // Konto, Sprache und Katalog betreffen alle
  const before = { ...n }; await act(async () => { s.setState({ me: null }); });
  expect(n).toEqual({ lists: before.lists + 1, toasts: before.toasts + 1, undo: before.undo + 1, hidden: before.hidden + 1 });
  await act(async () => root.unmount());
});
