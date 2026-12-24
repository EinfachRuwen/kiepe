import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Platform, View } from 'react-native';
import Animated, { FadeOut, LinearTransition } from 'react-native-reanimated';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useKeepAwake } from 'expo-keep-awake';
import * as Brightness from 'expo-brightness';
import { categoryName, connectLive, errorToast, itemLabel, lastUndo, refreshList, removeItem, setStatus, toast, undo, updateList, useStore, type Item, type ListDetail } from '@web/store';
import { getLang } from '@web/i18n';
import { Checkoff } from '@web/lib/checkoff';
import { priceFor, sumPrices, useKnownPrices } from '@web/lib/prices';
import { applyStoreAnswers, markAsked, QUESTIONS, sortCardsFor, wasAsked, type Card, type StoreAnswers } from '@web/lib/storeQuestions';
import { st } from '@web/lib/shopText';
import { dismissHint } from '@web/lib/hints';
import { ix } from '@web/lib/introText';
import { safeGet, safeSet } from '@web/lib/storage';
import { orderFor, moveAisle, numberAisles, readAisleNames, writeAisleName } from '@web/lib/aisles';
import { splitSpec } from '@shared/specs';
import { get, patch, post } from '@/platform/api';
import { formatMoney } from '@/platform/device';
import { D2, D3, EASE, Room, useTheme } from '@/theme';
import { startTrip, updateTrip, endTrip, onTripCheck } from '@/features/trip';
import { Button, Col, Field, Glyph, IconButton, Input, ItemPic, Line, Press, Row, Segmented, Sheet, Spinner, Switch, T, buzz, goBack, useMargin } from '@/ui';
import { Code } from './code';
import { Hint } from './hint';
import { ReceiptSheet, useAiEnabled } from './receipt';
import { StrikeText } from './tile';
import { localDay } from './today';

const PREF_GOING = 'kiepe.shop.notifyGoing';
const goingOn = () => safeGet(PREF_GOING) !== '0';

const collator = new Intl.Collator('de');

export default function Shop({ id }: { id: string }) {
  useKeepAwake();
  return <Room name="shop"><ShopMode listId={id} /></Room>;
}

