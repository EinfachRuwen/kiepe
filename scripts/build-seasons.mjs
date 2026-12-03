// data/seasons.txt (+ deutsche Namen aus data/ingredients) -> shared/seasons.generated.ts (Daten eingebaut, kein Laufzeit-Fetch).
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
const dir = new URL('../data/ingredients/', import.meta.url);
const text = readFileSync(new URL('../data/seasons.txt', import.meta.url), 'utf8')
  .split('\n').filter((l) => l.trim() && !l.startsWith('#')).join('\n');
const de = {};
for (const f of readdirSync(dir)) for (const l of readFileSync(new URL(f, dir), 'utf8').split('\n')) {
  if (!l || l.startsWith('#') || l.startsWith('@')) continue;
  const [id, name] = l.split('|');
  de[id] = name;
}
const names = {};
for (const l of text.split('\n')) { const id = l.split('|')[0]; if (!de[id]) throw new Error(`Unbekannte Zutaten-ID in seasons.txt: ${id}`); names[id] = de[id]; }
writeFileSync(new URL('../shared/seasons.generated.ts', import.meta.url),
  `// Erzeugt von scripts/build-seasons.mjs aus data/seasons.txt. Nicht von Hand ändern.\nexport const SEASON_TEXT = ${JSON.stringify(text)};\nexport const SEASON_NAMES: Record<string, string> = ${JSON.stringify(names)};\n`);
