import { useEffect, useState } from 'preact/hooks';
import { scrollToTop } from './lib/viewport';

const subs = new Set<() => void>();

type VTDoc = Document & { startViewTransition?: (cb: () => Promise<void> | void) => { finished: Promise<void> } };
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const recipeId = (path: string) => { const id = path.split(/[?#]/)[0].match(/^\/recipes\/([^/]+)$/)?.[1]; return id && id !== 'new' && id !== 'import' ? id : null; };
/** Zwei Animationsbilder abwarten: Preact hat dann gerendert und der Browser gemalt. */
const settled = () => new Promise<void>((res) => { setTimeout(res, 150); requestAnimationFrame(() => requestAnimationFrame(() => res())); });

/** Bild und Titel als gemeinsame Elemente benennen (je Rezept-ID, nur am aktiven Paar). */
function nameShared(root: ParentNode | null, id: string, set: Element[]) {
  root?.querySelectorAll<HTMLElement>('[data-vt]').forEach((el) => {
    el.style.setProperty('view-transition-name', `r-${el.dataset.vt}-${id}`);
    set.push(el);
  });
}

export function navigate(path: string, replace = false) {
  if (path === location.pathname + location.search) return;
  const update = () => {
    history[replace ? 'replaceState' : 'pushState'](null, '', path);
    subs.forEach((s) => s());
    scrollToTop();
  };
  const doc = document as VTDoc;
  if (!doc.startViewTransition || reducedMotion()) { update(); return; }
  // Rezeptkarte → Rezeptseite: Bild und Titel wandern an ihre neue Stelle
  const id = recipeId(path);
  const named: Element[] = [];
  if (id) nameShared(Array.from(document.querySelectorAll('a[href]')).find((a) => a.getAttribute('href') === path) ?? null, id, named);
  try {
    const t = doc.startViewTransition(async () => {
      update();
      await settled();
      if (id) nameShared(document.querySelector('.r-page'), id, named);
    });
    void t.finished.catch(() => undefined).finally(() => named.forEach((el) => (el as HTMLElement).style.removeProperty('view-transition-name')));
  } catch { update(); }
}
window.addEventListener('popstate', () => subs.forEach((s) => s()));

export function usePath(): string {
  const [p, setP] = useState(location.pathname);
  useEffect(() => { const f = () => setP(location.pathname); subs.add(f); return () => { subs.delete(f); }; }, []);
  return p;
}

export function match(pattern: string, path: string): Record<string, string> | null {
  const a = pattern.split('/').filter(Boolean);
  const b = path.split('/').filter(Boolean);
  if (a.length !== b.length) return null;
  const out: Record<string, string> = {};
  for (let i = 0; i < a.length; i++) {
    if (a[i].startsWith(':')) out[a[i].slice(1)] = decodeURIComponent(b[i]);
    else if (a[i] !== b[i]) return null;
  }
  return out;
}

/** Link, der den Client-Router nutzt */
export function onLink(e: MouseEvent) {
  const a = (e.target as HTMLElement).closest('a');
  // Downloads (z. B. /kurzbefehle/*.shortcut) muss der Browser selbst laden
  if (!a || a.target || a.hasAttribute('download') || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
  const href = a.getAttribute('href');
  if (!href || !href.startsWith('/') || href.startsWith('/api')) return;
  e.preventDefault();
  navigate(href);
}
