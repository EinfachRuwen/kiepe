import { describe, expect, it } from 'vitest';
import { autoIcon, classifyIcon, displayIcon, type IconContext } from '../shared/iconrules';

// Katalog im Kleinen: "milch" hat heute das neue Icon "glass-of-milk", früher das Klassisch-Icon "milk".
const ctx = (over: Partial<IconContext> = {}): IconContext => ({
  catalogIcon: (id) => ({ milch: 'glass-of-milk', apfel: 'apples' } as Record<string, string>)[id],
  guess: (name) => (/zimt/i.test(name) ? 'cinnamon-roll' : 'basket'),
  classic: (i) => ({ 'glass-of-milk': 'milk', apples: 'apple', 'cinnamon-roll': 'bun' } as Record<string, string>)[i],
  ...over,
});
const mk = (o: Partial<Parameters<typeof classifyIcon>[0]>) => ({ name: 'Milch', catalogId: 'milch', icon: null as string | null, ...o });

describe('Icon-Regeln: von Hand gewählt bleibt, alles andere folgt dem Stil', () => {
  it('von Hand gewähltes Icon bleibt in jedem Stil unverändert', () => {
    const x = mk({ icon: 'hammer', iconManual: 1 });
    expect(classifyIcon(x, ctx())).toBe('manual');
    expect(displayIcon(x, ctx())).toBe('hammer');
  });
  it('automatisches Icon (Vermerk 0) folgt dem Katalog, auch wenn ein altes Icon gespeichert ist', () => {
    const x = mk({ icon: 'milk', iconManual: 0 });
    expect(displayIcon(x, ctx())).toBe('glass-of-milk');
  });
  it('wenn der Katalog sein Icon ändert, zieht ein automatischer Artikel mit', () => {
    const x = mk({ icon: 'glass-of-milk', iconManual: 0 });
    expect(displayIcon(x, ctx({ catalogIcon: () => 'carton' }))).toBe('carton');
  });
  it('Freitext-Artikel ohne catalogId: automatisch nach Namen, nicht am alten Icon hängen', () => {
    const x = { name: 'Zimtschnecken', catalogId: null, icon: 'bun', iconManual: 0 };
    expect(displayIcon(x, ctx())).toBe('cinnamon-roll');
  });
  it('Bestand ohne Vermerk: altes Klassisch-Icon des Katalogs gilt als automatisch', () => {
    expect(classifyIcon(mk({ icon: 'milk' }), ctx())).toBe('auto');
    expect(displayIcon(mk({ icon: 'milk' }), ctx())).toBe('glass-of-milk');
  });
  it('Bestand ohne Vermerk, Freitext mit altem Namens-Icon: automatisch', () => {
    expect(classifyIcon({ name: 'Zimtschnecken', catalogId: null, icon: 'bun' }, ctx())).toBe('auto');
  });
  it('Bestand ohne Vermerk und ohne Icon: automatisch', () => {
    expect(classifyIcon(mk({ icon: null }), ctx())).toBe('auto');
  });
  it('Bestand mit fremdem Icon: unsicher, wird aber einheitlich im aktuellen Stil gezeigt', () => {
    const x = mk({ icon: 'anchor' });
    expect(classifyIcon(x, ctx())).toBe('uncertain');
    expect(displayIcon(x, ctx())).toBe(autoIcon(x, ctx()));
  });
  it('eigene Bild-Icons (ci_) zählen als von Hand gewählt', () => {
    expect(classifyIcon(mk({ icon: 'ci_abc' }), ctx())).toBe('manual');
  });
  it('autoIcon: Katalog vor Namens-Treffer', () => {
    expect(autoIcon(mk({}), ctx())).toBe('glass-of-milk');
    expect(autoIcon({ name: 'Zimtschnecken', catalogId: 'unbekannt', icon: null }, ctx())).toBe('cinnamon-roll');
  });
});
