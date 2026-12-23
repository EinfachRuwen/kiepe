// Umsetzung von web/src/recipes/pdfassets.ts: Schriften und Bilder für das Rezept-PDF.
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { download } from './api';
import { readBytes, writeTemp } from './files';

const fonts = new Map<string, Promise<Uint8Array>>();
export function pdfFont(name: string): Promise<Uint8Array> {
  let f = fonts.get(name);
  if (!f) { f = download(`/fonts/pdf/${name}.woff`).then((r) => new Uint8Array(r.data)); f.catch(() => fonts.delete(name)); fonts.set(name, f); }
  return f;
}
let n = 0;
async function local(src: string): Promise<string> {
  const r = await download(src.startsWith('http') ? `/api/recipes/image-proxy?url=${encodeURIComponent(src)}` : src);
  return writeTemp(`pdf-${++n}.${r.type.split('/')[1]?.split(/[;+]/)[0] || 'img'}`, new Uint8Array(r.data), r.type);
}
export async function coverJpeg(src: string, w: number, h: number): Promise<Uint8Array | null> {
  try {
    const uri = await local(src);
    const probe = await ImageManipulator.manipulate(uri).renderAsync();
    const want = w / h;
    const width = Math.min(probe.width, probe.height * want);
    const height = width / want;
    const img = await ImageManipulator.manipulate(uri)
      .crop({ originX: Math.floor((probe.width - width) / 2), originY: Math.floor((probe.height - height) / 2), width: Math.floor(width), height: Math.floor(height) })
      .resize({ width: Math.round(Math.min(width, w * Math.min(3, 1700 / w))) }).renderAsync();
    return await readBytes((await img.saveAsync({ compress: 0.88, format: SaveFormat.JPEG })).uri);
  } catch { return null; }
}
export async function ingredientPng(id: string): Promise<Uint8Array | null> {
  try {
    const img = await ImageManipulator.manipulate(await local(`/ingredients/${id}.webp`)).resize({ width: 128 }).renderAsync();
    return await readBytes((await img.saveAsync({ format: SaveFormat.PNG })).uri);
  } catch { return null; }
}
