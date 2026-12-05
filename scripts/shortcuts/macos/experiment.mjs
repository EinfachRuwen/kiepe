// Kleine Test-Kurzbefehle für den Mac: jeweils eine Fähigkeit, Ergebnis über „Stoppen und ausgeben“.
// node scripts/shortcuts/macos/experiment.mjs <Ordner>
import { mkdirSync, writeFileSync } from 'node:fs';
import { Shortcut, toPlist, txt, v } from '../kit.mjs';

const dir = process.argv[2] ?? 'exp';
mkdirSync(dir, { recursive: true });
const out = (sc, ...parts) => sc.act('output', { WFOutput: txt(...parts) });
const all = [];
const make = (name, fn, extra = {}) => { const sc = new Shortcut(name); fn(sc); const p = { ...sc.plist(), WFWorkflowOutputContentItemClasses: ['WFStringContentItem'], ...extra(sc) }; all.push([name, p]); };

// 1. Einrichtungsfrage: Text-Aktion 0 wird beim Import gefragt
make('Test Frage', (sc) => {
  const t = sc.text('', 'Code');
  out(sc, 'Antwort: ', t);
}, () => ({ WFWorkflowImportQuestions: [{ ActionIndex: 0, Category: 'Parameter', ParameterKey: 'WFTextActionText', Text: 'Füge deinen Kiepe-Code ein', DefaultValue: '' }] }));

// 2./3. Datei lesen und speichern im Ordner „Kurzbefehle“
make('Test Datei', (sc) => {
  sc.saveFile(sc.text('hallo datei'), 'kiepe-test.txt');
  const f = sc.getFile('kiepe-test.txt');
  out(sc, 'Datei: ', sc.text([f]));
}, () => ({}));

// 4. Abruf vom Kiepe-Server (Adresse und Token kommen über die Einrichtungsfrage)
make('Test Netz', (sc) => {
  const code = sc.text('', 'Code');
  const d = sc.dictionary(code);
  sc.set('Adresse', d.key('url'));
  sc.set('Token', d.key('token'));
  const r = sc.dictionary(sc.request([v('Adresse'), '/api/shortcut/hello'], { headers: { Authorization: txt('Bearer ', v('Token')), Accept: 'application/json' } }));
  out(sc, 'Netz: ', r.key('message'));
}, () => ({ WFWorkflowImportQuestions: [{ ActionIndex: 0, Category: 'Parameter', ParameterKey: 'WFTextActionText', Text: 'Füge deinen Kiepe-Code ein', DefaultValue: '' }] }));

for (const [name, p] of all) writeFileSync(`${dir}/${name}.plist`, toPlist(p));
console.log(all.map(([n]) => n).join('\n'));
