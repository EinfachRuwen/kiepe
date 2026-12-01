/**
 * Erhöht die Menge in einer Artikel-Angabe um eins, z. B. wenn jemand einen Artikel hinzufügt,
 * der schon offen auf der Liste steht ("Menge +1").
 *   ""        -> "2"
 *   "3"       -> "4"
 *   "2x"      -> "3x"
 *   "2 kg"    -> "3 kg"
 *   "0,5 l"   -> "1,5 l"
 *   "bio"     -> "2 · bio"
 */
export function bumpSpec(spec: string): string {
  const s = (spec ?? '').trim();
  if (!s) return '2';
  const m = /^(\d+(?:[.,]\d+)?)(\s*[x×]?)(.*)$/i.exec(s);
  if (!m) return `2 · ${s}`.slice(0, 200);
  const comma = m[1].includes(',');
  const n = parseFloat(m[1].replace(',', '.')) + 1;
  let num = Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100);
  if (comma) num = num.replace('.', ',');
  return `${num}${m[2]}${m[3]}`.slice(0, 200);
}
