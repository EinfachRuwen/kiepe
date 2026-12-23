// Umsetzung von web/src/lib/imageIcon.ts und des Freistellens aus web/src/lib/aiimage.ts: Bild → Icon 256 × 256.
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import UPNG from 'upng-js';
import { removeBackground } from '@shared/imagebg';
import { readBytes, toBase64, writeTemp, type Upload } from './files';

export const ICON_PX = 256;
export interface IconUpload { svg?: string; base64?: string; mime?: string; preview: string; bytes: number }

export async function prepareIcon(file: Upload, cutout = false): Promise<IconUpload> {
  if (file.type === 'image/svg+xml' || /\.svg$/i.test(file.name ?? '')) {
    const svg = new TextDecoder().decode(await readBytes(file.uri));
    if (svg.length > 40000) throw new Error('SVG ist zu groß (höchstens 40 KB)');
    return { svg, preview: file.uri, bytes: svg.length };
  }
  const probe = await ImageManipulator.manipulate(file.uri).renderAsync();
  const size = probe.width >= probe.height ? { width: ICON_PX } : { height: ICON_PX };
  const small = await (await ImageManipulator.manipulate(file.uri).resize(size).renderAsync()).saveAsync({ format: SaveFormat.PNG });
  // Auf ein Quadrat mit durchsichtigem Rand setzen
  const png = UPNG.decode((await readBytes(small.uri)).slice().buffer);
  const src = new Uint8ClampedArray(UPNG.toRGBA8(png)[0]);
  if (cutout) removeBackground(src, png.width, png.height);
  const out = new Uint8ClampedArray(ICON_PX * ICON_PX * 4);
  const ox = Math.max(0, (ICON_PX - png.width) >> 1);
  const oy = Math.max(0, (ICON_PX - png.height) >> 1);
  for (let y = 0; y < Math.min(png.height, ICON_PX); y++) out.set(src.subarray(y * png.width * 4, (y * png.width + Math.min(png.width, ICON_PX)) * 4), ((y + oy) * ICON_PX + ox) * 4);
  // 256 Farben genügen für ein Icon und halten die Datei klein
  let bytes = new Uint8Array(UPNG.encode([out.buffer], ICON_PX, ICON_PX, 0));
  if (bytes.length > 60_000) bytes = new Uint8Array(UPNG.encode([out.buffer], ICON_PX, ICON_PX, 256));
  return { base64: toBase64(bytes), mime: 'image/png', preview: writeTemp(`icon-${Date.now()}.png`, bytes, 'image/png'), bytes: bytes.length };
}
