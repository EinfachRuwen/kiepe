// Meine Artikel: eigene Wörter und die Produkte vom Kassenbon dazu. Texte: web/src/lib/articlesText.ts
import { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { errorToast, toast } from '@web/store';
import { getLang } from '@web/i18n';
import { tx, type ArticlesKey as K } from '@web/lib/articlesText';
import { formatMoney } from '@/platform/device';
import { copyOf, del, get, patch, post } from '@/platform/api';
import { Button, Check, Chip, Col, Field, Glyph, Header, Input, ItemPic, Line, Link, Row, Screen, SectionTitle, Sheet, Spinner, T, buzz, confirm } from '@/ui';

const money = (c: number | null | undefined) => (c == null ? '' : formatMoney(c, 'EUR', getLang()));
interface Inbox { id: string; name: string; store: string | null; purchases: number; lastAt: string; lastCents: number | null; suggestion: string | null }
interface Prod { id: string; name: string; store: string | null; source: string | null; purchases: number; lastCents: number | null }
interface Article { id: string; name: string; catalogId: string | null; icon: string | null; aliases: string[]; products: Prod[]; purchases: number }

export default function Articles() {
  const [inbox, setInbox] = useState<Inbox[] | null>(() => copyOf<{ products: Inbox[] }>('/api/articles/inbox')?.products ?? null);
  const [arts, setArts] = useState<Article[] | null>(() => copyOf<{ articles: Article[] }>('/api/articles')?.articles ?? null);
  const [all, setAll] = useState(false);
  const [rev, setRev] = useState(0);
  const [ask, setAsk] = useState<Inbox[] | null>(null);
  const [selecting, setSelecting] = useState(false);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const load = () => Promise.all([get<{ products: Inbox[] }>(`/api/articles/inbox${all ? '?all=1' : ''}`), get<{ articles: Article[] }>('/api/articles')]).then(([i, a]) => { setInbox(i.products); setArts(a.articles); }).catch(errorToast);
  useEffect(() => { void load(); }, [all, rev]);
  const reload = () => setRev((r) => r + 1);
  const shown = useMemo(() => { const n = q.trim().toLowerCase(); return !arts || !n ? arts ?? [] : arts.filter((a) => a.name.toLowerCase().includes(n) || a.aliases.some((x) => x.includes(n)) || a.products.some((p) => p.name.toLowerCase().includes(n))); }, [arts, q]);
  const toggle = (id: string) => setSel((s) => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n; });
  const cur = arts?.find((a) => a.id === open);
  return (
    <Screen max={760} onRefresh={load} footer={selecting && sel.size > 0 ? <Button variant="primary" full onPress={() => setAsk(inbox!.filter((p) => sel.has(p.id)))}>{tx('assignSel', { n: sel.size })}</Button> : undefined}>
      <Header title={tx('title')} back="/" />
      <Col gap={12}>
        <T tone="ink2">{tx('intro')}</T>
        <Row between><SectionTitle n={inbox?.length || undefined}>{tx('inbox')}</SectionTitle>{!!inbox && inbox.length > 1 && <Link size="sm" onPress={() => { setSelecting(!selecting); setSel(new Set()); }}>{tx(selecting ? 'selectDone' : 'select')}</Link>}</Row>
        <T size="sm" tone="ink2">{tx('inboxHint')}</T>
        <Check checked={all} onChange={() => setAll(!all)} label={tx('guesses')}><T>{tx('guesses')}</T></Check>
        {!inbox ? <Spinner /> : !inbox.length ? <T tone="ink2">{tx('inboxEmpty')}</T> : (
          <View>{inbox.map((p) => <Line key={p.id} lines={2} lead={selecting ? <Check checked={sel.has(p.id)} label={p.name} onChange={() => toggle(p.id)} /> : undefined} title={p.name} sub={[tx('times', { n: p.purchases }), p.store && tx('at', { s: p.store }), p.lastCents ? tx('last', { v: money(p.lastCents) }) : '', p.suggestion ? tx('guessHint', { s: p.suggestion }) : ''].filter(Boolean).join(' · ')} chevron={!selecting} onPress={() => (selecting ? toggle(p.id) : setAsk([p]))} />)}</View>
        )}
        <SectionTitle n={arts?.length || undefined}>{tx('words')}</SectionTitle>
        {!!arts && arts.length > 8 && <Input value={q} onChangeText={setQ} placeholder={tx('search')} accessibilityLabel={tx('search')} />}
        {!arts ? <Spinner /> : !arts.length ? <T tone="ink2">{tx('none')}</T> : <View>{shown.map((a) => <Line key={a.id} minHeight={60} lead={<ItemPic item={a} size={36} />} title={a.name} sub={[tx('products', { n: a.products.length }), a.purchases ? tx('times', { n: a.purchases }) : ''].filter(Boolean).join(' · ')} chevron onPress={() => setOpen(a.id)} />)}</View>}
      </Col>
      {ask && <AskWord products={ask} words={arts?.map((a) => a.name) ?? []} onClose={() => setAsk(null)} onDone={(ids, w) => { setInbox((x) => x?.filter((p) => !ids.includes(p.id)) ?? null); setSel(new Set()); setSelecting(false); setAsk(null); buzz.done(); toast(tx('saved', { w })); reload(); }} />}
      {cur && <Word key={cur.id} a={cur} all={arts!} onClose={() => setOpen(null)} onChange={reload} />}
    </Screen>
  );
}
function AskWord({ products, words, onClose, onDone }: { products: Inbox[]; words: string[]; onClose: () => void; onDone: (ids: string[], word: string) => void }) {
  const [word, setWord] = useState('');
  const [chips, setChips] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    const own = products.map((p) => p.suggestion).filter((x): x is string => !!x);
    get<{ words: string[] }>(`/api/products/${encodeURIComponent(products[0].id)}/suggest`).then((r) => { if (live) setChips([...new Set([...own, ...r.words])].slice(0, 8)); }).catch(() => { if (live) setChips(own); });
    return () => { live = false; };
  }, []);
  const save = async (w: string) => { const v = w.trim(); if (!v || busy) return; setBusy(true); try { const ids = products.map((p) => p.id); await post('/api/products/assign', { productIds: ids, word: v }); onDone(ids, v); } catch (e) { errorToast(e); setBusy(false); } };
  const n = word.trim().toLowerCase();
  const hits = n ? words.filter((w) => w.toLowerCase().includes(n) && w.toLowerCase() !== n).slice(0, 6) : chips;
  return (
    <Sheet open onClose={onClose} title={products.length > 1 ? tx('askMany', { n: products.length }) : tx('ask')} footer={<Button variant="primary" full busy={busy} disabled={!word.trim()} onPress={() => save(word)}>{tx('save')}</Button>}>
      <Col gap={4}>{products.slice(0, 6).map((p) => <T key={p.id} tone="ink2">{p.name}{p.store ? ` · ${p.store}` : ''}</T>)}{products.length > 6 && <T tone="ink2">…</T>}</Col>
      <Field label={tx('word')}><Input value={word} onChangeText={setWord} placeholder={tx('wordPh')} maxLength={80} returnKeyType="done" onSubmitEditing={() => void save(word)} /></Field>
      {hits.length > 0 && <Row wrap gap={8}>{hits.map((x) => <Chip key={x} onPress={() => void save(x)}>{x}</Chip>)}</Row>}
    </Sheet>
  );
}
function Word({ a, all, onClose, onChange }: { a: Article; all: Article[]; onClose: () => void; onChange: () => void }) {
  const [mode, setMode] = useState<'' | 'rename' | 'merge'>('');
  const [val, setVal] = useState(a.name);
  const [q, setQ] = useState('');
  const others = all.filter((x) => x.id !== a.id);
  const run = async (fn: () => Promise<unknown>, msg: K, close = false) => { try { await fn(); toast(tx(msg)); setMode(''); if (close) onClose(); onChange(); } catch (e) { errorToast(e); } };
  const aliases = a.aliases.filter((x) => x !== a.name.toLowerCase()).slice(0, 4);
  return (
    <Sheet open onClose={onClose} title={a.name}>
      {aliases.length > 0 && <T size="sm" tone="ink2">{tx('also', { a: aliases.join(', ') })}</T>}
      <View>{a.products.map((p, i) => <Line key={p.id} lines={2} last={i === a.products.length - 1} title={p.name} sub={[p.store, p.source ? tx(`src_${p.source}` as K) : '', p.purchases ? tx('times', { n: p.purchases }) : '', money(p.lastCents)].filter(Boolean).join(' · ')} end={<Link size="sm" onPress={() => void run(() => del(`/api/products/${encodeURIComponent(p.id)}/article`), 'unlinked')}>{tx('unlink')}</Link>} />)}</View>
      {mode === 'rename' ? <Col gap={8}><Input value={val} onChangeText={setVal} placeholder={tx('renamePh')} maxLength={80} autoFocus /><Row gap={8}><Button variant="primary" disabled={!val.trim()} onPress={() => run(() => patch(`/api/articles/${a.id}`, { name: val.trim() }), 'renamed')}>{tx('rename')}</Button><Button variant="quiet" onPress={() => setMode('')}>{tx('cancel')}</Button></Row></Col>
        : mode === 'merge' ? <Col gap={4}><Input value={q} onChangeText={setQ} placeholder={tx('mergeInto')} accessibilityLabel={tx('mergeInto')} />{others.filter((o) => o.name.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 12).map((o) => <Line key={o.id} lead={<ItemPic item={o} size={28} />} title={o.name} onPress={() => void run(() => post(`/api/articles/${o.id}/merge`, { from: [a.id] }), 'merged', true)} end={<Glyph name="forward" size={16} />} />)}<Button variant="quiet" onPress={() => setMode('')}>{tx('cancel')}</Button></Col>
        : <Row wrap gap={8}><Button onPress={() => { setVal(a.name); setMode('rename'); }}>{tx('rename')}</Button>{others.length > 0 && <Button onPress={() => setMode('merge')}>{tx('merge')}</Button>}<Button variant="danger" onPress={async () => { if (await confirm(tx('removeAsk', { w: a.name }), { danger: true })) await run(() => del(`/api/articles/${a.id}`), 'removed', true); }}>{tx('remove')}</Button></Row>}
    </Sheet>
  );
}
