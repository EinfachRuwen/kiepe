import { useCallback, useRef } from 'react';
/** Dieselbe Funktion über alle Durchgänge, die immer den neuesten Stand benutzt: So bleiben unveränderte Zeilen liegen. */
export function useStable<A extends unknown[]>(fn: (...a: A) => void): (...a: A) => void {
  const now = useRef(fn);
  now.current = fn;
  return useCallback((...a: A) => now.current(...a), []);
}
