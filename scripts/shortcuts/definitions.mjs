// Die fertigen Kiepe-Kurzbefehle (iPhone, iPad, Mac). Gebaut von scripts/build-shortcuts.mjs, geprüft von
// tests/shortcuts.test.ts, Anleitung in docs/KURZBEFEHLE.md. Gespräch mit Kiepe über /api/shortcut/* (worker/routes/shortcut.ts).
//
// Alle Kurzbefehle sind allgemein: Adresse und Token stehen nicht drin. Beim ersten Start verbindet sich der
// Kurzbefehl mit deiner Kiepe (Seite /kurzbefehle → „Verbinden“) und merkt sich die Verbindung in der Datei
// „kiepe-verbindung.txt“ im Ordner „Kurzbefehle“ (iCloud Drive bzw. „Auf meinem iPhone“). Alle Kiepe-Kurzbefehle
// teilen sich diese eine Verbindung.
import { Shortcut, txt, v, input, CLS, COLOR, GLYPH } from './kit.mjs';

const CFG = 'kiepe-verbindung.txt';
const SETUP_MARK = '"kiepe":"setup"';
export const VERSION = 1; // = SHORTCUT_VERSION in shared/shortcut.ts

// ---------- gemeinsame Bausteine ----------

/** Verbindung aus der Datei lesen → Variablen Adresse und Token. */
function loadConfig(sc) {
  sc.comment(`Kiepe-Kurzbefehl ${sc.name} (Version ${VERSION}). Verbindung zu deiner Kiepe lesen (Datei „${CFG}“ im Ordner „Kurzbefehle“).`);
  const d = sc.dictionary(sc.getFile(CFG));
  sc.set('Adresse', d.key('url'));
  sc.set('Token', d.key('token'));
}

/** Aufruf von /api/shortcut/<path> mit Token; Ergebnis als Wörterbuch. */
function api(sc, path, body, method = body ? 'POST' : 'GET') {
  const r = sc.request([v('Adresse'), '/api/shortcut/', ...[].concat(path)], {
    method, headers: { Authorization: txt('Bearer ', v('Token')), Accept: 'application/json' }, body,
  });
  return sc.dictionary(r);
}

/** Antwort als Mitteilung (oder Hinweis, wenn Kiepe nicht wie erwartet antwortet). */
function say(sc, r, how = 'notify') {
  sc.if(r.key('message'), 'any', null, () => {
    if (how === 'show') sc.show(r.key('message'));
    else if (how === 'alert') sc.alert(r.key('message'), 'Kiepe');
    else sc.notify(r.key('message'));
  }, () => sc.alert('Kiepe hat nicht wie erwartet geantwortet. Ist die Adresse richtig und das Internet da? Zum neu Verbinden den Kurzbefehl „Kiepe“ öffnen → ⚙️ Verbindung.', 'Kiepe'));
}

/** Einrichtungscode übernehmen: speichern, prüfen, Bescheid geben, Ende. */
function applySetup(sc, code, fromClipboard) {
  sc.saveFile(code, CFG);
  const d = sc.dictionary(code);
  sc.set('Adresse', d.key('url'));
  sc.set('Token', d.key('token'));
  if (fromClipboard) sc.setClipboard(sc.text('Kiepe ist verbunden ✓'));
  const r = api(sc, 'hello');
  sc.if(r.key('ok'), 'any', null,
    () => sc.alert([r.key('message'), '\n\nSo geht es weiter:\n• „Kiepe“ öffnen: Liste, Rezepte, Essensplan, Einkauf melden\n• Im Teilen-Menü „Kiepe“ wählen: Rezept-Links, Rezepttexte, Kassenbons (PDF/Foto), Einkaufszettel\n• Siri: „Hey Siri, auf die Einkaufsliste“'], 'Kiepe ist eingerichtet ✓'),
    () => sc.alert(['Kiepe hat den Zugang nicht angenommen: ', r.key('message'), '\n\nÖffne die Seite „Kurzbefehle“ in Kiepe und verbinde noch einmal.'], 'Verbinden hat nicht geklappt'));
  sc.stop();
}

