// Die fertigen Kiepe-Kurzbefehle (iPhone, iPad, Mac). Gebaut von scripts/build-shortcuts.mjs, geprüft von
// tests/shortcuts.test.ts, Anleitung in docs/KURZBEFEHLE.md. Gespräch mit Kiepe über /api/shortcut/* (worker/routes/shortcut.ts).
//
// Alle Kurzbefehle sind allgemein: Adresse und Token stehen nicht in den Dateien. Beim Hinzufügen fragt die
// Kurzbefehle-App einmal nach dem Kiepe-Code (Einrichtungsfrage, WFWorkflowImportQuestions) und behält ihn fest im
// Kurzbefehl. Keine Dateien, keine Ordner, kein iCloud nötig. Den Code gibt es in Kiepe unter /kurzbefehle.
import { Shortcut, txt, v, input, CLS, COLOR, GLYPH } from './kit.mjs';

export const VERSION = 2; // = SHORTCUT_VERSION in shared/shortcut.ts

// ---------- gemeinsame Bausteine ----------

/** Text der Einrichtungsfrage (erscheint beim Hinzufügen des Kurzbefehls). */
export const QUESTION = 'Füge hier deinen Kiepe-Code ein. Du bekommst ihn in Kiepe auf der Seite „Kurzbefehle“ – beim Laden ist er schon kopiert, also einfach einfügen.';
/** Aufruf von /api/shortcut/<path> mit Token; Ergebnis als Wörterbuch. */
function api(sc, path, body, method = body ? 'POST' : 'GET') {
  const r = sc.request([v('Adresse'), '/api/shortcut/', ...[].concat(path)], {
    method, headers: { Authorization: txt('Bearer ', v('Token')), Accept: 'application/json' }, body,
  });
  return sc.dictionary(r);
}

const TEXT = CLS.text;
const BAD = 'Kiepe hat nicht wie erwartet geantwortet. Ist die Adresse richtig und das Internet da? Zum Prüfen „Kiepe“ öffnen → Verbindung.';

/** Antwort als Mitteilung (oder Hinweis, wenn Kiepe nicht wie erwartet antwortet). */
function say(sc, r, how = 'notify') {
  sc.if(r.key('message'), 'any', null, () => {
    if (how === 'show') sc.show(r.key('message'));
    else if (how === 'alert') sc.alert(r.key('message'), 'Kiepe');
    else sc.notify(r.key('message'));
  }, () => sc.alert(BAD, 'Kiepe'));
}

/**
 * Karten-Menü von Kiepe (GET /api/shortcut/menu?name=…): Karten mit Symbol und Live-Unterzeile zeigen, dann nach
 * dem festen Schlüssel der gewählten Karte verzweigen. cases: [[Schlüssel, (Menüantwort) => {…}], …]
 */
function cardMenu(sc, query, cases) {
  const m = api(sc, ['menu?name=', ...[].concat(query)]);
  sc.if(m.key('cards'), 'empty', null, () => { say(sc, m, 'alert'); sc.stop(); });
  const chosen = sc.chooseCards(m.key('cards'), m.key('title'));
  const key = sc.getValue(m.key('keys'), chosen.as(TEXT));
  for (const [k, fn] of cases) sc.if(key, 'is', k, () => fn(m));
  return m;
}

/** Anfang jedes Kurzbefehls: Kiepe-Code (aus der Einrichtungsfrage) lesen → Variablen Adresse und Token. */
function prelude(sc) {
  const code = sc.question(QUESTION, 'Kiepe-Code');
  sc.comment(`Kiepe-Kurzbefehl „${sc.name}“ (Version ${VERSION}). Oben steht dein Kiepe-Code (Adresse und Zugang), den du beim Hinzufügen eingefügt hast.`);
  const d = sc.dictionary(code);
  sc.set('Adresse', d.key('url'));
  sc.set('Token', d.key('token'));
  sc.if(v('Adresse'), 'empty', null, () => {
    sc.alert('Dieser Kurzbefehl ist noch nicht mit deiner Kiepe verbunden. Öffne in Kiepe die Seite „Kurzbefehle“, lade ihn dort noch einmal und füge beim Hinzufügen deinen Kiepe-Code ein.', 'Kiepe verbinden');
    sc.stop();
  });
}

