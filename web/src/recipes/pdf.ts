/**
 * Rezept-PDF im Kiepe-Stil: randloses Titelfoto, Vollkorn-Titel, Zutaten und Schritte in zwei Spalten,
 * Schrittnummern in Weidengrün, QR-Code zum Rezept. Mehrere Rezepte werden zum Kochbuch mit Titelblatt und Inhalt.
 * Wird nur bei Bedarf geladen (pdf-lib + fontkit sind groß).
 */
import { PDFDocument, rgb, type PDFFont, type PDFPage, type RGB } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import qrcode from 'qrcode-generator';
import { formatIngredient, parseIngredient } from '../../../shared/recipe/ingredient';
import { structureSteps, formatMinutes } from '../../../shared/recipe/steps';
import { NUTRITION_KEYS, hostName, totalTime, type RecipeData } from '../../../shared/recipe/model';
import { nutritionLabels, scaleFactor } from '../../../shared/recipe/export';
import type { UnitSystem } from '../../../shared/recipe/units';

export interface PdfRecipe extends RecipeData { image: string | null; link?: string | null }
export interface PdfOpts { servings?: number | null; system?: UnitSystem; lang: 'de' | 'en'; bookTitle?: string; instance?: string }

const A4: [number, number] = [595.28, 841.89];
const M = 46; // Rand
const C = {
  ink: rgb(0x22 / 255, 0x1c / 255, 0x15 / 255),
  ink2: rgb(0x5a / 255, 0x4f / 255, 0x42 / 255),
  ink3: rgb(0x7d / 255, 0x70 / 255, 0x60 / 255),
  accent: rgb(0x2f / 255, 0x6b / 255, 0x4f / 255),
  wicker: rgb(0xa9 / 255, 0x82 / 255, 0x4a / 255),
  line: rgb(0xdd / 255, 0xd3 / 255, 0xc1 / 255),
  paper: rgb(0xf3 / 255, 0xef / 255, 0xe6 / 255),
};

// ---------- Schriften mit Fallback je Zeichen ----------
interface Face { font: PDFFont; cps: Set<number> }
class Family {
  constructor(public faces: Face[]) {}
  private faceFor(cp: number): Face { return this.faces.find((f) => f.cps.has(cp)) ?? this.faces[0]; }
  runs(text: string): Array<{ face: Face; text: string }> {
    const out: Array<{ face: Face; text: string }> = [];
    for (const ch of text) {
      const cp = ch.codePointAt(0)!;
      const face = cp === 32 && out.length ? out[out.length - 1].face : this.faceFor(cp);
      const last = out[out.length - 1];
      if (last && last.face === face) last.text += ch; else out.push({ face, text: ch });
    }
    return out;
  }
  width(text: string, size: number): number {
    return this.runs(text).reduce((w, r) => w + safeWidth(r.face, r.text, size), 0);
  }
  draw(page: PDFPage, text: string, x: number, y: number, size: number, color: RGB): number {
    let cx = x;
    for (const r of this.runs(text)) {
      const t = clean(r.face, r.text);
      if (t) page.drawText(t, { x: cx, y, size, font: r.face.font, color });
      cx += safeWidth(r.face, r.text, size);
    }
    return cx - x;
  }
}
/** Zeichen, die keine Schrift kennt, durch Ähnliche ersetzen statt abzustürzen. */
function clean(face: Face, s: string): string {
  let out = '';
  for (const ch of s) {
    const cp = ch.codePointAt(0)!;
    if (face.cps.has(cp)) out += ch;
    else if (/\s/.test(ch)) out += ' ';
    else out += { '–': '-', '—': '-', '„': '"', '“': '"', '”': '"', '‚': "'", '‘': "'", '’': "'", '…': '...', '⅓': '1/3', '⅔': '2/3', '⅛': '1/8' }[ch] ?? '';
  }
  return out;
}
function safeWidth(face: Face, s: string, size: number): number {
  try { return face.font.widthOfTextAtSize(clean(face, s), size); } catch { return 0; }
}

