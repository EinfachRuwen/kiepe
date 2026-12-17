/* Feststehendes Grundgerüst auf Handy und Tablet.

   Problem (iOS, vor allem als installierte Web-App): Scrollt das ganze Dokument, verschiebt WebKit nach dem
   Schließen der Tastatur oder bei schnellem Scrollen manchmal den Layout-Viewport und vergisst, ihn
   zurückzusetzen. Alles mit position: fixed (Tab-Leiste, Eingabeleiste, Hinweise) bleibt dann mitten auf dem
   Bildschirm hängen, und das Ende der Seite ist nicht mehr erreichbar.

   Lösung: Unter 1024 px scrollt nur noch <main class="content"> (siehe styles.css, „Grundgerüst“). Das Dokument
   selbst hat nichts mehr zu scrollen, seine Scrollposition muss also immer 0 sein. Schiebt iOS es trotzdem
   (Tastatur), stellt der Wächter unten es zurück, sobald nicht mehr getippt wird. */

const SHELL = '(max-width: 1023.98px)';

function shellActive(): boolean {
  return matchMedia(SHELL).matches && !!document.querySelector('.app > .content');
}

/** Das Element, das gerade scrollt: im Grundgerüst <main>, sonst das Dokument. */
export function scroller(): HTMLElement {
  const main = document.querySelector<HTMLElement>('.app > .content');
  if (main && matchMedia(SHELL).matches) return main;
  return (document.scrollingElement as HTMLElement) ?? document.documentElement;
}

export function scrollToTop() {
  const s = scroller();
  s.scrollTo(0, 0);
  if (s !== document.scrollingElement) window.scrollTo(0, 0);
}

export function scrollByY(dy: number) {
  scroller().scrollBy(0, dy);
}

function typing(): boolean {
  const a = document.activeElement as HTMLElement | null;
  return !!a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName));
}

let armed = false;

/** Hält das Dokument im Grundgerüst bei Scrollposition 0. Einmal beim Start aufrufen. */
export function pinViewport() {
  if (armed || typeof window === 'undefined') return;
  armed = true;
  const vv = window.visualViewport;
  const fix = () => {
    if (!shellActive() || typing()) return;
    if (vv && vv.scale > 1.01) return; // Mit zwei Fingern gezoomt: nicht dazwischenfunken
    const shifted = window.scrollY !== 0 || window.scrollX !== 0 || (vv ? Math.abs(vv.offsetTop) > 0.5 : false);
    if (shifted) window.scrollTo(0, 0);
  };
  // Nach dem Schließen der Tastatur animiert iOS noch eine Weile: sofort und nach der Animation prüfen
  const soon = () => { fix(); setTimeout(fix, 120); setTimeout(fix, 450); };
  window.addEventListener('scroll', fix, { passive: true });
  vv?.addEventListener('resize', soon);
  vv?.addEventListener('scroll', fix);
  document.addEventListener('focusout', soon);
  window.addEventListener('pageshow', soon);
  window.addEventListener('orientationchange', soon);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') soon(); });
  // Notnagel, falls iOS gar kein Ereignis schickt: selten und billig
  setInterval(fix, 2000);
}
