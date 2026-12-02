/**
 * Rezept-PDF im Kiepe-Stil, gesetzt wie eine Kochbuchseite:
 * randloses Titelfoto (oder ein ruhiger Kopf ohne Foto), Titel in Vollkorn, Kennzahlen zwischen Haarlinien,
 * links die Zutaten mit freigestellten Zutatenbildern auf getönter Spalte, rechts die Schritte mit großen Ziffern,
 * Notizen als dezente Box, Nährwerte als kleine Tabelle, Fußzeile mit Quelle, Seitenzahl und QR-Code.
 * Mehrere Rezepte werden zum Kochbuch mit Titelblatt und Inhaltsverzeichnis.
 * Wird nur bei Bedarf geladen (pdf-lib + fontkit sind groß).
 */
import { PDFDocument, rgb, setCharacterSpacing, type PDFFont, type PDFImage, type PDFPage, type RGB } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import qrcode from 'qrcode-generator';
import { formatIngredient, parseIngredient } from '../../../shared/recipe/ingredient';
import { structureSteps, formatMinutes } from '../../../shared/recipe/steps';
import { NUTRITION_KEYS, hostName, totalTime, type RecipeData } from '../../../shared/recipe/model';
import { nutritionLabels, scaleFactor } from '../../../shared/recipe/export';
import { makeIngredientImageMatcher } from '../../../shared/recipe/ingredient-image';
import type { UnitSystem } from '../../../shared/recipe/units';

export interface PdfRecipe extends RecipeData {
  image: string | null;
  /** Adresse für den QR-Code: öffentlicher Link oder, ohne den, die Originalquelle. */
  link?: string | null;
  /** true: `link` ist der öffentliche Kiepe-Link („Zum Kochen scannen“), sonst die Originalquelle. */
  linkPublic?: boolean;
}
export interface PdfOpts {
  servings?: number | null;
  system?: UnitSystem;
  lang: 'de' | 'en';
  bookTitle?: string;
  instance?: string;
  paper?: 'a4' | 'letter';
}

