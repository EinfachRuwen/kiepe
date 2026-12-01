import { describe, it, expect } from 'vitest';
import { Matcher } from '../shared/matcher';
import { normalize, stem, damerauLevenshtein } from '../shared/normalize';
import { builtinCatalog } from '../shared/catalog';

const m = Matcher.fromCatalog(builtinCatalog);
const top = (q: string) => m.search(q, 5)[0]?.item.id;

describe('normalize', () => {
  it('faltet Umlaute und ß', () => {
    expect(normalize('Süßkartoffeln')).toBe('suesskartoffeln');
    expect(normalize('  Crème  fraîche! ')).toBe('creme fraiche');
  });
  it('stemmt Singular und Plural gleich', () => {
    expect(stem('tomaten')).toBe(stem('tomate'));
    expect(stem(normalize('Äpfel'))).toBe(stem('apfel'));
    expect(stem('kekse')).toBe(stem('keks'));
    expect(stem('berries')).toBe(stem('berry'));
  });
  it('berechnet Damerau-Levenshtein inkl. Vertauschung', () => {
    expect(damerauLevenshtein('milhc', 'milch')).toBe(1);
    expect(damerauLevenshtein('kaffe', 'kaffee')).toBe(1);
    expect(damerauLevenshtein('abc', 'xyz', 1)).toBeGreaterThan(1);
  });
});

describe('Matcher', () => {
  it('findet exakte Namen', () => {
    expect(top('Milch')).toBe('milch');
    expect(top('Brot')).toBe('brot');
  });
  it('findet regionale Synonyme', () => {
    expect(top('Semmel')).toBe('broetchen');
    expect(top('Schrippen')).toBe('broetchen');
    expect(top('Paradeiser')).toBe('tomaten');
    expect(top('Erdäpfel')).toBe('kartoffeln');
    expect(top('Rüebli')).toBe('karotten');
    expect(top('Topfen')).toBe('quark');
  });
  it('versteht Singular/Plural', () => {
    expect(top('Tomate')).toBe('tomaten');
    expect(top('Apfel')).toBe('aepfel');
    expect(top('Zwiebel')).toBe('zwiebeln');
    expect(top('Banane')).toBe('bananen');
  });
  it('toleriert Tippfehler', () => {
    expect(top('Milhc')).toBe('milch');
    expect(top('Kaffe')).toBe('kaffee');
    expect(top('Bananne')).toBe('bananen');
    expect(top('Zahnpaste')).toBe('zahnpasta');
    expect(top('Toilletenpapier')).toBe('toilettenpapier');
  });
  it('zerlegt Komposita', () => {
    expect(top('Dinkelvollkornbrot')).toBe('vollkornbrot');
    expect(m.best('Sonntagsbrötchen')?.item.id).toBe('broetchen');
    expect(m.best('Bergbauernmilch')?.item.id).toBe('milch');
  });
  it('schlägt beim Tippen passende Artikel vor', () => {
    const r = m.search('Kaf', 5).map((x) => x.item.id);
    expect(r).toContain('kaffee');
    expect(m.search('Zahn', 8).map((x) => x.item.id)).toContain('zahnpasta');
  });
  it('findet englische Namen', () => {
    expect(top('apples')).toBe('aepfel');
    expect(top('toilet paper')).toBe('toilettenpapier');
  });
  it('lernt aus Korrekturen', () => {
    const learned = new Matcher(builtinCatalog.items, { learned: { [normalize('Sprudel')]: 'stilles-wasser' } });
    expect(learned.search('Sprudel', 3)[0].item.id).toBe('stilles-wasser');
  });
  it('erkennt Icons für eigene Artikel', () => {
    expect(m.guessIcon('Bio-Heumilch')).toBe('glass-of-milk');
    expect(m.guessIcon('xyzqw')).toBe('basket');
  });
});
