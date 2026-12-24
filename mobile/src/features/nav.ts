import { router } from 'expo-router';
import { safeSet } from '@web/lib/storage';
import { lastList } from './signal';
import { baseUrl } from '@/platform/session';

/** Adresse aus Web, Mitteilung oder Widget → Pfad in der App. Fremde Adressen ergeben null. */
export function toPath(link: string): string | null {
  let p = link.trim();
  const base = baseUrl();
  if (base && (p === base || p.startsWith(base + '/'))) p = p.slice(base.length) || '/';
  else if (/^kiepe:\/\//.test(p)) p = '/' + p.slice(8).replace(/^\/+/, '');
  return /^\/(?![/\\])/.test(p) ? p : null;
}
/** Wie navigate() im Web: Listen liegen in der App im Reiter „Einkauf“. */
export function go(path: string, replace = false) {
  const list = path.match(/^\/lists\/([^/?#]+)\/?$/);
  if (list) { safeSet('kiepe.lastList', decodeURIComponent(list[1])); lastList.set(decodeURIComponent(list[1])); router.navigate('/lists'); return; }
  if (replace) router.replace(path as any);
  else if (/^\/(lists|plan|recipes)?(\?.*)?$/.test(path)) router.navigate((path || '/') as any);
  else router.push(path as any);
}
