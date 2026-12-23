// Dateien und Bilder: in der App immer eine Adresse auf dem Gerät (file://), keine Blobs.
import { Platform } from 'react-native';
import { Directory, File, Paths } from 'expo-file-system';

export interface Upload { uri: string; type: string; name?: string; width?: number; height?: number }
export const isUpload = (v: unknown): v is Upload => !!v && typeof v === 'object' && typeof (v as Upload).uri === 'string' && typeof (v as Upload).type === 'string';

const web = Platform.OS === 'web';

export async function readBytes(uri: string): Promise<Uint8Array> {
  if (web || !uri.startsWith('file:')) return new Uint8Array(await (await fetch(uri)).arrayBuffer());
  return new Uint8Array(await new File(uri).bytes());
}
export async function readUpload(u: Upload): Promise<{ data: Uint8Array; type: string }> { return { data: await readBytes(u.uri), type: u.type }; }

const CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
export function toBase64(u: Uint8Array): string {
  const native = (u as any).toBase64;
  if (typeof native === 'function') return native.call(u);
  const parts: string[] = [];
  for (let i = 0; i < u.length; i += 3) {
    const n = (u[i] << 16) | ((u[i + 1] ?? 0) << 8) | (u[i + 2] ?? 0);
    parts.push(CHARS[n >> 18] + CHARS[(n >> 12) & 63] + (i + 1 < u.length ? CHARS[(n >> 6) & 63] : '=') + (i + 2 < u.length ? CHARS[n & 63] : '='));
  }
  return parts.join('');
}
export function fromBase64(s: string): Uint8Array {
  const bin = atob(s);
  const u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return u;
}
export async function toDataUrl(u: Upload): Promise<string> { return `data:${u.type};base64,${toBase64(await readBytes(u.uri))}`; }

/** Schreibt in den Zwischenspeicher der App und gibt die Adresse zurück (im Browser eine Objekt-URL). */
export function writeTemp(name: string, data: Uint8Array | string, type = 'application/octet-stream'): string {
  if (web) return URL.createObjectURL(new Blob([data as BlobPart], { type }));
  const dir = new Directory(Paths.cache, 'kiepe');
  dir.create({ intermediates: true, idempotent: true });
  const f = new File(dir, name.replace(/[^\p{L}\p{N}._ -]+/gu, '').trim().slice(-80) || 'datei');
  if (f.exists) f.delete();
  f.create();
  f.write(data);
  return f.uri;
}
export function writeDataUrl(dataUrl: string, name: string): Upload {
  const m = dataUrl.match(/^data:([^;,]+)(;base64)?,([\s\S]*)$/);
  if (!m) throw new Error('Ungültige Daten');
  const bytes = m[2] ? fromBase64(m[3]) : new TextEncoder().encode(decodeURIComponent(m[3]));
  return { uri: writeTemp(name, bytes, m[1]), type: m[1], name };
}
const EXT: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', heic: 'image/heic', heif: 'image/heic', gif: 'image/gif', svg: 'image/svg+xml', pdf: 'application/pdf', json: 'application/json', txt: 'text/plain', md: 'text/markdown', html: 'text/html' };
export const typeOf = (name: string): string => EXT[name.split(/[?#]/)[0].split('.').pop()?.toLowerCase() ?? ''] ?? 'application/octet-stream';