async function loadFamily(doc: PDFDocument, names: string[]): Promise<Family> {
  const faces: Face[] = [];
  for (const n of names) {
    const buf = await fetch(`/fonts/pdf/${n}.woff`).then((r) => { if (!r.ok) throw new Error('font'); return r.arrayBuffer(); });
    const font = await doc.embedFont(buf, { subset: true });
    faces.push({ font, cps: new Set(font.getCharacterSet()) });
  }
  return new Family(faces);
}

function wrap(fam: Family, text: string, size: number, width: number): string[] {
  const lines: string[] = [];
  for (const para of text.split('\n')) {
    let line = '';
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const test = line ? `${line} ${word}` : word;
      if (fam.width(test, size) <= width) { line = test; continue; }
      if (line) lines.push(line);
      // sehr lange Wörter (Links) hart umbrechen
      let w = word;
      while (fam.width(w, size) > width && w.length > 1) {
        let cut = w.length - 1;
        while (cut > 1 && fam.width(w.slice(0, cut), size) > width) cut--;
        lines.push(w.slice(0, cut));
        w = w.slice(cut);
      }
      line = w;
    }
    lines.push(line);
  }
  return lines;
}

// ---------- Bilder ----------
/** Bild laden und auf das Seitenformat zuschneiden (JPEG, da pdf-lib kein WebP kann). */
async function coverJpeg(src: string, w: number, h: number): Promise<Uint8Array | null> {
  try {
    const blob = await fetch(src.startsWith('http') ? `/api/recipes/image-proxy?url=${encodeURIComponent(src)}` : src, { credentials: 'same-origin' }).then((r) => (r.ok ? r.blob() : null));
    if (!blob) return null;
    const bmp = await createImageBitmap(blob);
    const scale = 2.2; // ~160 dpi
    const cw = Math.round(w * scale);
    const ch = Math.round(h * scale);
    const canvas = document.createElement('canvas');
    canvas.width = cw;
    canvas.height = ch;
    const ctx = canvas.getContext('2d')!;
    const s = Math.max(cw / bmp.width, ch / bmp.height);
    const dw = bmp.width * s;
    const dh = bmp.height * s;
    ctx.drawImage(bmp, (cw - dw) / 2, (ch - dh) / 2, dw, dh);
    bmp.close();
    const out = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', 0.86));
    return out ? new Uint8Array(await out.arrayBuffer()) : null;
  } catch { return null; }
}

function drawQr(page: PDFPage, text: string, x: number, y: number, size: number) {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  const cell = size / n;
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) page.drawRectangle({ x: x + c * cell, y: y + size - (r + 1) * cell, width: cell + 0.02, height: cell + 0.02, color: C.ink });
}

const L = {
  de: { ingredients: 'Zutaten', steps: 'Zubereitung', notes: 'Notizen', nutrition: 'Nährwerte pro Portion', servings: 'Portionen', prep: 'Vorbereitung', cook: 'Kochen', total: 'Gesamt', yield: 'Ergibt', scan: 'Zum Kochen scannen', contents: 'Inhalt', recipes: 'Rezepte', page: 'Seite', source: 'Quelle' },
  en: { ingredients: 'Ingredients', steps: 'Method', notes: 'Notes', nutrition: 'Nutrition per serving', servings: 'Servings', prep: 'Prep', cook: 'Cook', total: 'Total', yield: 'Makes', scan: 'Scan to cook', contents: 'Contents', recipes: 'recipes', page: 'Page', source: 'Source' },
};

interface Fonts { title: Family; italic: Family; body: Family; bold: Family }

