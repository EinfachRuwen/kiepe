import { describe, it, expect } from 'vitest';
import { safeHttpUrl, safeLinkUrl } from '../shared/safe-url';

describe('sichere Links', () => {
  it('lässt nur http(s) durch', () => {
    expect(safeHttpUrl('https://example.org/rezept')).toBe('https://example.org/rezept');
    expect(safeHttpUrl('javascript:alert(1)')).toBeNull();
    expect(safeHttpUrl('JaVaScRiPt:alert(1)')).toBeNull();
    expect(safeHttpUrl('data:text/html,<script>alert(1)</script>')).toBeNull();
    expect(safeHttpUrl('kaputt')).toBeNull();
    expect(safeHttpUrl(null)).toBeNull();
  });
  it('erlaubt in Texten zusätzlich mailto:, tel: und eigene Pfade', () => {
    expect(safeLinkUrl('mailto:kontakt@example.org')).toBe('mailto:kontakt@example.org');
    expect(safeLinkUrl('tel:+4930123')).toBe('tel:+4930123');
    expect(safeLinkUrl('/datenschutz')).toBe('/datenschutz');
    expect(safeLinkUrl('//evil.example')).toBeNull();
    expect(safeLinkUrl(' javascript:alert(1)')).toBeNull();
    expect(safeLinkUrl('vbscript:x')).toBeNull();
  });
});
