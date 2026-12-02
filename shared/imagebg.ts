// Freistellen eines Bildes mit weißem Hintergrund (ohne DOM, damit es sich testen lässt).

/** Kern der Freistellung (ohne DOM, testbar): RGBA-Daten an Ort und Stelle ändern. */
export function removeBackground(d: Uint8ClampedArray, w: number, h: number, hard = 238, soft = 215): void {
  const light = (i: number) => Math.min(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]);
  const seen = new Uint8Array(w * h);
  const stack: number[] = [];
  const push = (x: number, y: number) => { const i = y * w + x; if (!seen[i] && light(i) >= soft) { seen[i] = 1; stack.push(i); } };
  for (let x = 0; x < w; x++) { push(x, 0); push(x, h - 1); }
  for (let y = 0; y < h; y++) { push(0, y); push(w - 1, y); }
  while (stack.length) {
    const i = stack.pop()!;
    const l = light(i);
    // fast weiß: ganz weg, hellgrau am Übergang: halb durchsichtig (weiche Kante)
    d[i * 4 + 3] = l >= hard ? 0 : Math.round(255 * (hard - l) / (hard - soft));
    if (l < hard) continue; // an der Kante nicht weiter ins Motiv laufen
    const x = i % w; const y = (i - x) / w;
    if (x > 0) push(x - 1, y);
    if (x < w - 1) push(x + 1, y);
    if (y > 0) push(x, y - 1);
    if (y < h - 1) push(x, y + 1);
  }
}