function ShopMode({ listId }: { listId: string }) {
  const { c } = useTheme();
  const inset = useSafeAreaInsets();
  const m = useMargin();
  const detail = useStore((s) => s.details[listId]);
  const categories = useStore((s) => s.catalog.categories);
  const known = useKnownPrices();
  const [, tick] = useState(0);
  const [sheet, setSheet] = useState<'' | 'store' | 'finish' | 'card'>('');
  const [asking, setAsking] = useState(false);
  const [aisle, setAisle] = useState('');
  const scope = detail?.list.store?.id ?? `list.${listId}`;
  const [names, setNames] = useState(() => readAisleNames(scope));
  useEffect(() => { setNames(readAisleNames(scope)); }, [scope]);
  const undoOf = useRef(new Map<string, string>());
  const trip = useRef(new Set<string>());
  const co = useRef<Checkoff | null>(null);
  const tapNow = useRef<(i: Item) => void>(() => undefined);
  const tap = useCallback((i: Item) => tapNow.current(i), []);
  // Knopf auf dem Sperrbildschirm: hakt ab, was dort als Nächstes steht
  const next = useRef<() => void>(() => undefined);
  useEffect(() => onTripCheck(() => next.current()), []);
  if (!co.current) co.current = new Checkoff(() => tick((n) => n + 1), () => tick((n) => n + 1));
  useEffect(() => { void refreshList(listId); connectLive(listId); }, [listId]);
  useEffect(() => () => { co.current?.dispose(); endTrip(); }, []);
  const list = detail?.list;
  const canEdit = !!list && list.role !== 'viewer';
  const storeId = list?.store?.id ?? null;
  const close = () => goBack('/lists');

  // Beim Betreten: „Ich gehe einkaufen“, einmal pro Einkauf und abschaltbar
  useEffect(() => {
    if (!detail || !canEdit || detail.members.length < 2 || !goingOn()) return;
    const k = `kiepe.shop.going.${listId}`;
    if (Date.now() - Number(safeGet(k) ?? 0) < 3 * 3600_000) return;
    safeSet(k, String(Date.now()));
    void post(`/api/lists/${listId}/notify`, { type: 'going' }).catch(() => undefined);
  }, [!!detail, canEdit, detail?.members.length]);
  useEffect(() => { if (storeId && canEdit && !wasAsked(storeId)) setAsking(true); }, [storeId, canEdit]);

  const today = localDay();
  const waiting = co.current.ids().join();
  const data = useMemo(() => {
    if (!detail) return null;
    const items = detail.items.filter((i) => !i.dueDate || i.dueDate <= today);
    const order = orderFor(detail, categories);
    const by = new Map<string, Item[]>();
    for (const i of items.filter((x) => x.status === 'open' || (x.status === 'done' && waiting.split(',').includes(x.id)))) { const k = order.includes(i.category ?? '') ? i.category! : 'other'; by.set(k, [...(by.get(k) ?? []), i]); }
    const groups = numberAisles(order.filter((k) => by.has(k)).map((k) => ({ id: k, items: by.get(k)!.sort((a, b) => collator.compare(a.name, b.name)) })));
    return { groups, items, order };
  }, [detail, categories, today, waiting]);

  const openItems = data?.items.filter((i) => i.status === 'open') ?? [];
  for (const i of openItems) trip.current.add(i.id);
  const tripItems = data?.items.filter((i) => trip.current.has(i.id)) ?? [];
  const bought = tripItems.filter((i) => i.status === 'done');
  const nextUp = data?.groups.flatMap((g) => g.items.filter((i) => i.status === 'open').map((i) => ({ i, g })))[0];
  // Sperrbildschirm und Mitteilung zeigen, was als Nächstes kommt
  useEffect(() => { if (list) startTrip(list.name, list.store?.name ?? ''); }, [!!list]);
  useEffect(() => { if (list) updateTrip({ open: openItems.length, total: tripItems.length, next: nextUp ? itemLabel(nextUp.i) : '', aisle: nextUp ? names[nextUp.g.id] ?? categoryName(nextUp.g.id) : '' }); }, [openItems.length, tripItems.length, nextUp?.i.id]);

  if (!detail || !list || !data) return <View style={{ flex: 1, backgroundColor: c.paper }}><Spinner center /></View>;
  if (asking && storeId && list.store) return <Questions detail={detail} categories={categories} onDone={() => { markAsked(storeId); setAsking(false); }} onClose={close} />;
  const notBought = tripItems.filter((i) => i.status === 'open');
  const store = list.store?.name;
  const priced = tripItems.some((i) => priceFor(known, i, store));
  const money = (n: number) => formatMoney(n, list.currency, getLang());

  tapNow.current = (i: Item) => {
    if (!canEdit) return;
    if (co.current!.cancel(i.id)) { const e = undoOf.current.get(i.id); undoOf.current.delete(i.id); buzz.tap(); void undo(list.id, e).catch(errorToast); return; }
    if (i.status === 'done') return;
    if (openItems.length === 1) buzz.done(); else buzz.light();
    dismissHint('shop.strike');
    co.current!.start(i.id);
    void setStatus(list.id, i, 'done').catch(errorToast);
    const entry = lastUndo(list.id);
    if (entry) undoOf.current.set(i.id, entry.id);
  };
  next.current = () => { if (nextUp) tap(nextUp.i); };
  const finish = async (remove: boolean) => {
    try {
      if (remove) for (const i of notBought) await removeItem(list.id, i.id);
      if (detail.members.length > 1) await post(`/api/lists/${list.id}/notify`, { type: 'done' }).catch(() => undefined);
      setSheet(''); buzz.done(); toast(st('shop.finished')); close();
    } catch (e) { errorToast(e); }
  };
  return (
    <View style={{ flex: 1, backgroundColor: c.paper }}>
      <Head title={list.store?.name ?? st('shop.noStore')} onTitle={() => setSheet('store')} onClose={close} end={<Row gap={6} accessibilityLabel={`${openItems.length} ${st('shop.open')}`}><T size="xl" w={600} num>{openItems.length}</T><T size="sm" tone="ink2">{st('shop.open')}</T></Row>} />
      <Animated.ScrollView contentContainerStyle={{ paddingHorizontal: m, paddingTop: 8, paddingBottom: 32, width: '100%', maxWidth: 760, alignSelf: 'center', flexGrow: 1 }}>
        {!data.groups.length ? <Col gap={8} style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32 }}><Glyph name="check" size={48} color={c.accent} /><T size="xl" w={500} center>{st('shop.empty')}</T><T tone="ink2" center>{st('shop.emptyHint')}</T></Col> : <Hint id="shop.strike" text={ix('hint.shop')} />}
        {data.groups.map((g) => (
          <Animated.View key={g.id} layout={LinearTransition.duration(D3).easing(EASE)} exiting={FadeOut.duration(D2)} style={{ marginBottom: 20 }}>
            <Press disabled={!canEdit} onPress={() => setAisle(g.id)} accessibilityHint={ix('aisle.rename')} style={{ paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: c.rule }}>
              <T size="sm" tone="ink2" num>{st('shop.aisle', { n: g.n })}</T><T size="xl" w={500} accessibilityRole="header">{names[g.id] ?? categoryName(g.id)}</T>
            </Press>
            {g.items.map((i) => {
              const pr = priceFor(known, i, store);
              return <ShopRow key={i.id} item={i} canEdit={canEdit} onTap={tap} price={pr ? `${pr.estimated ? '≈ ' : ''}${money(pr.cents)}${pr.product ? ` ${pr.product}` : ''}` : ''} />;
            })}
          </Animated.View>
        ))}
      </Animated.ScrollView>
      <Row gap={12} style={{ paddingHorizontal: m, paddingTop: 12, paddingBottom: inset.bottom + 12, backgroundColor: c.raised, borderTopWidth: 1, borderTopColor: c.rule }}>
        <CardButton store={list.store?.name ?? ''} onOpen={() => setSheet('card')} />
        <Col flex>{priced && <><T size="xs" tone="ink2">{st('shop.sum')}</T><T w={600} num lines={1}>≈ {money(sumPrices(known, tripItems, store).cents)}</T></>}</Col>
        <Button variant="primary" onPress={() => setSheet('finish')}>{st('shop.done')}</Button>
      </Row>
      <AisleSheet id={aisle} detail={detail} order={data.order} visible={data.groups.map((g) => g.id)} names={names} scope={scope} onNames={setNames} onClose={() => setAisle('')} />
      <StoreSheet open={sheet === 'store'} detail={detail} onClose={() => setSheet('')} />
      <FinishSheet open={sheet === 'finish'} listId={list.id} notBought={notBought} onFinish={finish} onClose={() => setSheet('')} title={priced ? st('shop.finishSum', { bought: bought.length, total: tripItems.length, sum: money(sumPrices(known, bought, store).cents) }) : st('shop.finish', { bought: bought.length, total: tripItems.length })} />
      <CardSheet open={sheet === 'card'} store={list.store?.name ?? ''} onClose={() => setSheet('')} />
    </View>
  );
}
/** Eine Zeile im Laden. Beim Abhaken zeichnet nur sie neu, nicht der ganze Zettel. */
const ShopRow = memo(function ShopRow({ item: i, price, canEdit, onTap }: { item: Item; price: string; canEdit: boolean; onTap: (i: Item) => void }) {
  const { c } = useTheme();
  useStore((s) => s.catalog);
  const p = splitSpec(i.spec ?? '');
  const done = i.status === 'done';
  const sub = [...p.rest, ...(price ? [price] : [])].join(' · ');
  return (
    <Animated.View layout={LinearTransition.duration(D3).easing(EASE)} exiting={FadeOut.duration(D2)}>
      <Press onPress={() => onTap(i)} disabled={!canEdit} accessibilityState={{ checked: done }} accessibilityLabel={[itemLabel(i), i.spec].filter(Boolean).join(', ')}>
        <Row gap={16} style={{ minHeight: 76, borderBottomWidth: 1, borderBottomColor: c.rule }}>
          <View style={{ opacity: done ? 0.45 : 1 }}><ItemPic item={i} size={56} /></View>
          <Col flex><View style={{ alignSelf: 'flex-start', maxWidth: '100%' }}><StrikeText done={done} size="lg" w={500} lines={2} tone={done ? 'ink3' : 'ink'}>{itemLabel(i)}</StrikeText></View>{!!sub && <T size="sm" tone="ink2" num lines={2}>{sub}</T>}</Col>
          {!!p.qty && <T size="lg" w={600} num tone={done ? 'ink3' : 'ink'}>{p.qty}</T>}
        </Row>
      </Press>
    </Animated.View>
  );
});
function Head({ title, onTitle, onClose, end }: { title: string; onTitle?: () => void; onClose: () => void; end?: React.ReactNode }) {
  const inset = useSafeAreaInsets();
  const { c } = useTheme();
  return (
    <Row between gap={8} style={{ paddingTop: inset.top + 4, paddingBottom: 4, paddingLeft: 8, paddingRight: 20, borderBottomWidth: 1, borderBottomColor: c.rule }}>
      <IconButton icon="close" label={st('shop.close')} onPress={onClose} />
      <Press onPress={onTitle} disabled={!onTitle} accessibilityLabel={`${title}: ${st('shop.store')}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, flexShrink: 1 }}><T w={500} lines={1} style={{ flexShrink: 1 }}>{title}</T>{onTitle && <Glyph name="chevron" size={16} />}</Press>
      {end ?? <View style={{ width: 44 }} />}
    </Row>
  );
}
function FinishSheet({ open, listId, notBought, onFinish, onClose, title }: { open: boolean; listId: string; notBought: Item[]; onFinish: (remove: boolean) => Promise<void>; onClose: () => void; title: string }) {
  const [mode, setMode] = useState<'keep' | 'remove'>('keep');
  const [busy, setBusy] = useState(false);
  const [bon, setBon] = useState(false);
  const ai = useAiEnabled();
  return (
    <>
      <Sheet open={open} onClose={onClose} title={title} footer={<Row between><Button variant="quiet" onPress={onClose}>{st('shop.back')}</Button><Button variant="primary" busy={busy} onPress={() => { setBusy(true); void onFinish(mode === 'remove').finally(() => setBusy(false)); }}>{st('shop.complete')}</Button></Row>}>
        {notBought.length > 0 ? (
          <>
            <T w={500}>{st('shop.rest')}</T>
            <Col>{notBought.map((i) => <Line key={i.id} lead={<ItemPic item={i} size={40} />} title={itemLabel(i)} end={splitSpec(i.spec ?? '').qty} />)}</Col>
            <Segmented label={st('shop.rest')} value={mode} options={[{ value: 'keep', label: st('shop.keep') }, { value: 'remove', label: st('shop.remove') }]} onChange={setMode} />
          </>
        ) : <T>{st('shop.allBought')}</T>}
        {ai && <Line lead="camera" title={st('shop.receipt')} chevron last onPress={() => setBon(true)} />}
      </Sheet>
      <ReceiptSheet open={bon} listId={listId} onClose={() => setBon(false)} />
    </>
  );
}
function StoreSheet({ open, detail, onClose }: { open: boolean; detail: ListDetail; onClose: () => void }) {
  const [stores, setStores] = useState<Array<{ id: string; name: string }>>([]);
  const [name, setName] = useState('');
  const [going, setGoing] = useState(goingOn());
  const cur = detail.list.store?.id ?? '';
  useEffect(() => { if (open) get<{ stores: typeof stores }>('/api/stores').then((r) => setStores(r.stores)).catch(() => undefined); }, [open]);
  const choose = (id: string) => { onClose(); void updateList(detail.list.id, { storeId: id || null }).catch(errorToast); };
  const create = async () => { const n = name.trim(); if (!n) return; try { const r = await post<{ id: string }>('/api/stores', { name: n }); setName(''); choose(r.id); } catch (e) { errorToast(e); } };
  return (
    <Sheet open={open} onClose={onClose} title={st('shop.storeTitle')}>
      <T size="sm" tone="ink2">{st('shop.storeHint')}</T>
      <Col>{[{ id: '', name: st('shop.storeNone') }, ...stores].map((s) => <Line key={s.id || 'none'} title={s.name} current={s.id === cur} onPress={() => choose(s.id)} />)}</Col>
      <Row gap={8}><Input value={name} onChangeText={setName} placeholder={st('shop.storeNewPh')} accessibilityLabel={st('shop.storeNew')} onSubmitEditing={create} style={{ flex: 1 }} /><Button disabled={!name.trim()} onPress={create}>{st('shop.storeAdd')}</Button></Row>
      {detail.members.length > 1 && <Switch checked={going} onChange={(v) => { setGoing(v); safeSet(PREF_GOING, v ? '1' : '0'); }} label={st('shop.going')} />}
    </Sheet>
  );
}

// ---------- Kundenkarte ----------
function useCards(on: boolean, store: string): Card[] {
  const [cards, setCards] = useState<Card[]>([]);
  useEffect(() => { if (on) get<{ cards: Card[] }>('/api/cards').then((r) => setCards(sortCardsFor(r.cards, store))).catch(() => undefined); }, [on, store]);
  return cards;
}
function CardButton({ store, onOpen }: { store: string; onOpen: () => void }) {
  const { c, r } = useTheme();
  return useCards(true, store).length ? <Press onPress={onOpen} accessibilityLabel={st('shop.card')} style={{ width: 48, height: 48, borderRadius: r.sm, backgroundColor: c.sunk, alignItems: 'center', justifyContent: 'center' }}><Glyph name="card" size={24} color={c.ink} /></Press> : null;
}
/** Bildschirm hell, solange eine Karte an der Kasse gezeigt wird. */
export function useBright(on: boolean) {
  useEffect(() => {
    if (!on || Platform.OS === 'web') return;
    let old: number | null = null;
    let over = false;
    void Brightness.getBrightnessAsync().then((b) => { old = b; if (!over) return Brightness.setBrightnessAsync(1); }).catch(() => undefined);
    return () => { over = true; if (Platform.OS === 'android') void Brightness.restoreSystemBrightnessAsync().catch(() => undefined); else if (old !== null) void Brightness.setBrightnessAsync(old).catch(() => undefined); };
  }, [on]);
}
function CardSheet({ open, store, onClose }: { open: boolean; store: string; onClose: () => void }) {
  const cards = useCards(open, store);
  const [pick, setPick] = useState(0);
  useEffect(() => { if (open) setPick(0); }, [open]);
  useBright(open);
  const card = cards[pick];
  return (
    <Sheet open={open} onClose={onClose} title={card?.name ?? st('shop.card')}>
      {!card ? <T tone="ink2">{st('shop.cardNone')}</T> : (
        <>
          <Code kind={card.format} value={card.code} size={220} /><T center num selectable>{card.code}</T>
          {cards.length > 1 && <Col>{cards.map((x, n) => (n === pick ? null : <Line key={x.id} title={x.name} chevron onPress={() => setPick(n)} />))}</Col>}
        </>
      )}
    </Sheet>
  );
}

// ---------- Drei Fragen beim ersten Einkauf in einem Laden ----------
function Questions({ detail, categories, onDone, onClose }: { detail: ListDetail; categories: { id: string }[]; onDone: () => void; onClose: () => void }) {
  const { c, r } = useTheme();
  const m = useMargin();
  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState<StoreAnswers>({});
  const store = detail.list.store!;
  const q = QUESTIONS[step];
  const next = async (a: StoreAnswers) => {
    if (step + 1 < QUESTIONS.length) { setAnswers(a); setStep(step + 1); return; }
    if (Object.keys(a).length) try { await patch(`/api/stores/${store.id}`, { sectionOrder: applyStoreAnswers(orderFor(detail, categories), a) }); await refreshList(detail.list.id); } catch (e) { errorToast(e); }
    onDone();
  };
  return (
    <View style={{ flex: 1, backgroundColor: c.paper }}>
      <Head title={store.name} onClose={onClose} />
      <KeyboardAwareScrollView contentContainerStyle={{ padding: m, gap: 16, width: '100%', maxWidth: 560, alignSelf: 'center' }}>
        <T size="sm" tone="ink2" num>{st('shop.q.of', { n: step + 1, total: QUESTIONS.length })}</T>
        <T size="2xl" w={500} accessibilityRole="header">{st(`shop.q.${q.id}` as 'shop.done')}</T>
        <Col gap={8}>{q.options.map((o) => <Press key={o} onPress={() => { buzz.tap(); void next({ ...answers, [q.id]: o } as StoreAnswers); }} style={{ minHeight: 64, justifyContent: 'center', paddingHorizontal: 20, borderRadius: r.md, backgroundColor: c.raised, borderWidth: 1, borderColor: c.rule }}><T size="lg">{st(`shop.q.${q.id}.${o}` as 'shop.done')}</T></Press>)}</Col>
        <Button variant="quiet" onPress={() => void next(answers)}>{st('shop.q.skip')}</Button>
        <T size="sm" tone="ink3" center>{st('shop.q.why')}</T>
      </KeyboardAwareScrollView>
    </View>
  );
}

function AisleSheet({ id, detail, order, visible, names, scope, onNames, onClose }: { id: string; detail: ListDetail; order: string[]; visible: string[]; names: Record<string, string>; scope: string; onNames: (n: Record<string, string>) => void; onClose: () => void }) {
  const [text, setText] = useState('');
  useEffect(() => { if (id) setText(names[id] ?? ''); }, [id]);
  const storeId = detail.list.store?.id ?? null;
  const at = visible.indexOf(id);
  const move = async (dir: 'up' | 'down') => { const next = moveAisle(order, visible, id, dir); if (!next || !storeId) return; try { await patch(`/api/stores/${storeId}`, { sectionOrder: next }); await refreshList(detail.list.id); } catch (e) { errorToast(e); } };
  const save = (v: string) => { onNames(writeAisleName(scope, id, v)); onClose(); };
  return (
    <Sheet open={!!id} onClose={onClose} title={ix('aisle.rename')} footer={<Row between>{names[id] ? <Button variant="quiet" onPress={() => save('')}>{ix('aisle.reset')}</Button> : <View />}<Button variant="primary" onPress={() => save(text)}>{ix('aisle.save')}</Button></Row>}>
      <Field label={ix('aisle.name')} hint={ix('aisle.local')}><Input value={text} onChangeText={setText} maxLength={40} placeholder={id ? categoryName(id) : ''} onSubmitEditing={() => save(text)} /></Field>
      <Row gap={8}><Button icon="up" disabled={!storeId || at <= 0} onPress={() => void move('up')}>{ix('aisle.up')}</Button><Button icon="down" disabled={!storeId || at < 0 || at >= visible.length - 1} onPress={() => void move('down')}>{ix('aisle.down')}</Button></Row>
      {!storeId && <T size="sm" tone="ink2">{ix('aisle.noStore')}</T>}
    </Sheet>
  );
}
