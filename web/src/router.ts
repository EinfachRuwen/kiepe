import { useEffect, useState } from 'preact/hooks';

const subs = new Set<() => void>();
export function navigate(path: string, replace = false) {
  if (path === location.pathname + location.search) return;
  history[replace ? 'replaceState' : 'pushState'](null, '', path);
  subs.forEach((s) => s());
  window.scrollTo(0, 0);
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
  if (!a || a.target || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
  const href = a.getAttribute('href');
  if (!href || !href.startsWith('/') || href.startsWith('/api')) return;
  e.preventDefault();
  navigate(href);
}
