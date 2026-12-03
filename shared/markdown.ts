// Kleiner, sicherer Markdown-Parser für Impressum und Datenschutzerklärung.
// Er erzeugt einen Syntaxbaum (kein HTML!) – die Oberfläche rendert ihn als Elemente, rohes HTML wird nie
// interpretiert, sondern als Text angezeigt. Links nur mit http(s), mailto:, tel: oder eigenen Pfaden.
import { safeLinkUrl } from './safe-url';

export type Inline =
  | { t: 'text'; v: string }
  | { t: 'strong'; c: Inline[] }
  | { t: 'em'; c: Inline[] }
  | { t: 'code'; v: string }
  | { t: 'link'; href: string; c: Inline[] }
  | { t: 'br' };

export type Block =
  | { t: 'h'; level: 1 | 2 | 3 | 4; c: Inline[] }
  | { t: 'p'; c: Inline[] }
  | { t: 'ul' | 'ol'; items: Inline[][] }
  | { t: 'quote'; c: Inline[] }
  | { t: 'hr' }
  /** Codeblock (``` … ```), Text bleibt unverändert */
  | { t: 'pre'; lang: string; v: string }
  /** einfache Tabelle (| a | b |, zweite Zeile |---|---|) */
  | { t: 'table'; head: Inline[][]; rows: Inline[][][] };

const MAX_DEPTH = 6;

export function parseInline(src: string, depth = 0): Inline[] {
  const out: Inline[] = [];
  let buf = '';
  const flush = () => { if (buf) { out.push({ t: 'text', v: buf }); buf = ''; } };
  let i = 0;
  while (i < src.length) {
    const rest = src.slice(i);
    let m: RegExpExecArray | null;
    if (rest.startsWith('\\') && i + 1 < src.length && /[\\`*_[\]()#+\-.!<>]/.test(src[i + 1])) { buf += src[i + 1]; i += 2; continue; }
    if (rest.startsWith('  \n') || rest.startsWith('\\\n')) { flush(); out.push({ t: 'br' }); i += 3; continue; }
    if ((m = /^`([^`]+)`/.exec(rest))) { flush(); out.push({ t: 'code', v: m[1] }); i += m[0].length; continue; }
    if (depth < MAX_DEPTH && (m = /^\[([^\]]+)\]\(\s*([^)\s]+)(?:\s+"[^"]*")?\s*\)/.exec(rest))) {
      flush();
      const href = safeLinkUrl(m[2]);
      if (href) out.push({ t: 'link', href, c: parseInline(m[1], depth + 1) });
      else out.push(...parseInline(m[1], depth + 1)); // unsicheres Ziel: nur der Text bleibt
      i += m[0].length;
      continue;
    }
    if ((m = /^<((?:https?:\/\/|mailto:)[^\s<>]+)>/.exec(rest))) {
      flush();
      const href = safeLinkUrl(m[1]);
      out.push(href ? { t: 'link', href, c: [{ t: 'text', v: m[1].replace(/^mailto:/, '') }] } : { t: 'text', v: m[0] });
      i += m[0].length;
      continue;
    }
    if (depth < MAX_DEPTH && (m = /^(\*\*|__)(?=\S)([\s\S]*?\S)\1/.exec(rest))) { flush(); out.push({ t: 'strong', c: parseInline(m[2], depth + 1) }); i += m[0].length; continue; }
    if (depth < MAX_DEPTH && (m = /^(\*|_)(?=\S)([\s\S]*?\S)\1(?![*_])/.exec(rest))) { flush(); out.push({ t: 'em', c: parseInline(m[2], depth + 1) }); i += m[0].length; continue; }
    buf += src[i];
    i++;
  }
  flush();
  return out;
}

export function parseMarkdown(src: string): Block[] {
  const lines = (src ?? '').replace(/\r\n?/g, '\n').slice(0, 100_000).split('\n');
  const blocks: Block[] = [];
  let para: string[] = [];
  let list: { t: 'ul' | 'ol'; items: string[] } | null = null;
  const flushPara = () => { if (para.length) { blocks.push({ t: 'p', c: parseInline(para.join('\n')) }); para = []; } };
  const flushList = () => { if (list) { blocks.push({ t: list.t, items: list.items.map((x) => parseInline(x)) }); list = null; } };
  let fence: { lang: string; lines: string[] } | null = null;
  const cells = (l: string) => l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => parseInline(c.trim()));
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    if (fence) {
      if (/^\s{0,3}```\s*$/.test(raw)) { blocks.push({ t: 'pre', lang: fence.lang, v: fence.lines.join('\n') }); fence = null; }
      else fence.lines.push(raw);
      continue;
    }
    const line = raw.replace(/\t/g, '    ');
    let m: RegExpExecArray | null;
    if ((m = /^\s{0,3}```\s*([\w+-]*)\s*$/.exec(line))) { flushPara(); flushList(); fence = { lang: m[1], lines: [] }; continue; }
    if (/^\s*\|.*\|\s*$/.test(line) && /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/.test(lines[i + 1] ?? '')) {
      flushPara(); flushList();
      const head = cells(line);
      const rows: Inline[][][] = [];
      i += 2;
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) rows.push(cells(lines[i++]));
      i--;
      blocks.push({ t: 'table', head, rows });
      continue;
    }
    if (!line.trim()) { flushPara(); flushList(); continue; }
    if ((m = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line))) {
      flushPara(); flushList();
      blocks.push({ t: 'h', level: Math.min(4, m[1].length) as 1 | 2 | 3 | 4, c: parseInline(m[2]) });
      continue;
    }
    if (/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(line)) { flushPara(); flushList(); blocks.push({ t: 'hr' }); continue; }
    if ((m = /^\s{0,3}>\s?(.*)$/.exec(line))) { flushPara(); flushList(); blocks.push({ t: 'quote', c: parseInline(m[1]) }); continue; }
    if ((m = /^\s{0,3}([-*+])\s+(.*)$/.exec(line)) || (m = /^\s{0,3}(\d{1,9})[.)]\s+(.*)$/.exec(line))) {
      flushPara();
      const kind = /\d/.test(m[1]) ? 'ol' : 'ul';
      if (list && list.t !== kind) flushList();
      if (!list) list = { t: kind, items: [] };
      list.items.push(m[2]);
      continue;
    }
    if (list && /^\s{2,}\S/.test(line)) { list.items[list.items.length - 1] += ` ${line.trim()}`; continue; }
    flushList();
    para.push(line.trim() === line ? line : line.trim() + (line.endsWith('  ') ? '  ' : ''));
  }
  if (fence) blocks.push({ t: 'pre', lang: fence.lang, v: fence.lines.join('\n') });
  flushPara(); flushList();
  return blocks;
}