/** Einrichten: Code aus der Zwischenablage oder Adresse erfragen und die Verbinden-Seite öffnen. Endet immer. */
function setup(sc) {
  sc.comment('Einrichten: Code aus der Zwischenablage übernehmen oder die Seite „Kurzbefehle“ deiner Kiepe öffnen.');
  const clip = sc.text([sc.clipboard()]);
  sc.if(clip, 'contains', SETUP_MARK, () => applySetup(sc, clip, true), () => {
    sc.alert('Einmal verbinden, dann geht alles ohne Anmelden: Gib gleich die Adresse deiner Kiepe ein. Kiepe öffnet sich, du tippst auf „Mit Kurzbefehl verbinden“ und landest wieder hier.', 'Kiepe verbinden');
    const a = sc.ask('Adresse deiner Kiepe', { def: 'https://' });
    sc.set('Neu', sc.replace(a, '^\\s+|[\\s/]+$', ''));
    sc.if(v('Neu'), 'contains', '://', () => {}, () => sc.setText('Neu', 'https://', v('Neu')));
    sc.openUrl(v('Neu'), `/kurzbefehle?verbinden=1&kurzbefehl=${encodeURIComponent(sc.name)}`);
  });
  sc.stop();
}

/**
 * Anfang jedes Kurzbefehls: Verbindung lesen; fehlt sie, einrichten (endet dann).
 * acceptsSetup: der Einrichtungscode kann auch als Eingabe kommen (Knopf „Mit Kurzbefehl verbinden“ in Kiepe).
 */
function prelude(sc, acceptsSetup = false) {
  loadConfig(sc);
  if (acceptsSetup) {
    sc.setText('Code', '-');
    sc.if(input, 'any', null, () => {
      sc.if(sc.typeOf(input), 'contains', 'Text', () => {
        const t = sc.text([input]);
        sc.if(t, 'contains', SETUP_MARK, () => sc.set('Code', t));
      });
    });
    sc.if(v('Code'), 'contains', SETUP_MARK, () => applySetup(sc, v('Code'), false));
  }
  sc.if(v('Adresse'), 'empty', null, () => setup(sc));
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
    if (!as) sc.menu('Was ist auf dem Foto?', [
      ['🧾 Kassenbon ablegen', () => sc.setText('Zweck', 'receipt')],
      ['📖 Rezept abtippen lassen', () => sc.setText('Zweck', 'recipe')],
    ]);
    const b = sc.base64(sc.jpeg(input));
    sc.set('Antwort', api(sc, 'share', { file: b, as: v('Zweck') }));
  });
  after(v('Antwort'));
  sc.stop();
}

/** Nach dem Teilen: bei Rezepten gleich weiter (öffnen, Zutaten auf die Liste, heute kochen), sonst Mitteilung. */
function afterShareInteractive(sc) {
  return (r) => sc.if(r.key('kind'), 'is', 'recipe', () => {
    sc.menu([r.key('message')], [
      ['📖 Rezept öffnen', () => sc.openUrl(r.key('open'))],
      ['🛒 Zutaten auf die Liste', () => say(sc, api(sc, 'recipe', { recipe: r.key('id'), action: 'list' }))],
      ['🍽️ Heute kochen', () => say(sc, api(sc, 'recipe', { recipe: r.key('id'), action: 'today', day: v('Heute') }))],
      ['✓ Fertig', () => {}],
    ]);
  }, () => say(sc, r));
}

