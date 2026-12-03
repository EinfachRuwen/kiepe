// Gast-Ansicht: Liste über einen Gast-Link öffnen – ohne Konto (ansehen, abhaken, optional hinzufügen).
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { CLIENT_ID, newIdempotencyKey } from '../api';
import { safeGet, safeSet } from '../lib/storage';
import { categoryName, getMatcher, realCatalogId, useStore, type Item } from '../store';
import { parseInput } from '../../../shared/parser';
import { t, getLang, setLang } from '../i18n';
import { Button, Empty, Glyph, Icon, Spinner } from '../ui';
import { Tile } from './ListView';
import { findOpen } from '../lib/merge';
import { LegalLinks } from './Legal';

interface GuestData {
  list: { id: string; name: string; kind: string; theme: string; icon: string; sortMode: string; sectionOrder: string[] };
  items: Item[];
  link: { permission: 'read' | 'check' | 'edit'; expiresAt: number | null; label: string };
  instance: { name: string; accent: string };
}

const NAME_KEY = 'kiepe.guestName';

export function GuestView({ token }: { token: string }) {
  const [data, setData] = useState<GuestData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState(() => safeGet(NAME_KEY) ?? '');
  const [text, setText] = useState('');
  const [note, setNote] = useState('');
  const busy = useRef(0);
  // ETag des zuletzt geladenen Stands: unveränderte Liste = 304, der Server liest dafür kaum Zeilen (D1-Kontingent)
  const etag = useRef('');
  const categories = useStore((s) => s.catalog.categories);

  useEffect(() => { if (!safeGet('kiepe.me')) setLang(navigator.language?.toLowerCase().startsWith('en') ? 'en' : 'de'); }, []);

  const call = async (method: string, path: string, body?: unknown, extra: Record<string, string> = {}) => {
    const headers: Record<string, string> = { accept: 'application/json', 'x-guest-token': token, 'x-kiepe-client': CLIENT_ID, ...extra };
    if (name.trim()) headers['x-guest-name'] = encodeURIComponent(name.trim().slice(0, 40));
    if (body !== undefined) headers['content-type'] = 'application/json';
    const r = await fetch(`/api/guest${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), credentials: 'omit' });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { const e: any = new Error(j.message ?? `Fehler ${r.status}`); e.status = r.status; throw e; }
    return j;
  };

  const load = async () => {
    if (busy.current > 0) return; // eigene Änderung unterwegs: nicht mit altem Stand überschreiben
    try {
      const headers: Record<string, string> = { accept: 'application/json', 'x-guest-token': token, 'x-kiepe-client': CLIENT_ID };
      if (etag.current) headers['if-none-match'] = etag.current;
      const r = await fetch('/api/guest', { headers, credentials: 'omit' });
      if (r.status === 304) { setError(null); return; }
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { const e: any = new Error(d.message ?? `Fehler ${r.status}`); e.status = r.status; throw e; }
      etag.current = r.headers.get('etag') ?? '';
      setData(d);
      setError(null);
      document.documentElement.style.setProperty('--brand-accent', d.instance.accent);
      document.title = `${d.list.name} · ${d.instance.name}`;
    } catch (e: any) {
      if (e.status === 404 || e.status === 410) setError(e.message || t('guest.expired'));
    }
  };

  // Echtzeit über WebSocket, Rückfall auf Abfragen alle 15 Sekunden
  useEffect(() => {
    void load();
    let ws: WebSocket | null = null;
    let poll: number | undefined;
    let retry = 0;
    let stopped = false;
    const startPoll = () => { if (!poll) poll = window.setInterval(() => { if (document.visibilityState === 'visible') void load(); }, 15000); };
    const open = () => {
      if (stopped) return;
      try { ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/guest/live?token=${encodeURIComponent(token)}`); } catch { startPoll(); return; }
      ws.onopen = () => { retry = 0; if (poll) { clearInterval(poll); poll = undefined; } };
      ws.onmessage = (ev) => {
        if (ev.data === 'pong') return;
        try { const m = JSON.parse(ev.data); if (m.type === 'changed' && m.client !== CLIENT_ID) void load(); } catch { /* ignorieren */ }
      };
      ws.onclose = () => { if (stopped) return; startPoll(); retry = Math.min(retry + 1, 6); setTimeout(open, 1000 * 2 ** retry); };
    };
    open();
    const ping = window.setInterval(() => { if (ws?.readyState === 1) ws.send('ping'); }, 30000);
    const vis = () => { if (document.visibilityState === 'visible') void load(); };
    document.addEventListener('visibilitychange', vis);
    return () => { stopped = true; clearInterval(ping); if (poll) clearInterval(poll); document.removeEventListener('visibilitychange', vis); if (ws) { ws.onclose = null; ws.close(); } };
  }, [token]);

  const mutate = async (fn: () => Promise<unknown>) => {
    busy.current++;
    try { await fn(); } catch (e: any) { setNote(e.message || t('common.error')); } finally { busy.current--; }
    etag.current = ''; // nach eigener Änderung immer den echten Stand holen (die Anzeige war optimistisch)
    await load();
  };

  const toggle = (i: Item) => {
    if (!data || data.link.permission === 'read') return;
    const status = i.status === 'open' ? 'done' : 'open';
    setData({ ...data, items: data.items.map((x) => (x.id === i.id ? { ...x, status, doneAt: Date.now() } : x)) });
    void mutate(() => call('POST', `/items/${encodeURIComponent(i.id)}/status`, { status }));
  };

  const lastAdd = useRef({ key: '', at: 0 });
  const add = () => {
    if (!data) return;
    const entries = parseInput(text, getMatcher());
    const key = text.trim().toLowerCase();
    if (!entries.length || (lastAdd.current.key === key && Date.now() - lastAdd.current.at < 1500)) return;
    lastAdd.current = { key, at: Date.now() };
    setText('');
    const fresh = entries.filter((p) => { const ex = findOpen(data.items, p.name); return !ex || (p.spec && p.spec !== ex.spec); });
    const already = entries.filter((p) => !fresh.includes(p));
    setNote(already.length ? t('add.already', { name: already.map((p) => p.name).join(', ') }) : '');
    if (!fresh.length) return;
    const items = fresh.map((p) => ({ name: p.item?.de ?? p.name, catalogId: realCatalogId(p.item?.id), icon: p.item?.i ?? p.hint?.i ?? getMatcher().guessIcon(p.name), category: p.item?.c ?? p.hint?.c ?? 'other', spec: p.spec }));
    void mutate(() => call('POST', '/items', { items }, { 'idempotency-key': newIdempotencyKey() }));
  };

  const groups = useMemo(() => {
    if (!data) return [];
    const today = new Date().toISOString().slice(0, 10);
    const open = data.items.filter((i) => i.status === 'open' && (!i.dueDate || i.dueDate <= today));
    if (data.list.sortMode !== 'section') {
      const sorted = [...open].sort((a, b) => (data.list.sortMode === 'alpha' ? a.name.localeCompare(b.name, 'de') : b.updatedAt - a.updatedAt));
      return [{ id: '', items: sorted }];
    }
    const order = [...new Set([...data.list.sectionOrder, ...categories.map((c) => c.id), 'other'])];
    const by = new Map<string, Item[]>();
    for (const i of open) { const c = order.includes(i.category ?? '') ? i.category! : 'other'; by.set(c, [...(by.get(c) ?? []), i]); }
    return order.filter((c) => by.has(c)).map((c) => ({ id: c, items: by.get(c)!.sort((a, b) => a.name.localeCompare(b.name, 'de')) }));
  }, [data, categories]);

  if (error) {
    return (
      <main class="auth">
        <div class="auth-card"><div class="brand"><img src="/logo.svg" alt="" width="44" height="44" /><span>Kiepe</span></div><div class="weave" aria-hidden="true" />
          <h1>{t('guest.expired')}</h1><p class="lead">{t('guest.askOwner')}</p></div>
        <LegalLinks class="auth-foot" />
      </main>
    );
  }
  if (!data) return <div class="center-pad"><Spinner /></div>;
  const { list, link } = data;
  const canCheck = link.permission !== 'read';
  const done = data.items.filter((i) => i.status === 'done').slice(0, 24);
  const openCount = groups.reduce((n, g) => n + g.items.length, 0);

  return (
    <div class="guest-page">
      <div class={`listview theme-${list.theme}`}>
        <header class="list-head">
          <div class="list-title">
            <Icon name={list.icon} size={36} />
            <div>
              <h1>{list.name}</h1>
              <p class="meta">
                {t(`guest.badge.${link.permission}` as any)}
                {link.expiresAt ? <> · {t('guest.until', { date: new Date(link.expiresAt).toLocaleString(getLang(), { dateStyle: 'medium', timeStyle: 'short' }) })}</> : null}
              </p>
            </div>
          </div>
        </header>
        {link.permission === 'edit' && (
          <form class="addbar" onSubmit={(e) => { e.preventDefault(); add(); }}>
            <div class="addbar-row">
              <Glyph name="plus" />
              <input class="addbar-input" value={text} placeholder={t('add.placeholder')} aria-label={t('add.placeholder')} enterkeyhint="done" autocomplete="off" onInput={(e) => setText((e.target as HTMLInputElement).value)} />
              <Button type="submit" variant="quiet" disabled={!text.trim()}>{t('common.add')}</Button>
            </div>
          </form>
        )}
        {note && <p class="banner" role="status">{note}</p>}
        <section class="list-main" aria-label={t('list.onList')}>
          {!openCount ? <Empty icon="basket" title={t('list.empty.title')}>{canCheck ? t('guest.allDone') : ''}</Empty> : groups.map((g) => (
            <div class="section" key={g.id}>
              {g.id && <h2 class="section-title">{categoryName(g.id)}</h2>}
              <div class="tiles">
                {g.items.map((i) => <Tile key={i.id} item={i} state="on" disabled={!canCheck} onTap={() => toggle(i)} />)}
              </div>
            </div>
          ))}
          {done.length > 0 && (
            <div class="section recent">
              <h2 class="section-title">{t('guest.inBasket')}</h2>
              <div class="tiles">{done.map((i) => <Tile key={i.id} item={i} state="done" disabled={!canCheck} onTap={() => toggle(i)} />)}</div>
            </div>
          )}
        </section>
        {canCheck && (
          <details class="guest-name">
            <summary>{name ? t('guest.youAre', { name }) : t('guest.setName')}</summary>
            <input class="input" maxLength={40} value={name} placeholder={t('auth.name')} onInput={(e) => { const v = (e.target as HTMLInputElement).value; setName(v); safeSet(NAME_KEY, v); }} />
            <p class="field-hint">{t('guest.nameHint')}</p>
          </details>
        )}
      </div>
      <footer class="guest-foot">
        <span>{t('guest.via', { instance: data.instance.name })}</span>
        <LegalLinks />
      </footer>
    </div>
  );
}
