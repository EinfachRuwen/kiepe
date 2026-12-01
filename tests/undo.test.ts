import { describe, it, expect } from 'vitest';
import { UndoStack, diffBefore, QUANTITY_MERGE_MS } from '../web/src/lib/undo';

const item = (id: string, name = id) => ({ id, name, catalogId: null, icon: null, category: null, spec: '', status: 'open' as const });

function memoryStorage() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), m };
}

describe('Mehrstufiges Rückgängig', () => {
  it('macht Schritte in umgekehrter Reihenfolge rückgängig, getrennt pro Liste', () => {
    const u = new UndoStack();
    u.push('a', { kind: 'status', item: item('1'), from: 'open' });
    u.push('a', { kind: 'delete', item: item('2') });
    u.push('b', { kind: 'edit', itemId: '3', name: 'Brot', before: { spec: '' } });
    expect(u.size('a')).toBe(2);
    expect(u.take('a')?.kind).toBe('delete');
    expect(u.take('a')?.kind).toBe('status');
    expect(u.take('a')).toBeUndefined();
    expect(u.size('b')).toBe(1);
  });

  it('begrenzt den Verlauf (älteste fallen heraus)', () => {
    const u = new UndoStack(20);
    for (let i = 0; i < 25; i++) u.push('a', { kind: 'status', item: item(String(i)), from: 'open' }, i * 10_000);
    expect(u.size('a')).toBe(20);
    const first = u.entries('a')[0];
    expect(first.kind === 'status' && first.item.id).toBe('5');
  });

  it('nimmt gezielt einen Eintrag heraus (Rückgängig im Hinweis)', () => {
    const u = new UndoStack();
    const e1 = u.push('a', { kind: 'status', item: item('1'), from: 'open' });
    u.push('a', { kind: 'status', item: item('2'), from: 'open' });
    expect(u.take('a', e1.id)?.id).toBe(e1.id);
    expect(u.size('a')).toBe(1);
    expect(u.take('a', e1.id)).toBeUndefined(); // schon rückgängig gemacht
  });

  it('fasst schnelle Stepper-Tipps auf denselben Artikel zu einem Schritt zusammen', () => {
    const u = new UndoStack();
    u.push('a', { kind: 'quantity', itemId: '1', name: 'Milch', before: { spec: '' }, after: '2' }, 1000);
    u.push('a', { kind: 'quantity', itemId: '1', name: 'Milch', before: { spec: '2' }, after: '3' }, 2000);
    expect(u.size('a')).toBe(1);
    const e = u.peek('a');
    expect(e?.kind === 'quantity' && e.before.spec).toBe('');
    // zurück auf den Ausgangswert: Eintrag verschwindet
    u.push('a', { kind: 'quantity', itemId: '1', name: 'Milch', before: { spec: '3' }, after: '' }, 3000);
    expect(u.size('a')).toBe(0);
    // später oder anderer Artikel: eigener Schritt
    u.push('a', { kind: 'quantity', itemId: '1', name: 'Milch', before: { spec: '' }, after: '2' }, 10_000);
    u.push('a', { kind: 'quantity', itemId: '1', name: 'Milch', before: { spec: '2' }, after: '3' }, 10_000 + QUANTITY_MERGE_MS + 1);
    u.push('a', { kind: 'quantity', itemId: '2', name: 'Eier', before: { spec: '' }, after: '2' }, 10_000 + QUANTITY_MERGE_MS + 2);
    expect(u.size('a')).toBe(3);
  });

  it('übersteht ein Neuladen des Tabs (sessionStorage)', () => {
    const st = memoryStorage();
    const u1 = new UndoStack(20, st);
    u1.push('a', { kind: 'delete', item: item('1', 'Käse') });
    const u2 = new UndoStack(20, st);
    expect(u2.peek('a')?.kind).toBe('delete');
    u2.clear();
    expect(st.m.size).toBe(0);
  });

  it('merkt sich nur geänderte Felder', () => {
    expect(diffBefore({ spec: '1 kg', name: 'Mehl', icon: null }, { spec: '2 kg', name: 'Mehl', icon: undefined })).toEqual({ spec: '1 kg' });
  });
});
