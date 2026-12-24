// localStorage und sessionStorage für den geteilten Store. Muss vor allem anderen geladen werden (siehe entry.ts).
import 'expo-sqlite/localStorage/install';
import { AppState } from 'react-native';
import { LazyStorage } from './lazy-storage';

const lazy = new LazyStorage(globalThis.localStorage);
Object.defineProperty(globalThis, 'localStorage', { value: lazy, configurable: true, writable: true });
/** Alles Gemerkte sofort sichern. Im Hintergrund kann das System die App jederzeit beenden. */
export const flushStorage = () => lazy.flush();
AppState.addEventListener('change', (s) => { if (s !== 'active') flushStorage(); });

class MemoryStorage {
  private m = new Map<string, string>();
  get length() { return this.m.size; }
  key(i: number) { return [...this.m.keys()][i] ?? null; }
  getItem(k: string) { return this.m.get(k) ?? null; }
  setItem(k: string, v: string) { this.m.set(k, String(v)); }
  removeItem(k: string) { this.m.delete(k); }
  clear() { this.m.clear(); }
}
if (typeof (globalThis as any).sessionStorage === 'undefined') (globalThis as any).sessionStorage = new MemoryStorage();
