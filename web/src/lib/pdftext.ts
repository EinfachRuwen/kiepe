// Text eines PDFs zeilenweise (pdf.js, nur bei Bedarf geladen): für digitale Kassenbons mit Textebene.
import { loadPdfjs } from '../recipes/ostapdf';

export async function pdfText(data: ArrayBuffer | Uint8Array, maxPages = 5): Promise<string> {
  const pdfjs = await loadPdfjs();
  const task = pdfjs.getDocument({ data: data instanceof Uint8Array ? data : new Uint8Array(data), verbosity: 0 });
  try {
    const doc = await task.promise;
    const out: string[] = [];
    for (let p = 1; p <= Math.min(doc.numPages, maxPages); p++) {
      const page = await doc.getPage(p);
      const rows: Array<{ y: number; parts: Array<{ x: number; s: string }> }> = [];
      for (const it of (await page.getTextContent()).items) {
        if (!('str' in it) || !it.str.trim()) continue;
        const y = it.transform[5]; const x = it.transform[4];
        const tol = Math.max(2, (it.height || 8) * 0.4);
        let row = rows.find((r) => Math.abs(r.y - y) <= tol);
        if (!row) rows.push(row = { y, parts: [] });
        row.parts.push({ x, s: it.str });
      }
      rows.sort((a, b) => b.y - a.y);
      for (const r of rows) out.push(r.parts.sort((a, b) => a.x - b.x).map((q) => q.s.trim()).join(' '));
    }
    return out.join('\n');
  } finally { void task.destroy(); }
}
