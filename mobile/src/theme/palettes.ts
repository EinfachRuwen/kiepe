import { contrast, mix, oklch as o } from './color';
import type { Design } from './mode';

export interface Palette {
  paper: string; raised: string; sunk: string; ink: string; ink2: string; ink3: string; rule: string;
  accent: string; accentInk: string; accentSoft: string; danger: string; wicker: string;
  scrim: string; toastBg: string; toastInk: string; toastAction: string; shadow: string;
}
export type RoomName = 'base' | 'table' | 'book' | 'shop' | 'herd';
export interface Shape { sm: number; md: number; lg: number; img: number }
type Rooms = Record<RoomName, Palette>;

const kiepe = (dark: boolean, brand: string): Rooms => {
  // Die Instanz darf ihre Akzentfarbe wählen; im Dunkeln wird sie so weit aufgehellt, dass Text darauf lesbar bleibt
  let accent = brand;
  if (dark) { if (brand.toLowerCase() === '#2f6b4f') accent = o(74, 0.09, 155); else for (let p = 0.9; contrast(accent, '#1c1814') < 5 && p > 0; p -= 0.1) accent = mix(brand, '#ffffff', p); }
  const base: Palette = dark ? {
    paper: o(17.5, 0.008, 70), raised: o(21.5, 0.009, 70), sunk: o(14.5, 0.007, 70), ink: o(94, 0.012, 80), ink2: o(76, 0.012, 80), ink3: o(60, 0.01, 80), rule: o(95, 0.01, 80, 0.09),
    accent, accentInk: contrast(accent, '#ffffff') > contrast(accent, '#0c1f16') ? '#ffffff' : o(18, 0.03, 155), accentSoft: mix(accent, o(17.5, 0.008, 70), 0.2), danger: o(72, 0.13, 30), wicker: '#8c6c3d',
    scrim: o(8, 0.01, 70, 0.6), toastBg: o(25, 0.01, 70), toastInk: o(94, 0.012, 80), toastAction: accent, shadow: '#000000',
  } : {
    paper: o(97.2, 0.01, 80), raised: o(99.2, 0.005, 85), sunk: o(94.2, 0.012, 80), ink: o(23, 0.018, 60), ink2: o(45, 0.016, 60), ink3: o(57, 0.012, 60), rule: o(24, 0.02, 60, 0.1),
    accent, accentInk: contrast(accent, '#ffffff') >= 4 ? o(98.5, 0.01, 150) : o(18, 0.03, 155), accentSoft: mix(accent, o(97.2, 0.01, 80), 0.12), danger: o(52, 0.15, 30), wicker: '#c9a46a',
    scrim: o(24, 0.02, 60, 0.4), toastBg: o(23, 0.018, 60), toastInk: o(97.2, 0.01, 80), toastAction: o(82, 0.09, 155), shadow: o(24, 0.02, 60),
  };
  return {
    base,
    table: dark ? base : { ...base, paper: o(98.4, 0.006, 85) },
    book: dark
      ? { ...base, paper: o(20, 0.014, 70), sunk: o(17, 0.012, 70), raised: o(24, 0.015, 70), ink: o(93, 0.02, 85), ink2: o(77, 0.02, 80), ink3: o(61, 0.015, 75), rule: o(95, 0.02, 80, 0.1) }
      : { ...base, paper: o(95.4, 0.022, 84), sunk: o(92, 0.026, 82), raised: o(98, 0.012, 84), ink: o(24, 0.025, 55), ink2: o(44, 0.025, 55), ink3: o(56, 0.02, 55), rule: o(30, 0.03, 60, 0.14) },
    shop: night(o(17, 0.012, 250), o(22, 0.014, 250), o(13.5, 0.01, 250), o(95, 0.008, 250), o(75, 0.012, 250), o(60, 0.012, 250), o(95, 0.01, 250, 0.1), o(76, 0.1, 155), o(18, 0.03, 155)),
    herd: night(o(19, 0.018, 60), o(24, 0.02, 60), o(15.5, 0.015, 60), o(95, 0.02, 85), o(78, 0.03, 80), o(62, 0.03, 70), o(95, 0.02, 80, 0.1), o(78, 0.11, 75), o(20, 0.04, 70)),
  };
};
/** Laden und Herd sind immer dunkel: im Markt blendet nichts, am Herd liest man aus der Ferne. */
const night = (paper: string, raised: string, sunk: string, ink: string, ink2: string, ink3: string, rule: string, accent: string, accentInk: string): Palette => ({
  paper, raised, sunk, ink, ink2, ink3, rule, accent, accentInk, accentSoft: mix(accent, paper, 0.18), danger: o(72, 0.13, 30), wicker: '#8c6c3d', scrim: 'rgba(0,0,0,0.6)', toastBg: raised, toastInk: ink, toastAction: accent, shadow: '#000000',
});