const PAPER: Record<'a4' | 'letter', [number, number]> = { a4: [595.28, 841.89], letter: [612, 792] };
const hex = (h: number) => rgb(((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255);
const C = {
  ink: hex(0x221c15),
  ink2: hex(0x5a4f42),
  ink3: hex(0x7d7060),
  accent: hex(0x2f6b4f),
  accentSoft: hex(0xdfeadf),
  wicker: hex(0xa9824a),
  line: hex(0xddd3c1),
  line2: hex(0xe7dfcf),
  paper: hex(0xf3efe6),
  panel: hex(0xf6f2e9),
  white: rgb(1, 1, 1),
};

const M = 48; // Seitenrand
const FOOT_LINE = 66; // Höhe der Fußlinie
const BOTTOM = 84; // unterste Textkante
const RUN_H = 52; // Platz für den Laufkopf auf Folgeseiten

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
  width(text: string, size: number, track = 0): number {
    return this.runs(text).reduce((w, r) => w + safeWidth(r.face, r.text, size), 0) + track * [...text].length;
  }
  draw(page: PDFPage, text: string, x: number, y: number, size: number, color: RGB, track = 0): number {
    let cx = x;
    if (track) page.pushOperators(setCharacterSpacing(track));
    for (const r of this.runs(text)) {
      const t = clean(r.face, r.text);
      if (t.trim()) page.drawText(t, { x: cx, y, size, font: r.face.font, color });
      cx += safeWidth(r.face, r.text, size) + track * [...r.text].length;
    }
    if (track) page.pushOperators(setCharacterSpacing(0));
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
    else out += { '–': '-', '—': '-', '„': '"', '“': '"', '”': '"', '‚': "'", '‘': "'", '’': "'", '…': '...', '⅓': '1/3', '⅔': '2/3', '⅛': '1/8', '•': '·' }[ch] ?? '';
  }
  return out;
}
function safeWidth(face: Face, s: string, size: number): number {
  try { return face.font.widthOfTextAtSize(clean(face, s), size); } catch { return 0; }
}

async function loadFamily(doc: PDFDocument, names: string[], features?: Record<string, boolean>): Promise<Family> {
  const faces: Face[] = [];
  for (const n of names) {
    const buf = await fetch(`/fonts/pdf/${n}.woff`).then((r) => { if (!r.ok) throw new Error('font'); return r.arrayBuffer(); });
    const font = await doc.embedFont(buf, { subset: true, features });
    faces.push({ font, cps: new Set(font.getCharacterSet()) });
  }
  return new Family(faces);
}

// ---------- Textsatz: Umbruch ohne Silbentrennung, ohne einzelne Wörter in der letzten Zeile ----------
interface Run { text: string; fam: Family; color: RGB }
interface Piece { text: string; fam: Family; color: RGB }
interface Tok { pieces: Piece[]; space: boolean }
type Line = Tok[];

const tokenWidth = (t: Tok, size: number) => t.pieces.reduce((w, p) => w + p.fam.width(p.text, size), 0);

function tokenize(runs: Run[]): Tok[] {
  const toks: Tok[] = [];
  let space = false;
  let open = false; // letztes Token ging am Ende eines Runs ohne Leerzeichen weiter
  for (const run of runs) {
    const parts = run.text.split(/([ \t\r\n]+)/);
    for (const part of parts) {
      if (!part) continue;
      if (/^[ \t\r\n]+$/.test(part)) { space = true; open = false; continue; }
      if (open && !space) toks[toks.length - 1].pieces.push({ text: part, fam: run.fam, color: run.color });
      else toks.push({ pieces: [{ text: part, fam: run.fam, color: run.color }], space: space && toks.length > 0 });
      space = false;
      open = true;
    }
  }
  return toks;
}

function wrapOnce(toks: Tok[], size: number, width: number, indent: number): Line[] {
  const lines: Line[] = [];
  let line: Line = [];
  let used = indent;
  for (const t of toks) {
    const w = tokenWidth(t, size);
    const sp = line.length ? t.pieces[0].fam.width(' ', size) : 0;
    if (line.length && used + sp + w > width) { lines.push(line); line = []; used = 0; }
    if (!line.length && w > width) {
      // sehr lange Wörter (Links) hart umbrechen
      let text = t.pieces.map((p) => p.text).join('');
      const p0 = t.pieces[0];
      while (p0.fam.width(text, size) > width - used && text.length > 1) {
        let cut = text.length - 1;
        while (cut > 1 && p0.fam.width(text.slice(0, cut), size) > width - used) cut--;
        lines.push([{ pieces: [{ ...p0, text: text.slice(0, cut) }], space: false }]);
        text = text.slice(cut);
        used = 0;
      }
      line = [{ pieces: [{ ...p0, text }], space: false }];
      used += p0.fam.width(text, size);
      continue;
    }
    line.push(t);
    used += (line.length > 1 ? sp : 0) + w;
  }
  if (line.length) lines.push(line);
  return lines;
}

/** Zeilen umbrechen; steht in der letzten Zeile nur ein Wort, wird enger gesetzt, bis sie ausgewogener ist. */
function wrapRuns(runs: Run[], size: number, width: number, indent = 0): Line[] {
  const toks = tokenize(runs);
  let lines = wrapOnce(toks, size, width, indent);
  if (lines.length > 1 && lines[lines.length - 1].length === 1 && toks.length > 3) {
    for (const k of [0.95, 0.9, 0.85, 0.8]) {
      const alt = wrapOnce(toks, size, width * k, indent);
      if (alt.length === lines.length && alt[alt.length - 1].length >= 2) { lines = alt; break; }
    }
  }
  return lines;
}
const wrapPlain = (fam: Family, text: string, size: number, width: number, color: RGB = C.ink) =>
  text.split('\n').flatMap((para) => (para.trim() ? wrapRuns([{ text: para, fam, color }], size, width) : [[]]));
const lineWidth = (line: Line, size: number) => line.reduce((w, t, i) => w + (i && t.space ? t.pieces[0].fam.width(' ', size) : 0) + tokenWidth(t, size), 0);
function drawLine(page: PDFPage, line: Line, x: number, y: number, size: number, offset = 0) {
  let cx = x + offset;
  line.forEach((t, i) => {
    if (i && t.space) cx += t.pieces[0].fam.width(' ', size);
    for (const p of t.pieces) cx += p.fam.draw(page, p.text, cx, y, size, p.color);
  });
}

/** Zahl und Einheit zusammenhalten („20 Min.“, „200 g“), Wiki-Verweise [[…]] auflösen. */
const bind = (s: string) => s
  .replace(/\[\[([^\]]+)\]\]/g, '$1')
  .replace(/(\d)[ \t]+(?=(?:Min|min|Minuten|Minute|Std|Stunden?|Sek|Sekunden|g|kg|mg|ml|cl|dl|l|EL|TL|cm|mm|°\s?[CF]|°|Grad|%|Stück|Prisen?|Bund|Dosen?|Päckchen|Pck|oz|lb|cups?|tbsp|tsp|min|hours?|mins?)(?![\p{L}]))/gu, '$1 ');

