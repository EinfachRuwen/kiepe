/**
 * Dateien einlesen (Browser, beim Testen auch Node): ZIP-Archive, .crumb, .paprikarecipe(s), .melarecipe(s), JSON, Markdown, Text, HTML.
 * Liefert die gefundenen Rezepte samt Bildern (als data:-URL) – hochgeladen wird später.
 */
import { gunzip, isGzip, isZip, listZip, readEntry } from './zip';
import { recipesFromJson, recipesFromText } from './formats';
import { parseRecipePage } from './html';
import type { ImportedRecipe } from './model';

export interface FileLike { name: string; size: number; slice: Blob['slice']; arrayBuffer: () => Promise<ArrayBuffer>; stream?: Blob['stream'] }
export interface FileImportResult { recipes: ImportedRecipe[]; skipped: string[] }

const TEXTY = /\.(crumb|json|melarecipe|md|markdown|txt|text|html?|jsonld)$/i;

function decode(b: Uint8Array): string {
  try { return new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(b); } catch { return new TextDecoder('windows-1252').decode(b); }
}

async function fromBytes(name: string, b: Uint8Array, out: FileImportResult, depth: number, progress?: (n: number) => void): Promise<void> {
  if (isZip(b)) { await fromZip(new Blob([b as unknown as ArrayBuffer]), out, depth + 1, progress); return; }
  if (isGzip(b)) { await fromBytes(name.replace(/\.gz$/i, ''), await gunzip(b), out, depth + 1, progress); return; }
  const text = decode(b);
  let found: ImportedRecipe[] = [];
  if (/\.html?$/i.test(name) || /^\s*<(!doctype|html)/i.test(text)) {
    const r = parseRecipePage(text, 'https://example.invalid/');
    if (r.ok) { r.recipe.sourceUrl = null; r.recipe.sourceName = ''; r.recipe.images = r.recipe.images.filter((u) => !u.includes('example.invalid')); found = [r.recipe]; }
  } else found = recipesFromText(text, name.split('/').pop() ?? name);
  if (found.length) { out.recipes.push(...found); progress?.(out.recipes.length); } else out.skipped.push(name);
}

async function fromZip(blob: Blob, out: FileImportResult, depth: number, progress?: (n: number) => void): Promise<void> {
  if (depth > 3) return;
  const entries = await listZip(blob);
  for (const e of entries) {
    const base = e.name.split('/').pop() ?? e.name;
    if (base.startsWith('.') || e.name.startsWith('__MACOSX/')) continue;
    if (!TEXTY.test(base) && !/\.(paprikarecipe|paprikarecipes|melarecipes|zip|gz)$/i.test(base)) { if (!/\.(jpe?g|png|webp|heic|gif)$/i.test(base)) out.skipped.push(e.name); continue; }
    if (e.size > 60_000_000) { out.skipped.push(e.name); continue; }
    try { await fromBytes(e.name, await readEntry(blob, e), out, depth, progress); } catch { out.skipped.push(e.name); }
  }
}

export async function importFiles(files: FileLike[], progress?: (n: number) => void): Promise<FileImportResult> {
  const out: FileImportResult = { recipes: [], skipped: [] };
  for (const f of files) {
    try {
      const head = new Uint8Array(await f.slice(0, 4).arrayBuffer());
      if (isZip(head)) await fromZip(f as unknown as Blob, out, 0, progress);
      else await fromBytes(f.name, new Uint8Array(await f.arrayBuffer()), out, 0, progress);
    } catch {
      out.skipped.push(f.name);
    }
  }
  return out;
}

export const ACCEPT_FILES = '.zip,.crumb,.paprikarecipes,.paprikarecipe,.melarecipes,.melarecipe,.json,.md,.markdown,.txt,.html,.htm';
