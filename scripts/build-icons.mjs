// Erzeugt public/icons.svg (Katalog/Oberfläche) und public/icons-extra.svg (Auswahl für eigene Artikel)
// Quellen: eigene Icons (data/custom-icons.json), Microsoft Fluent Emoji Flat (MIT),
// OpenMoji (CC BY-SA 4.0) und Noto Emoji (Apache-2.0) als Rückfall.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const fluent = require('@iconify-json/fluent-emoji-flat/icons.json');
const fluentMeta = require('@iconify-json/fluent-emoji-flat/metadata.json');
const openmoji = require('@iconify-json/openmoji/icons.json');
const noto = require('@iconify-json/noto/icons.json');
const custom = JSON.parse(readFileSync('data/custom-icons.json', 'utf8'));
delete custom._comment;

const catalog = JSON.parse(readFileSync('shared/catalog.json', 'utf8'));
const UI_ICONS = ['basket', 'shopping-cart', 'shopping-bags', 'spiral-notepad', 'memo', 'package', 'bell', 'credit-card', 'card-index',
  'fork-and-knife-with-plate', 'calendar', 'chart-increasing', 'money-bag', 'house', 'convenience-store', 'department-store', 'shopping-cart'];

function lookup(set, key) {
  let k = key; const seen = new Set();
  while (set.aliases && set.aliases[k] && !set.icons[k] && !seen.has(k)) { seen.add(k); k = set.aliases[k].parent; }
  const ic = set.icons[k];
  if (!ic) return null;
  return { body: ic.body, w: ic.width || set.width || 16, h: ic.height || set.height || 16 };
}
function resolve(key) {
  if (custom[key]) return { body: custom[key], w: 32, h: 32, src: 'kiepe' };
  let r = lookup(fluent, key); if (r) return { ...r, src: 'fluent' };
  r = lookup(openmoji, key); if (r) return { ...r, src: 'openmoji' };
  r = lookup(noto, key); if (r) return { ...r, src: 'noto' };
  return null;
}
function symbol(key, r) {
  // IDs je Icon eindeutig machen, damit sich Verläufe im Sprite nicht überschneiden
  const body = r.body.replace(/id="([^"]+)"/g, `id="${key}-$1"`).replace(/url\(#([^)]+)\)/g, `url(#${key}-$1)`).replace(/href="#([^"]+)"/g, `href="#${key}-$1"`);
  return `<symbol id="${key}" viewBox="0 0 ${r.w} ${r.h}">${body}</symbol>`;
}
const main = new Set([...UI_ICONS, ...catalog.categories.map((c) => c.icon), ...catalog.items.map((i) => i.i)]);
const missing = []; const sources = {}; const symbols = [];
for (const key of [...main].sort()) {
  const r = resolve(key);
  if (!r) { missing.push(key); continue; }
  sources[key] = r.src; symbols.push(symbol(key, r));
}
if (missing.length) { console.error('Fehlende Icons:', missing.join(', ')); process.exitCode = 1; }

// Zusatzauswahl: Essen, Natur, Gegenstände, Aktivitäten aus Fluent (ohne Hauttöne)
const extraKeys = [];
for (const cat of ['Food & Drink', 'Animals & Nature', 'Objects', 'Activities', 'Travel & Places']) {
  for (const k of fluentMeta.categories[cat] || []) {
    if (/-(light|dark|medium)/.test(k) || main.has(k) || !fluent.icons[k]) continue;
    extraKeys.push(k);
  }
}
const extraSymbols = [];
for (const k of [...new Set(extraKeys)].sort()) { const r = resolve(k); if (r) { extraSymbols.push(symbol(k, r)); sources[k] = r.src; } }

mkdirSync('public', { recursive: true });
const wrap = (s) => `<svg xmlns="http://www.w3.org/2000/svg" style="display:none">${s.join('')}</svg>`;
writeFileSync('public/icons.svg', wrap(symbols));
writeFileSync('public/icons-extra.svg', wrap(extraSymbols));
const count = (src) => Object.values(sources).filter((s) => s === src).length;
writeFileSync('shared/icons.json', JSON.stringify({ main: [...main].filter((k) => sources[k]).sort(), extra: Object.keys(sources).filter((k) => !main.has(k)).sort(), sources }));
console.log(`Icons: ${symbols.length} Haupt-Sprite, ${extraSymbols.length} Zusatzauswahl (fluent ${count('fluent')}, openmoji ${count('openmoji')}, noto ${count('noto')}, eigene ${count('kiepe')})`);