// ---------- Bilder ----------
async function fetchBlob(src: string): Promise<Blob | null> {
  try {
    const url = src.startsWith('http') ? `/api/recipes/image-proxy?url=${encodeURIComponent(src)}` : src;
    return await fetch(url, { credentials: 'same-origin' }).then((r) => (r.ok ? r.blob() : null));
  } catch { return null; }
}
/** Bild laden und auf das Seitenformat zuschneiden (JPEG, da pdf-lib kein WebP kann). */
async function coverJpeg(src: string, w: number, h: number): Promise<Uint8Array | null> {
  try {
    const blob = await fetchBlob(src);
    if (!blob) return null;
    const bmp = await createImageBitmap(blob);
    const scale = Math.min(3, 1700 / w); // ~200 dpi, aber nicht größer als nötig
    const cw = Math.round(w * scale);
    const ch = Math.round(h * scale);
    const canvas = document.createElement('canvas');
    canvas.width = cw;
    canvas.height = ch;
    const ctx = canvas.getContext('2d')!;
    ctx.imageSmoothingQuality = 'high';
    const s = Math.max(cw / bmp.width, ch / bmp.height);
    const dw = bmp.width * s;
    const dh = bmp.height * s;
    ctx.drawImage(bmp, (cw - dw) / 2, (ch - dh) / 2, dw, dh);
    bmp.close();
    const out = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', 0.88));
    return out ? new Uint8Array(await out.arrayBuffer()) : null;
  } catch { return null; }
}
/** Zutatenbild (WebP mit Transparenz) als PNG; pdf-lib kann kein WebP. */
async function ingredientPng(id: string): Promise<Uint8Array | null> {
  try {
    const blob = await fetchBlob(`/ingredients/${id}.webp`);
    if (!blob) return null;
    const bmp = await createImageBitmap(blob);
    const S = 128;
    const canvas = document.createElement('canvas');
    canvas.width = S;
    canvas.height = S;
    const ctx = canvas.getContext('2d')!;
    ctx.imageSmoothingQuality = 'high';
    const s = Math.min(S / bmp.width, S / bmp.height);
    ctx.drawImage(bmp, (S - bmp.width * s) / 2, (S - bmp.height * s) / 2, bmp.width * s, bmp.height * s);
    bmp.close();
    const out = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/png'));
    return out ? new Uint8Array(await out.arrayBuffer()) : null;
  } catch { return null; }
}

function drawQr(page: PDFPage, text: string, x: number, y: number, size: number) {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  const quiet = 2;
  const cell = size / (n + quiet * 2);
  page.drawRectangle({ x: x - 1, y: y - 1, width: size + 2, height: size + 2, color: C.white });
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) page.drawRectangle({ x: x + (c + quiet) * cell, y: y + size - (r + quiet + 1) * cell, width: cell + 0.03, height: cell + 0.03, color: C.ink });
}

const L = {
  de: { ingredients: 'Zutaten', steps: 'Zubereitung', notes: 'Notizen', nutrition: 'Nährwerte', perServing: 'pro Portion', servings: 'Portionen', prep: 'Vorbereitung', cook: 'Kochen', total: 'Gesamt', yield: 'Ergibt', scan: 'Zum Kochen scannen', scanSource: 'Original-Rezept', contents: 'Inhalt', recipes: 'Rezepte', recipe1: 'Rezept', page: 'Seite', source: 'Quelle', energy: 'Energie', forServings: 'für {n} Portionen', cookbook: 'Kochbuch', ourRecipes: 'Unsere Rezepte', madeWith: 'Gesetzt mit' },
  en: { ingredients: 'Ingredients', steps: 'Method', notes: 'Notes', nutrition: 'Nutrition', perServing: 'per serving', servings: 'Servings', prep: 'Prep', cook: 'Cook', total: 'Total', yield: 'Makes', scan: 'Scan to cook', scanSource: 'Original recipe', contents: 'Contents', recipes: 'recipes', recipe1: 'Recipe', page: 'Page', source: 'Source', energy: 'Energy', forServings: 'for {n} servings', cookbook: 'Cookbook', ourRecipes: 'Our recipes', madeWith: 'Typeset with' },
};

interface Fonts { title: Family; italic: Family; body: Family; bold: Family }
interface Ctx {
  doc: PDFDocument;
  f: Fonts;
  size: [number, number];
  o: PdfOpts;
  imageId: (name: string) => string | null;
  images: Map<string, PDFImage | null>;
}
interface PageInfo { page: PDFPage; r: PdfRecipe | null; index: number }

const caps = (ctx: Ctx, page: PDFPage, text: string, x: number, y: number, size: number, color: RGB, track = 0.14 * size, fam: Family = ctx.f.bold) =>
  fam.draw(page, text.toUpperCase(), x, y, size, color, track);
const capsWidth = (fam: Family, text: string, size: number, track = 0.14 * size) => fam.width(text.toUpperCase(), size, track);

/** Zutatenbilder für alle Zeilen laden (jedes Bild nur einmal) und einbetten. */
async function prepareIngredientImages(ctx: Ctx, recipes: PdfRecipe[]) {
  const ids = new Set<string>();
  for (const r of recipes) for (const line of r.ingredients) { const ing = parseIngredient(line); if (!ing.section) { const id = ctx.imageId(ing.name); if (id) ids.add(id); } }
  await Promise.all([...ids].filter((id) => !ctx.images.has(id)).map(async (id) => {
    const png = await ingredientPng(id);
    ctx.images.set(id, png ? await ctx.doc.embedPng(png).catch(() => null) : null);
  }));
}

