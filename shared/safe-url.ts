/** Gibt die Adresse nur zurück, wenn sie http(s) ist – sonst null (kein javascript:, data: usw. in Links). */
export function safeHttpUrl(url: string | null | undefined): string | null {
  if (!url || typeof url !== 'string') return null;
  try {
    const u = new URL(url);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : null;
  } catch {
    return null;
  }
}

/** Erlaubte Link-Ziele in Markdown-Texten: http(s), mailto:, tel: und Pfade dieser Instanz. */
export function safeLinkUrl(url: string): string | null {
  const s = url.trim();
  if (/^\/(?![/\\])/.test(s)) return s;
  if (/^(mailto|tel):[^\s<>"']+$/i.test(s)) return s;
  return safeHttpUrl(s);
}