const apple = (dark: boolean): Rooms => {
  const base: Palette = dark ? {
    paper: '#000000', raised: '#1c1c1e', sunk: '#2c2c2e', ink: '#ffffff', ink2: 'rgba(235,235,245,0.72)', ink3: 'rgba(235,235,245,0.55)', rule: 'rgba(84,84,88,0.65)',
    accent: '#30d158', accentInk: '#000000', accentSoft: '#0c2a14', danger: '#ff453a', wicker: '#ff9f0a', scrim: 'rgba(0,0,0,0.6)', toastBg: '#2c2c2e', toastInk: '#ffffff', toastAction: '#30d158', shadow: '#000000',
  } : {
    paper: '#f2f2f7', raised: '#ffffff', sunk: '#e5e5ea', ink: '#000000', ink2: 'rgba(60,60,67,0.8)', ink3: 'rgba(60,60,67,0.66)', rule: 'rgba(60,60,67,0.2)',
    accent: '#1f7a36', accentInk: '#ffffff', accentSoft: '#dcebe0', danger: '#d70015', wicker: '#c93400', scrim: 'rgba(0,0,0,0.4)', toastBg: '#ffffff', toastInk: '#000000', toastAction: '#1f7a36', shadow: '#000000',
  };
  return {
    base, table: base, book: dark ? base : { ...base, paper: '#ffffff', sunk: '#f2f2f7', raised: '#ffffff' },
    shop: night('#000000', '#1c1c1e', '#1c1c1e', '#ffffff', 'rgba(235,235,245,0.72)', 'rgba(235,235,245,0.56)', 'rgba(84,84,88,0.65)', '#30d158', '#000000'),
    herd: night('#000000', '#1c1c1e', '#1c1c1e', '#ffffff', 'rgba(235,235,245,0.72)', 'rgba(235,235,245,0.56)', 'rgba(84,84,88,0.65)', '#ff9f0a', '#000000'),
  };
};

const klar = (dark: boolean): Rooms => {
  const base: Palette = dark ? {
    paper: o(14, 0.004, 260), raised: o(18, 0.004, 260), sunk: o(21, 0.004, 260), ink: o(96, 0.002, 250), ink2: o(78, 0.003, 250), ink3: o(64, 0.004, 250), rule: o(96, 0.002, 250, 0.2),
    accent: o(96, 0.002, 250), accentInk: o(14, 0.004, 260), accentSoft: o(25, 0.004, 260), danger: o(72, 0.17, 27), wicker: o(64, 0.004, 250), scrim: o(8, 0.004, 260, 0.78), toastBg: o(96, 0.002, 250), toastInk: o(14, 0.004, 260), toastAction: o(14, 0.004, 260), shadow: '#000000',
  } : {
    paper: o(98.6, 0.002, 250), raised: o(99.8, 0.001, 250), sunk: o(95.6, 0.003, 250), ink: o(15, 0.004, 260), ink2: o(38, 0.005, 260), ink3: o(50, 0.005, 260), rule: o(15, 0.004, 260, 0.16),
    accent: o(15, 0.004, 260), accentInk: o(98.6, 0.002, 250), accentSoft: o(94, 0.003, 250), danger: o(50, 0.2, 27), wicker: o(50, 0.005, 260), scrim: o(20, 0.004, 260, 0.45), toastBg: o(15, 0.004, 260), toastInk: o(98.6, 0.002, 250), toastAction: o(98.6, 0.002, 250), shadow: '#000000',
  };
  const n = night(o(12, 0.003, 260), o(17, 0.003, 260), o(17, 0.003, 260), o(98, 0.002, 250), o(78, 0.003, 250), o(64, 0.004, 250), o(98, 0.002, 250, 0.28), o(98, 0.002, 250), o(12, 0.003, 260));
  return { base, table: base, book: base, shop: n, herd: n };
};