// ---------- Ein Rezept setzen ----------
async function layoutRecipe(ctx: Ctx, r: PdfRecipe, o: PdfOpts): Promise<PageInfo[]> {
  const { doc, f } = ctx;
  const l = L[o.lang];
  const [W, H] = ctx.size;
  const infos: PageInfo[] = [];
  const panelR = Math.round(W * 0.395); // rechte Kante der Zutatenspalte
  const leftX = M;
  const leftW = panelR - 20 - leftX;
  const rightX = panelR + 30;
  const rightW = W - M - rightX;

  const eyebrowText = (r.tags.slice(0, 2).join('  ·  ') || r.sourceName || hostName(r.sourceUrl) || o.bookTitle || '').trim();
  const runHead = (p: PDFPage) => {
    p.drawRectangle({ x: M, y: H - 33, width: 5, height: 5, color: C.accent });
    const title = ellipsize(f.title, r.title, 10.5, W - 2 * M - 160);
    f.title.draw(p, title, M + 12, H - 34, 10.5, C.ink2);
    if (eyebrowText) { const t = ellipsize(f.bold, eyebrowText.toUpperCase(), 6.4, 150, 0.9); const w = f.bold.width(t, 6.4, 0.9); f.bold.draw(p, t, W - M - w, H - 33.5, 6.4, C.wicker, 0.9); }
    p.drawLine({ start: { x: M, y: H - 44 }, end: { x: W - M, y: H - 44 }, thickness: 0.5, color: C.line });
  };
  const addPage = () => { const page = doc.addPage(ctx.size); infos.push({ page, r, index: infos.length }); if (infos.length > 1) runHead(page); return page; };
  addPage();
  const pageAt = (i: number) => { while (infos.length <= i) addPage(); return infos[i].page; };

  // ----- Kopf -----
  let y = H - M;
  const bandH = Math.round(H * 0.3);
  const jpg = r.image ? await coverJpeg(r.image, W, bandH) : null;
  const first = infos[0].page;
  const tSize = r.title.length > 60 ? 27 : r.title.length > 40 ? 31 : r.title.length > 24 ? 36 : 42;
  const titleLines = wrapPlain(f.title, r.title, tSize, W - 2 * M - 20);
  const descLines = r.description ? wrapPlain(f.italic, bind(r.description), 12.5, Math.min(W - 2 * M, 440), C.ink2).slice(0, 4) : [];
  const titleBlock = titleLines.length * tSize * 1.1 + (descLines.length ? 10 + descLines.length * 17.5 : 0);
  if (jpg) {
    const img = await doc.embedJpg(jpg);
    first.drawImage(img, { x: 0, y: H - bandH, width: W, height: bandH });
    first.drawRectangle({ x: 0, y: H - bandH - 3, width: W, height: 3, color: C.accent });
    y = H - bandH - 3 - 36;
  } else {
    // ruhiger Kopf ohne Foto: getönte Fläche, grüner Balken, Vollkorn-Titel
    const panelH = 54 + (eyebrowText ? 6 : -6) + titleBlock + 22;
    first.drawRectangle({ x: 0, y: H - panelH, width: W, height: panelH, color: C.paper });
    first.drawRectangle({ x: 0, y: H - 7, width: W, height: 7, color: C.accent });
    y = H - 30 - 24;
  }
  if (eyebrowText) {
    const w = caps(ctx, first, eyebrowText, M, y, 7.4, C.wicker, 1.5);
    first.drawLine({ start: { x: M + w + 10, y: y + 2.6 }, end: { x: M + w + 10 + 26, y: y + 2.6 }, thickness: 0.8, color: C.wicker });
    y -= 6;
  } else y += 6;
  for (const line of titleLines) { y -= tSize * 1.02; drawLine(first, line, M, y, tSize); y -= tSize * 0.08; }
  if (descLines.length) {
    y -= 8;
    for (const line of descLines) { y -= 17.5; drawLine(first, line, M, y, 12.5); }
  }
  const headBottom = y;

  // ----- Kennzahlen: ruhige Zahlen zwischen zwei Haarlinien -----
  const factor = scaleFactor(r, o.servings);
  const servings = o.servings ?? r.servings;
  const facts: Array<[string, string]> = [];
  if (servings) facts.push([l.servings, String(servings)]);
  else if (r.yieldText) facts.push([l.yield, r.yieldText]);
  if (r.prepMin) facts.push([l.prep, formatMinutes(r.prepMin, o.lang)]);
  if (r.cookMin) facts.push([l.cook, formatMinutes(r.cookMin, o.lang)]);
  const tt = totalTime(r);
  if (tt && tt !== r.prepMin && tt !== r.cookMin) facts.push([l.total, formatMinutes(tt, o.lang)]);
  if (r.nutrition.calories && facts.length < 5) facts.push([l.energy, /\d\s*$/.test(r.nutrition.calories) ? `${r.nutrition.calories} kcal` : r.nutrition.calories]);
  y = headBottom - (jpg ? 24 : 22);
  if (facts.length) {
    const colGap = 30;
    const bandTop = y;
    first.drawLine({ start: { x: M, y: bandTop }, end: { x: W - M, y: bandTop }, thickness: 0.6, color: C.ink });
    let fx = M;
    facts.forEach(([k, v], i) => {
      const w = Math.max(capsWidth(f.bold, k, 6.4, 0.9), f.title.width(v, 18)) ;
      if (i) { first.drawLine({ start: { x: fx - colGap / 2, y: bandTop - 9 }, end: { x: fx - colGap / 2, y: bandTop - 47 }, thickness: 0.5, color: C.line }); }
      caps(ctx, first, k, fx, bandTop - 19, 6.4, C.ink3, 0.9);
      f.title.draw(first, v, fx, bandTop - 40, 18, C.ink);
      fx += w + colGap;
    });
    y = bandTop - 56;
    first.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.5, color: C.line });
  }
  const top0 = y; // Oberkante des zweispaltigen Teils

  // ----- Zwei Spalten -----
  const tops = (i: number) => (i === 0 ? top0 - 26 : H - RUN_H - 26);
  const panels = new Set<number>();
  const panel = (i: number) => {
    if (panels.has(i)) return;
    panels.add(i);
    const top = i === 0 ? top0 : H - 44;
    pageAt(i).drawRectangle({ x: 0, y: FOOT_LINE, width: panelR, height: top - FOOT_LINE, color: C.panel });
  };
  const st = { L: { i: 0, y: tops(0) }, R: { i: 0, y: tops(0) } };
  const room = (c: 'L' | 'R', need: number) => {
    if (st[c].y - need < BOTTOM) { st[c].i++; st[c].y = tops(st[c].i); }
    if (c === 'L') panel(st.L.i);
    return pageAt(st[c].i);
  };

  const head = (c: 'L' | 'R', title: string, x: number, w: number, sub?: string) => {
    const p = room(c, 70);
    const yy = st[c].y;
    f.title.draw(p, title, x, yy - 17, 21, C.ink);
    p.drawRectangle({ x, y: yy - 28, width: 22, height: 2, color: C.accent });
    if (sub) { const sw = f.body.width(sub, 8.2); f.body.draw(p, sub, x + w - sw, yy - 16, 8.2, C.ink3); }
    st[c].y -= 46;
  };
  const sub = (c: 'L' | 'R', title: string, x: number, w: number) => {
    const p = room(c, 62);
    st[c].y -= c === 'L' ? 6 : 8;
    const yy = st[c].y;
    const tw = caps(ctx, p, title, x, yy - 8, 7.2, C.accent, 1.1);
    p.drawLine({ start: { x: x + tw + 8, y: yy - 6 }, end: { x: x + w, y: yy - 6 }, thickness: 0.4, color: C.line });
    st[c].y -= c === 'L' ? 20 : 22;
  };

  // Zutaten
  const rows = r.ingredients.map(parseIngredient);
  const withImg = rows.some((g) => !g.section && ctx.imageId(g.name) && ctx.images.get(ctx.imageId(g.name)!));
  const IMG = 30;
  const textX = leftX + (withImg ? IMG + 9 : 0);
  const textW = leftW - (withImg ? IMG + 9 : 0);
  head('L', l.ingredients, leftX, leftW, servings ? l.forServings.replace('{n}', String(servings)) : undefined);
  const q = 9.6;
  for (const [idx, ing] of rows.entries()) {
    if (ing.section) { sub('L', ing.section, leftX, leftW); continue; }
    const fm = formatIngredient(ing, { factor, system: o.system, lang: o.lang });
    const runs: Run[] = [];
    if (fm.quantity) runs.push({ text: bind(fm.quantity), fam: f.bold, color: C.ink });
    runs.push({ text: (fm.quantity ? ' ' : '') + bind(fm.name), fam: f.body, color: C.ink });
    if (fm.note) runs.push({ text: `, ${bind(fm.note)}`, fam: f.body, color: C.ink3 });
    const lines = wrapRuns(runs, q, textW);
    const rowH = Math.max(withImg ? IMG + 6 : 0, lines.length * 12.8 + 9);
    // Abschnittsüberschrift nicht allein am Seitenende: die erste Zeile danach bleibt mit ihr zusammen
    const p = room('L', rowH);
    const top = st.L.y;
    const iid = ctx.imageId(ing.name);
    const img = iid ? ctx.images.get(iid) : null;
    if (withImg) {
      if (img) p.drawImage(img, { x: leftX, y: top - rowH / 2 - IMG / 2, width: IMG, height: IMG });
      else p.drawCircle({ x: leftX + IMG / 2, y: top - rowH / 2, size: 2, color: C.line });
    }
    const textH = lines.length * 12.8;
    const by = top - (rowH - textH) / 2 - 9.4;
    lines.forEach((ln, i) => drawLine(p, ln, textX, by - i * 12.8, q));
    st.L.y -= rowH;
    const nextIsRow = idx < rows.length - 1 && !rows[idx + 1].section;
    if (nextIsRow) p.drawLine({ start: { x: leftX, y: st.L.y }, end: { x: leftX + leftW, y: st.L.y }, thickness: 0.35, color: C.line });
  }

  // Schritte
  const steps = structureSteps(r.steps);
  head('R', l.steps, rightX, rightW);
  const SZ = 10.3;
  const LH = 16;
  const numW = 40;
  let lastSection: string | undefined;
  for (const s of steps) {
    if (s.section && s.section !== lastSection) { sub('R', s.section, rightX, rightW); lastSection = s.section; }
    const lines = wrapPlain(f.body, bind(s.text), SZ, rightW - numW);
    let from = 0;
    let numberDone = false;
    while (from < lines.length) {
      const remaining = lines.length - from;
      const fits = () => Math.floor((st.R.y - BOTTOM) / LH);
      let take = remaining;
      if (fits() < remaining) {
        // trennen nur, wenn vor und nach dem Umbruch mindestens zwei Zeilen stehen (keine Schusterjungen und Hurenkinder)
        take = Math.min(fits(), remaining - 2);
        if (take < 2 || remaining < 4) {
          st.R.i++; st.R.y = tops(st.R.i);
          take = fits() >= remaining ? remaining : Math.max(2, Math.min(fits(), remaining - 2));
        }
      }
      const p = room('R', take * LH);
      const top = st.R.y;
      if (!numberDone) { f.title.draw(p, String(s.number), rightX, top - 19.5, 27, C.accent); numberDone = true; }
      lines.slice(from, from + take).forEach((ln, i) => drawLine(p, ln, rightX + numW, top - 11.5 - i * LH, SZ));
      st.R.y -= from + take >= lines.length ? Math.max(take * LH, 26) : take * LH;
      from += take;
      if (from < lines.length) { st.R.i++; st.R.y = tops(st.R.i); }
    }
    st.R.y -= 15;
  }

  // Notizen als dezente Box (darf über Seiten laufen)
  if (r.notes) {
    const NS = 9.8;
    const NL = 15;
    const paras = r.notes.split(/\n+/).map((s) => s.trim()).filter(Boolean);
    const lines: Line[] = [];
    paras.forEach((para, i) => { if (i) lines.push([]); lines.push(...wrapPlain(f.body, bind(para), NS, rightW - 34, C.ink2)); });
    st.R.y -= 10;
    let from = 0;
    let firstChunk = true;
    while (from < lines.length) {
      let avail = Math.floor((st.R.y - BOTTOM - 44) / NL);
      if (avail < Math.min(4, lines.length - from)) { st.R.i++; st.R.y = tops(st.R.i); avail = Math.floor((st.R.y - BOTTOM - 44) / NL); }
      const n = Math.min(avail, lines.length - from);
      const p = pageAt(st.R.i);
      const boxH = 22 + (firstChunk ? 22 : 0) + n * NL + 8;
      p.drawRectangle({ x: rightX, y: st.R.y - boxH, width: rightW, height: boxH, color: C.paper });
      p.drawRectangle({ x: rightX, y: st.R.y - boxH, width: 3, height: boxH, color: C.accent });
      let ty = st.R.y - 20;
      if (firstChunk) { caps(ctx, p, l.notes, rightX + 16, ty, 7.2, C.accent, 1.1); ty -= 20; }
      lines.slice(from, from + n).forEach((ln, i) => drawLine(p, ln, rightX + 16, ty - i * NL, NS));
      st.R.y -= boxH + 8;
      from += n;
      firstChunk = false;
      if (from < lines.length) { st.R.i++; st.R.y = tops(st.R.i); }
    }
  }
  // Nährwerte als kleine Tabelle: in die Spalte, in der danach mehr Platz ist
  const nl = nutritionLabels(o.lang);
  const nut = NUTRITION_KEYS.filter((k) => r.nutrition[k]).map((k) => [nl[k], k === 'calories' && /^\d+([.,]\d+)?$/.test(r.nutrition[k]!) ? `${r.nutrition[k]} kcal` : String(r.nutrition[k])] as const);
  if (nut.length) {
    const rh = 13.5;
    const needOf = (cc: 'L' | 'R') => (cc === 'L' ? 18 : 14) + 26 + Math.ceil(nut.length / (cc === 'L' ? 1 : 2)) * rh;
    const slack = (cc: 'L' | 'R') => st[cc].y - BOTTOM - needOf(cc);
    const sameOrFurther = st.L.i === st.R.i;
    const c: 'L' | 'R' = sameOrFurther && slack('L') >= 0 && slack('L') >= slack('R') ? 'L' : sameOrFurther && slack('R') >= 0 ? 'R' : 'R';
    const x = c === 'L' ? leftX : rightX;
    const w = c === 'L' ? leftW : rightW;
    const cols = c === 'L' ? 1 : 2;
    const perCol = Math.ceil(nut.length / cols);
    st[c].y -= c === 'L' ? 18 : 14;
    room(c, 26 + perCol * rh);
    let p = pageAt(st[c].i);
    let yy = st[c].y;
    caps(ctx, p, l.nutrition, x, yy - 8, 7.2, C.accent, 1.1);
    const pw = f.body.width(l.perServing, 7.6);
    f.body.draw(p, l.perServing, x + w - pw, yy - 8, 7.6, C.ink3);
    yy -= 16;
    const cw = (w - (cols - 1) * 24) / cols;
    for (let col = 0; col < cols; col++) {
      let cy = yy;
      for (const [k, v] of nut.slice(col * perCol, (col + 1) * perCol)) {
        if (cy - rh < BOTTOM) { st[c].i++; if (c === 'L') panel(st[c].i); p = pageAt(st[c].i); cy = tops(st[c].i); }
        const cx = x + col * (cw + 24);
        p.drawLine({ start: { x: cx, y: cy }, end: { x: cx + cw, y: cy }, thickness: 0.35, color: C.line });
        f.body.draw(p, k, cx, cy - 9.6, 8.8, C.ink2);
        f.bold.draw(p, v, cx + cw - f.bold.width(v, 8.8), cy - 9.6, 8.8, C.ink);
        cy -= rh;
      }
    }
  }
  return infos;
}

