import { describe, it, expect } from 'vitest';
import { listToText } from '../web/src/lib/shareText';

const items = [
  { name: 'Milch', spec: '1 l', category: 'dairy', status: 'open', dueDate: null },
  { name: 'Äpfel', spec: '2 kg', category: 'produce', status: 'open', dueDate: null },
  { name: 'Bananen', spec: '', category: 'produce', status: 'open', dueDate: null },
  { name: 'Brot', spec: '', category: 'bakery', status: 'done', dueDate: null },
  { name: 'Filter', spec: '', category: 'household', status: 'open', dueDate: '2999-01-01' },
];
const names: Record<string, string> = { produce: 'Obst & Gemüse', dairy: 'Milchprodukte', other: 'Sonstiges' };
const base = { title: 'Einkauf', order: ['produce', 'dairy'], categoryName: (c: string) => names[c] ?? c, today: '2026-12-01' };

describe('Als Text teilen', () => {
  it('gruppiert offene Artikel nach Bereichen in Ladenreihenfolge, mit Mengen', () => {
    expect(listToText(items, { ...base, grouped: true })).toBe(
      'Einkauf (3)\n\nObst & Gemüse\n• Äpfel – 2 kg\n• Bananen\n\nMilchprodukte\n• Milch – 1 l',
    );
  });
  it('ohne Gruppierung alphabetisch, gekaufte und geplante Artikel fehlen', () => {
    expect(listToText(items, { ...base, grouped: false })).toBe('Einkauf (3)\n\n• Äpfel – 2 kg\n• Bananen\n• Milch – 1 l');
  });
  it('lässt die Überschrift weg, wenn alles in einem Bereich liegt', () => {
    expect(listToText(items.slice(1, 3), { ...base, grouped: true })).toBe('Einkauf (2)\n\n• Äpfel – 2 kg\n• Bananen');
  });
  it('leere Liste', () => {
    expect(listToText([], { ...base, grouped: true })).toBe('Einkauf (0)');
  });
});
