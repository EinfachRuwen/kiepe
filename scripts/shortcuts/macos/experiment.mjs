// Kleiner Test-Kurzbefehl für den Mac: Einrichtungsfrage leer lassen → läuft die leere Text-Aktion?
// node scripts/shortcuts/macos/experiment.mjs <Ordner>
import { mkdirSync, writeFileSync } from 'node:fs';
import { Shortcut, toPlist, txt } from '../kit.mjs';

const dir = process.argv[2] ?? 'exp';
mkdirSync(dir, { recursive: true });
const sc = new Shortcut('Test Leer');
const t = sc.question('Bitte leer lassen');
sc.act('output', { WFOutput: txt('Antwort: [', t, ']') });
writeFileSync(`${dir}/Test Leer.plist`, toPlist({ ...sc.plist(), WFWorkflowOutputContentItemClasses: ['WFStringContentItem'] }));
console.log('Test Leer');
