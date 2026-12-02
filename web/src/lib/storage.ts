/**
 * Sicherer Zugriff auf localStorage.
 *
 * Im privaten Modus von Safari (und bei „Alle Cookies blockieren“) wirft localStorage.setItem
 * je nach Version sofort oder sobald ein kleines Kontingent voll ist (QuotaExceededError bzw.
 * SecurityError). Früher brach dadurch mitten in einer Aktion alles ab: Die Anmeldung galt als
 * „offline“, nach dem Login ging es nicht zur Einladung weiter und neue Listen schienen zu scheitern.
 * Der Zwischenspeicher ist nur eine Beschleunigung – wenn er nicht geht, läuft die App ohne ihn weiter.
 */

/** Große, verzichtbare Zwischenspeicher: werden geopfert, wenn der Platz nicht reicht. */
const EXPENDABLE = ['kiepe.details', 'kiepe.lists', 'kiepe.recentRecipes'];

function store(): Storage | null {
  try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; }
}

export function safeGet(key: string): string | null {
  try { return store()?.getItem(key) ?? null; } catch { return null; }
}

/** Schreibt den Wert; gibt false zurück, wenn das nicht möglich war (wirft nie). */
export function safeSet(key: string, value: string): boolean {
  const s = store();
  if (!s) return false;
  try { s.setItem(key, value); return true; } catch { /* voll oder gesperrt */ }
  // Platz schaffen und einmal erneut versuchen
  for (const k of EXPENDABLE) if (k !== key) { try { s.removeItem(k); } catch { /* egal */ } }
  try { s.setItem(key, value); return true; } catch { /* weiter ohne Zwischenspeicher */ }
  try { s.removeItem(key); } catch { /* egal */ }
  return false;
}

export function safeRemove(key: string): void {
  try { store()?.removeItem(key); } catch { /* egal */ }
}

export function safeJson<T>(key: string, fallback: T): T {
  const raw = safeGet(key);
  if (raw === null) return fallback;
  try { return JSON.parse(raw) as T; } catch { return fallback; }
}

/** Dasselbe für sessionStorage (Kochmodus, abgehakte Zutaten): nie werfen. */
export function sessionGet(key: string): string | null {
  try { return sessionStorage.getItem(key); } catch { return null; }
}
export function sessionSet(key: string, value: string): void {
  try { sessionStorage.setItem(key, value); } catch { /* egal */ }
}
export function sessionRemove(key: string): void {
  try { sessionStorage.removeItem(key); } catch { /* egal */ }
}
