/**
 * Kleiner ZIP-Leser ohne Abhängigkeiten (Browser und Node ≥ 22): liest das Inhaltsverzeichnis vom Dateiende und entpackt
 * Einträge einzeln per DecompressionStream. So lassen sich auch große Exporte (mehrere hundert MB) lesen, ohne sie ganz
 * in den Speicher zu laden.
 */
import { inflate } from './inflate';

/** Das bisschen Blob, das hier gebraucht wird: Datei im Browser oder Bytes im Speicher. */
export interface Sliceable { size: number; slice(start?: number, end?: number): Sliceable; arrayBuffer(): Promise<ArrayBuffer> }
export const inMemory = (b: Uint8Array): Sliceable => ({ size: b.length, slice: (a = 0, e = b.length) => inMemory(b.subarray(a, e)), arrayBuffer: async () => b.slice().buffer as ArrayBuffer });

export interface ZipEntry { name: string; size: number; compressedSize: number; method: number; offset: number }

async function bytes(blob: Sliceable, start: number, end: number): Promise<DataView> {
  return new DataView(await blob.slice(start, end).arrayBuffer());
}

export async function listZip(blob: Sliceable): Promise<ZipEntry[]> {
  const tailLen = Math.min(blob.size, 65_557);
  const tail = await bytes(blob, blob.size - tailLen, blob.size);
  let eocd = -1;
  for (let i = tail.byteLength - 22; i >= 0; i--) if (tail.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('not_zip');
  let count = tail.getUint16(eocd + 10, true);
  let cdSize = tail.getUint32(eocd + 12, true);
  let cdOffset = tail.getUint32(eocd + 16, true);
  // ZIP64: Werte stehen im ZIP64-Endverzeichnis
  if (cdOffset === 0xffffffff || count === 0xffff) {
    const loc = eocd - 20;
    if (loc >= 0 && tail.getUint32(loc, true) === 0x07064b50) {
      const z64 = Number(tail.getBigUint64(loc + 8, true));
      const rec = await bytes(blob, z64, z64 + 56);
      count = Number(rec.getBigUint64(32, true));
      cdSize = Number(rec.getBigUint64(40, true));
      cdOffset = Number(rec.getBigUint64(48, true));
    }
  }
  const cd = await bytes(blob, cdOffset, cdOffset + cdSize);
  const out: ZipEntry[] = [];
  const dec = new TextDecoder();
  let p = 0;
  for (let n = 0; n < count && p + 46 <= cd.byteLength; n++) {
    if (cd.getUint32(p, true) !== 0x02014b50) break;
    const flags = cd.getUint16(p + 8, true);
    const method = cd.getUint16(p + 10, true);
    let compressedSize = cd.getUint32(p + 20, true);
    let size = cd.getUint32(p + 24, true);
    const nameLen = cd.getUint16(p + 28, true);
    const extraLen = cd.getUint16(p + 30, true);
    const commentLen = cd.getUint16(p + 32, true);
    let offset = cd.getUint32(p + 42, true);
    const nameBytes = new Uint8Array(cd.buffer, cd.byteOffset + p + 46, nameLen);
    const name = (flags & 0x800) ? dec.decode(nameBytes) : decodeCp437OrUtf8(nameBytes);
    // ZIP64-Zusatzfeld
    let e = p + 46 + nameLen;
    const eEnd = e + extraLen;
    while (e + 4 <= eEnd) {
      const id = cd.getUint16(e, true);
      const len = cd.getUint16(e + 2, true);
      if (id === 0x0001) {
        let q = e + 4;
        if (size === 0xffffffff) { size = Number(cd.getBigUint64(q, true)); q += 8; }
        if (compressedSize === 0xffffffff) { compressedSize = Number(cd.getBigUint64(q, true)); q += 8; }
        if (offset === 0xffffffff) { offset = Number(cd.getBigUint64(q, true)); }
      }
      e += 4 + len;
    }
    if (!name.endsWith('/')) out.push({ name, size, compressedSize, method, offset });
    p = eEnd + commentLen;
  }
  return out;
}

function decodeCp437OrUtf8(b: Uint8Array): string {
  try { return new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(b); } catch { return new TextDecoder('latin1').decode(b); }
}

export async function readEntry(blob: Sliceable, e: ZipEntry): Promise<Uint8Array> {
  const h = await bytes(blob, e.offset, e.offset + 30);
  if (h.getUint32(0, true) !== 0x04034b50) throw new Error('bad_entry');
  const start = e.offset + 30 + h.getUint16(26, true) + h.getUint16(28, true);
  const data = blob.slice(start, start + e.compressedSize);
  if (e.method === 0) return new Uint8Array(await data.arrayBuffer());
  if (e.method === 8) return inflate(new Uint8Array(await data.arrayBuffer()), 'deflate-raw');
  throw new Error('unsupported_compression');
}

export async function gunzip(data: Uint8Array): Promise<Uint8Array> {
  return inflate(data, 'gzip');
}

export const isGzip = (b: Uint8Array) => b.length > 2 && b[0] === 0x1f && b[1] === 0x8b;
export const isZip = (b: Uint8Array) => b.length > 4 && b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04;
