// Osta-PDFs im Browser lesen (pdf.js, nur bei Bedarf per import() geladen): Text mit Position, Aufzählungspunkte und das Titelfoto.
// Die eigentliche Auswertung steckt in shared/recipe/osta.ts.
import type * as Pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { looksLikeOsta, parseOsta, type OstaItem, type OstaPage } from '../../../shared/recipe/osta';
import type { ImportedRecipe } from '../../../shared/recipe/model';

type PdfjsModule = typeof Pdfjs;
type Box = [number, number, number, number]; // x0, y0, x1, y1 in PDF-Koordinaten
type Matrix = [number, number, number, number, number, number];

const MAX_PAGES = 12;
const MAX_BYTES = 25_000_000;

export interface ImageSpot { id: string; box: Box; visible: Box }
export interface PdfLayout { pages: OstaPage[]; /** größtes Bild auf Seite 1 (sichtbarer Ausschnitt) */ cover: ImageSpot | null }

const mul = (m: Matrix, c: Matrix): Matrix => [
  m[0] * c[0] + m[1] * c[2], m[0] * c[1] + m[1] * c[3],
  m[2] * c[0] + m[3] * c[2], m[2] * c[1] + m[3] * c[3],
  m[4] * c[0] + m[5] * c[2] + c[4], m[4] * c[1] + m[5] * c[3] + c[5],
];
const apply = (c: Matrix, x: number, y: number): [number, number] => [c[0] * x + c[2] * y + c[4], c[1] * x + c[3] * y + c[5]];
function boxOf(c: Matrix, b: Box): Box {
  const p = [apply(c, b[0], b[1]), apply(c, b[2], b[1]), apply(c, b[0], b[3]), apply(c, b[2], b[3])];
  const xs = p.map((q) => q[0]);
  const ys = p.map((q) => q[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}
const meet = (a: Box, b: Box): Box => [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])];
const area = (b: Box) => Math.max(0, b[2] - b[0]) * Math.max(0, b[3] - b[1]);
const HUGE: Box = [-1e9, -1e9, 1e9, 1e9];

/** Text, Aufzählungspunkte und Bilder einer Seite. */
async function readPage(page: Pdfjs.PDFPageProxy, OPS: PdfjsModule['OPS'], withImages: boolean): Promise<{ page: OstaPage; images: ImageSpot[] }> {
  const width = page.getViewport({ scale: 1 }).width;
  const items: OstaItem[] = [];
  const text = await page.getTextContent();
  for (const it of text.items) {
    if (!('str' in it) || !it.str.trim()) continue;
    items.push({ x: it.transform[4], y: it.transform[5], size: it.height || Math.hypot(it.transform[0], it.transform[1]), text: it.str });
  }

  const bullets: OstaPage['bullets'] = [];
  const images: ImageSpot[] = [];
  const list = await page.getOperatorList();
  let ctm: Matrix = [1, 0, 0, 1, 0, 0];
  let clip: Box = HUGE;
  let path: Box | null = null;
  const stack: Array<{ ctm: Matrix; clip: Box }> = [];
  for (let i = 0; i < list.fnArray.length; i++) {
    const fn = list.fnArray[i];
    const args = list.argsArray[i] as unknown[];
    if (fn === OPS.save) stack.push({ ctm, clip });
    else if (fn === OPS.restore) { const s = stack.pop(); if (s) ({ ctm, clip } = s); }
    else if (fn === OPS.transform) ctm = mul(args as unknown as Matrix, ctm);
    else if (fn === OPS.paintFormXObjectBegin) { stack.push({ ctm, clip }); if (Array.isArray(args[0])) ctm = mul(args[0] as Matrix, ctm); }
    else if (fn === OPS.paintFormXObjectEnd) { const s = stack.pop(); if (s) ({ ctm, clip } = s); }
    else if (fn === OPS.constructPath) {
      const mm = args[2] as ArrayLike<number> | undefined;
      path = mm && mm.length >= 4 && isFinite(mm[0]) ? [mm[0], mm[1], mm[2], mm[3]] : null;
      // kleine ausgefüllte Fläche = Aufzählungspunkt
      if ((args[0] === OPS.fill || args[0] === OPS.eoFill || args[0] === OPS.fillStroke) && path) {
        const b = boxOf(ctm, path);
        const w = b[2] - b[0];
        const h = b[3] - b[1];
        if (w > 0.5 && h > 0.5 && w < 9 && h < 9) bullets.push({ x: (b[0] + b[2]) / 2, y: (b[1] + b[3]) / 2 });
      }
    } else if (fn === OPS.clip || fn === OPS.eoClip) { if (path) clip = meet(clip, boxOf(ctm, path)); }
    else if (withImages && fn === OPS.paintImageXObject && typeof args[0] === 'string') {
      const box = boxOf(ctm, [0, 0, 1, 1]);
      images.push({ id: args[0], box, visible: meet(box, clip) });
    }
  }
  return { page: { width, items, bullets }, images };
}

/** Alle Seiten eines PDFs lesen (für die Auswertung genügt der Text; Bilder nur von Seite 1). */
export async function readLayout(doc: Pdfjs.PDFDocumentProxy, OPS: PdfjsModule['OPS']): Promise<PdfLayout & { firstPage: Pdfjs.PDFPageProxy }> {
  const pages: OstaPage[] = [];
  let cover: ImageSpot | null = null;
  let firstPage!: Pdfjs.PDFPageProxy;
  for (let n = 1; n <= Math.min(doc.numPages, MAX_PAGES); n++) {
    const p = await doc.getPage(n);
    const r = await readPage(p, OPS, n === 1);
    pages.push(r.page);
    if (n === 1) {
      firstPage = p;
      // das größte sichtbare Bild (mindestens ~40 pt Kantenlänge) ist das Titelfoto, kleine sind Emojis
      cover = r.images.filter((x) => x.visible[2] - x.visible[0] >= 40 && x.visible[3] - x.visible[1] >= 40).sort((a, b) => area(b.visible) - area(a.visible))[0] ?? null;
    }
  }
  return { pages, cover, firstPage };
}

