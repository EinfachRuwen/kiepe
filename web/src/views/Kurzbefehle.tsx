// Fertige Kurzbefehle für iPhone, iPad und Mac: laden, mit einem Tipp verbinden, Tipps zum Benutzen.
// Die Dateien (public/kurzbefehle/*.shortcut) enthalten weder Adresse noch Token: „Verbinden“ legt ein Token an
// und reicht es zusammen mit der Adresse als Einrichtungscode an den Kurzbefehl weiter (shortcuts://run-shortcut).
// Bau, Signatur und Aufbau: docs/KURZBEFEHLE.md
import { useEffect, useState } from 'preact/hooks';
import { post } from '../api';
import { getLang } from '../i18n';
import { errorToast, toast } from '../store';
import { Button, Glyph, copyText } from '../ui';
import { setupCode } from '../../../shared/shortcut';

const L = (de: string, en: string) => (getLang() === 'en' ? en : de);
export const SHORTCUTS_PATH = '/kurzbefehle';

interface Sc { name: string; icon: string; what: [string, string]; say?: [string, string]; how: [string, string] }
const MAIN: Sc = {
  name: 'Kiepe', icon: 'basket',
  what: ['Kiepe wie eine App: Liste ansehen und abhaken, Neues eintragen, Rezepte suchen und planen, Essensplan, Kassenbon fotografieren, Einkauf melden.', 'Kiepe like an app: view and check off your list, add items, search and plan recipes, meal plan, snap a receipt, tell others you are shopping.'],
  say: ['„Kiepe“', '“Kiepe”'],
  how: ['Teilen: Text, Link, Foto oder PDF an „Kiepe“ – Kiepe erkennt selbst, ob es ein Rezept, ein Kassenbon oder Einkauf ist.', 'Share sheet: send text, a link, a photo or a PDF to “Kiepe” – it works out whether it is a recipe, a receipt or groceries.'],
};
const MORE: Sc[] = [
  { name: 'Auf die Einkaufsliste', icon: 'mic', what: ['Fragt, was fehlt, und trägt es ein – auch mehrere Dinge auf einmal.', 'Asks what you need and adds it – several things at once work too.'], say: ['„Auf die Einkaufsliste“', '“Auf die Einkaufsliste”'], how: ['Ideal für Siri, die Action-Taste oder Zurücktippen.', 'Made for Siri, the Action button or Back Tap.'] },
  { name: 'Rezept an Kiepe', icon: 'book', what: ['Speichert ein Rezept aus Safari, Instagram, einem Foto, PDF oder der Zwischenablage.', 'Saves a recipe from Safari, Instagram, a photo, a PDF or the clipboard.'], how: ['Im Teilen-Menü; danach auf Wunsch gleich die Zutaten auf die Liste oder heute kochen.', 'From the share sheet; then put the ingredients on the list or cook it tonight.'] },
  { name: 'Bon an Kiepe', icon: 'camera', what: ['Legt einen Kassenbon ab: Foto aufnehmen oder PDF/Bild teilen.', 'Files a receipt: take a photo or share a PDF/image.'], how: ['Im Teilen-Menü oder als Symbol auf dem Home-Bildschirm.', 'From the share sheet or as a Home Screen icon.'] },
  { name: 'Was gibt es heute', icon: 'pot', what: ['Liest vor, was heute auf dem Essensplan steht.', 'Tells you what is on the meal plan today.'], say: ['„Was gibt es heute“', '“Was gibt es heute”'], how: ['Schön mit Siri, auf dem HomePod oder als Automation um 17 Uhr.', 'Nice with Siri, on a HomePod or as a 5 pm automation.'] },
  { name: 'Ich gehe einkaufen', icon: 'store', what: ['Sagt den anderen auf der Liste Bescheid und zeigt, was noch fehlt.', 'Lets the others on the list know and shows what is still missing.'], say: ['„Ich gehe einkaufen“', '“Ich gehe einkaufen”'], how: ['Passt als Automation „Wenn ich beim Supermarkt ankomme“.', 'Works well as an “When I arrive at the supermarket” automation.'] },
];
const NAMES = [MAIN, ...MORE].map((s) => s.name);
const fileUrl = (name: string) => `${SHORTCUTS_PATH}/${encodeURIComponent(name)}.shortcut`;
/** Als App auf dem Home-Bildschirm lädt iOS nichts herunter: dann in Safari öffnen (target=_blank). */
const standalone = () => (navigator as Navigator & { standalone?: boolean }).standalone === true || matchMedia('(display-mode: standalone)').matches;
const dl = (name: string) => ({ href: fileUrl(name), download: `${name}.shortcut`, ...(standalone() ? { target: '_blank', rel: 'noopener' } : {}) });
const isApple = () => /iPhone|iPad|Macintosh/.test(navigator.userAgent);