// ---------- Ein Rezept setzen ----------
async function layoutRecipe(doc: PDFDocument, f: Fonts, r: PdfRecipe, o: PdfOpts, footer: string): Promise<number> {
  const l = L[o.lang];
  const [W, H] = A4;
  const pages: PDFPage[] = [];
  const newPage = () => { const p = doc.addPage(A4); pages.push(p); return p; };
  let page = newPage();
  let y = H - M;

  // Titelfoto randlos
  if (r.image) {
    const bandH = 300;
    const jpg = await coverJpeg(r.image, W, bandH);
    if (jpg) {
      const img = await doc.embedJpg(jpg);
      page.drawImage(img, { x: 0, y: H - bandH, width: W, height: bandH });
      y = H - bandH - 34;
    }
  }
  // Augenbraue: Quelle in kleinen Versalien
  const eyebrow = (r.sourceName || hostName(r.sourceUrl) || o.bookTitle || '').toUpperCase();
  if (eyebrow) { f.bold.draw(page, spaced(eyebrow), M, y, 7.5, C.wicker); y -= 22; }
  // Titel
  const tSize = r.title.length > 48 ? 24 : r.title.length > 28 ? 28 : 32;
  for (const line of wrap(f.title, r.title, tSize, W - 2 * M)) { y -= tSize * 0.92; f.title.draw(page, line, M, y, tSize, C.ink); y -= tSize * 0.22; }
  y -= 6;
  if (r.description) {
    for (const line of wrap(f.italic, r.description, 11, W - 2 * M - 60).slice(0, 5)) { y -= 15; f.italic.draw(page, line, M, y, 11, C.ink2); }
    y -= 6;
  }
  // Faktenleiste zwischen zwei Haarlinien
  const factor = scaleFactor(r, o.servings);
  const servings = o.servings ?? r.servings;
  const facts: Array<[string, string]> = [];
  if (servings) facts.push([l.servings, String(servings)]);
  else if (r.yieldText) facts.push([l.yield, r.yieldText]);
  if (r.prepMin) facts.push([l.prep, formatMinutes(r.prepMin, o.lang)]);
  if (r.cookMin) facts.push([l.cook, formatMinutes(r.cookMin, o.lang)]);
  const tt = totalTime(r);
  if (tt && tt !== r.prepMin && tt !== r.cookMin) facts.push([l.total, formatMinutes(tt, o.lang)]);
  if (facts.length) {
    y -= 12;
    page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.6, color: C.line });
    let fx = M;
    for (const [k, v] of facts) {
      f.bold.draw(page, spaced(k.toUpperCase()), fx, y - 15, 6.5, C.ink3);
      f.title.draw(page, v, fx, y - 31, 13, C.ink);
      fx += Math.max(92, f.title.width(v, 13) + 28);
    }
    y -= 42;
    page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.6, color: C.line });
  }
  y -= 26;

  // Zwei Spalten, die unabhängig über Seiten fließen
  const gap = 26;
  const leftW = (W - 2 * M - gap) * 0.36;
  const rightX = M + leftW + gap;
  const rightW = W - M - rightX;
  const bottom = M + 30;
  const top0 = y;
  let pageL = 0;
  let pageR = 0;
  let yl = top0;
  let yr = top0;
  const pageAt = (i: number) => { while (pages.length <= i) newPage(); return pages[i]; };
  const topOf = (i: number) => (i === 0 ? top0 : H - M);

  const head = (p: PDFPage, text: string, x: number, yy: number) => { f.bold.draw(p, spaced(text.toUpperCase()), x, yy, 7.5, C.accent); };
  head(pageAt(0), l.ingredients, M, yl);
  head(pageAt(0), l.steps, rightX, yr);
  yl -= 20;
  yr -= 20;

  // Zutaten: Menge fett, Name normal, Zusatz grau
  for (const line of r.ingredients) {
    const ing = parseIngredient(line);
    if (ing.section) {
      if (yl - 30 < bottom) { pageL++; yl = topOf(pageL); }
      yl -= 8;
      f.title.draw(pageAt(pageL), ing.section, M, yl - 11, 11.5, C.ink);
      yl -= 20;
      continue;
    }
    const fm = formatIngredient(ing, { factor, system: o.system, lang: o.lang });
    const text = `${fm.name}${fm.note ? `, ${fm.note}` : ''}`;
    const qW = fm.quantity ? f.bold.width(fm.quantity, 9.5) + 5 : 0;
    const lines = wrap(f.body, text, 9.5, leftW - qW);
    const need = lines.length * 13 + 5;
    if (yl - need < bottom) { pageL++; yl = topOf(pageL); }
    const p = pageAt(pageL);
    if (fm.quantity) f.bold.draw(p, fm.quantity, M, yl - 10, 9.5, C.ink);
    lines.forEach((ln, i) => f.body.draw(p, ln, M + (i === 0 ? qW : 0), yl - 10 - i * 13, 9.5, i === 0 ? C.ink : C.ink2));
    yl -= need;
    p.drawLine({ start: { x: M, y: yl + 1.5 }, end: { x: M + leftW, y: yl + 1.5 }, thickness: 0.35, color: C.line });
  }

  // QR-Code unter den Zutaten
  const link = r.link ?? r.sourceUrl;
  if (link) {
    const qs = 62;
    if (yl - qs - 30 < bottom) { pageL++; yl = topOf(pageL); }
    yl -= 22;
    drawQr(pageAt(pageL), link, M, yl - qs, qs);
    f.body.draw(pageAt(pageL), l.scan, M + qs + 10, yl - qs / 2 - 3, 8, C.ink3);
    yl -= qs + 10;
  }

  // Schritte mit großen Nummern
  let lastSection: string | undefined;
  for (const s of structureSteps(r.steps)) {
    if (s.section && s.section !== lastSection) {
      if (yr - 34 < bottom) { pageR++; yr = topOf(pageR); }
      yr -= 6;
      f.title.draw(pageAt(pageR), s.section, rightX, yr - 12, 12.5, C.ink);
      yr -= 22;
      lastSection = s.section;
    }
    const numW = 26;
    const lines = wrap(f.body, s.text, 10.5, rightW - numW);
    const need = lines.length * 15 + 12;
    if (yr - need < bottom) { pageR++; yr = topOf(pageR); }
    const p = pageAt(pageR);
    f.title.draw(p, String(s.number), rightX, yr - 14, 17, C.accent);
    lines.forEach((ln, i) => f.body.draw(p, ln, rightX + numW, yr - 11 - i * 15, 10.5, C.ink));
    yr -= need;
  }

  // Notizen und Nährwerte über die volle Breite nach den Spalten
  let pi = Math.max(pageL, pageR);
  let yy = Math.min(pageL === pi ? yl : topOf(pi), pageR === pi ? yr : topOf(pi)) - 18;
  const block = (title: string, body: string[], bg: boolean) => {
    const lines = body.flatMap((b) => wrap(f.body, b, 9.5, W - 2 * M - 28));
    const need = lines.length * 13.5 + 40;
    if (yy - need < bottom) { pi++; pageAt(pi); yy = H - M; }
    const p = pageAt(pi);
    if (bg) p.drawRectangle({ x: M, y: yy - need + 8, width: W - 2 * M, height: need - 8, color: C.paper });
    f.bold.draw(p, spaced(title.toUpperCase()), M + 14, yy - 20, 7.5, C.accent);
    lines.forEach((ln, i) => f.body.draw(p, ln, M + 14, yy - 38 - i * 13.5, 9.5, C.ink));
    yy -= need + 10;
  };
  if (r.notes) block(l.notes, r.notes.split(/\n+/), true);
  const nl = nutritionLabels(o.lang);
  const nut = NUTRITION_KEYS.filter((k) => r.nutrition[k]).map((k) => `${nl[k]}: ${r.nutrition[k]}`);
  if (nut.length) block(l.nutrition, [nut.join('   ·   ')], false);

  // Fußzeile
  pages.forEach((p) => {
    p.drawLine({ start: { x: M, y: M - 6 }, end: { x: W - M, y: M - 6 }, thickness: 0.4, color: C.line });
    f.body.draw(p, footer, M, M - 20, 7.5, C.ink3);
    const src = r.sourceUrl ? hostName(r.sourceUrl) : '';
    if (src) { const w = f.body.width(src, 7.5); f.body.draw(p, src, W - M - w, M - 20, 7.5, C.ink3); }
  });
  return pages.length;
}