// ---------- Bild ----------
type RawImage = { width: number; height: number; kind?: number; data?: Uint8ClampedArray | Uint8Array; bitmap?: ImageBitmap };

function getObj(page: Pdfjs.PDFPageProxy, id: string): Promise<RawImage | null> {
  const store = id.startsWith('g_') ? page.commonObjs : page.objs;
  return new Promise((res) => {
    const t = setTimeout(() => res(null), 8000);
    try { store.get(id, (o: unknown) => { clearTimeout(t); res((o as RawImage) ?? null); }); } catch { clearTimeout(t); res(null); }
  });
}

function toCanvasSource(img: RawImage): CanvasImageSource | null {
  if (img.bitmap) return img.bitmap;
  if (!img.data) return null;
  const { width: w, height: h } = img;
  const rgba = new Uint8ClampedArray(w * h * 4);
  const d = img.data;
  if (img.kind === 3 && d.length >= w * h * 4) rgba.set(d.subarray(0, w * h * 4));
  else if (img.kind === 2 && d.length >= w * h * 3) { for (let i = 0, j = 0; i < w * h; i++, j += 3) { rgba[i * 4] = d[j]; rgba[i * 4 + 1] = d[j + 1]; rgba[i * 4 + 2] = d[j + 2]; rgba[i * 4 + 3] = 255; } }
  else if (img.kind === 1) {
    const rowBytes = (w + 7) >> 3;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const v = (d[y * rowBytes + (x >> 3)] >> (7 - (x & 7))) & 1 ? 255 : 0; const o = (y * w + x) * 4; rgba[o] = rgba[o + 1] = rgba[o + 2] = v; rgba[o + 3] = 255; }
  } else return null;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  c.getContext('2d')!.putImageData(new ImageData(rgba, w, h), 0, 0);
  return c;
}

const EDGE = 1400;
function exportJpeg(src: CanvasImageSource, sx: number, sy: number, sw: number, sh: number): string | null {
  if (sw < 8 || sh < 8) return null;
  const k = Math.min(1, EDGE / Math.max(sw, sh));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(sw * k)); c.height = Math.max(1, Math.round(sh * k));
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, sx, sy, sw, sh, 0, 0, c.width, c.height);
  const url = c.toDataURL('image/jpeg', 0.88);
  return url.startsWith('data:image/jpeg') ? url : null;
}

/** Titelfoto als JPEG-data-URL: eingebettetes Bild zuschneiden (wie im PDF sichtbar), sonst Seite rendern und den Bereich ausschneiden. */
export async function extractCover(page: Pdfjs.PDFPageProxy, spot: ImageSpot): Promise<string | null> {
  const { box, visible } = spot;
  try {
    const img = await getObj(page, spot.id);
    const src = img && toCanvasSource(img);
    if (img && src) {
      const bw = box[2] - box[0];
      const bh = box[3] - box[1];
      const u0 = (visible[0] - box[0]) / bw;
      const u1 = (visible[2] - box[0]) / bw;
      const v0 = 1 - (visible[3] - box[1]) / bh; // Bild-Oberkante = oberer Rand der Box
      const v1 = 1 - (visible[1] - box[1]) / bh;
      const url = exportJpeg(src, u0 * img.width, v0 * img.height, (u1 - u0) * img.width, (v1 - v0) * img.height);
      if (url) return url;
    }
  } catch { /* weiter mit dem Rendern */ }
  try {
    const scale = 2;
    const vp = page.getViewport({ scale });
    const c = document.createElement('canvas');
    c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
    await page.render({ canvas: c, canvasContext: c.getContext('2d')!, viewport: vp } as never).promise;
    const h = vp.height;
    return exportJpeg(c, visible[0] * scale, h - visible[3] * scale, (visible[2] - visible[0]) * scale, (visible[3] - visible[1]) * scale);
  } catch { return null; }
}

// ---------- Einstieg ----------
let loaded: Promise<PdfjsModule> | null = null;
export async function loadPdfjs(): Promise<PdfjsModule> {
  loaded ??= (async () => {
    const [lib, worker] = await Promise.all([import('pdfjs-dist/legacy/build/pdf.min.mjs'), import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')]);
    (lib as PdfjsModule).GlobalWorkerOptions.workerSrc = (worker as { default: string }).default;
    return lib as PdfjsModule;
  })();
  loaded.catch(() => { loaded = null; });
  return loaded;
}

/** Liest ein PDF; liefert das Rezept, wenn es ein Osta-Export ist, sonst null (auch bei kaputten oder zu großen Dateien). */
export async function readOstaPdf(file: File): Promise<ImportedRecipe | null> {
  if (file.size > MAX_BYTES) return null;
  const data = new Uint8Array(await file.arrayBuffer());
  if (String.fromCharCode(...data.subarray(0, 5)) !== '%PDF-') return null;
  const pdfjs = await loadPdfjs();
  const task = pdfjs.getDocument({ data, verbosity: 0 });
  try {
    const doc = await task.promise;
    const layout = await readLayout(doc, pdfjs.OPS);
    if (!looksLikeOsta(layout.pages)) return null;
    const recipe = parseOsta(layout.pages, file.name.replace(/\.pdf$/i, ''));
    if (!recipe) return null;
    if (layout.cover) { const img = await extractCover(layout.firstPage, layout.cover); if (img) recipe.images = [img]; }
    return recipe;
  } finally { void task.destroy(); }
}
