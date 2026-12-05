// Versuchs-Kurzbefehle für den Mac: Karten-Menü (vCards). node scripts/shortcuts/macos/experiment.mjs <Ordner>
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { Shortcut, toPlist, txt } from '../kit.mjs';

const icons = readFileSync(new URL('../../../shared/shortcut-icons.ts', import.meta.url), 'utf8');
const icon = (k) => icons.match(new RegExp(`  ${k}: '([^']+)'`))[1];
const card = (name, sub, ic) => ['BEGIN:VCARD', 'VERSION:3.0', `N;CHARSET=utf-8:${name};;;;`, `FN;CHARSET=utf-8:${name}`, `ORG;CHARSET=utf-8:${sub};`, ...(ic ? [`PHOTO;ENCODING=b:${icon(ic)}`] : []), 'END:VCARD'].join('\n');
const cards = [card('Einkaufsliste', '7 offen · Einkauf', 'list'), card('Heute', 'Linsensuppe · 30 Min', 'today'), card('Ohne Bild', 'nur Text', null)].join('\n');

const dir = process.argv[2] ?? 'exp';
mkdirSync(dir, { recursive: true });
for (const [name, multi] of [['Test Karten', false], ['Test Karten Mehrfach', true]]) {
  const sc = new Shortcut(name);
  const t = sc.text(cards, 'Karten');
  const f = sc.setName(t, 'Kiepe.vcf');
  const c = sc.chooseList(f.as('WFContactContentItem'), 'Kiepe', multi);
  const j = sc.join(c);
  sc.act('output', { WFOutput: txt('A=[', c.as('WFStringContentItem'), '] B=[', c.prop('Name'), '] C=[', j, ']') });
  writeFileSync(`${dir}/${name}.plist`, toPlist({ ...sc.plist(), WFWorkflowOutputContentItemClasses: ['WFStringContentItem'] }));
  console.log(name);
}
