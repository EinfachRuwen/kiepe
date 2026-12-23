import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { Platform, useColorScheme } from 'react-native';
import { Easing } from 'react-native-reanimated';
import { alpha } from './color';
import { TEXT_SCALE, useMode, type Design } from './mode';
import { rooms, shapes, type Palette, type RoomName, type Shape } from './palettes';

export { LIST_COLORS } from './palettes';
export type { Palette, RoomName };

export interface Theme { c: Palette; r: Shape; dark: boolean; design: Design; scale: number; room: RoomName; font: (w: Weight, serif?: boolean, italic?: boolean) => string | undefined }
export type Weight = 400 | 500 | 600;

const GROTESK: Record<Weight, string> = { 400: 'Grotesk', 500: 'GroteskM', 600: 'GroteskS' };
const system = Platform.select({ ios: undefined, default: undefined });

const RoomCtx = createContext<RoomName>('base');
/** Raum wechseln (DESIGN.md §7a): alles darin nimmt die Farben von Tisch, Buch, Laden oder Herd an. */
export function Room({ name, children }: { name: RoomName; children: ReactNode }) { return <RoomCtx.Provider value={name}>{children}</RoomCtx.Provider>; }
export const useRoom = () => useContext(RoomCtx);

export function useTheme(override?: RoomName): Theme {
  const inherited = useContext(RoomCtx);
  const room = override ?? inherited;
  const mode = useMode();
  const sys = useColorScheme();
  const dark = mode.theme === 'dark' || (mode.theme === 'system' && sys === 'dark');
  return useMemo(() => {
    let c = rooms(mode.design, dark, mode.accent)[room];
    if (mode.contrast) c = { ...c, ink2: c.ink, ink3: c.ink2, rule: alpha(c.ink.startsWith('#') ? c.ink : dark ? '#ffffff' : '#000000', 0.45) };
    return {
      c, r: shapes[mode.design], dark: dark || room === 'shop' || room === 'herd', design: mode.design, scale: TEXT_SCALE[mode.size], room,
      font: (w, serif, italic) => {
        if (mode.design === 'apple') return serif ? Platform.select({ ios: 'ui-serif', default: 'serif' }) : system;
        if (serif && mode.design !== 'klar') return italic ? 'VollkornI' : w === 400 ? 'Vollkorn' : 'VollkornM';
        return GROTESK[w];
      },
    };
  }, [mode, dark, room]);
}

/** Eine Kurve, drei Dauern (DESIGN.md §6) */
export const EASE = Easing.bezier(0.2, 0, 0, 1);
export const D1 = 120, D2 = 220, D3 = 320;
export const NAV_H = 58;
/** Für Codes, Adressen und Schlüssel */
export const MONO = Platform.select({ ios: 'Menlo', default: 'monospace' });

export const FONTS = {
  Grotesk: require('@expo-google-fonts/schibsted-grotesk/400Regular/SchibstedGrotesk_400Regular.ttf'),
  GroteskM: require('@expo-google-fonts/schibsted-grotesk/500Medium/SchibstedGrotesk_500Medium.ttf'),
  GroteskS: require('@expo-google-fonts/schibsted-grotesk/600SemiBold/SchibstedGrotesk_600SemiBold.ttf'),
  Vollkorn: require('@expo-google-fonts/vollkorn/400Regular/Vollkorn_400Regular.ttf'),
  VollkornI: require('@expo-google-fonts/vollkorn/400Regular_Italic/Vollkorn_400Regular_Italic.ttf'),
  VollkornM: require('@expo-google-fonts/vollkorn/500Medium/Vollkorn_500Medium.ttf'),
};