function ellipsize(fam: Family, text: string, size: number, width: number, track = 0): string {
  if (fam.width(text, size, track) <= width) return text;
  let t = text;
  while (t.length > 1 && fam.width(`${t}…`, size, track) > width) t = t.slice(0, -1);
  return `${t.trimEnd()}…`;
}

/** Fußzeile: Quelle und Kiepe links, Seitenzahl mittig, QR-Code rechts. */
function drawFooter(ctx: Ctx, info: PageInfo, pageNo: number, total: number, instance: string) {
  const { f } = ctx;
  const [W] = ctx.size;
  const { page: p, r } = info;
  const l = L[ctx.o.lang];
  p.drawLine({ start: { x: M, y: FOOT_LINE }, end: { x: W - M, y: FOOT_LINE }, thickness: 0.5, color: C.line });
  const src = r ? (r.sourceName || hostName(r.sourceUrl)) : '';
  let ly = FOOT_LINE - 17;
  if (src) { f.body.draw(p, `${l.source}: ${ellipsize(f.body, src, 7.6, 190)}`, M, ly, 7.6, C.ink2); ly -= 11; }
  f.body.draw(p, instance, M, ly, 7.6, C.ink3);
  const n = `${pageNo} / ${total}`;
  f.title.draw(p, n, (W - f.title.width(n, 9.5)) / 2, FOOT_LINE - 18, 9.5, C.ink2);
  if (r?.link && info.index >= 0) {
    const qs = 38;
    drawQr(p, r.link, W - M - qs, FOOT_LINE - 8 - qs, qs);
    const label = r.linkPublic ? l.scan : l.scanSource;
    const lw = f.body.width(label, 7.2);
    f.body.draw(p, label, W - M - qs - 9 - lw, FOOT_LINE - 26, 7.2, C.ink3);
  }
}

