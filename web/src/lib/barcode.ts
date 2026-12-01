// Strichcode-Erzeugung als SVG: EAN-13 und Code 128 (Teilmenge B/C), QR über qrcode-generator.
import qrcode from 'qrcode-generator';

const EAN_L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
const EAN_G = ['0100111', '0110011', '0011011', '0100001', '0011101', '0111001', '0000101', '0010001', '0001001', '0010111'];
const EAN_R = ['1110010', '1100110', '1101100', '1000010', '1011100', '1001110', '1010000', '1000100', '1001000', '1110100'];
const EAN_PARITY = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];

export function eanChecksum(d12: string): number {
  let s = 0;
  for (let i = 0; i < 12; i++) s += Number(d12[i]) * (i % 2 ? 3 : 1);
  return (10 - (s % 10)) % 10;
}

export function ean13Bits(code: string): string | null {
  const digits = code.replace(/\D/g, '');
  if (digits.length !== 12 && digits.length !== 13) return null;
  const d = digits.length === 12 ? digits + eanChecksum(digits) : digits;
  if (eanChecksum(d.slice(0, 12)) !== Number(d[12])) return null;
  const parity = EAN_PARITY[Number(d[0])];
  let bits = '101';
  for (let i = 1; i <= 6; i++) bits += (parity[i - 1] === 'L' ? EAN_L : EAN_G)[Number(d[i])];
  bits += '01010';
  for (let i = 7; i <= 12; i++) bits += EAN_R[Number(d[i])];
  return bits + '101';
}

const C128 = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213', '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132', '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211', '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313', '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331', '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111', '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214', '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111', '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141', '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141', '114131', '311141', '411131', '211412', '211214', '211232', '2331112',
];

export function code128Bits(text: string): string | null {
  if (!text || /[^\x20-\x7e]/.test(text)) return null;
  const codes: number[] = [];
  const numeric = /^\d+$/.test(text) && text.length % 2 === 0 && text.length >= 4;
  if (numeric) {
    codes.push(105);
    for (let i = 0; i < text.length; i += 2) codes.push(Number(text.slice(i, i + 2)));
  } else {
    codes.push(104);
    for (const ch of text) codes.push(ch.charCodeAt(0) - 32);
  }
  let sum = codes[0];
  for (let i = 1; i < codes.length; i++) sum += codes[i] * i;
  codes.push(sum % 103, 106);
  let bits = '';
  for (const c of codes) {
    const w = C128[c];
    for (let i = 0; i < w.length; i++) bits += (i % 2 ? '0' : '1').repeat(Number(w[i]));
  }
  return bits;
}

/** SVG-Pfad aus Bitfolge */
export function barsSvg(bits: string, height = 80): string {
  let d = '';
  let x = 0;
  while (x < bits.length) {
    if (bits[x] === '1') {
      let w = 1;
      while (bits[x + w] === '1') w++;
      d += `M${x} 0h${w}v${height}h-${w}z`;
      x += w;
    } else x++;
  }
  const q = 10;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-${q} 0 ${bits.length + 2 * q} ${height}" preserveAspectRatio="none" role="img"><rect x="-${q}" width="${bits.length + 2 * q}" height="${height}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}

export function qrSvg(text: string): string {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  return qr.createSvgTag({ cellSize: 6, margin: 4, scalable: true });
}

export function renderCode(format: 'ean13' | 'code128' | 'qr', code: string): string | null {
  if (format === 'qr') return qrSvg(code);
  const bits = format === 'ean13' ? ean13Bits(code) : code128Bits(code);
  return bits ? barsSvg(bits) : null;
}
