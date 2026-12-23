// Erscheinungsbild dieses Geräts: Design, Hell/Dunkel, Akzent der Instanz, Schriftgröße, Kontrast.
import { useSyncExternalStore } from 'react';
import { Appearance, Platform } from 'react-native';
import { safeGet, safeSet } from '@web/lib/storage';

export type Design = 'kiepe' | 'apple' | 'klar' | 'markt';
export const DESIGNS: Design[] = ['kiepe', 'apple', 'klar', 'markt'];
export type TextSize = 'm' | 'l' | 'xl' | 'xxl';
export const TEXT_SCALE: Record<TextSize, number> = { m: 1, l: 1.125, xl: 1.25, xxl: 1.4 };

export interface Mode { theme: 'system' | 'light' | 'dark'; design: Design; accent: string; size: TextSize; contrast: boolean }

const design = safeGet('kiepe.design') as Design | null;
const size = safeGet('kiepe.textSize') as TextSize | null;
let mode: Mode = {
  theme: (safeGet('kiepe.theme') as Mode['theme']) || 'system',
  design: design && DESIGNS.includes(design) ? design : 'kiepe',
  accent: safeGet('kiepe.accent') || '#2f6b4f',
  size: size && size in TEXT_SCALE ? size : 'm',
  contrast: safeGet('kiepe.contrast') === '1',
};
const subs = new Set<() => void>();
const set = (p: Partial<Mode>) => { mode = { ...mode, ...p }; subs.forEach((f) => f()); };
/** Auch Tastatur, Auswahlmenüs und Systemblätter sollen zur App passen, nicht nur unsere Flächen. */
const applyNative = () => { if (Platform.OS !== 'web') Appearance.setColorScheme(mode.theme === 'system' ? 'unspecified' : mode.theme); };
applyNative();

export function setThemeMode(theme: Mode['theme']) { if (theme === mode.theme) return; safeSet('kiepe.theme', theme); set({ theme }); applyNative(); }
export function setAccent(accent: string) { if (!/^#[0-9a-f]{6}$/i.test(accent) || accent === mode.accent) return; safeSet('kiepe.accent', accent); set({ accent }); }
export function setDesign(d: Design) { safeSet('kiepe.design', d); set({ design: d }); }
export function setTextSize(s: TextSize) { safeSet('kiepe.textSize', s); set({ size: s }); }
export function setContrast(c: boolean) { safeSet('kiepe.contrast', c ? '1' : '0'); set({ contrast: c }); }
export const getMode = () => mode;
export const useMode = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, getMode, getMode);