/** Etwas aus dem Teilen-Menü an Kiepe geben. as: null (Kiepe entscheidet), 'recipe' oder 'receipt'. Endet immer. */
function handleShare(sc, as, after) {
  sc.comment('Was wurde geteilt? Text und Links, PDF oder Foto.');
  const type = sc.typeOf(input);
  sc.setText('Art', 'bild');
  for (const t of ['Text', 'URL', 'Safari', 'Artikel', 'Article']) sc.if(type, 'contains', t, () => sc.setText('Art', 'text'));
  sc.if(type, 'contains', 'PDF', () => sc.setText('Art', 'pdf'));
  sc.setText('Zweck', as ?? 'auto');

  sc.if(v('Art'), 'is', 'text', () => {
    const t = sc.text([input]);
    const links = sc.join(sc.urls(input));
    sc.set('Antwort', api(sc, 'share', { text: t, url: links, as: v('Zweck') }));
  });
  sc.if(v('Art'), 'is', 'pdf', () => {
    const pt = sc.pdfText(input);
    const b = sc.base64(input);
    sc.set('Antwort', api(sc, 'share', { file: b, pdfText: pt, as: v('Zweck') }));
  });
  sc.if(v('Art'), 'is', 'bild', () => {
    if (!as) cardMenu(sc, 'photo', [
      ['receipt', () => sc.setText('Zweck', 'receipt')],
      ['recipe', () => sc.setText('Zweck', 'recipe')],
    ]);
    const b = sc.base64(sc.jpeg(input));
    sc.set('Antwort', api(sc, 'share', { file: b, as: v('Zweck') }));
  });
  after(v('Antwort'));
  sc.stop();
}

/**
 * Nach dem Teilen: bei Rezepten gleich weiter (öffnen, Zutaten auf die Liste, heute kochen), sonst Mitteilung. Endet.
 * Auswahl-Aktionen stehen nie im „Sonst“-Zweig: erst den einfachen Fall erledigen und enden, dann das Menü.
 */
function afterShareInteractive(sc) {
  return (r) => {
    sc.if(r.key('kind'), 'isNot', 'recipe', () => { say(sc, r); sc.stop(); });
    cardMenu(sc, ['saved&recipe=', r.key('id')], recipeCases(sc, ['open', 'list', 'today']));
    sc.stop();
  };
}

/** Was man mit einem Rezept tun kann (Schlüssel aus den Karten-Menüs „recipe“, „saved“, „today“). */
function recipeCases(sc, keys) {
  const r = (m, action, extra = {}) => api(sc, 'recipe', { recipe: m.key('id'), action, ...extra });
  const all = {
    show: (m) => { const x = r(m, 'show'); sc.show(x.key('text')); },
    list: (m) => say(sc, r(m, 'list')),
    today: (m) => say(sc, r(m, 'today', { day: v('Heute') })),
    tomorrow: (m) => say(sc, r(m, 'tomorrow', { day: v('Heute') })),
    cooked: (m) => say(sc, r(m, 'cooked')),
    share: (m) => { const x = r(m, 'share'); sc.share(x.key('url')); },
    open: (m) => sc.openUrl(m.key('open')),
  };
  return keys.map((k) => [k, all[k]]);
}

