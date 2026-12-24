// Entdecken: neue Rezepte aus abonnierten Blogs. Filterlogik kommt aus web/src/recipes/discover-core.ts.
import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { errorToast, toast } from '@web/store';
import { safeGet, safeSet } from '@web/lib/storage';
import { rt } from '@web/recipes/i18n';
import { useLibrary } from '@web/recipes/data';
import { CATEGORIES, DEFAULT_STATE, anyFilter, applyFilters, baseFilter, categoriesOf, isFresh, isSaved, normLink, pruneFeeds, sheetFilterCount, toggleFeed, type DItem, type DState, type Range, type Sort } from '@web/recipes/discover-core';
import { copyOf, del, get, post } from '@/platform/api';
import { Room, useTheme } from '@/theme';
import { go } from '@/features/nav';
import { Button, Chip, Col, Field, Glyph, Header, IconButton, Input, Line, Link, Press, Row, Screen, Segmented, Select, Sheet, Spinner, Switch, T, confirm, showDay, useMargin, useWide, isoDay } from '@/ui';
import { RecipeImage } from './recipe-image';

interface Feed { id: string; url: string; title: string; error: string | null }
interface Data { feeds: Feed[]; items: DItem[] }
const SUGGESTIONS = [
  { name: 'Eat this!', url: 'https://www.eat-this.org/feed/' }, { name: 'Emmi kocht einfach', url: 'https://emmikochteinfach.de/feed/' }, { name: 'Küchengötter', url: 'https://www.kuechengoetter.de/rezepte.rss' },
  { name: 'essen & trinken', url: 'https://www.essen-und-trinken.de/feed/rss/' }, { name: 'Kitchen Stories', url: 'https://www.kitchenstories.com/de/rss' }, { name: 'Backen macht glücklich', url: 'https://www.backenmachtgluecklich.de/feed' },
  { name: 'Malteskitchen', url: 'https://www.malteskitchen.de/feed/' }, { name: 'smitten kitchen', url: 'https://smittenkitchen.com/feed/' },
];
const host = (u: string) => { try { return new URL(u.replace(/#.*$/, '')).hostname.replace(/^www\./, ''); } catch { return u; } };
const K = { state: 'kiepe.discover.state', dismissed: 'kiepe.discover.dismissed', seen: 'kiepe.discover.seen', view: 'kiepe.discover.view' };
const read = <V,>(k: string, d: V): V => { try { return JSON.parse(safeGet(k) ?? '') as V; } catch { return d; } };
const write = (k: string, v: unknown) => safeSet(k, JSON.stringify(v));
const SORTS: Sort[] = ['new', 'old', 'title', 'blog'];
const RANGES: Range[] = ['all', '7', '30'];
const kept = { q: '' };
let sinceSession: number | null = null;
const initial = (): DState => { const s = read<Partial<DState>>(K.state, {}); return { ...DEFAULT_STATE, ...s, feeds: Array.isArray(s.feeds) ? s.feeds : [], onlyNew: false, q: kept.q, sort: SORTS.includes(s.sort!) ? s.sort! : 'new', range: RANGES.includes(s.range!) ? s.range! : 'all', cat: CATEGORIES.some((c) => c.id === s.cat) ? s.cat! : null }; };

export default function Discover() { return <Room name="book"><Feed_ /></Room>; }
function Feed_() {
  const lib = useLibrary();
  const m = useMargin();
  const wide = useWide();
  const { c, r: rad } = useTheme();
  const [data, setData] = useState<Data | null>(() => copyOf<Data>('/api/recipe-feeds') ?? null);
  const [loading, setLoading] = useState(true);
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [st, setSt] = useState(initial);
  const [view, setView] = useState<'grid' | 'list'>(() => (read<string>(K.view, 'grid') === 'list' ? 'list' : 'grid'));
  const [sheet, setSheet] = useState<null | 'filter' | 'blogs'>(null);
  const [gone, setGone] = useState<string[]>(() => read<string[]>(K.dismissed, []));
  const [showGone, setShowGone] = useState(false);
  const [since] = useState(() => (sinceSession ??= read<number>(K.seen, Date.now() - 2 * 864e5)));
  const put = (p: Partial<DState>) => setSt((s) => ({ ...s, ...p }));
  useEffect(() => { kept.q = st.q; const { q: _q, onlyNew: _n, ...rest } = st; write(K.state, rest); }, [st]);
  useEffect(() => { write(K.dismissed, gone.slice(-500)); }, [gone]);
  const load = async () => {
    setLoading(true);
    try { const d = await get<Data>('/api/recipe-feeds'); setData(d); setSt((s) => (s.feeds.length ? { ...s, feeds: pruneFeeds(s.feeds, d.feeds.map((f) => f.id)) } : s)); write(K.seen, Date.now()); } catch (e) { errorToast(e); } finally { setLoading(false); }
  };
  useEffect(() => { void load(); }, []);
  const add = async (raw: string) => {
    const u = raw.trim(); if (!u || busy) return;
    setBusy(u);
    try { const r = await post<{ title: string; existing?: boolean }>('/api/recipe-feeds', { url: u }); toast(rt(r.existing ? 'discover.already' : 'discover.added', { t: r.title })); setUrl(''); await load(); } catch (e) { errorToast(e); } finally { setBusy(null); }
  };
  const remove = async (f: Feed) => {
    if (!(await confirm(rt('discover.removeAsk', { t: f.title || host(f.url) }), { danger: true }))) return;
    try { await del(`/api/recipe-feeds/${f.id}`); put({ feeds: st.feeds.filter((x) => x !== f.id) }); await load(); } catch (e) { errorToast(e); }
  };
  const saved = useMemo(() => { const x = new Map<string, string>(); for (const r of lib?.recipes ?? []) if (r.sourceUrl) x.set(normLink(r.sourceUrl), r.id); return x; }, [lib]);
  const ctx = useMemo(() => ({ now: Date.now(), saved: new Set(saved.keys()), dismissed: new Set(gone), since, showDismissed: showGone }), [saved, gone, since, showGone, data]);
  const all = data?.items ?? [];
  const base = useMemo(() => baseFilter(all, st, ctx), [all, st, ctx]);
  const result = useMemo(() => applyFilters(all, st, ctx), [all, st, ctx]);
  const feedN = (id: string) => base.filter((i) => i.feedId === id && (!st.cat || categoriesOf(i.title).includes(st.cat))).length;
  const catN = (id: string) => base.filter((i) => (!st.feeds.length || (!!i.feedId && st.feeds.includes(i.feedId))) && categoriesOf(i.title).includes(id)).length;
  const cats = CATEGORIES.filter((x) => catN(x.id) > 0 || st.cat === x.id);
  const goneHere = all.filter((i) => ctx.dismissed.has(normLink(i.link))).length;
  // „head“ entsteht auch, solange noch geladen wird
  const feeds = data?.feeds ?? [];
  const hasFeeds = feeds.length > 0;
  const subscribed = new Set((data?.feeds ?? []).map((f) => host(f.url)));
  const sugg = SUGGESTIONS.filter((s) => !subscribed.has(host(s.url)));
  const reset = () => setSt({ ...DEFAULT_STATE });
  const open = (i: DItem) => { const own = saved.get(normLink(i.link)); go(own ? `/recipes/${own}` : `/recipes/import?url=${encodeURIComponent(i.link)}`); };
  const back = (i: DItem) => setGone((d) => d.filter((x) => x !== normLink(i.link)));
  const hide = (i: DItem) => { setGone((d) => [...d, normLink(i.link)]); toast(rt('discover.hidden'), { label: rt('discover.undo'), run: () => back(i) }); };
  const adding = (
    <Col gap={16}>
      <Row gap={8}><View style={{ flex: 1 }}><Input value={url} onChangeText={setUrl} placeholder={rt('discover.urlPh')} accessibilityLabel={rt('discover.urlPh')} keyboardType="url" autoCapitalize="none" autoCorrect={false} onSubmitEditing={() => void add(url)} /></View><Button variant="primary" busy={!!busy && busy === url.trim()} disabled={!url.trim() || !!busy} onPress={() => void add(url)}>{rt('discover.add')}</Button></Row>
      {sugg.length > 0 && <Col gap={8}><T w={500}>{rt('discover.suggest')}</T><Row wrap gap={8}>{sugg.map((s) => <Chip key={s.url} onPress={() => void add(s.url)}>{s.name}{busy === s.url ? ' …' : ''}</Chip>)}</Row></Col>}
    </Col>
  );
  const cols = view === 'list' ? 1 : wide ? 4 : 2;
  const n = sheetFilterCount(st);
  const head = (
    <View style={{ paddingHorizontal: m, gap: 12, paddingBottom: 12 }}>
      <Header title={rt('discover.title')} back="/recipes" actions={<><IconButton icon={view === 'grid' ? 'rows' : 'grid'} label={rt(view === 'grid' ? 'discover.viewList' : 'discover.viewGrid')} onPress={() => { const v = view === 'grid' ? 'list' : 'grid'; setView(v); write(K.view, v); }} /><IconButton icon="gear" label={rt('discover.manage')} onPress={() => setSheet('blogs')} /></>} />
      <Row gap={8} style={{ backgroundColor: c.sunk, borderRadius: rad.sm, paddingLeft: 12 }}><Glyph name="search" size={18} color={c.ink3} /><Input bare value={st.q} onChangeText={(q) => put({ q })} placeholder={rt('discover.searchPh')} accessibilityLabel={rt('discover.searchLabel')} style={{ flex: 1 }} />{!!st.q && <IconButton icon="close" size={16} label={rt('discover.clearSearch')} onPress={() => put({ q: '' })} />}</Row>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -m }} contentContainerStyle={{ gap: 8, paddingHorizontal: m }}>
        <Chip on={!st.feeds.length} onPress={() => put({ feeds: [] })}>{rt('discover.allBlogs')}</Chip>
        {feeds.map((f) => <Chip key={f.id} on={st.feeds.includes(f.id)} onPress={() => put({ feeds: toggleFeed(st.feeds, f.id) })}>{`${f.title || host(f.url)}  ${f.error ? '–' : feedN(f.id)}`}</Chip>)}
      </ScrollView>
      {cats.length > 0 && <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -m }} contentContainerStyle={{ gap: 8, paddingHorizontal: m }}>{cats.map((x) => <Chip key={x.id} on={st.cat === x.id} onPress={() => put({ cat: st.cat === x.id ? null : x.id })}>{`${rt(`discover.cat.${x.id}` as 'discover.new')}  ${catN(x.id)}`}</Chip>)}</ScrollView>}
      {feeds.some((f) => f.error) && <T size="sm" tone="ink2">{rt('discover.broken')}</T>}
      <Row between gap={12}><T size="sm" tone="ink2" num style={{ flex: 1 }}>{rt(result.length === 1 ? 'discover.countOne' : 'discover.count', { n: result.length, total: all.length })}</T>{anyFilter(st) && <Link size="sm" onPress={reset}>{rt('discover.reset')}</Link>}<Link size="sm" onPress={() => setSheet('filter')}>{`${rt('discover.filter')}${n ? ` (${n})` : ''}`}</Link></Row>
    </View>
  );
  const sheets = (
    <>
      {sheet === 'filter' && (
        <Sheet open onClose={() => setSheet(null)} title={rt('discover.filter')} footer={<Row between><Button variant="quiet" onPress={reset}>{rt('discover.reset')}</Button><Button variant="primary" onPress={() => setSheet(null)}>{rt('discover.done', { n: result.length })}</Button></Row>}>
          <Field label={rt('discover.sort')}><Select label={rt('discover.sort')} value={st.sort} onChange={(v) => put({ sort: v as Sort })} options={SORTS.map((s) => ({ value: s, label: rt(`discover.sort.${s}` as 'discover.new') }))} /></Field>
          <Field label={rt('discover.range')}><Segmented label={rt('discover.range')} value={st.range} onChange={(v) => put({ range: v })} options={RANGES.map((x) => ({ value: x, label: rt(`discover.range.${x}` as 'discover.new') }))} /></Field>
          <Switch checked={st.onlyNew} onChange={(v) => put({ onlyNew: v })} label={rt('discover.onlyNew')} hint={rt('discover.onlyNewHint')} />
          <Switch checked={st.imageOnly} onChange={(v) => put({ imageOnly: v })} label={rt('discover.imageOnly')} />
          <Switch checked={st.hideSaved} onChange={(v) => put({ hideSaved: v })} label={rt('discover.hideSaved')} hint={rt('discover.hideSavedHint')} />
          <Field label={rt('discover.hideWords')} hint={rt('discover.hideWordsHint')}><Input value={st.hideWords} onChangeText={(v) => put({ hideWords: v })} placeholder={rt('discover.hideWordsPh')} autoCapitalize="none" autoCorrect={false} maxLength={300} /></Field>
          {goneHere > 0 && <Switch checked={showGone} onChange={setShowGone} label={rt('discover.showHidden', { n: goneHere })} />}
          {gone.length > 0 && <Link onPress={() => { setGone([]); setShowGone(false); }}>{rt('discover.unhideAll', { n: gone.length })}</Link>}
        </Sheet>
      )}
      {sheet === 'blogs' && (
        <Sheet open onClose={() => setSheet(null)} title={rt('discover.manage')} wide>
          <T size="sm" tone="ink2">{rt('discover.hint')}</T>
          {hasFeeds && <Col>{feeds.map((f) => <Line key={f.id} title={f.title || host(f.url)} sub={f.error ?? `${host(f.url)} · ${rt('discover.recipesN', { n: all.filter((i) => i.feedId === f.id).length })}`} end={<IconButton icon="trash" size={18} label={rt('discover.remove', { t: f.title || host(f.url) })} onPress={() => void remove(f)} />} />)}</Col>}
          {adding}
        </Sheet>
      )}
    </>
  );
  if (!data || !hasFeeds) return <Screen room="book" max={720}><Header title={rt('discover.title')} back="/recipes" />{!data ? loading ? <Spinner center /> : <Button onPress={() => void load()}>{rt('discover.reload')}</Button> : <Col gap={16}><T tone="ink2">{rt('discover.hint')}</T>{adding}<T size="sm" tone="ink2">{rt('discover.empty')}</T></Col>}</Screen>;
  return (
    <View style={{ flex: 1, backgroundColor: c.paper }}>
      <FlashList
        data={result} key={cols} numColumns={cols} keyExtractor={(i) => i.link} onRefresh={() => void load()} refreshing={loading} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
        ListHeaderComponent={head} contentContainerStyle={{ paddingBottom: 48 }}
        ListEmptyComponent={<Col gap={12} style={{ padding: m }}><T tone="ink2">{rt(all.length && anyFilter(st) ? 'discover.noMatch' : 'discover.nothing')}</T></Col>}
        renderItem={({ item: i, index }) => {
          const own = isSaved(i, ctx); const off = ctx.dismissed.has(normLink(i.link));
          const meta = [own ? rt('discover.saved') : isFresh(i, ctx) ? rt('discover.new') : '', i.feed, i.date ? showDay(isoDay(new Date(i.date)), { day: 'numeric', month: 'short' }) : ''].filter(Boolean).join(' · ');
          const x = <IconButton icon={off ? 'undo' : 'close'} size={16} color={c.ink3} label={off ? rt('discover.unhide') : rt('discover.hide', { t: i.title })} onPress={() => (off ? back(i) : hide(i))} />;
          if (cols === 1) return <View style={{ paddingHorizontal: m, opacity: off ? 0.5 : 1 }}><Line minHeight={76} lead={<RecipeImage src={i.image} title={i.title} style={{ width: 84, height: 60, borderRadius: rad.sm }} />} title={<T serif w={500} lines={2}>{i.title}</T>} sub={meta} end={x} onPress={() => open(i)} label={i.title} /></View>;
          const col = index % cols; const pad = m - (col * (2 * m - 16)) / cols;
          return <View style={{ flex: 1, paddingLeft: pad, paddingRight: (2 * m + 16 * (cols - 1)) / cols - pad, paddingBottom: 24, opacity: off ? 0.5 : 1 }}><Press onPress={() => open(i)} accessibilityLabel={i.title}><RecipeImage src={i.image} title={i.title} style={{ width: '100%', aspectRatio: 1, borderRadius: rad.img }} /><T serif w={500} lines={3} style={{ marginTop: 8 }}>{i.title}</T></Press><Row top><Pressable style={{ flex: 1, paddingTop: 2 }} onPress={() => open(i)}><T size="sm" tone={own ? 'accent' : 'ink2'} lines={2}>{meta}</T></Pressable>{x}</Row></View>;
        }}
      />
      {sheets}
    </View>
  );
}