// ---------- 1. Kiepe (alles in einem) ----------
function kiepe() {
  const sc = new Shortcut('Kiepe', {
    color: COLOR.green, glyph: GLYPH.cart, acceptsSetup: true,
    types: ['ActionExtension'],
    inputs: [CLS.url, CLS.text, CLS.rich, CLS.web, CLS.article, CLS.pdf, CLS.image, CLS.file],
  });
  prelude(sc, true);
  sc.set('Heute', sc.today());
  sc.comment('Aus dem Teilen-Menü gestartet: Geteiltes verarbeiten.');
  sc.if(input, 'any', null, () => handleShare(sc, null, afterShareInteractive(sc)));
  sc.comment('Ohne Eingabe: das Kiepe-Menü.');
  sc.menu('Kiepe', [
    ['➕ Etwas auf die Liste', () => {
      const what = sc.ask('Was fehlt?');
      say(sc, api(sc, 'add', { text: what }));
    }],
    ['🛒 Einkaufsliste', () => {
      const ls = api(sc, 'lists');
      sc.set('Liste', ls.key('defaultList'));
      sc.if(ls.key('multi'), 'is', 'yes', () => sc.set('Liste', sc.chooseList(ls.key('names'), 'Welche Liste?')));
      const q = sc.urlEncode(v('Liste'));
      const l = api(sc, ['list?list=', q]);
      sc.if(l.key('state'), 'is', 'empty', () => sc.alert(l.key('message'), '🛒 Einkaufsliste'), () => {
        const chosen = sc.chooseList(l.key('labels'), [l.key('message'), '\nWas hast du im Korb? (mehrere möglich)'], true);
        say(sc, api(sc, 'check', { list: v('Liste'), items: sc.join(chosen) }));
      });
    }],
    ['🍽️ Heute', () => {
      const t = api(sc, ['today?day=', v('Heute')]);
      sc.menu([t.key('message'), '\n\n', t.key('text')], [
        ['📖 Rezept öffnen', () => sc.openUrl(t.key('open'))],
        ['✓ Ok', () => {}],
      ]);
    }],
    ['📅 Essensplan', () => {
      const w = api(sc, ['week?from=', v('Heute')]);
      sc.alert(w.key('text'), ['📅 ', w.key('message')]);
    }],
    ['📖 Rezepte', () => recipeBrowser(sc)],
    ['🔗 Rezept aus der Zwischenablage', () => {
      const c = sc.text([sc.clipboard()]);
      afterShareInteractive(sc)(api(sc, 'share', { text: c, as: 'recipe' }));
    }],
    ['📷 Kassenbon fotografieren', () => {
      const b = sc.base64(sc.jpeg(sc.takePhoto()));
      say(sc, api(sc, 'share', { file: b, as: 'receipt' }));
    }],
    ['📣 Einkauf melden', () => notifyMenu(sc)],
    ['↗︎ Kiepe öffnen', () => sc.openUrl(v('Adresse'))],
    ['⚙️ Verbindung', () => {
      const h = api(sc, 'hello');
      sc.menu([h.key('message')], [
        ['✓ Passt', () => {}],
        ['🔄 Neu verbinden', () => sc.openUrl(v('Adresse'), '/kurzbefehle?verbinden=1&kurzbefehl=Kiepe')],
      ]);
    }],
  ]);
  return sc;
}

function recipeBrowser(sc) {
  const q = sc.ask('Rezept suchen (leer = zuletzt geändert)', { def: '' });
  const found = api(sc, ['recipes?q=', sc.urlEncode(q)]);
  sc.if(found.key('state'), 'is', 'empty', () => sc.alert(found.key('message'), '📖 Rezepte'), () => {
    sc.set('Rezept', sc.chooseList(found.key('labels'), found.key('message')));
    const r = (action, extra = {}) => api(sc, 'recipe', { recipe: v('Rezept'), q, action, ...extra });
    sc.menu([v('Rezept')], [
      ['📄 Anzeigen', () => { const x = r('show'); sc.show(x.key('text')); }],
      ['🛒 Zutaten auf die Liste', () => say(sc, r('list'))],
      ['🍽️ Heute kochen', () => say(sc, r('today', { day: v('Heute') }))],
      ['🌙 Morgen kochen', () => say(sc, r('tomorrow', { day: v('Heute') }))],
      ['✅ Heute gekocht', () => say(sc, r('cooked'))],
      ['🔗 Teilen', () => { const x = r('share'); sc.share(x.key('url')); }],
      ['↗︎ In Kiepe öffnen', () => { const x = r('open'); sc.openUrl(x.key('open')); }],
    ]);
  });
}

function notifyMenu(sc) {
  const send = (type, extra = {}) => say(sc, api(sc, 'notify', { type, ...extra }));
  sc.menu('An alle auf der Liste', [
    ['🚶 Ich gehe einkaufen', () => send('going')],
    ['✅ Einkauf erledigt', () => send('done')],
    ['❓ Fehlt noch was?', () => send('add_request')],
    ['💬 Eigene Nachricht', () => { const m = sc.ask('Nachricht'); send('message', { message: m }); }],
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
