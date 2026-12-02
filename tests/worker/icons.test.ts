import { describe, it, expect } from 'vitest';
import { sanitizeSvg, sniffRaster, SVG_MAX_BYTES } from '../../worker/icons';

// PNG-Header bauen: Signatur + IHDR-Länge/Typ + Breite/Höhe (Big Endian an Offset 16/20)
function png(w: number, h: number): Uint8Array {
  const u = new Uint8Array(33);
  u.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  u.set([73, 72, 68, 82], 12); // 'IHDR'
  const v = new DataView(u.buffer);
  v.setUint32(16, w); v.setUint32(20, h);
  return u;
}
const webp = () => { const u = new Uint8Array(16); u.set([0x52, 0x49, 0x46, 0x46], 0); u.set([0x57, 0x45, 0x42, 0x50], 8); return u; };
const jpeg = () => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1]);

describe('sniffRaster', () => {
  it('erkennt WebP, PNG und JPEG an den Bytes', () => {
    expect(sniffRaster(webp())).toBe('image/webp');
    expect(sniffRaster(png(256, 256))).toBe('image/png');
    expect(sniffRaster(jpeg())).toBe('image/jpeg');
  });
  it('gibt null für fremde Bytes', () => {
    expect(sniffRaster(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]))).toBeNull();
  });
  it('lehnt zu kleine PNGs ab', () => {
    expect(() => sniffRaster(png(1, 1))).toThrowError(/16 und 1024/);
  });
  it('lehnt zu große PNGs ab', () => {
    expect(() => sniffRaster(png(2048, 2048))).toThrowError(/16 und 1024/);
  });
  it('lehnt unruhig breite PNGs ab', () => {
    expect(() => sniffRaster(png(1024, 64))).toThrowError(/quadratisch/);
  });
  it('akzeptiert leicht nicht-quadratische PNGs', () => {
    expect(sniffRaster(png(256, 200))).toBe('image/png');
  });
});

describe('sanitizeSvg', () => {
  const okSvg = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" fill="#3a7"/><path d="M6 12l4 4 8-8" stroke="#fff" fill="none"/></svg>';
  it('nimmt ein einfaches SVG und ergänzt xmlns', () => {
    const out = sanitizeSvg(okSvg);
    expect(out).toContain('xmlns="http://www.w3.org/2000/svg"');
    expect(out).toContain('<circle');
  });
  it('behält vorhandenes xmlns und erlaubt interne Verweise', () => {
    const s = '<svg xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="g"><stop offset="0" stop-color="#fff"/></linearGradient></defs><rect width="10" height="10" fill="url(#g)"/><use href="#g"/></svg>';
    expect(sanitizeSvg(s)).toBe(s);
  });
  it('entfernt eine XML-Deklaration', () => {
    expect(sanitizeSvg('<?xml version="1.0"?>' + okSvg)).not.toContain('<?xml');
  });
  it('lehnt script, foreignObject und image ab', () => {
    expect(() => sanitizeSvg('<svg><script>alert(1)</script></svg>')).toThrowError(/script/);
    expect(() => sanitizeSvg('<svg><foreignObject><p>x</p></foreignObject></svg>')).toThrowError(/foreignobject/);
    expect(() => sanitizeSvg('<svg><image href="#x"/></svg>')).toThrowError(/image/);
  });
  it('lehnt Ereignis-Attribute ab', () => {
    expect(() => sanitizeSvg('<svg onload="alert(1)"><circle r="1"/></svg>')).toThrowError(/Ereignis/);
  });
  it('lehnt externe Verweise ab', () => {
    expect(() => sanitizeSvg('<svg><use href="https://evil.example/x.svg#y"/></svg>')).toThrowError(/verweisen/);
    expect(() => sanitizeSvg('<svg><rect fill="url(https://evil.example/x)"/></svg>')).toThrowError(/verweisen/);
  });
  it('lehnt javascript und data URLs ab', () => {
    expect(() => sanitizeSvg('<svg><a href="javascript:alert(1)"><circle r="1"/></a></svg>')).toThrowError();
    expect(() => sanitizeSvg('<svg><use href="data:image/svg+xml,evil"/></svg>')).toThrowError();
  });
  it('lehnt Deklarationen und falsche Form ab', () => {
    expect(() => sanitizeSvg('<!DOCTYPE svg><svg><circle r="1"/></svg>')).toThrowError();
    expect(() => sanitizeSvg('<svg><!ENTITY x "y"><circle r="1"/></svg>')).toThrowError(/Deklaration/);
    expect(() => sanitizeSvg('<div>kein svg</div>')).toThrowError(/svg/);
  });
  it('lehnt übergroße SVGs ab', () => {
    const big = '<svg><g>' + '<path d="M0 0h1"/>'.repeat(Math.ceil(SVG_MAX_BYTES / 10)) + '</g></svg>';
    expect(() => sanitizeSvg(big)).toThrowError(/zu groß/);
  });
});