const L_FEATURES = { lnum: true, liga: true, kern: true };

async function fonts(doc: PDFDocument): Promise<Fonts> {
  doc.registerFontkit(fontkit);
  const [title, italic, body, bold] = await Promise.all([
    loadFamily(doc, ['vollkorn-600-latin', 'vollkorn-600-latin-ext', 'vollkorn-600-cyrillic'], L_FEATURES),
    loadFamily(doc, ['vollkorn-400i-latin', 'vollkorn-400i-latin-ext', 'vollkorn-400i-cyrillic'], L_FEATURES),
    loadFamily(doc, ['grotesk-400-latin', 'grotesk-400-latin-ext', 'vollkorn-400i-cyrillic']),
    loadFamily(doc, ['grotesk-600-latin', 'grotesk-600-latin-ext', 'vollkorn-600-cyrillic']),
  ]);
  return { title, italic, body, bold };
}

export async function recipePdf(recipes: PdfRecipe[], o: PdfOpts): Promise<Blob> {
  const doc = await PDFDocument.create();
  const f = await fonts(doc);
  const l = L[o.lang];
  const size = PAPER[o.paper ?? 'a4'];
  const [W, H] = size;
  const instance = o.instance ?? 'Kiepe';
  const { INGREDIENT_TERMS } = await import('../../../shared/recipe/ingredient-images.generated');
  const match = makeIngredientImageMatcher(INGREDIENT_TERMS);
  const ctx: Ctx = { doc, f, size, o, imageId: match, images: new Map() };
  doc.setTitle(recipes.length === 1 ? recipes[0].title : o.bookTitle ?? l.recipes);
  doc.setCreator(instance);
  doc.setProducer('Kiepe');
  doc.setLanguage(o.lang);
  const date = new Date().toLocaleDateString(o.lang, { day: 'numeric', month: 'long', year: 'numeric' });
  await prepareIngredientImages(ctx, recipes);
  let infos: PageInfo[] = [];
  let tocPages: PDFPage[] = [];
  let starts: number[] = [];
  const bookTitle = o.bookTitle ?? l.ourRecipes;
  const footerText = `${instance}  ·  ${date}`;
  if (recipes.length === 1) {
    infos = await layoutRecipe(ctx, recipes[0], o);
  } else {
    await coverPage(ctx, recipes, bookTitle, date, instance);
    const perPage = Math.floor((H - 2 * M - 70) / 30);
    tocPages = Array.from({ length: Math.ceil(recipes.length / perPage) }, () => doc.addPage(size));
    let pageNo = 1 + tocPages.length;
    for (const r of recipes) {
      starts.push(pageNo + 1);
      const part = await layoutRecipe(ctx, r, o);
      infos.push(...part);
      pageNo += part.length;
    }
    // Inhaltsverzeichnis
    tocPages.forEach((p, ti) => {
      if (ti === 0) {
        f.title.draw(p, l.contents, M, H - M - 30, 30, C.ink);
        p.drawRectangle({ x: M, y: H - M - 44, width: 26, height: 2.2, color: C.accent });
      } else f.title.draw(p, `${l.contents} · ${bookTitle}`, M, H - M - 12, 10.5, C.ink2);
    });
    recipes.forEach((r, i) => {
      const p = tocPages[Math.floor(i / perPage)];
      const row = i % perPage;
      const yy = H - M - (Math.floor(i / perPage) === 0 ? 92 : 50) - row * 30;
      const n = String(starts[i]);
      const nw = f.title.width(n, 12.5);
      const t = ellipsize(f.title, r.title, 12.5, W - 2 * M - nw - 60);
      f.title.draw(p, t, M, yy, 12.5, C.ink);
      f.title.draw(p, n, W - M - nw, yy, 12.5, C.accent);
      const tw = f.title.width(t, 12.5);
      for (let x = M + tw + 8; x < W - M - nw - 8; x += 4.5) p.drawCircle({ x, y: yy + 2.6, size: 0.45, color: C.line });
      const sub = [r.tags.slice(0, 2).join(' · '), totalTime(r) ? formatMinutes(totalTime(r), o.lang) : ''].filter(Boolean).join('   ·   ');
      if (sub) f.body.draw(p, sub, M, yy - 11.5, 7.4, C.ink3);
    });
  }
  // Fußzeilen und Seitenzahlen erst jetzt, wenn die Zahl der Seiten feststeht
  const offset = recipes.length === 1 ? 0 : 1 + tocPages.length;
  if (recipes.length === 1) infos.forEach((inf, i) => drawFooter(ctx, inf, i + 1, infos.length, footerText));
  else {
    const total = doc.getPageCount();
    infos.forEach((inf, i) => drawFooter(ctx, inf, offset + i + 1, total, `${bookTitle}  ·  ${instance}`));
    tocPages.forEach((p, i) => {
      const n = `${2 + i} / ${total}`;
      p.drawLine({ start: { x: M, y: FOOT_LINE }, end: { x: W - M, y: FOOT_LINE }, thickness: 0.5, color: C.line });
      f.title.draw(p, n, (W - f.title.width(n, 9.5)) / 2, FOOT_LINE - 18, 9.5, C.ink2);
      f.body.draw(p, `${bookTitle}  ·  ${instance}`, M, FOOT_LINE - 17, 7.6, C.ink3);
    });
  }
  const bytes = await doc.save();
  return new Blob([bytes as unknown as ArrayBuffer], { type: 'application/pdf' });
}

