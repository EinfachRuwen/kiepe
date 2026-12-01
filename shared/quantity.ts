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

/** Schrittweite je Einheit: Gramm und Milliliter in 100er-Schritten, alles andere in ganzen Schritten. */
function stepFor(unit: string): number {
  return /^\s*(g|gr|gramm|ml)\b/i.test(unit) ? 100 : 1;
}

/**
 * Ändert die Menge in einer Artikel-Angabe um delta Schritte (Mengen-Stepper auf der Kachel).
 * Kleiner als 1 wird nichts: ohne Einheit bedeutet eine leere Angabe "1 Stück".
 *   ("", +1)        -> "2"
 *   ("2", -1)       -> ""
 *   ("3x", -1)      -> "2x"
 *   ("2 kg", -1)    -> "1 kg"
 *   ("1 kg", -1)    -> "1 kg"   (Einheit bleibt, kleiner geht nicht)
 *   ("500 g", +1)   -> "600 g"
 *   ("1,5 kg", +1)  -> "2 kg"
 *   ("2 · bio", -1) -> "bio"
 *   ("bio", +1)     -> "2 · bio"
 */
export function stepSpec(spec: string, delta: number): string {
  const s = (spec ?? '').trim();
  const d = Math.trunc(delta);
  if (!d) return s;
  const m = /^(\d+(?:[.,]\d+)?)(\s*[x×]?)(.*)$/i.exec(s);
  if (!m) {
    // keine Menge vorne: gilt als 1
    if (d < 0) return s;
    return (s ? `${1 + d} · ${s}` : String(1 + d)).slice(0, 200);
  }
  const comma = m[1].includes(',');
  const cur = parseFloat(m[1].replace(',', '.'));
  const rest = m[3];
  const unit = rest.replace(/^\s*·\s*/, '');
  const hasUnit = !!rest.trim() && !/^\s*·/.test(rest);
  // halbe Schritte, wenn schon eine Kommazahl dasteht ("1,5 kg" -> "1 kg" / "2 kg")
  const step = stepFor(rest) === 1 && !Number.isInteger(cur) ? 0.5 : stepFor(rest);
  const n = Math.round((cur + d * step) * 100) / 100;
  if (n < (hasUnit ? step : 1) - 1e-9 || n <= 0) {
    if (hasUnit) return s; // "1 kg" bleibt "1 kg"
    return unit.trim().slice(0, 200); // "2" -1 -> "", "2 · bio" -1 -> "bio"
  }
  if (!hasUnit && n === 1) return unit.trim().slice(0, 200);
  let num = String(n);
  if (comma) num = num.replace('.', ',');
  return `${num}${m[2]}${rest}`.slice(0, 200);
}

/** Menge vorne in einer Angabe (für die Anzeige auf der Kachel), sonst 1. */
export function specCount(spec: string): number {
  const m = /^(\d+(?:[.,]\d+)?)/.exec((spec ?? '').trim());
  return m ? parseFloat(m[1].replace(',', '.')) : 1;
}