// ---------- 1. Kiepe (alles in einem) ----------
function kiepe() {
  const sc = new Shortcut('Kiepe', {
    color: COLOR.green, glyph: GLYPH.cart,
    types: ['ActionExtension'],
    inputs: [CLS.url, CLS.text, CLS.rich, CLS.web, CLS.article, CLS.pdf, CLS.image, CLS.file],
  });
  prelude(sc);
  sc.set('Heute', sc.today());
  sc.comment('Aus dem Teilen-Menü gestartet: Geteiltes verarbeiten.');
  sc.if(input, 'any', null, () => handleShare(sc, null, afterShareInteractive(sc)));
  sc.comment('Ohne Eingabe: das Kiepe-Menü. Karten, Texte und Reihenfolge kommen von Kiepe (/api/shortcut/menu).');
  sc.setText('Weiter', '-');
  cardMenu(sc, ['main&v=', String(VERSION), '&day=', v('Heute')], [
    ['update', (m) => sc.openUrl(m.key('update'))],
    ['add', () => {
      const what = sc.ask('Was fehlt?');
      say(sc, api(sc, 'add', { text: what }));
    }],
    ['list', () => shoppingList(sc)],
    ['today', () => cardMenu(sc, ['today&day=', v('Heute')], [
      ...recipeCases(sc, ['open', 'list', 'cooked']),
      ['recipes', () => sc.setText('Weiter', 'recipes')],
    ])],
    ['plan', () => {
      const w = api(sc, ['week?from=', v('Heute')]);
      sc.alert(w.key('text'), ['Essensplan · ', w.key('message')]);
    }],
    ['recipes', () => sc.setText('Weiter', 'recipes')],
    ['clipboard', () => {
      const c = sc.text([sc.clipboard()]);
      afterShareInteractive(sc)(api(sc, 'share', { text: c, as: 'recipe' }));
    }],
    ['receipt', () => {
      const b = sc.base64(sc.jpeg(sc.takePhoto()));
      say(sc, api(sc, 'share', { file: b, as: 'receipt' }));
    }],
    ['notify', () => notifyMenu(sc)],
    ['open', (m) => sc.openUrl(m.key('open'))],
    ['settings', () => cardMenu(sc, ['connection&v=', String(VERSION)], [['reconnect', (m) => sc.openUrl(m.key('open'))]])],
  ]);
  sc.comment('Rezepte (aus dem Menü oder von „Heute“ aus): suchen, wählen, etwas damit tun.');
  sc.if(v('Weiter'), 'is', 'recipes', () => recipeBrowser(sc));
  // ohne Ergebnis enden: sonst zeigt Siri (oder der Mac) die Rohdaten der letzten Aktion
  sc.stop();
  return sc;
}

/** Einkaufsliste: (bei mehreren Listen erst wählen) offene Artikel als Karten, Gewähltes abhaken. Endet. */
function shoppingList(sc) {
  const ls = api(sc, 'lists');
  sc.set('Liste', ls.key('defaultList'));
  sc.if(ls.key('multi'), 'is', 'yes', () => sc.set('Liste', sc.chooseCards(ls.key('cards'), ls.key('title')).as(TEXT)));
  const l = api(sc, ['list?list=', sc.urlEncode(v('Liste'))]);
  sc.if(l.key('state'), 'is', 'empty', () => { sc.alert(l.key('message'), 'Einkaufsliste'); sc.stop(); });
  const chosen = sc.chooseCards(l.key('cards'), l.key('title'), true);
  say(sc, api(sc, 'check', { list: v('Liste'), items: sc.join(chosen) }));
  sc.stop();
}

function recipeBrowser(sc) {
  const q = sc.ask('Rezept suchen (leer = zuletzt geändert)', { def: '' });
  const qe = sc.urlEncode(q);
  const found = api(sc, ['recipes?q=', qe]);
  sc.if(found.key('state'), 'is', 'empty', () => { sc.alert(found.key('message'), 'Rezepte'); sc.stop(); });
  const pick = sc.chooseCards(found.key('cards'), found.key('title'));
  cardMenu(sc, ['recipe&recipe=', sc.urlEncode(pick.as(TEXT)), '&q=', qe], recipeCases(sc, ['show', 'list', 'today', 'tomorrow', 'cooked', 'share', 'open']));
  sc.stop();
}

function notifyMenu(sc) {
  const send = (type, extra = {}) => say(sc, api(sc, 'notify', { type, ...extra }));
  cardMenu(sc, 'notify', [
    ['going', () => send('going')],
    ['done', () => send('done')],
    ['add_request', () => send('add_request')],
    ['message', () => { const m = sc.ask('Nachricht'); send('message', { message: m }); }],
  ]);
}