/** Titelblatt des Kochbuchs: Fotomosaik, großer Vollkorn-Titel, grüner Akzent. */
async function coverPage(ctx: Ctx, recipes: PdfRecipe[], title: string, date: string, instance: string) {
  const { doc, f } = ctx;
  const l = L[ctx.o.lang];
  const [W, H] = ctx.size;
  const cover = doc.addPage(ctx.size);
  const withImg = recipes.filter((r) => r.image).slice(0, 4);
  const mh = Math.round(H * 0.58);
  let drawn = 0;
  if (withImg.length) {
    const cols = withImg.length >= 2 ? 2 : 1;
    const rows = withImg.length > 2 ? 2 : 1;
    for (const [i, r] of withImg.entries()) {
      const cw = W / cols;
      const chh = mh / rows;
      const jpg = await coverJpeg(r.image!, cw, chh);
      if (!jpg) continue;
      const img = await doc.embedJpg(jpg);
      const x = (i % cols) * cw;
      const yy = H - (Math.floor(i / cols) + 1) * chh;
      cover.drawImage(img, { x, y: yy, width: cw, height: chh });
      // feine Fugen zwischen den Fotos
      if (i % cols) cover.drawRectangle({ x: x - 1.5, y: yy, width: 3, height: chh, color: C.white });
      if (i >= cols) cover.drawRectangle({ x, y: yy + chh - 1.5, width: cw, height: 3, color: C.white });
      drawn++;
    }
  }
  const hasPhoto = drawn > 0;
  if (!hasPhoto) {
    cover.drawRectangle({ x: 0, y: 0, width: W, height: H, color: C.paper });
    cover.drawRectangle({ x: 0, y: 0, width: 14, height: H, color: C.accent });
  } else cover.drawRectangle({ x: 0, y: H - mh - 4, width: W, height: 4, color: C.accent });
  let y = hasPhoto ? H - mh - 4 - 62 : H * 0.62;
  caps(ctx, cover, `${l.cookbook}  ·  ${instance}`, M, y, 8, C.wicker, 2);
  y -= 8;
  const size = title.length > 36 ? 38 : 50;
  for (const line of wrapPlain(f.title, title, size, W - 2 * M)) { y -= size * 1.02; drawLine(cover, line, M, y, size); y -= size * 0.08; }
  y -= 14;
  f.italic.draw(cover, `${recipes.length} ${l.recipes}  ·  ${date}`, M, y, 14, C.ink2);
}
