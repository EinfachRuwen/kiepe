// Rezeptbibliothek als Bücherregal: Suche, Filter als Wörter, das nächste geplante Gericht groß, darunter Cover.
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, View, useWindowDimensions } from 'react-native';
import { useFocusEffect, useLocalSearchParams, router } from 'expo-router';
import { FlashList } from '@shopify/flash-list';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { errorToast, toast, useStore } from '@web/store';
import { getLang } from '@web/i18n';
import { rt } from '@web/recipes/i18n';
import { ix } from '@web/lib/introText';
import { useIngredientImage } from '@web/lib/ingimg';
import { loadLibrary, recentlyViewed, removeLocal, useLibrary, usePrefs, type Folder, type Library, type Recipe } from '@web/recipes/data';
import { isOld, isQuick, isVegetarian, type QuickFilter } from '@web/recipes/filters';
import { ingredientIdFromUrl } from '@web/recipes/mise-core';
import { useCookHave, useIngredientId } from '@web/recipes/pantry';
import { matchQuery, matchRule, score, sortRecipes, tagCounts, type SortMode } from '@shared/recipe/search';
import { totalTime } from '@shared/recipe/model';
import { parseIngredient } from '@shared/recipe/ingredient';
import { availability, cmpAvailability, seasonCounts, type Availability } from '@shared/recipe/suggest';
import { normalize } from '@shared/normalize';
import { seasonName } from '@shared/seasons';
import { del, get, keep, post } from '@/platform/api';
import { imageSource } from './recipe-image';
import { Image } from 'expo-image';
import { Room, useTheme } from '@/theme';
import { go } from '@/features/nav';
import { L } from '@/features/text';
import { Button, Chip, Col, Empty, Field, Glyph, IconButton, Input, Line, Link, Press, Row, Segmented, Select, Sheet, Spinner, T, buzz, confirm, isoDay, setDock, showDay, useMargin } from '@/ui';
import { BookSheet, NewBookSheet } from './books';
import { FolderSheet } from './folder-sheet';
import { RecipeCard, availNote } from './recipe-card';
import { RecipeImage } from './recipe-image';
import { lang, mins } from './recipe-parts';
import { exportRecipes } from './recipe-share';

type Coll = { kind: 'all' | 'fav' | 'recent' } | { kind: 'folder'; id: string };
interface Planned { recipeId: string; day: string; slot: string }

function useNextPlanned(): Planned | null {
  const [next, setNext] = useState<Planned | null>(null);
  useFocusEffect(useCallback(() => {
    const from = isoDay(new Date());
    get<{ entries: Array<{ recipeId: string | null; day: string; slot: string }> }>(`/api/mealplan?from=${from}&to=${isoDay(new Date(Date.now() + 14 * 864e5))}`).then((r) => {
      const rank = (s: string) => (s === 'dinner' ? 0 : s === 'lunch' ? 1 : 2);
      const e = r.entries.filter((x) => x.recipeId && x.day >= from).sort((a, b) => a.day.localeCompare(b.day) || rank(a.slot) - rank(b.slot))[0];
      setNext(keep<Planned | null>(e ? (e as Planned) : null));
    }).catch(() => undefined);
  }, []));
  return next;
}
function plannedLabel(p: Planned): string {
  const de = lang() === 'de';
  const slot = rt(`slot.${p.slot}` as 'slot.dinner').toLowerCase();
  const day = p.day === isoDay(new Date()) ? (de ? 'heute' : 'today') : p.day === isoDay(new Date(Date.now() + 864e5)) ? (de ? 'morgen' : 'tomorrow') : showDay(p.day, { weekday: 'short', day: 'numeric', month: 'short' });
  return de ? `${day} ${p.slot === 'dinner' ? 'Abend' : slot} geplant` : `planned for ${day}, ${slot}`;
}

export default function LibraryScreen() { return <Room name="book"><Shelf /></Room>; }