const spaced = (s: string) => s.split('').join(' ');

async function fonts(doc: PDFDocument): Promise<Fonts> {
  doc.registerFontkit(fontkit);
  const [title, italic, body, bold] = await Promise.all([
    loadFamily(doc, ['vollkorn-600-latin', 'vollkorn-600-latin-ext', 'vollkorn-600-cyrillic']),
    loadFamily(doc, ['vollkorn-400i-latin', 'vollkorn-400i-latin-ext', 'vollkorn-400i-cyrillic']),
    loadFamily(doc, ['grotesk-400-latin', 'grotesk-400-latin-ext', 'vollkorn-400i-cyrillic']),
    loadFamily(doc, ['grotesk-600-latin', 'grotesk-600-latin-ext', 'vollkorn-600-cyrillic']),
  ]);
  return { title, italic, body, bold };
}

export async function recipePdf(recipes: PdfRecipe[], o: PdfOpts): Promise<Blob> {
  const doc = await PDFDocument.create();
  const f = await fonts(doc);
  const l = L[o.lang];
  const [W, H] = A4;
  doc.setTitle(recipes.length === 1 ? recipes[0].title : o.bookTitle ?? l.recipes);
  doc.setCreator(o.instance ?? 'Kiepe');
  doc.setProducer('Kiepe');
  const date = new Date().toLocaleDateString(o.lang, { day: 'numeric', month: 'long', year: 'numeric' });
  if (recipes.length === 1) {
    await layoutRecipe(doc, f, recipes[0], o, `${o.instance ?? 'Kiepe'} · ${date}`);
  } else {
    // Titelblatt: Mosaik aus bis zu vier Fotos, darunter Titel
    const cover = doc.addPage(A4);
    const withImg = recipes.filter((r) => r.image).slice(0, 4);
    const cols = withImg.length >= 2 ? 2 : 1;
    const rows = withImg.length > 2 ? 2 : 1;
    const mh = 470;
    for (const [i, r] of withImg.entries()) {
      const cw = W / cols;
      const chh = mh / rows;
      const jpg = await coverJpeg(r.image!, cw, chh);
      if (!jpg) continue;
      const img = await doc.embedJpg(jpg);
      cover.drawImage(img, { x: (i % cols) * cw, y: H - (Math.floor(i / cols) + 1) * chh, width: cw, height: chh });
    }
    let y = withImg.length ? H - mh - 70 : H - 220;
    f.bold.draw(cover, spaced((o.instance ?? 'Kiepe').toUpperCase()), M, y + 28, 8, C.wicker);
    const title = o.bookTitle ?? (o.lang === 'de' ? 'Unsere Rezepte' : 'Our recipes');
    for (const line of wrap(f.title, title, 44, W - 2 * M)) { y -= 40; f.title.draw(cover, line, M, y, 44, C.ink); }
    f.italic.draw(cover, `${recipes.length} ${l.recipes} · ${date}`, M, y - 30, 13, C.ink2);
    // Inhaltsverzeichnis (Seitenzahlen nach dem Setzen)
    const tocPages = Math.ceil(recipes.length / 34);
    const toc = Array.from({ length: tocPages }, () => doc.addPage(A4));
    const starts: number[] = [];
    let pageNo = 1 + tocPages;
    for (const r of recipes) {
      starts.push(pageNo + 1);
      pageNo += await layoutRecipe(doc, f, r, o, `${title} · ${o.instance ?? 'Kiepe'}`);
    }
    recipes.forEach((r, i) => {
      const p = toc[Math.floor(i / 34)];
      const row = i % 34;
      if (row === 0) f.bold.draw(p, spaced(l.contents.toUpperCase()), M, H - M - 10, 8, C.accent);
      const yy = H - M - 44 - row * 20;
      const t = wrap(f.body, r.title, 11, W - 2 * M - 50)[0];
      f.body.draw(p, t, M, yy, 11, C.ink);
      const n = String(starts[i]);
      f.title.draw(p, n, W - M - f.title.width(n, 11), yy, 11, C.ink2);
      const tw = f.body.width(t, 11);
      const dotsX = M + tw + 8;
      const dotsEnd = W - M - f.title.width(n, 11) - 8;
      for (let x = dotsX; x < dotsEnd; x += 5) p.drawCircle({ x, y: yy + 3, size: 0.45, color: C.line });
    });
    // Seitenzahlen
    doc.getPages().forEach((p, i) => { if (i > 0) { const s = String(i + 1); f.body.draw(p, s, (W - f.body.width(s, 7.5)) / 2, 18, 7.5, C.ink3); } });
  }
  const bytes = await doc.save();
  return new Blob([bytes as unknown as ArrayBuffer], { type: 'application/pdf' });
}
