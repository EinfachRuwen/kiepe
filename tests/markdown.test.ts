import { describe, it, expect } from 'vitest';
import { parseMarkdown, parseInline } from '../shared/markdown';

describe('Markdown für Impressum/Datenschutz', () => {
  it('erkennt Überschriften, Absätze, Listen und Trennlinien', () => {
    const b = parseMarkdown('# Impressum\n\nMax Muster  \nMusterweg 1\n\n- eins\n- **zwei**\n\n1. a\n2. b\n\n---');
    expect(b.map((x) => x.t)).toEqual(['h', 'p', 'ul', 'ol', 'hr']);
    expect((b[1] as any).c.some((i: any) => i.t === 'br')).toBe(true);
    expect((b[2] as any).items[1][0].t).toBe('strong');
  });
  it('zeigt rohes HTML nur als Text an', () => {
    const b = parseMarkdown('<script>alert(1)</script> <img src=x onerror=alert(1)>');
    expect(b).toEqual([{ t: 'p', c: [{ t: 'text', v: '<script>alert(1)</script> <img src=x onerror=alert(1)>' }] }]);
  });
  it('lässt nur sichere Link-Ziele zu', () => {
    expect(parseInline('[ok](https://example.org)')[0]).toEqual({ t: 'link', href: 'https://example.org/', c: [{ t: 'text', v: 'ok' }] });
    expect(parseInline('[mail](mailto:a@b.de)')[0]).toMatchObject({ t: 'link', href: 'mailto:a@b.de' });
    expect(parseInline('[böse](javascript:alert(1))')).toEqual([{ t: 'text', v: 'böse' }, { t: 'text', v: ')' }]);
    expect(parseInline('[x](data:text/html,hi)')).toEqual([{ t: 'text', v: 'x' }]);
    expect(parseInline('<https://example.org/a>')[0]).toMatchObject({ t: 'link', href: 'https://example.org/a' });
  });
  it('Hervorhebungen und Code', () => {
    expect(parseInline('*kursiv* und `code`')).toEqual([{ t: 'em', c: [{ t: 'text', v: 'kursiv' }] }, { t: 'text', v: ' und ' }, { t: 'code', v: 'code' }]);
  });
});