function Shelf() {
  const { c, r: rad } = useTheme();
  const inset = useSafeAreaInsets();
  const m = useMargin();
  const { width } = useWindowDimensions();
  const params = useLocalSearchParams<{ q?: string; cook?: string; uses?: string; book?: string }>();
  const lib = useLibrary();
  const [prefs, setPrefs] = usePrefs();
  const [q, setQ] = useState('');
  const [coll, setColl] = useState<Coll>({ kind: 'all' });
  const [quick, setQuick] = useState<QuickFilter>('all');
  const [uses, setUses] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [select, setSelect] = useState<Set<string> | null>(null);
  const [folderSheet, setFolderSheet] = useState<Folder | 'new' | null>(null);
  const [bookSheet, setBookSheet] = useState<string | null>(null);
  const [newBook, setNewBook] = useState(false);
  const [sheet, setSheet] = useState<'books' | 'more' | 'options' | 'folder' | null>(null);
  const [busy, setBusy] = useState(false);
  const planned = useNextPlanned();
  const img = useIngredientImage();
  const ready = img('Zwiebel') !== null;
  const vegCache = useRef(new Map<string, boolean>());
  const has = useCookHave();
  const idOf = useIngredientId();
  const details = useDeferredValue(useStore((s) => s.details));
  const month = new Date().getMonth() + 1;
  const reset = () => { setQuick('all'); setUses(''); setTags([]); setColl({ kind: 'all' }); };
  useEffect(() => { vegCache.current.clear(); }, [ready]);
  // Adressen wie /recipes?q=…, ?cook=1, ?uses=Sahne oder ?book=… gelten einmal, danach gehört die Ansicht wieder dir
  useEffect(() => {
    if (!params.q && !params.cook && !params.uses && !params.book) return;
    reset();
    if (params.q) setQ(params.q);
    if (params.cook) { setQuick('cook'); setQ(''); }
    if (params.uses) { setUses(params.uses); setQ(''); }
    if (params.book) setPrefs({ book: params.book });
    router.setParams({ q: undefined, cook: undefined, uses: undefined, book: undefined } as any);
  }, [params.q, params.cook, params.uses, params.book]);
  useEffect(() => { setDock(select ? 64 : 0); return () => setDock(0); }, [!!select]);

  const books = lib?.cookbooks ?? [];
  const active = books.find((b) => b.id === prefs.book);
  const bookId = active?.id ?? 'all';
  const inBook = useMemo(() => (lib?.recipes ?? []).filter((r) => bookId === 'all' || r.cookbookId === bookId || !!r.sharedIn?.includes(bookId)), [lib, bookId]);
  const folders = useMemo(() => (lib?.folders ?? []).filter((f) => bookId === 'all' || f.cookbookId === bookId), [lib, bookId]);
  const veg = (r: Recipe) => {
    const key = `${r.id}:${r.updatedAt}`;
    let v = vegCache.current.get(key);
    if (v === undefined) { v = isVegetarian(r.tags, r.ingredients.map((l) => { const g = parseIngredient(l); return g.section ? null : ingredientIdFromUrl(img(g.name)); })); vegCache.current.set(key, v); }
    return v;
  };
  const avail = useMemo(() => {
    const out = new Map<string, Availability>();
    if (quick === 'cook' || uses.trim()) for (const r of inBook) out.set(r.id, availability(r, has));
    return out;
  }, [inBook, quick, uses, ready, details]);
  const inFolder = (r: Recipe, f: Folder) => (f.rule ? r.cookbookId === f.cookbookId && matchRule(r, f.rule) : r.folderIds.includes(f.id));

  const shown = useMemo(() => {
    let list = inBook;
    if (coll.kind === 'fav') list = list.filter((r) => r.favorite);
    if (coll.kind === 'recent') { const by = new Map(list.map((r) => [r.id, r])); list = recentlyViewed().map((id) => by.get(id)).filter(Boolean) as Recipe[]; }
    if (coll.kind === 'folder') { const f = folders.find((x) => x.id === coll.id); if (f) list = list.filter((r) => inFolder(r, f)); }
    if (quick === 'fast') list = list.filter(isQuick);
    if (quick === 'veg') list = list.filter(veg);
    if (quick === 'old') list = list.filter((r) => isOld(r));
    if (quick === 'season') list = list.filter((r) => { const s = seasonCounts(r, idOf, month); return s.in > 0 && s.in >= s.out; });
    if (uses.trim()) {
      const want = normalize(uses.trim());
      const wantId = idOf(uses.trim());
      list = list.filter((r) => r.ingredients.some((l) => { const g = parseIngredient(l); return !g.section && (normalize(g.name.replace(/\[\[|\]\]/g, '')).includes(want) || (!!wantId && idOf(g.name) === wantId)); }));
    }
    if (tags.length) list = list.filter((r) => matchRule(r, { tags }));
    if (q.trim()) return list.filter((r) => matchQuery(r, q)).sort((a, b) => score(b, q) - score(a, q));
    if (quick === 'cook' || uses.trim()) return list.map((r) => ({ r, av: avail.get(r.id) ?? availability(r, has) })).sort(cmpAvailability).map((x) => x.r as Recipe);
    if (quick === 'season') return [...list].sort((a, b) => seasonCounts(b, idOf, month).in - seasonCounts(a, idOf, month).in);
    if (quick === 'old') return [...list].sort((a, b) => (a.lastCookedAt ?? 0) - (b.lastCookedAt ?? 0));
    if (quick === 'fast') return [...list].sort((a, b) => (totalTime(a) ?? 0) - (totalTime(b) ?? 0));
    return coll.kind === 'recent' ? list : sortRecipes(list, prefs.sort as SortMode, lang());
  }, [inBook, coll, quick, uses, tags, q, prefs.sort, folders, ready, avail, month]);
  const nowGood = useMemo(() => {
    const n = new Map<string, number>();
    for (const r of inBook) for (const id of seasonCounts(r, idOf, month).ids) n.set(id, (n.get(id) ?? 0) + 1);
    return [...n.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, 3).map(([id]) => seasonName(id));
  }, [inBook, ready, month, getLang()]);
  const topTags = useMemo(() => tagCounts(inBook).slice(0, 24), [inBook]);
  const toggle = useCallback((id: string) => { buzz.tap(); setSelect((s) => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n; }); }, []);
  const long = useCallback((id: string) => { buzz.firm(); setSelect((s) => new Set(s ?? []).add(id)); }, []);

  if (!lib) return <View style={{ flex: 1, backgroundColor: c.paper }}><Spinner center /></View>;
  const plain = quick === 'all' && !uses.trim() && coll.kind === 'all' && !tags.length && !q.trim() && !select;
  const featured = plain && planned ? shown.find((r) => r.id === planned.recipeId) : undefined;
  const grid = featured ? shown.filter((r) => r.id !== featured.id) : shown;
  const chosen = select ? lib.recipes.filter((r) => select.has(r.id)) : [];
  const list = prefs.view === 'list';
  const side = width >= 1024 ? 240 : 0;
  const cols = list ? (width >= 1024 ? 2 : 1) : Math.max(2, Math.floor((width - side - 2 * m + 16) / 216));
  const collName = coll.kind === 'fav' ? rt('coll.fav') : coll.kind === 'recent' ? rt('coll.recent') : coll.kind === 'folder' ? folders.find((f) => f.id === coll.id)?.name ?? '' : '';
  const none = q ? rt('lib.noMatch', { q }) : uses.trim() ? rt('lib.noUses', { x: uses.trim() }) : quick === 'fast' ? rt('lib.noneFast') : quick === 'season' ? rt('lib.noSeason') : rt('lib.emptyColl');
  const pick = (x: Coll) => { reset(); setColl(x); setSheet(null); };
  const refresh = async () => { setBusy(true); try { await loadLibrary(true); } catch (e) { errorToast(e); } finally { setBusy(false); } };
  const removeMany = async () => {
    if (!(await confirm(rt('lib.deleteMany', { n: chosen.length }), { danger: true, ok: rt('common.delete') }))) return;
    let n = 0;
    for (const r of chosen) try { await del(`/api/recipes/${r.id}`); removeLocal(r.id); n++; } catch (e) { errorToast(e); break; }
    setSelect(null);
    if (n) toast(rt('lib.deleted', { n }));
    void loadLibrary(true).catch(() => undefined);
  };
  const word = (id: QuickFilter, label: string) => { const on = quick === id && coll.kind === 'all'; return <Pressable key={id} accessibilityRole="button" accessibilityState={{ selected: on }} onPress={() => { buzz.tap(); reset(); setQuick(id); }} style={{ minHeight: 44, justifyContent: 'center' }}><T w={on ? 500 : 400} tone={on ? 'accent' : 'ink2'}>{label}</T></Pressable>; };

  const head = (
    <View style={{ paddingHorizontal: m }}>
      <Row between style={{ minHeight: 44, marginRight: -10 }}>
        {books.length > 0 ? <Press onPress={() => setSheet('books')} accessibilityLabel={rt('lib.switchBook')} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, flexShrink: 1 }}><T w={500} lines={1} style={{ flexShrink: 1 }}>{active?.name ?? rt('lib.allBooks')}</T><Glyph name="chevron" size={16} /></Press> : <View />}
        <Row><IconButton icon="plus" label={rt('lib.add')} onPress={() => go('/recipes/import')} /><IconButton icon="more" label={rt('lib.options')} onPress={() => setSheet('options')} /></Row>
      </Row>
      <T size="3xl" serif w={500} accessibilityRole="header">{rt('lib.title')}</T>
      <T size="sm" tone="ink2" num>{rt('lib.count', { n: inBook.length })}</T>
      {lib.recipes.length > 0 && (
        <>
          <Row gap={8} style={{ marginTop: 16, backgroundColor: c.sunk, borderRadius: rad.sm, paddingLeft: 12 }}><Glyph name="search" size={18} color={c.ink3} /><Input bare value={q} onChangeText={setQ} placeholder={rt('lib.searchN', { n: inBook.length })} accessibilityLabel={rt('lib.searchLabel')} returnKeyType="search" autoCorrect={false} style={{ flex: 1 }} />{!!q && <IconButton icon="close" label={rt('lib.clearSearch')} size={18} onPress={() => setQ('')} />}</Row>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={{ marginHorizontal: -m, marginTop: 4 }} contentContainerStyle={{ gap: 20, paddingHorizontal: m }}>
            {word('all', rt('filter.all'))}{word('fast', rt('filter.fast'))}{word('veg', rt('filter.veg'))}{word('old', rt('filter.old'))}{word('season', rt('filter.season'))}{word('cook', rt('filter.cook'))}
            <Pressable accessibilityRole="button" onPress={() => setSheet('more')} style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 4 }}><T w={collName ? 500 : 400} tone={collName ? 'accent' : 'ink2'}>{collName || rt('filter.more')}</T><Glyph name="chevron" size={14} color={collName ? c.accent : c.ink2} /></Pressable>
          </ScrollView>
          {!!uses.trim() && <Row gap={12} wrap><T size="sm" tone="ink2">{rt('lib.uses', { x: uses.trim() })}</T><Link size="sm" onPress={() => setUses('')}>{rt('lib.clearUses')}</Link></Row>}
          {plain && nowGood.length > 0 && <T size="sm" tone="ink2">{rt('lib.nowGood', { list: nowGood.join(', ') })}</T>}
          {tags.length > 0 && <Row gap={12} wrap><T size="sm" tone="ink2">{tags.join(' · ')}</T><Link size="sm" onPress={() => setTags([])}>{rt('lib.clearTags')}</Link></Row>}
        </>
      )}
      {featured && (
        <Press onPress={() => go(`/recipes/${featured.id}`)} style={{ marginTop: 16 }} accessibilityLabel={featured.title}>
          <View style={{ aspectRatio: width >= 720 ? 2.4 : 1.35, borderRadius: rad.img, overflow: 'hidden' }}><RecipeImage src={featured.image} title={featured.title} recipe={featured} style={{ width: '100%', height: '100%' }} eager /></View>
          <T size="xl" serif w={500} style={{ marginTop: 6 }}>{featured.title}</T><T size="sm" tone="ink2" num>{[plannedLabel(planned!), totalTime(featured) ? mins(totalTime(featured)) : ''].filter(Boolean).join(' · ')}</T>
        </Press>
      )}
      <View style={{ height: 16 }} />
      {!lib.recipes.length ? <EmptyShelf /> : !grid.length && !featured ? <Col gap={8} style={{ paddingVertical: 32 }}><T tone="ink2">{none}</T>{!!q && <Link onPress={() => setQ('')}>{rt('lib.clearSearch')}</Link>}</Col> : null}
    </View>
  );
  return (
    <View style={{ flex: 1, backgroundColor: c.paper }}>
      <FlashList key={`${cols}-${list}`} data={grid} numColumns={cols} keyExtractor={(r) => r.id} ListHeaderComponent={head} extraData={[select, quick, avail]}
        keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" contentContainerStyle={{ paddingTop: inset.top + 8, paddingBottom: 32 + (select ? 80 : 0) }}
        refreshControl={<RefreshControl refreshing={busy} onRefresh={refresh} tintColor={c.ink3} colors={[c.accent]} progressViewOffset={inset.top} />}
        renderItem={({ item, index }) => {
          const col = index % cols;
          const gap = 16;
          // gleiche Spaltenbreiten trotz Rand: Einzug verteilt sich über die Spalten
          const left = m - (col * (2 * m - gap)) / cols;
          return <View style={{ paddingLeft: left, paddingRight: (2 * m + (cols - 1) * gap) / cols - left, paddingBottom: list ? 0 : 20 }}><RecipeCard r={item} quick={quick} note={availNote(avail.get(item.id))} list={list} selecting={!!select} selected={!!select?.has(item.id)} onSelect={toggle} onLong={long} /></View>;
        }} />
      {select && (
        <Row between style={{ position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 12, minHeight: 64, backgroundColor: c.raised, borderTopWidth: 1, borderTopColor: c.rule }}>
          <IconButton icon="close" label={rt('common.done')} onPress={() => setSelect(null)} />
          <Pressable onPress={() => setSelect(new Set(select.size === shown.length ? [] : shown.map((r) => r.id)))} style={{ flex: 1, minHeight: 44, justifyContent: 'center' }}><T w={500} num>{select.size} {rt('lib.selected')}</T><T size="xs" tone="accent">{rt(select.size === shown.length ? 'lib.selectNone' : 'lib.selectAll')}</T></Pressable>
          <IconButton icon="folder" label={rt('folder.addTo')} disabled={!chosen.length} onPress={() => setSheet('folder')} />
          <IconButton icon="printer" label="PDF" disabled={!chosen.length} onPress={() => void exportRecipes(chosen, 'pdf', lib).catch(errorToast)} />
          <IconButton icon="share" label="Markdown" disabled={!chosen.length} onPress={() => void exportRecipes(chosen, 'markdown', lib).catch(errorToast)} />
          <IconButton icon="trash" label={rt('common.delete')} color={c.danger} disabled={!chosen.length} onPress={removeMany} />
        </Row>
      )}

      <Sheet open={sheet === 'books'} onClose={() => setSheet(null)} title={rt('books.title')}>
        <Col>
          <Line lead="book" title={rt('lib.allBooks')} end={bookId === 'all' ? undefined : lib.recipes.length} current={bookId === 'all'} onPress={() => { setPrefs({ book: 'all' }); pick({ kind: 'all' }); }} />
          {books.map((b) => <Line key={b.id} lead={b.memberCount > 1 ? 'users' : 'book'} title={b.name} end={b.recipeCount} current={bookId === b.id} onPress={() => { setPrefs({ book: b.id }); pick({ kind: 'all' }); }} />)}
          {active && <Line lead="gear" title={rt('books.settings')} chevron onPress={() => { setSheet(null); setBookSheet(active.id); }} />}
          <Line lead="plus" title={rt('books.new')} last onPress={() => { setSheet(null); setNewBook(true); }} />
        </Col>
      </Sheet>
      <Sheet open={sheet === 'more'} onClose={() => setSheet(null)} title={rt('filter.moreTitle')}>
        <Col>
          <Line lead="book" title={rt('coll.all')} end={inBook.length} current={coll.kind === 'all'} onPress={() => pick({ kind: 'all' })} />
          <Line lead="heart" title={rt('coll.fav')} end={inBook.filter((r) => r.favorite).length} current={coll.kind === 'fav'} onPress={() => pick({ kind: 'fav' })} />
          <Line lead="history" title={rt('coll.recent')} current={coll.kind === 'recent'} onPress={() => pick({ kind: 'recent' })} />
          {folders.map((f) => <Line key={f.id} lead={f.rule ? 'sort' : 'folder'} title={f.name} current={coll.kind === 'folder' && coll.id === f.id} onPress={() => pick({ kind: 'folder', id: f.id })} end={<Row gap={4}><T size="sm" tone="ink3" num>{inBook.filter((r) => inFolder(r, f)).length}</T><IconButton icon="edit" size={18} label={rt('folder.edit')} onPress={() => { setSheet(null); setFolderSheet(f); }} /></Row>} />)}
          <Line lead="plus" title={rt('folder.new')} last onPress={() => { setSheet(null); setFolderSheet('new'); }} />
        </Col>
        {topTags.length > 0 && <Field label={rt('lib.tags')}><Row wrap gap={8}>{topTags.map((x) => <Chip key={x.name} on={tags.includes(x.name)} color={lib.tagColors.find((y) => y.name.toLowerCase() === x.name.toLowerCase())?.color} onPress={() => setTags(tags.includes(x.name) ? tags.filter((y) => y !== x.name) : [...tags, x.name])}>{x.name}</Chip>)}</Row></Field>}
      </Sheet>
      <Sheet open={sheet === 'options'} onClose={() => setSheet(null)} title={rt('lib.options')}>
        <Field label={rt('lib.sort')}><Select label={rt('lib.sort')} value={prefs.sort} onChange={(sort) => setPrefs({ sort })} options={(['recent', 'added', 'title', 'cooked', 'lastCooked', 'time', 'rating'] as const).map((s) => ({ value: s as string, label: rt(`sort.${s}`) }))} /></Field>
        <Field label={rt('lib.view')}><Segmented label={rt('lib.view')} value={prefs.view} onChange={(view) => setPrefs({ view })} options={[{ value: 'grid', label: rt('lib.grid') }, { value: 'list', label: rt('lib.list') }]} /></Field>
        <Col>
          <Line lead="check" title={rt('lib.select')} onPress={() => { setSheet(null); setSelect(new Set()); }} />
          <Line lead="edit" title={rt('import.blank')} chevron onPress={() => { setSheet(null); go('/recipes/new'); }} />
          <Line lead="globe" title={rt('discover.open')} chevron onPress={() => { setSheet(null); go('/recipes/discover'); }} />
          <OfflineLine lib={lib} />
        </Col>
      </Sheet>
      <Sheet open={sheet === 'folder'} onClose={() => setSheet(null)} title={rt('folder.addTo')}>
        {(() => {
          const ids = new Set(chosen.map((r) => r.cookbookId));
          const able = lib.folders.filter((f) => !f.rule && ids.has(f.cookbookId));
          if (!able.length) return <T tone="ink2">{L('In diesen Kochbüchern gibt es noch keinen Ordner.', 'There are no folders in these cookbooks yet.')}</T>;
          return <Col>{able.map((f) => <Line key={f.id} lead="folder" title={f.name} onPress={async () => {
            const mine = chosen.filter((r) => r.cookbookId === f.cookbookId);
            try { await post(`/api/recipe-folders/${f.id}/recipes`, { add: mine.map((r) => r.id) }); toast(rt('folder.added', { n: mine.length, f: f.name })); setSheet(null); setSelect(null); await loadLibrary(true); } catch (e) { errorToast(e); }
          }} />)}</Col>;
        })()}
      </Sheet>
      {folderSheet && <FolderSheet lib={lib} folder={folderSheet === 'new' ? null : folderSheet} defaultBook={bookId !== 'all' ? bookId : lib.cookbooks[0]?.id} onClose={() => setFolderSheet(null)} onDeleted={reset} />}
      <BookSheet id={bookSheet} onClose={() => setBookSheet(null)} />
      <NewBookSheet open={newBook} onClose={() => setNewBook(false)} onCreated={(id) => setPrefs({ book: id })} />
    </View>
  );
}
function EmptyShelf() {
  const [url, setUrl] = useState('');
  const run = () => { const u = url.trim(); go(u ? `/recipes/import?url=${encodeURIComponent(u)}` : '/recipes/import'); };
  return <Empty photo="tomato" title={ix('empty.recipes.h')} action={<Col gap={12} style={{ width: '100%', maxWidth: 420 }}><Input value={url} onChangeText={setUrl} keyboardType="url" autoCapitalize="none" autoCorrect={false} placeholder={ix('empty.recipes.ph')} accessibilityLabel={ix('empty.recipes.b')} onSubmitEditing={run} returnKeyType="go" /><Button variant="primary" full onPress={run}>{ix('empty.recipes.act')}</Button><Button variant="quiet" onPress={() => go('/recipes/new')}>{ix('empty.recipes.more')}</Button></Col>}>{ix('empty.recipes.b')}</Empty>;
}
/** Alle Rezepte samt Bildern einmal laden, damit sie ohne Netz da sind */
function OfflineLine({ lib }: { lib: Library }) {
  const [state, setState] = useState('');
  return <Line lead="download" title={state || rt('offline.go')} last disabled={!!state} onPress={async () => {
    let n = 0;
    for (const r of lib.recipes) {
      setState(rt('offline.progress', { n, total: lib.recipes.length }));
      try {
        const d = await get<{ photos?: Array<{ url: string }> }>(`/api/recipes/${r.id}`);
        const srcs = [r.image, ...(d.photos ?? []).map((p) => p.url)].filter((u): u is string => !!u?.startsWith('/')).map(imageSource) as Array<{ uri: string; headers?: Record<string, string> }>;
        for (const s of srcs) await Image.prefetch(s.uri, { cachePolicy: 'disk', headers: s.headers });
      } catch { /* weiter mit dem nächsten */ }
      n++;
    }
    setState('');
    toast(rt('offline.done', { n }));
  }} />;
}
