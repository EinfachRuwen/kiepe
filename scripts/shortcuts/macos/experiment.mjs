// Versuchs-Kurzbefehle für den Mac (Modus „nur-versuch“). node scripts/shortcuts/macos/experiment.mjs <Ordner>
// Aktuell: Wahl aus Karten zurück auf einen festen Schlüssel – „Wörterbuchwert abrufen“ oder Vergleich im „Wenn“.
import { mkdirSync, writeFileSync } from 'node:fs';
import { Shortcut, toPlist, txt, v, CLS } from '../kit.mjs';

const card = (name, sub) => ['BEGIN:VCARD', 'VERSION:3.0', `N;CHARSET=utf-8:${name};;;;`, `FN;CHARSET=utf-8:${name}`, `ORG;CHARSET=utf-8:${sub};`, 'END:VCARD'].join('\n');
const JSON_TEXT = JSON.stringify({ cards: [card('Einkaufsliste', '7 offen'), card('Heute', 'Linsensuppe')].join('\n'), keys: { Einkaufsliste: 'list', Heute: 'today' }, labels: { list: 'Einkaufsliste', today: 'Heute' } });

const dir = process.argv[2] ?? 'exp';
mkdirSync(dir, { recursive: true });
const out = (sc, ...parts) => sc.act('output', { WFOutput: txt(...parts) });
const make = (name, body) => {
  const sc = new Shortcut(name);
  const d = sc.dictionary(sc.text(JSON_TEXT, 'JSON'));
  body(sc, d);
  writeFileSync(`${dir}/${name}.plist`, toPlist({ ...sc.plist(), WFWorkflowOutputContentItemClasses: ['WFStringContentItem'] }));
  console.log(name);
};
make('Test Wert', (sc, d) => out(sc, 'Wert=[', sc.getValue(d.key('keys'), 'Heute'), ']'));
make('Test Wahl', (sc, d) => {
  const c = sc.chooseCards(d.key('cards'), 'Kiepe');
  out(sc, 'Wahl=[', sc.getValue(d.key('keys'), c.as(CLS.text)), ']');
});
make('Test Wenn', (sc, d) => {
  const c = sc.chooseCards(d.key('cards'), 'Kiepe');
  sc.setText('Ergebnis', 'nein');
  sc.if(c.as(CLS.text), 'is', [d.key('labels').key('today')], () => sc.setText('Ergebnis', 'ja'));
  out(sc, 'Wenn=[', c.as(CLS.text), ' → ', v('Ergebnis'), ']');
});
