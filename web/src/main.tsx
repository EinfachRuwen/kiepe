import { Component, render, type ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import './styles.css';
import { answerInvitation, boot, createList, errorToast, refreshInvitations, toast, useStore, getState, setState } from './store';
import { loadLibrary, useLibrary } from './recipes/data';
import { Onboarding } from './views/Onboarding';
import { hasData, isOnboarded, markOnboarded, needsOnboarding } from './lib/hints';
import { t } from './i18n';
import { match, navigate, onLink, usePath } from './router';
import { startServiceWorkerUpdates } from './lib/swupdate';
import { pinViewport } from './lib/viewport';
import { Button, Field, Glyph, Icon, Segmented, Sheet, Spinner, Toasts } from './ui';
import { ListView } from './views/ListView';
import { Login, Register, Reset, Setup, safeNext } from './views/Auth';
import { RecipeLibrary } from './recipes/Library';
import { RecipePage } from './recipes/RecipePage';
import { RecipeEditor } from './recipes/Editor';
import { RecipeImport } from './recipes/Import';
import { CookModePage } from './recipes/CookMode';
import { MealPlan } from './recipes/MealPlan';
import { CookbookInvite } from './recipes/Books';
import { PublicRecipe } from './recipes/PublicRecipe';
import { TimerDock } from './recipes/TimerDock';
import { HouseholdInvite } from './views/Household';
import { Discover } from './recipes/Discover';
import './recipes/recipes.css';
// Designs: Apple, Klar und Markt (je unter [data-design] gescoped)
import './designs/apple.css';
import './designs/klar.css';
import './designs/markt.css';
import './designs/picker.css';
import './designs/a11y.css';
import { applyA11y, applyDesign } from './designs';
import { Cards } from './views/Cards';
import { Stats } from './views/Stats';
import { Bons } from './views/Bons';
import { Articles } from './views/Articles';
import { Settings } from './views/Settings';
import { Admin } from './views/Admin';
import { GuestView } from './views/Guest';
import { LegalPage } from './views/Legal';
import { QuickAdd } from './views/QuickAdd';
import { Today } from './views/Today';
import { Profile } from './views/Profile';
import { ShopMode } from './views/ShopMode';
import { safeGet, safeSet } from './lib/storage';
import { patch, post } from './api';
import { EXT_DOCS_PATH, ExtensionDocs } from './views/Extensions';
import { SHORTCUTS_PATH, Kurzbefehle } from './views/Kurzbefehle';
import { APP_AUTHORIZE_PATH, Authorize } from './views/AppLogin';

function NewListSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [name, setName] = useState('');
  const [kind, setKind] = useState<'shopping' | 'pantry' | 'template'>('shopping');
  return (
    <Sheet open={open} onClose={onClose} title={t('nav.newList')}>
      <form class="form" onSubmit={async (e) => {
        e.preventDefault();
        try { const id = await createList(name.trim(), kind); setName(''); onClose(); navigate(`/lists/${id}`); } catch (err) { errorToast(err); }
      }}>
        <Field label={t('settings.list.name')}><input class="input" required maxLength={60} value={name} placeholder={kind === 'pantry' ? 'Vorratsschrank' : kind === 'template' ? 'Wocheneinkauf' : 'Drogerie'} onInput={(e) => setName((e.target as HTMLInputElement).value)} /></Field>
        <Field label={t('settings.list.kind')}>
          <Segmented label={t('settings.list.kind')} value={kind} onChange={setKind} options={[{ value: 'shopping', label: t('kind.shopping') }, { value: 'pantry', label: t('kind.pantry') }, { value: 'template', label: t('kind.template') }]} />
        </Field>
        <div class="sheet-actions"><Button variant="primary" type="submit">{t('common.create')}</Button></div>
      </form>
    </Sheet>
  );
}

/** Die vier Bereiche (docs/konzept/KONZEPT.md §2). Einkauf führt zur zuletzt geöffneten bzw. Standardliste (/lists). */
function mainNav(): Array<[string, string, string]> {
  return [['/', 'home', t('nav.today')], ['/lists', 'basket', t('nav.shop')], ['/recipes', 'book', t('nav.recipes')], ['/plan', 'calendar', t('nav.planTab')]];
}
const isOn = (href: string, path: string) => href === '/' ? path === '/' : href === '/lists' ? path.startsWith('/lists') || path === '/add' : path.startsWith(href);

