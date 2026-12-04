// Kassenbon aus Text lesen (ohne KI): für digitale Bons als PDF (Kaufland, dm, Lidl, Rewe …) mit Textebene, für
// Kurzbefehle („Text aus PDF“) und Importskripte. Zeilen „Name … 1,99 A“, Mengenzeilen „2 x 0,99“, Rabatte, Summe, Datum.

export interface ParsedReceipt { merchant: string | null; date: string | null; totalCents: number | null; lines: Array<{ name: string; priceCents: number; quantity: number | null }> }

const MERCHANTS: Array<[RegExp, string]> = [
  [/\bkaufland\b/i, 'Kaufland'], [/\bdm[- ]drogerie|\bdm-markt\b|\bdm\.de\b/i, 'dm'], [/\blidl\b/i, 'Lidl'], [/\brewe\b/i, 'Rewe'],
  [/\baldi\s*s(ü|ue)d\b/i, 'Aldi Süd'], [/\baldi\s*nord\b/i, 'Aldi Nord'], [/\baldi\b/i, 'Aldi'], [/\bedeka\b/i, 'Edeka'], [/\bnetto\b/i, 'Netto'],
  [/\bpenny\b/i, 'Penny'], [/\brossmann\b/i, 'Rossmann'], [/\bm(ü|ue)ller\b/i, 'Müller'], [/\bnorma\b/i, 'Norma'], [/\bglobus\b/i, 'Globus'],
  [/\btegut\b/i, 'tegut'], [/\bikea\b/i, 'IKEA'], [/\bmedia\s*markt\b/i, 'MediaMarkt'], [/\bsaturn\b/i, 'Saturn'], [/\bobi\b/i, 'OBI'],
  [/\bbauhaus\b/i, 'Bauhaus'], [/\bhornbach\b/i, 'Hornbach'], [/\btoom\b/i, 'toom'], [/\bdenn'?s\b/i, "denn's"], [/\balnatura\b/i, 'Alnatura'],
];
const PRICE = String.raw`(-?\d{1,5}[.,]\d{2})(?:-)?`;
const ITEM = new RegExp(String.raw`^(.*?\S)\s+(?:EUR\s*|€\s*)?${PRICE}(?:\s*(?:EUR|€))?(?:\s+\*?[A-Z0-9]{1,2}\*?)?\s*$`);
const QTY = /^(\d{1,3})\s*(?:stk\.?|st\.?|x)?\s*[x×*]\s*(?:EUR\s*)?(\d{1,5}[.,]\d{2})(?:\s*(?:EUR|€))?(?:\s+(-?\d{1,5}[.,]\d{2}))?(?:\s+\*?[A-Z0-9]{1,2})?\s*$/i;
const WEIGHT = /^-?\d+[.,]\d{1,3}\s*kg\s*[x×*]/i;
const TOTAL = /^(summe|zu\s*zahlen|gesamt(betrag)?|total|endbetrag|betrag)\b/i;
const SKIP = /^(zwischensumme|mwst|ust|netto|brutto|steuer|bar\b|gegeben|r(ü|ue)ckgeld|wechselgeld|kartenzahlung|karte\b|girocard|ec[- ]|visa|mastercard|maestro|v pay|paypal|payback|punkte|bonus|datum|uhrzeit|beleg|trace|terminal|tse|kasse|bon[- ]?nr|filiale|steuer-?nr|ust-?id|tel|www\.|pfand|leergut|posten|anzahl|artikel\b|eur\b)/i;
const cents = (s: string) => Math.round(parseFloat(s.replace(',', '.')) * 100);

function findDate(text: string): string | null {
  for (const m of text.matchAll(/\b(\d{1,2})\.(\d{1,2})\.(\d{4}|\d{2})\b/g)) {
    const y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
    const mo = Number(m[2]); const d = Number(m[1]);
    if (mo < 1 || mo > 12 || d < 1 || d > 31 || y < 2000 || y > 2100) continue;
    return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }
  const iso = /\b(20\d{2})-(\d{2})-(\d{2})\b/.exec(text);
  return iso ? iso[0] : null;
}

export function parseReceiptText(text: string): ParsedReceipt {
  const rows = text.replace(/\r/g, '').split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const merchant = MERCHANTS.find(([re]) => re.test(text))?.[1] ?? null;
  const lines: ParsedReceipt['lines'] = [];
  let totalCents: number | null = null;
  let pendingQty: { n: number; unit: number } | null = null;
  let loose: string | null = null; // Artikelname ohne Preis (Preis steht in der Mengenzeile darunter)
  for (const row of rows) {
    if (TOTAL.test(row)) {
      const m = new RegExp(`${PRICE}`).exec(row.replace(/^\D+/, ''));
      if (m) { totalCents = cents(m[1]); if (lines.length) break; }
      continue;
    }
    const q = QTY.exec(row);
    if (q) {
      const n = Number(q[1]); const unit = cents(q[2]);
      const prev = lines[lines.length - 1];
      if (q[3] && loose) { lines.push({ name: loose.slice(0, 120), priceCents: cents(q[3]), quantity: n > 1 ? n : null }); loose = null; continue; }
      loose = null;
      // Mengenzeile nach dem Artikel (Rewe, Kaufland, dm): Preis der Zeile passt zu n × Einzelpreis
      if (prev && !prev.quantity && Math.abs(prev.priceCents - n * unit) <= 1) prev.quantity = n > 1 ? n : null;
      else pendingQty = { n, unit };
      continue;
    }
    if (WEIGHT.test(row)) continue;
    const m = ITEM.exec(row);
    if (!m) { loose = lines.length || /[a-zäöüß]{3}/i.test(row) ? (SKIP.test(row) || TOTAL.test(row) ? null : row) : null; continue; }
    loose = null;
    const name = m[1].replace(/\s+\d+\s*[x×]$/i, '').trim();
    if (SKIP.test(name) || !/[a-zäöüß]{2}/i.test(name)) continue;
    const price = cents(m[2]);
    if (price < 0 || /rabatt|nachlass|coupon|aktion|preisvorteil|sie sparen|gutschein/i.test(name)) {
      const prev = lines[lines.length - 1];
      if (prev && price < 0) prev.priceCents = Math.max(0, prev.priceCents + price);
      continue;
    }
    let quantity: number | null = null;
    if (pendingQty && Math.abs(price - pendingQty.n * pendingQty.unit) <= 1) quantity = pendingQty.n > 1 ? pendingQty.n : null;
    pendingQty = null;
    lines.push({ name: name.slice(0, 120), priceCents: price, quantity });
  }
  return { merchant, date: findDate(text), totalCents, lines };
}
