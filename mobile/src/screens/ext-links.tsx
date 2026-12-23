import { useEffect, useState } from 'react';
import * as WebBrowser from 'expo-web-browser';
import { errorToast } from '@web/store';
import { fillTemplate, type LinkPlace } from '@shared/extensions';
import { get } from '@/platform/api';
import { baseUrl } from '@/platform/session';
import { Line, T } from '@/ui';

interface Row { extension: string; name: string; icon: string | null; place: LinkPlace; label: string; url: string }
let cache: Promise<Row[]> | null = null;
export const reloadExtLinks = () => { cache = null; };
/** Links installierter Erweiterungen, z. B. im Menü eines Rezepts */
export function ExtLinks({ place, vars, onOpen }: { place: LinkPlace; vars: Record<string, string | undefined>; onOpen?: () => void }) {
  const [links, setLinks] = useState<Row[]>([]);
  useEffect(() => {
    let live = true;
    cache ??= get<{ links: Row[] }>('/api/extensions/links').then((r) => r.links).catch(() => { cache = null; return []; });
    void cache.then((all) => { if (live) setLinks(all.filter((l) => l.place === place)); });
    return () => { live = false; };
  }, [place]);
  return <>{links.map((l) => <Line key={l.extension + l.url} lead={l.icon ? <T>{l.icon}</T> : 'link'} title={l.label} sub={l.name} onPress={() => { onOpen?.(); void WebBrowser.openBrowserAsync(fillTemplate(l.url, { kiepe: baseUrl(), ...vars })).catch(errorToast); }} />)}</>;
}