function Sidebar({ path, onProfile }: { path: string; onProfile: () => void }) {
  const instance = useStore((s) => s.instance);
  const me = useStore((s) => s.me);
  return (
    <nav class="sidebar" aria-label={t('nav.main')}>
      <a class="brand" href="/"><img src="/logo.svg" alt="" width="32" height="32" /><span>{instance?.name ?? 'Kiepe'}</span></a>
      <ul class="side-nav side-main">
        {mainNav().map(([href, icon, label]) => (
          <li key={href}><a href={href} class={`side-link ${isOn(href, path) ? 'is-on' : ''}`} aria-current={isOn(href, path) ? 'page' : undefined}><Glyph name={icon} /><span>{label}</span></a></li>
        ))}
      </ul>
      <button type="button" class="side-link side-profile" onClick={onProfile}><Glyph name="user" /><span class="grow">{me?.name ?? t('nav.profile')}</span></button>
    </nav>
  );
}

function BottomNav({ path }: { path: string }) {
  return (
    <nav class="bottomnav" aria-label={t('nav.main')}>
      {mainNav().map(([href, icon, label]) => (
        <a href={href} class={isOn(href, path) ? 'is-on' : ''} aria-current={isOn(href, path) ? 'page' : undefined}><Glyph name={icon} size={22} /><span>{label}</span></a>
      ))}
    </nav>
  );
}

function VerifyBanner() {
  const me = useStore((s) => s.me);
  const instance = useStore((s) => s.instance);
  const [sent, setSent] = useState(false);
  const ok = new URLSearchParams(location.search).get('verified') === '1';
  if (ok) return <p class="banner">{t('verify.ok')}</p>;
  if (!me || me.email_verified || !instance?.emailEnabled) return null;
  return <p class="banner">{t('verify.banner')} {!sent && <button type="button" class="link" onClick={() => post('/api/me/resend-verification').then(() => setSent(true))}>{t('verify.resend')}</button>}</p>;
}

/** Offene Einladungen zu Listen: direkt in der App annehmen oder ablehnen. */
function InvitationsBanner() {
  const invitations = useStore((s) => s.invitations);
  const [busy, setBusy] = useState('');
  // beim Zurückkehren in die App nachsehen (z. B. nach einer Push-Benachrichtigung)
  useEffect(() => {
    const f = () => { if (document.visibilityState === 'visible') void refreshInvitations(); };
    document.addEventListener('visibilitychange', f);
    const timer = window.setInterval(f, 5 * 60_000);
    return () => { document.removeEventListener('visibilitychange', f); window.clearInterval(timer); };
  }, []);
  if (!invitations.length) return null;
  const answer = async (id: string, accept: boolean) => {
    setBusy(id);
    try {
      const kind = getState().invitations.find((i) => i.id === id)?.kind;
      const path = await answerInvitation(id, accept);
      if (kind === 'cookbook' || kind === 'household') void loadLibrary(true).catch(() => undefined);
      if (accept && path) { toast(t(`invitations.joined.${kind ?? 'list'}` as 'invitations.joined.list')); navigate(path); }
    } catch (e) { errorToast(e); void refreshInvitations(); } finally { setBusy(''); }
  };
  return (
    <section class="invitations" aria-label={t('invitations.title')}>
      {invitations.map((i) => (
        <div class="invitation" key={i.id}>
          {i.kind === 'list' ? <Icon name="basket" size={32} /> : <span class="invitation-ico"><Glyph name={i.kind === 'cookbook' ? 'book' : 'users'} size={26} /></span>}
          <p class="grow"><strong>{i.inviter ? t('invitations.from', { n: i.inviter }) : t('invitations.title')}</strong><br />{t(`invitations.to.${i.kind}` as 'invitations.to.list', { n: i.targetName })}</p>
          <div class="row-actions">
            <Button variant="primary" disabled={busy === i.id} onClick={() => answer(i.id, true)}>{t('invitations.accept')}</Button>
            <Button variant="quiet" disabled={busy === i.id} onClick={() => answer(i.id, false)}>{t('invitations.decline')}</Button>
          </div>
        </div>
      ))}
    </section>
  );
}

