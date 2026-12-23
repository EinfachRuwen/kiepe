// Die Gestaltung ist in OKLCH festgelegt (docs/konzept/DESIGN.md §4); React Native braucht RGB.
const gamma = (x: number) => (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055);
const byte = (x: number) => Math.round(Math.min(1, Math.max(0, x)) * 255);

/** Helligkeit in Prozent, wie in CSS: oklch(47% 0.075 155 / 0.5) */
export function oklch(l: number, c: number, h: number, a = 1): string {
  const L = l / 100;
  const A = c * Math.cos((h * Math.PI) / 180);
  const B = c * Math.sin((h * Math.PI) / 180);
  const l3 = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m3 = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s3 = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  const rgb = [4.0767416621 * l3 - 3.3077115913 * m3 + 0.2309699292 * s3, -1.2684380046 * l3 + 2.6097574011 * m3 - 0.3413193965 * s3, -0.0041960863 * l3 - 0.7034186147 * m3 + 1.707614701 * s3].map((x) => byte(gamma(x)));
  return a === 1 ? `#${rgb.map((x) => x.toString(16).padStart(2, '0')).join('')}` : `rgba(${rgb.join(',')},${a})`;
}

export function toRgb(c: string): [number, number, number, number] {
  if (c.startsWith('#')) {
    const h = c.length === 4 ? [...c.slice(1)].map((x) => x + x).join('') : c.slice(1);
    return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)).concat(h.length === 8 ? parseInt(h.slice(6), 16) / 255 : 1) as [number, number, number, number];
  }
  const m = c.match(/[\d.]+/g)!.map(Number);
  return [m[0], m[1], m[2], m[3] ?? 1];
}
export function alpha(c: string, a: number): string { const [r, g, b] = toRgb(c); return `rgba(${r},${g},${b},${a})`; }
/** Anteil `p` von a, Rest b */
export function mix(a: string, b: string, p: number): string {
  const x = toRgb(a), y = toRgb(b);
  return `#${[0, 1, 2].map((i) => Math.round(x[i] * p + y[i] * (1 - p)).toString(16).padStart(2, '0')).join('')}`;
}
const lum = (c: string) => { const [r, g, b] = toRgb(c).map((x, i) => (i === 3 ? x : (x / 255 <= 0.03928 ? x / 255 / 12.92 : ((x / 255 + 0.055) / 1.055) ** 2.4))); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const contrast = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
