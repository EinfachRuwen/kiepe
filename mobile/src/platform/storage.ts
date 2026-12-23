// localStorage und sessionStorage für den geteilten Store. Muss vor allem anderen geladen werden (siehe entry.ts).
import 'expo-sqlite/localStorage/install';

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
