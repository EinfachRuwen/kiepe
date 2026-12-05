// Fertige Kurzbefehle für iPhone, iPad und Mac: Code kopieren, laden, beim Hinzufügen einfügen, Tipps zum Benutzen.
// Die Dateien (public/kurzbefehle/*.shortcut) enthalten weder Adresse noch Token. Beim Hinzufügen fragt die
// Kurzbefehle-App nach dem Kiepe-Code (Einrichtungsfrage); den legt diese Seite an und kopiert ihn beim Laden.
// Bau, Signatur, Prüfung auf dem Mac: docs/KURZBEFEHLE.md
import { useEffect, useRef, useState } from 'preact/hooks';
import { post } from '../api';
import { getLang } from '../i18n';
import { errorToast, toast } from '../store';
import { Button, Glyph, copyText } from '../ui';
import { setupCode, shortcutFileUrl } from '../../../shared/shortcut';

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
const fileUrl = shortcutFileUrl;
/** Als App auf dem Home-Bildschirm lädt iOS nichts herunter: dann in Safari öffnen (target=_blank). */
const standalone = () => (navigator as Navigator & { standalone?: boolean }).standalone === true || matchMedia('(display-mode: standalone)').matches;
const isApple = () => /iPhone|iPad|Macintosh/.test(navigator.userAgent);

export function Kurzbefehle() {
  const [code, setCode] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [showCode, setShowCode] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => { document.title = L('Kurzbefehle', 'Shortcuts'); }, []);

  /** Ein Token pro Besuch reicht: mehrmals tippen legt kein zweites an. */
  const pending = useRef<Promise<string> | null>(null);
  const getCode = () => {
    if (code) return Promise.resolve(code);
    pending.current ??= post<{ token: string }>('/api/tokens', { name: L('Kurzbefehle (iPhone)', 'Shortcuts (iPhone)'), scopes: ['read', 'write'] })
      .then((r) => { const c = setupCode(location.origin, r.token); setCode(c); return c; }, (e) => { pending.current = null; throw e; });
    return pending.current;
  };
  // Safari erlaubt die Zwischenablage nur direkt nach dem Tippen: deshalb ClipboardItem mit einem Versprechen,
  // das erst nach dem Anlegen des Tokens eingelöst wird. Läuft neben dem Download her (Link wird nicht aufgehalten).
  const copy = async (quiet = false) => {
    setBusy(true);
    try {
      let ok: boolean;
      if (code) ok = await copyText(code);
      else if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
        const p = getCode();
        try { await navigator.clipboard.write([new ClipboardItem({ 'text/plain': p.then((c) => new Blob([c], { type: 'text/plain' })) })]); ok = true; } catch { ok = await copyText(await p); }
      } else ok = await copyText(await getCode());
      setCopied(ok);
      if (!ok) setShowCode(true);
      else if (!quiet) toast(L('Kiepe-Code kopiert', 'Kiepe code copied'));
    } catch (e) { errorToast(e); } finally { setBusy(false); }
  };
  const dl = (name: string) => ({
    href: fileUrl(name), download: `${name}.shortcut`,
    ...(standalone() ? { target: '_blank', rel: 'noopener' } : {}),
    onClick: () => { if (!copied) void copy(true); },
  });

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

      {standalone() && <p class="hint sc-note"><Glyph name="globe" size={16} /><span>{L('Kurzbefehle lassen sich nur in Safari laden. ', 'Shortcuts can only be downloaded in Safari. ')}<a href={location.href} target="_blank" rel="noopener">{L('Diese Seite in Safari öffnen', 'Open this page in Safari')}</a></span></p>}

      <section class="sc-step is-current">
        <h2><span class="sc-num">1</span>{L('Kiepe-Code kopieren', 'Copy your Kiepe code')}</h2>
        <p>{L('Mit dem Code wissen die Kurzbefehle, wohin sie gehören. Beim Hinzufügen fragt die Kurzbefehle-App einmal danach – dann nur noch einfügen.', 'The code tells the shortcuts where your Kiepe is. When you add a shortcut, the Shortcuts app asks for it once – just paste it.')}</p>
        <div class="sc-actions">
          <Button variant={copied ? 'plain' : 'primary'} icon={copied ? 'check' : 'copy'} onClick={() => void copy()} disabled={busy}>{copied ? L('Code ist kopiert', 'Code copied') : L('Kiepe-Code kopieren', 'Copy Kiepe code')}</Button>
        </div>
        {showCode && code && <textarea class="input sc-code" readOnly rows={3} value={code} onFocus={(e) => (e.target as HTMLTextAreaElement).select()} aria-label={L('Kiepe-Code', 'Kiepe code')} />}
        <p class="hint">{L('Dabei entsteht unter Einstellungen → API-Tokens der Eintrag „Kurzbefehle (iPhone)“; dort lässt sich der Zugang jederzeit widerrufen. Den Code nicht weitergeben – er ist wie ein Passwort. Teilst du einen Kurzbefehl mit anderen, fragt iOS sie nach ihrem eigenen Code.', 'This creates “Shortcuts (iPhone)” under Settings → API tokens, where you can revoke it any time. Do not share the code – it works like a password. If you share a shortcut, iOS asks the other person for their own code.')}</p>
      </section>

      <section class="sc-step">
        <h2><span class="sc-num">2</span>{L('Laden und hinzufügen', 'Download and add')}</h2>
        <article class="sc-main">
          <div class="sc-main-head">
            <span class="sc-ico sc-ico-lg"><Glyph name={MAIN.icon} size={28} /></span>
            <div class="grow"><h3>Kiepe</h3><p>{L(...MAIN.what)}</p></div>
          </div>
          <p class="hint">{L(...MAIN.how)}</p>
          <a class="btn btn-primary sc-get" {...dl(MAIN.name)}><Glyph name="download" /><span>{L('„Kiepe“ laden', 'Get “Kiepe”')}</span></a>
        </article>
        <ol class="steps">
          <li>{L('„Laden“ tippen, Safari fragt kurz nach → „Laden“.', 'Tap “Get”, Safari asks once → “Download”.')}</li>
          <li>{L('Die Kurzbefehle-App öffnet sich → „Kurzbefehl hinzufügen“. (Öffnet sie sich nicht: in Safari oben auf den Pfeil für Downloads tippen und die Datei öffnen.)', 'The Shortcuts app opens → “Add Shortcut”. (If not: tap the downloads arrow in Safari and open the file.)')}</li>
          <li>{L('„Kiepe einrichten“: ins Feld tippen → „Einsetzen“ → „Kurzbefehl hinzufügen“. Fertig.', '“Set up Kiepe”: tap the field → “Paste” → “Add Shortcut”. Done.')}</li>
        </ol>
        <p class="hint">{L('Dazu, wenn du magst – kleine Helfer für je eine Sache (gleicher Code):', 'Optional helpers that do one thing each (same code):')}</p>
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
        <p class="hint">{L('Etwas klappt nicht? In „Kiepe“ unter ⚙️ Verbindung prüfen. Neuer Code (z. B. nach dem Widerrufen): Kurzbefehl hier neu laden und beim Hinzufügen „Ersetzen“ wählen.', 'Something wrong? In “Kiepe”, use ⚙️ to check the connection. New code (e.g. after revoking): download the shortcut again here and choose “Replace” when adding.')}</p>
      </section>
    </div>
  );
}