export function Kurzbefehle() {
  const q = new URLSearchParams(location.search);
  const connectMode = q.get('verbinden') === '1';
  const target = NAMES.includes(q.get('kurzbefehl') ?? '') ? q.get('kurzbefehl')! : 'Kiepe';
  const [code, setCode] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [showCode, setShowCode] = useState(false);

  useEffect(() => { document.title = L('Kurzbefehle', 'Shortcuts'); }, []);
  useEffect(() => { if (connectMode) document.getElementById('verbinden')?.scrollIntoView({ block: 'start' }); }, [connectMode]);

  /** Ein Token pro Besuch reicht: zweimal tippen legt kein zweites an. */
  const getCode = async () => {
    if (code) return code;
    const r = await post<{ token: string }>('/api/tokens', { name: L('Kurzbefehle (iPhone)', 'Shortcuts (iPhone)'), scopes: ['read', 'write'] });
    const c = setupCode(location.origin, r.token);
    setCode(c);
    return c;
  };
  const connect = async () => {
    setBusy(true);
    try {
      const c = await getCode();
      setDone(true);
      location.href = `shortcuts://run-shortcut?name=${encodeURIComponent(target)}&input=text&text=${encodeURIComponent(c)}`;
    } catch (e) { errorToast(e); } finally { setBusy(false); }
  };
  // Safari erlaubt die Zwischenablage nur direkt nach dem Tippen: deshalb ClipboardItem mit einem Versprechen,
  // das erst nach dem Anlegen des Tokens eingelöst wird.
  const copy = async () => {
    setBusy(true);
    try {
      let ok: boolean;
      if (code) ok = await copyText(code);
      else if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
        const p = getCode();
        try { await navigator.clipboard.write([new ClipboardItem({ 'text/plain': p.then((c) => new Blob([c], { type: 'text/plain' })) })]); ok = true; } catch { ok = await copyText(await p); }
      } else ok = await copyText(await getCode());
      setDone(true);
      if (ok) toast(L('Code kopiert – jetzt einen Kiepe-Kurzbefehl starten', 'Code copied – now run any Kiepe shortcut'));
      else setShowCode(true);
    } catch (e) { errorToast(e); } finally { setBusy(false); }
  };

  return (
    <div class="page sc-page">
      <header class="sc-hero">
        <span class="sc-hero-ico"><Glyph name="sparkles" size={28} /></span>
        <div>
          <h1>{L('Kurzbefehle', 'Shortcuts')}</h1>
          <p class="lead">{L('Kiepe auf dem iPhone, iPad und Mac – mit Siri, im Teilen-Menü und auf dem Home-Bildschirm. Laden, einmal verbinden, fertig.', 'Kiepe on iPhone, iPad and Mac – with Siri, in the share sheet and on your Home Screen. Download, connect once, done.')}</p>
        </div>
      </header>
      {!isApple() && <p class="hint sc-note"><Glyph name="globe" size={16} />{L('Kurzbefehle gibt es nur bei Apple. Öffne diese Seite auf dem iPhone, iPad oder Mac (Safari).', 'Shortcuts only exist on Apple devices. Open this page on your iPhone, iPad or Mac (Safari).')}</p>}

      <section class={`sc-step${connectMode ? '' : ' is-current'}`}>
        <h2><span class="sc-num">1</span>{L('Laden', 'Download')}</h2>
        <article class="sc-main">
          <div class="sc-main-head">
            <span class="sc-ico sc-ico-lg"><Glyph name={MAIN.icon} size={28} /></span>
            <div class="grow"><h3>Kiepe</h3><p>{L(...MAIN.what)}</p></div>
          </div>
          <p class="hint">{L(...MAIN.how)}</p>
          <a class="btn btn-primary sc-get" {...dl(MAIN.name)}><Glyph name="download" /><span>{L('„Kiepe“ laden', 'Get “Kiepe”')}</span></a>
        </article>
        <p class="hint">{L('Dazu, wenn du magst – kleine Helfer für je eine Sache:', 'Optional helpers that do one thing each:')}</p>
        <ul class="sc-grid">
          {MORE.map((s) => (
            <li class="sc-card">
              <div class="sc-card-head"><span class="sc-ico"><Glyph name={s.icon} size={20} /></span><h3>{s.name}</h3></div>
              <p>{L(...s.what)}</p>
              <p class="hint">{s.say && <>{L('Siri: ', 'Siri: ')}<strong>{L(...s.say)}</strong>. </>}{L(...s.how)}</p>
              <a class="btn sc-get-small" {...dl(s.name)}><Glyph name="download" size={18} /><span>{L('Laden', 'Get')}</span></a>
            </li>
          ))}
        </ul>
        <p class="hint">{L('Nach dem Tippen auf „Laden“ fragt Safari kurz nach („Laden“), dann öffnet sich die Kurzbefehle-App: „Kurzbefehl hinzufügen“ wählen. Öffnet sie sich nicht von selbst: oben in Safari auf den Pfeil (Downloads) tippen und die Datei öffnen.', 'After tapping “Get”, Safari asks once (“Download”), then the Shortcuts app opens: choose “Add Shortcut”. If it does not open by itself, tap the downloads arrow in Safari and open the file.')}</p>
      </section>

      <section id="verbinden" class={`sc-step${connectMode ? ' is-current' : ''}`}>
        <h2><span class="sc-num">2</span>{L('Verbinden', 'Connect')}</h2>
        <p>{connectMode
          ? L(`Fast geschafft: Tippe auf „Verbinden“ – „${target}“ öffnet sich und merkt sich die Verbindung.`, `Almost there: tap “Connect” – “${target}” opens and remembers the connection.`)
          : L('Ein Tipp, und alle Kiepe-Kurzbefehle auf diesem Gerät wissen, wohin sie gehören. Adresse und Schlüssel musst du nirgends abtippen.', 'One tap and every Kiepe shortcut on this device knows where to go. No address or key to type anywhere.')}</p>
        <div class="sc-actions">
          <Button variant="primary" icon="link" onClick={() => void connect()} disabled={busy}>{L('Verbinden', 'Connect')}</Button>
          <Button icon="copy" onClick={() => void copy()} disabled={busy}>{L('Code kopieren', 'Copy code')}</Button>
        </div>
        {showCode && code && <textarea class="input sc-code" readOnly rows={3} value={code} onFocus={(e) => (e.target as HTMLTextAreaElement).select()} aria-label={L('Einrichtungscode', 'Setup code')} />}
        {done && <p class="hint sc-ok"><Glyph name="check" size={16} />{L('Hat sich nichts geöffnet? Dann „Code kopieren“ und danach einen Kiepe-Kurzbefehl starten – er übernimmt den Code aus der Zwischenablage.', 'Nothing opened? Tap “Copy code”, then run any Kiepe shortcut – it picks the code up from the clipboard.')}</p>}
        <p class="hint">{L('Dabei entsteht unter Einstellungen → API-Tokens der Eintrag „Kurzbefehle (iPhone)“. Dort kannst du den Zugang jederzeit widerrufen. Den Code nicht weitergeben – er ist wie ein Passwort.', 'This creates the entry “Shortcuts (iPhone)” under Settings → API tokens, where you can revoke it any time. Do not share the code – it works like a password.')}</p>
      </section>

      <section class="sc-step">
        <h2><span class="sc-num">3</span>{L('Benutzen', 'Use')}</h2>
        <ul class="sc-tips">
          <li><Glyph name="mic" size={18} /><span><strong>Siri</strong> – {L('„Hey Siri, Auf die Einkaufsliste“, dann einfach sagen: „Milch, zwei Kilo Äpfel und Brot“.', '“Hey Siri, Auf die Einkaufsliste”, then just say: “milk, two kilos of apples and bread”.')}</span></li>
          <li><Glyph name="share" size={18} /><span><strong>{L('Teilen', 'Share')}</strong> – {L('In Safari, Instagram, Fotos oder Dateien auf „Kiepe“ tippen. Rezepte, Kassenbons und Einkaufszettel werden erkannt. Fehlt Kiepe in der Reihe: ganz rechts „Mehr“ → „Bearbeiten“.', 'In Safari, Instagram, Photos or Files tap “Kiepe”. Recipes, receipts and shopping notes are recognised. Missing? Scroll right to “More” → “Edit”.')}</span></li>
          <li><Glyph name="grid" size={18} /><span><strong>{L('Home-Bildschirm', 'Home Screen')}</strong> – {L('In der Kurzbefehle-App lange auf „Kiepe“ drücken → „Teilen“ → „Zum Home-Bildschirm“. Sieht aus wie eine App.', 'Long-press “Kiepe” in the Shortcuts app → “Share” → “Add to Home Screen”. Looks just like an app.')}</span></li>
          <li><Glyph name="forward" size={18} /><span><strong>{L('Action-Taste und Zurücktippen', 'Action button and Back Tap')}</strong> – {L('Einstellungen → Action-Taste → Kurzbefehl, oder Bedienungshilfen → Tippen → Rückseite tippen.', 'Settings → Action Button → Shortcut, or Accessibility → Touch → Back Tap.')}</span></li>
          <li><Glyph name="clock" size={18} /><span><strong>{L('Automationen', 'Automations')}</strong> – {L('Kurzbefehle → Automation: „Ich gehe einkaufen“ beim Ankommen am Supermarkt, „Was gibt es heute“ jeden Tag um 17 Uhr.', 'Shortcuts → Automation: “Ich gehe einkaufen” when arriving at the supermarket, “Was gibt es heute” daily at 5 pm.')}</span></li>
          <li><Glyph name="globe" size={18} /><span><strong>{L('Mac und Apple Watch', 'Mac and Apple Watch')}</strong> – {L('Über iCloud sind die Kurzbefehle auch dort; auf der Watch mit Siri.', 'Via iCloud they are there too; on the Watch with Siri.')}</span></li>
        </ul>
        <p class="hint">{L('Etwas klappt nicht? In „Kiepe“ unter ⚙️ Verbindung prüfen oder neu verbinden. Die Kurzbefehle bleiben über Updates gleich; neue Funktionen kommen mit einer neuen Version auf dieser Seite.', 'Something wrong? In “Kiepe”, use ⚙️ to check or redo the connection. The shortcuts keep working across updates; new features arrive as a new version on this page.')}</p>
      </section>
    </div>
  );
}
