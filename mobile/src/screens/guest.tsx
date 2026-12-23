// Gast-Liste über einen Link, ohne Konto: ansehen, abhaken, je nach Recht hinzufügen.
import { useEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import { categoryName, getMatcher, realCatalogId, useStore, type Item } from '@web/store';
import { getLang, t } from '@web/i18n';
import { findOpen } from '@web/lib/merge';
import { safeGet, safeSet } from '@web/lib/storage';
import { parseInput } from '@shared/parser';
import { CLIENT_ID, newIdempotencyKey } from '@/platform/api';
import { L } from '@/features/text';
import { isVisible, onResume } from '@/platform/online';
import { Button, Col, Empty, Field, Header, Icon, Input, Row, Screen, SectionTitle, Spinner, T, buzz } from '@/ui';
import { Tile } from './tile';

interface GuestData { list: { id: string; name: string; theme: string; icon: string; sortMode: string; sectionOrder: string[] }; items: Item[]; link: { permission: 'read' | 'check' | 'edit'; expiresAt: number | null }; instance: { name: string } }
class Gone extends Error { constructor(public status: number, m: string) { super(m); } }

export default function Guest({ server, token }: { server: string; token: string }) {
  const [data, setData] = useState<GuestData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState(() => safeGet('kiepe.guestName') ?? '');
  const [askName, setAskName] = useState(false);
  const [text, setText] = useState('');
  const [note, setNote] = useState('');
  const cats = useStore((s) => s.catalog.categories);
  const busy = useRef(0);
  const etag = useRef('');
  const call = async (method: string, path: string, body?: unknown, extra: Record<string, string> = {}) => {
    const r = await fetch(`${server}/api/guest${path}`, { method, credentials: 'omit', body: body === undefined ? undefined : JSON.stringify(body), headers: { accept: 'application/json', 'x-guest-token': token, 'x-kiepe-client': CLIENT_ID, ...(name.trim() ? { 'x-guest-name': encodeURIComponent(name.trim().slice(0, 40)) } : {}), ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...extra } });
    if (r.status === 304) return null;
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Gone(r.status, j.message ?? `Fehler ${r.status}`);
    if (method === 'GET') etag.current = r.headers.get('etag') ?? '';
    return j;
  };
  const load = async () => {
    if (busy.current) return; // eigene Änderung unterwegs: nicht mit altem Stand überschreiben
    try { const d = await call('GET', '', undefined, etag.current ? { 'if-none-match': etag.current } : {}); if (d) setData(d); setError(null); }
    catch (e) { if (e instanceof Gone && (e.status === 404 || e.status === 410)) setError(e.message || t('guest.expired')); else setNote(t('common.error')); }
  };
  useEffect(() => {
    void load();
    let ws: WebSocket | null = null; let stopped = false; let retry = 0; let again: ReturnType<typeof setTimeout>;
    const open = () => {
      if (stopped) return;
      ws = new WebSocket(`${server.replace(/^http/, 'ws')}/api/guest/live?token=${encodeURIComponent(token)}`);
      ws.onopen = () => { retry = 0; };
      ws.onmessage = (e) => { try { const m = JSON.parse(String(e.data)); if (m.type === 'changed' && m.client !== CLIENT_ID) void load(); } catch { /* pong */ } };
      ws.onclose = () => { if (stopped) return; retry = Math.min(retry + 1, 6); again = setTimeout(open, 1000 * 2 ** retry); };
    };
    open();
    const ping = setInterval(() => { if (ws?.readyState === 1) ws.send('ping'); else if (isVisible()) void load(); }, 20_000);
    const off = onResume(() => void load());
    return () => { stopped = true; clearInterval(ping); clearTimeout(again); off(); ws?.close(); };
  }, [server, token]);
  const mutate = async (fn: () => Promise<unknown>) => {
    busy.current++;
    try { await fn(); } catch (e) { setNote((e as Error).message || t('common.error')); } finally { busy.current--; }
    etag.current = ''; await load();
  };
  const toggle = (i: Item) => {
    if (!data || data.link.permission === 'read') return;
    buzz.tap();
    const status = i.status === 'open' ? 'done' : 'open';
    setData({ ...data, items: data.items.map((x) => (x.id === i.id ? { ...x, status, doneAt: Date.now() } : x)) });
    void mutate(() => call('POST', `/items/${encodeURIComponent(i.id)}/status`, { status }));
  };
  const add = () => {
    const all = parseInput(text, getMatcher());
    if (!data || !all.length) return;
    setText('');
    const fresh = all.filter((p) => { const ex = findOpen(data.items, p.name); return !ex || (p.spec && p.spec !== ex.spec); });
    const had = all.filter((p) => !fresh.includes(p));
    setNote(had.length ? t('add.already', { name: had.map((p) => p.name).join(', ') }) : '');
    if (!fresh.length) return;
    const items = fresh.map((p) => ({ name: p.item?.de ?? p.name, catalogId: realCatalogId(p.item?.id), icon: p.item?.i ?? p.hint?.i ?? getMatcher().guessIcon(p.name), category: p.item?.c ?? p.hint?.c ?? 'other', spec: p.spec }));
    void mutate(() => call('POST', '/items', { items }, { 'idempotency-key': newIdempotencyKey() }));
  };
  const groups = useMemo(() => {
    if (!data) return [];
    const now = new Date().toISOString().slice(0, 10);
    const open = data.items.filter((i) => i.status === 'open' && (!i.dueDate || i.dueDate <= now));
    if (data.list.sortMode !== 'section') return open.length ? [{ id: '', items: [...open].sort((a, b) => (data.list.sortMode === 'alpha' ? a.name.localeCompare(b.name, 'de') : b.updatedAt - a.updatedAt)) }] : [];
    const order = [...new Set([...data.list.sectionOrder, ...cats.map((c) => c.id), 'other'])];
    return order.map((id) => ({ id, items: open.filter((i) => (order.includes(i.category ?? '') ? i.category : 'other') === id).sort((a, b) => a.name.localeCompare(b.name, 'de')) })).filter((g) => g.items.length);
  }, [data, cats]);
  if (error) return <Screen><Header title="Kiepe" back="/" /><Empty icon="key" title={t('guest.expired')}>{t('guest.askOwner')}</Empty></Screen>;
  if (!data) return note ? <Screen><Empty icon="basket" title={L('Gerade nicht erreichbar', 'Not reachable right now')} action={<Button onPress={() => { setNote(''); void load(); }}>{t('common.retry')}</Button>}>{L('Prüf deine Verbindung und versuch es noch einmal.', 'Check your connection and try again.')}</Empty></Screen> : <Screen><Spinner center /></Screen>;
  const can = data.link.permission !== 'read';
  const done = data.items.filter((i) => i.status === 'done').slice(0, 24);
  const tiles = (items: Item[], state: 'on' | 'done') => <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -4 }}>{items.map((i) => <Tile key={i.id} item={i} state={state} disabled={!can} onTap={() => toggle(i)} />)}</View>;
  return (
    <Screen max={720} onRefresh={load}>
      <Header title={data.list.name} back="/" sub={[t(`guest.badge.${data.link.permission}` as 'guest.badge.read'), data.link.expiresAt ? t('guest.until', { date: new Date(data.link.expiresAt).toLocaleString(getLang(), { dateStyle: 'medium', timeStyle: 'short' }) }) : ''].filter(Boolean).join(' · ')} actions={<Icon name={data.list.icon} size={32} />} />
      <Col gap={16}>
        {data.link.permission === 'edit' && <Row gap={8}><View style={{ flex: 1 }}><Input value={text} onChangeText={setText} placeholder={t('add.placeholder')} accessibilityLabel={t('add.placeholder')} onSubmitEditing={add} submitBehavior="submit" returnKeyType="done" /></View><Button icon="plus" label={t('common.add')} disabled={!text.trim()} onPress={add} /></Row>}
        {!!note && <T size="sm" tone="ink2" accessibilityLiveRegion="polite">{note}</T>}
        {!groups.length ? <Empty icon="basket" title={t('list.empty.title')}>{can ? t('guest.allDone') : ''}</Empty> : groups.map((g) => <View key={g.id}>{!!g.id && <SectionTitle>{categoryName(g.id)}</SectionTitle>}{tiles(g.items, 'on')}</View>)}
        {done.length > 0 && <View><SectionTitle>{t('guest.inBasket')}</SectionTitle>{tiles(done, 'done')}</View>}
        {can && <View><SectionTitle open={askName} onToggle={() => setAskName(!askName)}>{name ? t('guest.youAre', { name }) : t('guest.setName')}</SectionTitle>{askName && <Field label={t('auth.name')} hint={t('guest.nameHint')}><Input value={name} maxLength={40} onChangeText={(v) => { setName(v); safeSet('kiepe.guestName', v); }} /></Field>}</View>}
        <T size="sm" tone="ink3">{t('guest.via', { instance: data.instance.name })}</T>
      </Col>
    </Screen>
  );
}
