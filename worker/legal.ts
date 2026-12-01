// Impressum und Datenschutzerklärung: wahlweise externer Link oder Markdown-Text (in den Einstellungen gespeichert).
import { safeHttpUrl } from '../shared/safe-url';

export const LEGAL_KINDS = ['imprint', 'privacy'] as const;
export type LegalKind = (typeof LEGAL_KINDS)[number];
export type LegalMode = 'off' | 'url' | 'markdown';

export const LEGAL_DEFAULTS: Record<string, string> = {
  imprint_mode: 'off', imprint_url: '', imprint_md: '',
  privacy_mode: 'off', privacy_url: '', privacy_md: '',
};

export function legalEntry(settings: Record<string, string>, kind: LegalKind) {
  const mode = (settings[`${kind}_mode`] ?? 'off') as LegalMode;
  const url = safeHttpUrl(settings[`${kind}_url`]);
  const markdown = settings[`${kind}_md`] ?? '';
  if (mode === 'url' && url) return { mode, url, markdown: '' };
  if (mode === 'markdown' && markdown.trim()) return { mode, url: null, markdown };
  return { mode: 'off' as LegalMode, url: null, markdown: '' };
}

/** Kurzfassung für Fußzeilen (ohne Text): ob und wohin verlinkt wird. */
export function publicLegal(settings: Record<string, string>) {
  const out: Record<LegalKind, { mode: LegalMode; url: string | null }> = {} as any;
  for (const k of LEGAL_KINDS) { const e = legalEntry(settings, k); out[k] = { mode: e.mode, url: e.url }; }
  return out;
}
