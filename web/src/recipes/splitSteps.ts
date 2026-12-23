/** Schritte: Absätze trennen; ohne Leerzeilen ist jede Zeile ein Schritt. Nummern am Anfang fallen weg. */
export function splitSteps(text: string): string[] {
  const t = text.replace(/\r\n?/g, '\n').trim();
  if (!t) return [];
  const parts = /\n\s*\n/.test(t) ? t.split(/\n\s*\n/) : t.split('\n');
  return parts.flatMap((p) => {
    // Abschnittsüberschrift am Anfang eines Absatzes abtrennen
    const ls = p.split('\n').map((l) => l.trim()).filter(Boolean);
    const out: string[] = [];
    let buf: string[] = [];
    for (const l of ls) {
      if (/^#{1,6}\s/.test(l)) { if (buf.length) out.push(buf.join(' ')); buf = []; out.push(`# ${l.replace(/^#+\s*/, '')}`); }
      else buf.push(l.replace(/^(?:schritt\s*)?\d{1,2}[.)]\s+/i, ''));
    }
    if (buf.length) out.push(buf.join(' '));
    return out;
  });
}