// ---------- 2. Auf die Einkaufsliste (Siri) ----------
function addToList() {
  const sc = new Shortcut('Auf die Einkaufsliste', { color: COLOR.lightblue, glyph: GLYPH.list, types: ['ActionExtension'], inputs: [CLS.text, CLS.rich] });
  prelude(sc);
  sc.comment('Hey Siri, auf die Einkaufsliste → „2 kg Äpfel, Milch und Brot“. Aus dem Teilen-Menü: markierter Text.');
  sc.if(input, 'any', null, () => sc.set('Was', sc.text([input])), () => sc.set('Was', sc.ask('Was fehlt?')));
  say(sc, api(sc, 'add', { text: v('Was') }), 'show');
  return sc;
}

// ---------- 3. Rezept an Kiepe (Teilen-Menü) ----------
function recipeToKiepe() {
  const sc = new Shortcut('Rezept an Kiepe', { color: COLOR.orange, glyph: GLYPH.book, types: ['ActionExtension'], inputs: [CLS.url, CLS.text, CLS.rich, CLS.web, CLS.article, CLS.pdf, CLS.image] });
  prelude(sc);
  sc.set('Heute', sc.today());
  sc.comment('Teilen → „Rezept an Kiepe“: Links (Webseite, Instagram, TikTok, YouTube, Pinterest …), Rezepttext, PDF oder Foto einer Kochbuchseite.');
  sc.if(input, 'any', null, () => handleShare(sc, 'recipe', afterShareInteractive(sc)));
  sc.comment('Ohne Eingabe: Link oder Text aus der Zwischenablage nehmen.');
  const c = sc.text([sc.clipboard()]);
  afterShareInteractive(sc)(api(sc, 'share', { text: c, as: 'recipe' }));
  return sc;
}

// ---------- 4. Bon an Kiepe (Teilen-Menü) ----------
function receiptToKiepe() {
  const sc = new Shortcut('Bon an Kiepe', { color: COLOR.teal, glyph: GLYPH.euro, types: ['ActionExtension'], inputs: [CLS.pdf, CLS.image, CLS.file] });
  prelude(sc);
  sc.comment('Teilen → „Bon an Kiepe“: digitaler Bon als PDF (Rewe, Lidl, dm, Kaufland …) oder Foto. Ohne Eingabe: Kamera.');
  sc.if(input, 'any', null, () => handleShare(sc, 'receipt', (r) => say(sc, r)));
  const b = sc.base64(sc.jpeg(sc.takePhoto()));
  say(sc, api(sc, 'share', { file: b, as: 'receipt' }));
  return sc;
}

// ---------- 5. Was gibt es heute? (Siri) ----------
function today() {
  const sc = new Shortcut('Was gibt es heute', { color: COLOR.yellow, glyph: GLYPH.utensils });
  prelude(sc);
  sc.comment('Hey Siri, was gibt es heute → Gericht des Abends, Stand der Einkaufsliste, was vorzubereiten ist.');
  const t = api(sc, ['today?day=', sc.today()]);
  say(sc, t, 'show');
  return sc;
}

// ---------- 6. Ich gehe einkaufen (Siri, Automation) ----------
function goingShopping() {
  const sc = new Shortcut('Ich gehe einkaufen', { color: COLOR.blue, glyph: GLYPH.walking });
  prelude(sc);
  sc.comment('Meldet allen auf der Standardliste „Ich gehe einkaufen“ und zeigt, was fehlt. Passt gut zu einer Automation („Wenn ich beim Supermarkt ankomme“).');
  const n = api(sc, 'notify', { type: 'going' });
  const l = api(sc, 'list');
  sc.show([n.key('message'), '\n', l.key('message')]);
  return sc;
}

/** Alle Kurzbefehle, frisch gebaut. */
export const buildAll = () => [kiepe(), addToList(), recipeToKiepe(), receiptToKiepe(), today(), goingShopping()];