const markt = (dark: boolean): Rooms => {
  const accent = dark ? o(70, 0.16, 38) : '#c33a1f';
  const base: Palette = {
    paper: dark ? o(20, 0.02, 55) : o(96.6, 0.022, 88), raised: dark ? o(24.5, 0.022, 55) : o(98.8, 0.012, 90), sunk: dark ? o(16.5, 0.018, 55) : o(93, 0.03, 85),
    ink: dark ? o(95, 0.025, 88) : o(25, 0.035, 50), ink2: dark ? o(79, 0.03, 85) : o(42, 0.035, 55), ink3: dark ? o(65, 0.03, 80) : o(53, 0.035, 60), rule: dark ? o(95, 0.03, 85, 0.14) : o(30, 0.05, 55, 0.15),
    accent, accentInk: dark ? o(18, 0.03, 40) : o(98.5, 0.01, 90), accentSoft: dark ? o(31, 0.06, 35) : o(92, 0.045, 40), danger: dark ? o(76, 0.13, 20) : o(40, 0.15, 20), wicker: dark ? o(80, 0.13, 85) : o(46, 0.1, 75),
    scrim: dark ? o(8, 0.02, 50, 0.62) : o(30, 0.05, 50, 0.42), toastBg: dark ? o(95, 0.025, 88) : o(25, 0.035, 50), toastInk: dark ? o(20, 0.02, 55) : o(96.6, 0.022, 88), toastAction: dark ? '#c33a1f' : o(82, 0.12, 60), shadow: o(35, 0.06, 55),
  };
  return {
    base, table: base, book: { ...base, paper: dark ? o(21.5, 0.022, 55) : o(95.2, 0.036, 88), sunk: dark ? o(17.5, 0.02, 55) : o(91.5, 0.04, 85) },
    shop: night(o(22, 0.035, 55), o(27.5, 0.04, 55), o(18, 0.03, 55), o(95, 0.03, 88), o(80, 0.035, 82), o(66, 0.035, 75), o(95, 0.03, 88, 0.16), o(85, 0.12, 88), o(22, 0.035, 55)),
    herd: night(o(21, 0.028, 50), o(26.5, 0.032, 50), o(17, 0.025, 50), o(95, 0.03, 88), o(80, 0.035, 82), o(66, 0.035, 75), o(95, 0.03, 88, 0.15), o(72, 0.16, 40), o(18, 0.03, 40)),
  };
};

export const rooms = (design: Design, dark: boolean, brand: string): Rooms => design === 'apple' ? apple(dark) : design === 'klar' ? klar(dark) : design === 'markt' ? markt(dark) : kiepe(dark, brand);
export const shapes: Record<Design, Shape> = {
  kiepe: { sm: 10, md: 16, lg: 20, img: 16 }, apple: { sm: 10, md: 14, lg: 24, img: 14 }, klar: { sm: 2, md: 2, lg: 2, img: 0 }, markt: { sm: 12, md: 16, lg: 20, img: 16 },
};
/** Kennfarben der Listen und Kochbücher */
export const LIST_COLORS: Record<string, string> = { weide: '#2f6b4f', moos: '#4a5d23', hafer: '#8a5a19', beere: '#9b2c48', see: '#1f5f8b', kohle: '#3b3a36', paprika: '#b0361f', lavendel: '#5e4b8b' };
