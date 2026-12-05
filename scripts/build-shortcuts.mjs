#!/usr/bin/env node
// Baut die fertigen Kiepe-Kurzbefehle (iPhone, iPad, Mac) als .shortcut-Dateien. Inhalt: scripts/shortcuts/definitions.mjs
//
//   node scripts/build-shortcuts.mjs           → shortcuts/unsigned/*.shortcut (lesbare XML-Property-Lists)
//   node scripts/build-shortcuts.mjs --check   → nur prüfen, ob die Dateien aktuell sind (für CI)
//
// Danach signieren (iOS nimmt nur signierte Kurzbefehle an): node scripts/sign-shortcuts.mjs → public/kurzbefehle/
// Anleitung: docs/KURZBEFEHLE.md
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { toPlist } from './shortcuts/kit.mjs';
import { buildAll, VERSION } from './shortcuts/definitions.mjs';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'shortcuts', 'unsigned');

// ---------- bauen ----------
const all = buildAll();
const check = process.argv.includes('--check');
mkdirSync(OUT, { recursive: true });
let stale = 0;
const manifest = [];
for (const sc of all) {
  const xml = toPlist(sc.plist());
  const file = join(OUT, `${sc.name}.shortcut`);
  manifest.push({ name: sc.name, file: `${sc.name}.shortcut`, actions: sc.actions.length });
  if (check) {
    if (!existsSync(file) || readFileSync(file, 'utf8') !== xml) { console.error(`veraltet: ${file}`); stale++; }
    continue;
  }
  writeFileSync(file, xml);
  console.log(`${sc.name}: ${sc.actions.length} Aktionen → ${file}`);
}
if (check && stale) { console.error('Bitte `node scripts/build-shortcuts.mjs` ausführen und neu signieren.'); process.exit(1); }
if (!check) writeFileSync(join(OUT, 'manifest.json'), JSON.stringify({ version: VERSION, shortcuts: manifest }, null, 2) + '\n');
