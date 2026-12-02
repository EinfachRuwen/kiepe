// Zutaten für Rezepte: data/ingredients/*.txt prüfen und daraus
//  - docs/zutatenbilder/zutaten-bilder.csv (für das Bildmodell, ohne Synonyme)
//  - docs/zutatenbilder/zutaten-synonyme.csv (Übersicht aller Begriffe, die auf ein Bild zeigen)
// erzeugen. Aufruf: node scripts/build-ingredients.mjs [--strict]
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dir = join(root, 'data/ingredients');
const out = join(root, 'docs/zutatenbilder');
const MAX_IMAGES = 2000;

const norm = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ß/g, 'ss').replace(/[^a-z0-9]+/g, ' ').trim();

const items = [];
const errors = [];
const warnings = [];
let category = null;
for (const file of readdirSync(dir).filter((f) => f.endsWith('.txt')).sort()) {
  readFileSync(join(dir, file), 'utf8').split('\n').forEach((raw, i) => {
    const line = raw.trim();
    const where = `${file}:${i + 1}`;
    if (!line || line.startsWith('#')) return;
    if (line.startsWith('@')) { const [id, de, en] = line.slice(1).split('|'); category = { id, de, en }; return; }
    const parts = line.split('|');
    if (parts.length !== 5) { errors.push(`${where}: erwartet 5 Felder, gefunden ${parts.length}`); return; }
    const [id, de, en, motif, syn] = parts.map((p) => p.trim());
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id)) errors.push(`${where}: ungültige id „${id}“`);
    if (!de || !en || !motif) errors.push(`${where}: Name oder Motiv fehlt`);
    if (!category) errors.push(`${where}: kein Bereich (@…) davor`);
    const synonyms = [...new Set(syn.split(';').map((s) => s.trim()).filter(Boolean))].filter((s) => s !== de);
    items.push({ id, de, en, motif, synonyms, category, where });
  });
}

// Doppelte IDs und Begriffe, die auf zwei Bilder zeigen
const ids = new Map();
for (const it of items) { if (ids.has(it.id)) errors.push(`${it.where}: id „${it.id}“ doppelt (schon ${ids.get(it.id)})`); ids.set(it.id, it.where); }
const terms = new Map();
for (const it of items) {
  for (const t of [it.de, ...it.synonyms]) {
    const k = norm(t);
    if (!k) continue;
    const prev = terms.get(k);
    if (prev && prev.id !== it.id) {
      // Hauptname schlägt Synonym: das ist gewollt (z. B. „Zitronensaft“ hat ein eigenes Bild)
      if (norm(prev.de) === k && norm(it.de) === k) errors.push(`${it.where}: Name „${t}“ gibt es schon als ${prev.id}`);
      else warnings.push(`„${t}“: ${prev.id} und ${it.id}`);
      if (norm(it.de) === k) terms.set(k, it);
    } else if (!prev) terms.set(k, it);
  }
}
if (items.length > MAX_IMAGES) errors.push(`${items.length} Bilder, höchstens ${MAX_IMAGES}`);

const csv = (v) => (/[",\n;]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
mkdirSync(out, { recursive: true });
const rows = [['nr', 'id', 'dateiname', 'name_de', 'name_en', 'bereich', 'motiv_en']];
items.forEach((it, i) => rows.push([String(i + 1), it.id, `${it.id}.png`, it.de, it.en, it.category.en, it.motif]));
writeFileSync(join(out, 'zutaten-bilder.csv'), rows.map((r) => r.map(csv).join(',')).join('\n') + '\n');
const syn = [['id', 'name_de', 'bereich', 'anzahl_begriffe', 'begriffe']];
for (const it of items) syn.push([it.id, it.de, it.category.de, String(it.synonyms.length + 1), [it.de, ...it.synonyms].join('; ')]);
writeFileSync(join(out, 'zutaten-synonyme.csv'), syn.map((r) => r.map(csv).join(',')).join('\n') + '\n');

// Nachschlage-Index für die App: Begriff (normalisiert) → Bild-ID. Englische Namen nur, wo frei.
const index = {};
for (const it of items) for (const t of [it.de, ...it.synonyms]) { const k = norm(t); if (k && !(k in index)) index[k] = it.id; }
for (const it of items) { const k = norm(it.en); if (k && !(k in index)) index[k] = it.id; }
writeFileSync(join(root, 'shared/recipe/ingredient-images.generated.ts'),
  `// Automatisch erzeugt von scripts/build-ingredients.mjs aus data/ingredients/*.txt. Nicht von Hand ändern.\n` +
  `export const INGREDIENT_TERMS: Record<string, string> = ${JSON.stringify(index)};\n`);

const byCat = {};
for (const it of items) byCat[it.category.de] = (byCat[it.category.de] ?? 0) + 1;
const totalTerms = items.reduce((n, it) => n + 1 + it.synonyms.length, 0);
console.log(`${items.length} Bilder, ${totalTerms} Begriffe (${terms.size} eindeutig)`);
for (const [k, n] of Object.entries(byCat)) console.log(`  ${String(n).padStart(4)}  ${k}`);
if (warnings.length) console.log(`${warnings.length} Begriffe zeigen auf zwei Bilder${process.argv.includes('--verbose') ? ':\n  ' + warnings.join('\n  ') : ' (--verbose zeigt sie)'}`);
if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
