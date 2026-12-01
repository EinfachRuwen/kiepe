// Baut shared/catalog.json aus data/catalog.txt (+ data/synonyms-en.txt)
import { readFileSync, writeFileSync } from 'node:fs';

const norm = (s) =>
  s.toLowerCase().normalize('NFKD')
    .replace(/ß/g, 'ss').replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue')
    .replace(/a\u0308/g, 'ae').replace(/o\u0308/g, 'oe').replace(/u\u0308/g, 'ue')
    .replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
const slug = (s) => norm(s).replace(/ /g, '-');

const files = ['catalog.txt'];
const categories = new Map();
const items = new Map();
const order = [];
let cat = null;
for (const f of files) {
  for (const raw of readFileSync(`data/${f}`, 'utf8').split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    if (line.startsWith('@')) {
      const [id, de, en, icon] = line.slice(1).split('|');
      if (!categories.has(id)) { categories.set(id, { id, de, en, icon }); order.push(id); }
      cat = categories.get(id);
      continue;
    }
    const [de, en, icon, syn = ''] = line.split('|').map((x) => x.trim());
    const key = norm(de);
    const synonyms = syn.split(';').map((x) => x.trim()).filter(Boolean);
    if (items.has(key)) {
      const ex = items.get(key);
      ex.s = [...new Set([...ex.s, ...synonyms])];
      continue;
    }
    items.set(key, { id: slug(de), de, en, c: cat.id, i: icon || cat.icon, s: synonyms });
  }
}
// Zusätzliche englische Synonyme
for (const raw of readFileSync('data/synonyms-en.txt', 'utf8').split('\n')) {
  const line = raw.trim();
  if (!line || line.startsWith('#')) continue;
  const [de, syn] = line.split('|');
  const it = items.get(norm(de));
  if (!it) { console.warn('Unbekannter Artikel in synonyms-en.txt:', de); continue; }
  it.s.push(...syn.split(';').map((x) => x.trim()).filter(Boolean));
}
// Synonyme entfernen, die einem anderen Artikelnamen entsprechen oder doppelt sind
const nameKeys = new Set(items.keys());
let dropped = 0;
for (const [key, it] of items) {
  const seen = new Set([key]);
  it.s = it.s.filter((s) => {
    const n = norm(s.replace(/\s*\(.*?\)\s*/g, ' '));
    if (!n || seen.has(n) || (nameKeys.has(n) && n !== key)) { dropped++; return false; }
    seen.add(n); return true;
  });
}
const ids = new Set();
for (const it of items.values()) {
  let id = it.id, n = 2;
  while (ids.has(id)) id = `${it.id}-${n++}`;
  it.id = id; ids.add(id);
}
const out = {
  version: 1,
  categories: order.map((id) => categories.get(id)),
  items: [...items.values()],
};
writeFileSync('shared/catalog.json', JSON.stringify(out));
console.log(`Katalog: ${out.items.length} Artikel, ${out.categories.length} Kategorien, ${dropped} doppelte Synonyme entfernt`);