function Shortcuts({ onNew }: { onNew: () => void }) {
  const [help, setHelp] = useState(false);
  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input,textarea,select,[contenteditable]') || e.metaKey || e.ctrlKey || e.altKey) return;
      const lists = getState().lists;
      const cur = match('/lists/:id', location.pathname)?.id;
      const idx = lists.findIndex((l) => l.id === cur);
      if (e.key === 'j' || e.key === 'k') {
        if (!lists.length) return;
        const n = (idx + (e.key === 'j' ? 1 : -1) + lists.length) % lists.length;
        navigate(`/lists/${lists[n].id}`);
      } else if (e.key === 'n') { e.preventDefault(); onNew(); }
      else if (e.key === '?') setHelp(true);
    };
    window.addEventListener('keydown', f);
    return () => window.removeEventListener('keydown', f);
  }, []);
  return (
    <Sheet open={help} onClose={() => setHelp(false)} title={t('settings.shortcuts')}>
      <dl class="shortcuts">
        <dt><kbd>/</kbd></dt><dd>{t('shortcuts.focus')}</dd>
        <dt><kbd>j</kbd> <kbd>k</kbd></dt><dd>{t('shortcuts.next')}</dd>
        <dt><kbd>n</kbd></dt><dd>{t('shortcuts.new')}</dd>
        <dt><kbd>Ctrl</kbd>/<kbd>⌘</kbd> <kbd>Z</kbd></dt><dd>{t('shortcuts.undo')}</dd>
        <dt><kbd>?</kbd></dt><dd>{t('shortcuts.help')}</dd>
        <dt><kbd>Esc</kbd></dt><dd>{t('shortcuts.close')}</dd>
      </dl>
    </Sheet>
  );
}

/** „Heute“, bei einem neuen, leeren Konto zuerst der Einstieg in drei Schritten (einmal, Merker pro Konto). */
function Home({ onProfile }: { onProfile: () => void }) {
  const me = useStore((s) => s.me)!;
  const lists = useStore((s) => s.lists);
  const lib = useLibrary();
  const [over, setOver] = useState(false);
  const shown = useRef(false); // einmal gestartet, bleibt der Einstieg, auch wenn die erste Liste dabei Artikel bekommt
  const input = { done: over || isOnboarded(me.id), lists, recipes: lib ? lib.recipes.length : null, createdAt: (me as { created_at?: number }).created_at ?? null, now: Date.now() };
  // Vom Admin erneut angefordert: Einstieg zeigen, egal wie viele Daten schon da sind
  const again = !over && !!me.show_intro;
  if (again || needsOnboarding(input)) shown.current = true;
  // Konto mit Daten: Merker still setzen, damit der Einstieg später nie erscheint
  useEffect(() => { if (!input.done && !shown.current && lib && hasData(input)) markOnboarded(me.id); }, [input.done, !!lib, lists]);
  const done = () => {
    setOver(true);
    if (me.show_intro) {
      const u = { ...me, show_intro: 0 };
      setState({ me: u }); safeSet('kiepe.me', JSON.stringify(u));
      void patch('/api/me', { introSeen: true }).catch(() => undefined);
    }
  };
  if (shown.current && !over) return <Onboarding onDone={done} />;
  return <Today onProfile={onProfile} />;
}

/** Wurde die App direkt auf „/“ geöffnet? Dann greift die Einstellung „Beim Öffnen“. */
const openedOnRoot = location.pathname === '/';
let startHandled = false;

