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
const JSON2 = JSON.stringify({ state: 'ok', title: 'Einkauf · 2 offen – was ist im Korb?', cards: [card('Milch', '1 l'), card('Brot', 'dunkel')].join('\n') });
make('Test Mehrfach Titel', (sc) => {
  const d = sc.dictionary(sc.text(JSON2, 'JSON'));
  const c = sc.chooseCards(d.key('cards'), d.key('title'), true);
  out(sc, 'Mehrfach=[', sc.join(c), ']');
});
make('Test Mehrfach Wenn', (sc) => {
  const d = sc.dictionary(sc.text(JSON2, 'JSON'));
  sc.if(d.key('state'), 'is', 'empty', () => sc.alert(d.key('title'), 'leer'), () => {
    const c = sc.chooseCards(d.key('cards'), d.key('title'), true);
    out(sc, 'Wenn=[', sc.join(c), ']');
  });
});
