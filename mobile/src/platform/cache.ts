// Letzter Stand jeder gelesenen Seite auf dem Gerät: Ohne Netz zeigt die App ihn weiter an.
import { safeGet, safeRemove, safeSet } from '@web/lib/storage';

const PRE = 'kiepe.c:';
const INDEX = 'kiepe.cIndex';
const MAX_ENTRIES = 400;
const MAX_BYTES = 1_500_000;

let index: string[] = (() => { try { return JSON.parse(safeGet(INDEX) ?? '[]'); } catch { return []; } })();
let timer: ReturnType<typeof setTimeout> | undefined;
const saveIndex = () => { timer ??= setTimeout(() => { timer = undefined; safeSet(INDEX, JSON.stringify(index)); }, 1000); };

export function cacheGet<T>(path: string): T | undefined {
  const raw = safeGet(PRE + path);
  if (raw === null || raw === '{}') return undefined; // „{}“: Rest einer abgebrochenen Antwort
  try { return JSON.parse(raw) as T; } catch { return undefined; }
}
export function cacheSet(path: string, data: unknown) {
  const raw = JSON.stringify(data);
  if (raw === undefined || raw.length > MAX_BYTES) return;
  safeSet(PRE + path, raw);
  if (index[index.length - 1] !== path) index = [...index.filter((p) => p !== path), path];
  while (index.length > MAX_ENTRIES) safeRemove(PRE + index.shift()!);
  saveIndex();
}
export function cacheClear() {
  for (const p of index) safeRemove(PRE + p);
  index = [];
  safeRemove(INDEX);
}