function App() {
  const ready = useStore((s) => s.ready);
  const me = useStore((s) => s.me);
  const instance = useStore((s) => s.instance);
  const lists = useStore((s) => s.lists);
  const path = usePath();
  const [newList, setNewList] = useState(false);
  const [profile, setProfile] = useState(false);
  // Die Listenauswahl (Blatt unter dem Listennamen) legt neue Listen über dieses Ereignis an
  useEffect(() => { const f = () => setNewList(true); window.addEventListener('kiepe:newlist', f); return () => window.removeEventListener('kiepe:newlist', f); }, []);

  // Gast-Link: ohne Konto, unabhängig von Anmeldung und Einrichtung
  const guest = match('/g/:token', path);
  if (guest) return <GuestView token={guest.token} />;
  // Impressum und Datenschutz: immer öffentlich erreichbar
  if (path === '/impressum') return <LegalPage kind="imprint" />;
  if (path === '/datenschutz') return <LegalPage kind="privacy" />;
  // Öffentlich geteiltes Rezept: ohne Konto lesbar
  const pub = match('/r/:token', path);
  if (pub) return <PublicRecipe token={pub.token} signedIn={!!me} />;

  if (!ready) return <div class="center-pad"><Spinner /></div>;

  // öffentliche Seiten
  const inv = match('/invite/:code', path);
  if (inv) return <Register invite={inv.code} />;
  if (path === '/reset') return <Reset />;
  if (instance?.setupRequired) return <Setup />;
  if (!me) {
    if (path === '/register') return <Register />;
    // Suchparameter mitnehmen (z. B. /add?list=…&item=… aus Siri), damit nach der Anmeldung nichts verloren geht
    if (path !== '/login') { navigate(`/login${path !== '/' ? `?next=${encodeURIComponent(path + location.search)}` : ''}`, true); return null; }
    return <Login />;
  }
  // Schon angemeldet (z. B. gerade eben): zum gemerkten Ziel weiter statt auf die Startseite.
  // Früher landete man hier immer auf "/" und verlor dabei die Einladung, von der man kam.
  if (path === '/login' || path === '/register') { navigate(path === '/login' ? safeNext(new URLSearchParams(location.search).get('next')) : '/', true); return null; }
  // Kiepe-App möchte sich anmelden: eigene Seite ohne Navigation
  if (path === APP_AUTHORIZE_PATH) return <Authorize />;
  // Teilen-Ziel der installierten App: Links werden zum Rezept-Import, Text zur Liste
  if (path === '/share') {
    const p = new URLSearchParams(location.search);
    const u = p.get('url') || (p.get('text') ?? '').match(/https?:\/\/\S+/)?.[0];
    navigate(u ? `/recipes/import?url=${encodeURIComponent(u)}` : `/add?text=${encodeURIComponent([p.get('title'), p.get('text')].filter(Boolean).join('\n'))}`, true);
    return null;
  }

  let view: preact.ComponentChildren = null;
  const lm = match('/lists/:id', path);
  const shop = match('/lists/:id/shop', path);
  const rm = match('/recipes/:id', path);
  const rem = match('/recipes/:id/edit', path);
  const rcm = match('/recipes/:id/cook', path);
  const inv2 = match('/kochbuch/:token', path);
  const hinv = match('/haushalt/:token', path);
  const lastList = () => { const id = safeGet('kiepe.lastList'); return lists.find((l) => l.id === id)?.id; };
  const shopTarget = () => (lastList() ?? lists.find((l) => l.id === me.default_list_id)?.id ?? lists.find((l) => l.kind === 'shopping')?.id ?? lists[0]?.id);
  if (path === '/') {
    // „Beim Öffnen: zuletzt geöffnete Liste“ gilt nur für den Start der App, nicht für den Tipp auf „Heute“
    if (!startHandled) {
      startHandled = true;
      const target = safeGet('kiepe.start') === 'list' && openedOnRoot ? shopTarget() : undefined;
      if (target) { navigate(`/lists/${target}`, true); return null; }
    }
    view = <Home onProfile={() => setProfile(true)} />;
  } else if (path === '/lists') {
    const target = shopTarget();
    if (target) { navigate(`/lists/${target}`, true); return null; }
    view = (
      <div class="page"><div class="empty"><Icon name="basket" size={64} /><h3>{t('list.empty.title')}</h3><Button variant="primary" icon="plus" onClick={() => setNewList(true)}>{t('nav.newList')}</Button></div></div>
    );
  } else if (shop) { return <ShopMode listId={shop.id} key={shop.id} />;
  } else if (lm) { safeSet('kiepe.lastList', lm.id); view = <ListView id={lm.id} key={lm.id} />; }
  else if (path === '/add') view = <QuickAdd />;
  else if (path === '/recipes') view = <RecipeLibrary />;
  else if (path === '/recipes/import') view = <RecipeImport />;
  else if (path === '/recipes/discover') view = <Discover />;
  else if (path === '/recipes/new') view = <RecipeEditor key="new" />;
  else if (rem) view = <RecipeEditor id={rem.id} key={rem.id} />;
  else if (rcm) return <CookModePage id={rcm.id} />;
  else if (rm) view = <RecipePage id={rm.id} key={rm.id} />;
  else if (inv2) view = <CookbookInvite token={inv2.token} />;
  else if (hinv) view = <HouseholdInvite token={hinv.token} />;
  else if (path === '/plan') view = <MealPlan />;
  else if (path === '/cards') view = <Cards />;
  else if (path === '/stats') view = <Stats />;
  else if (path === '/bons') view = <Bons />;
  else if (path === '/artikel') view = <Articles />;
  else if (path === '/settings') view = <Settings />;
  else if (path === EXT_DOCS_PATH) view = <ExtensionDocs />;
  else if (path === SHORTCUTS_PATH) view = <Kurzbefehle />;
  else if (path === '/admin' && me.role === 'admin') view = <Admin />;
  else { navigate('/', true); return null; }

  return (
    <div class="app">
      <Sidebar path={path} onProfile={() => setProfile(true)} />
      <main class="content" id="main">
        <VerifyBanner />
        <InvitationsBanner />
        {view}
      </main>
      <BottomNav path={path} />
      <TimerDock />
      <Profile open={profile} onClose={() => setProfile(false)} onNewList={() => { setProfile(false); setNewList(true); }} />
      <NewListSheet open={newList} onClose={() => setNewList(false)} />
      <Shortcuts onNew={() => setNewList(true)} />
    </div>
  );
}

/** Fehler beim Zeichnen einer Seite: statt weißer Fläche ein Hinweis mit „Neu laden“. */
class Guard extends Component<{ children: ComponentChildren }, { failed: boolean }> {
  state = { failed: false };
  componentDidCatch(e: unknown) { console.error(e); this.setState({ failed: true }); }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div class="crash">
        <p class="crash-h">{t('crash.h')}</p>
        <p class="crash-b">{t('crash.b')}</p>
        <button type="button" class="btn btn-primary" onClick={() => location.reload()}>{t('crash.reload')}</button>
      </div>
    );
  }
}

/** Ein nachgeladenes Skript fehlt (meist direkt nach einem Update): einmal neu laden, dann gibt es die neue Version. */
function reloadOnceForUpdate() {
  try { if (sessionStorage.getItem('kiepe.chunkReload') === '1') return; sessionStorage.setItem('kiepe.chunkReload', '1'); } catch { return; }
  location.reload();
}
window.addEventListener('vite:preloadError', (e) => { e.preventDefault(); reloadOnceForUpdate(); });
window.addEventListener('unhandledrejection', (e) => {
  const m = String((e.reason as Error)?.message ?? e.reason ?? '');
  if (/dynamically imported module|Importing a module script failed|error loading dynamically/i.test(m)) reloadOnceForUpdate();
});
setTimeout(() => { try { sessionStorage.removeItem('kiepe.chunkReload'); } catch { /* egal */ } }, 15000);

function Root() {
  return (<Guard><div onClick={onLink as any}><App /><Toasts /></div></Guard>);
}

applyDesign();
applyA11y();
pinViewport();
void boot();
render(<Root />, document.getElementById('app')!);

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    startServiceWorkerUpdates({
      register: (u, o) => navigator.serviceWorker.register(u, o),
      hasController: () => !!navigator.serviceWorker.controller,
      onVisibilityChange: (cb) => document.addEventListener('visibilitychange', () => cb(document.visibilityState === 'visible')),
      onControllerChange: (cb) => navigator.serviceWorker.addEventListener('controllerchange', cb),
      setIntervalFn: (cb, ms) => window.setInterval(cb, ms),
      reload: () => window.location.reload(),
      now: () => Date.now(),
    });
  });
}
