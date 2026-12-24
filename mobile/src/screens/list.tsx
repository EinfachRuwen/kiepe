import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useFocusEffect } from 'expo-router';
import { FlatList, View, useWindowDimensions } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { addItems, addPosFor, categoryName, clearDoneWithUndo, connectLive, errorToast, getMatcher, lastUndo, listLayout, recordUndo, refreshList, refreshLists, reorderItems, setListLayout, setState, setStatus, toast, undo, undoCount, updateItem, updateList, useStore, type Item, type ListDetail, type ListSummary } from '@web/store';
import { Checkoff } from '@web/lib/checkoff';
import { DESKTOP_MIN, type ListLayout } from '@web/lib/prefs';
import { moveId, sameOrder } from '@web/lib/reorder';
import { sumPrices, useKnownPrices } from '@web/lib/prices';
import { dismissHint } from '@web/lib/hints';
import { ix } from '@web/lib/introText';
import { st } from '@web/lib/shopText';
import { getLang, t } from '@web/i18n';
import { recipesOfSpec } from '@shared/recipe/combine';
import { normalize } from '@shared/normalize';
import type { CatalogItem } from '@shared/types';
import { get, post } from '@/platform/api';
import { formatMoney } from '@/platform/device';
import { useTheme } from '@/theme';
import { focusAdd, newListOpen } from '@/features/signal';
import { go } from '@/features/nav';
import { useStable } from '@/features/stable';
import { L } from '@/features/text';
import { Button, Col, Empty, Field, Glyph, Icon, IconButton, Input, ItemPic, Line, Link, Press, Row, Screen, SectionTitle, Segmented, Select, Sheet, Spinner, T, buzz, showDay, useMargin, useWide } from '@/ui';
import { AddBar, undoAndTell } from './add-bar';
import { DOCK_H } from './dock';
import { Hint } from './hint';
import { ItemSheet } from './item-sheet';
import { ActivitySheet, ListSettings, NotifySheet, QuickShare, ShareList } from './list-sheets';
import { ReceiptSheet, useAiEnabled } from './receipt';
import { Tile, type TileItem } from './tile';

// Vorrat: Tippen zählt den Bestand herunter (voll → genug → wenig → leer → voll)
const nextStock = (s: number | null) => (s === null ? 2 : s === 0 ? 3 : s - 1);
const dayOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Spalten im Regal: 3 am Handy, sonst so viele, wie mit 112 px hineinpassen */
function useColumns(max = 760): `${number}%` {
  const { width } = useWindowDimensions();
  const m = useMargin();
  const wide = useWide();
  const inner = Math.min(max, width - (wide ? 232 : 0)) - 2 * m;
  const n = width < 720 ? 3 : Math.max(4, Math.floor(inner / 112));
  return `${Math.floor(1e5 / n) / 1000}%`;
}
const Shelf = ({ children }: { children: ReactNode }) => <Row wrap top style={{ marginHorizontal: -4 }}>{children}</Row>;

export function ListScreen({ id }: { id: string }) {
  const detail = useStore((s) => s.details[id]);
  const lists = useStore((s) => s.lists);
  const online = useStore((s) => s.online);
  const queue = useStore((s) => s.queue);
  const presence = useStore((s) => s.presence[id]);
  const me = useStore((s) => s.me);
  const layout = useStore(() => listLayout);
  const undoSteps = useStore(() => undoCount(id));
  const [editing, setEditing] = useState<Item | null>(null);
  const [sheet, setSheet] = useState<'' | 'settings' | 'notify' | 'activity' | 'qshare' | 'share' | 'pick' | 'more' | 'receipt'>('');
  const wide = useWide();
  const dock = addPosFor(wide ? DESKTOP_MIN : 0) === 'bottom';
  const aiOn = useAiEnabled();
  const { c } = useTheme();
  // Erst wenn die Liste zu sehen ist: Sonst hielten andere dich für anwesend. Unverändertes kostet nur eine kurze Nachfrage.
  useFocusEffect(useCallback(() => { void refreshList(id, { poll: true }); connectLive(id); }, [id]));

  if (!detail) return <Screen tabs onRefresh={() => refreshList(id)}><Spinner center /></Screen>;
  const { list } = detail;
  const canEdit = list.role !== 'viewer';
  const shopping = list.kind === 'shopping';
  const others = (presence ?? []).filter((u) => u !== me?.id);
  const today = dayOf(new Date());
  const openN = detail.items.filter((i) => i.status === 'open' && (!i.dueDate || i.dueDate <= today)).length;
  const doneN = detail.items.filter((i) => i.status === 'done').length;
  const names = detail.members.filter((m) => m.id !== me?.id).map((m) => m.name.split(' ')[0]);
  const count = !shopping ? t('list.sub.items', { n: detail.items.length }) : !openN && doneN ? t('list.sub.allBasket') : !openN ? t('list.sub.nothing') : doneN ? t('list.sub.open', { open: openN, total: openN + doneN }) : t('list.sub.openOnly', { n: openN });
  const sub = [!shopping ? t(`kind.${list.kind}` as 'kind.pantry') : '', count, names.length ? t('list.sub.with', { names: names.join(', ') }) : ''].filter(Boolean).join(' · ');
  const next: ListLayout = layout === 'raster' ? 'zeilen' : 'raster';
  const close = () => setSheet('');
  const to = (s: typeof sheet) => () => setSheet(s);

  return (
    <>
      <Screen tabs bottom={dock && canEdit ? DOCK_H + 16 : 0} onRefresh={async () => { await Promise.all([refreshList(id), refreshLists()]); }}
        footer={dock && canEdit ? <AddBar listId={id} /> : undefined}>
        <Row between top gap={4} style={{ paddingTop: 4 }}>
          <Press onPress={to('pick')} accessibilityLabel={`${list.name}: ${t('list.pick')}`} style={{ flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44 }}>
            <T size="2xl" w={500} lines={1} accessibilityRole="header" style={{ flexShrink: 1, letterSpacing: -0.6 }}>{list.name}</T><Glyph name="chevron" size={22} />
          </Press>
          <Row style={{ marginRight: -10 }}>
            <IconButton icon={next === 'zeilen' ? 'rows' : 'grid'} label={t(next === 'zeilen' ? 'layout.toRows' : 'layout.toGrid')} onPress={() => { buzz.tap(); setListLayout(next); }} />
            <IconButton icon="share" label={t('list.share')} onPress={to('share')} />
            <IconButton icon="more" label={t('list.more')} onPress={to('more')} />
          </Row>
        </Row>
        <Row between gap={12} style={{ paddingBottom: 16, minHeight: 48 }}>
          <T size="sm" tone="ink2" num style={{ flex: 1 }}>{sub}{others.length > 0 && <T size="sm" w={500} tone="accent"> · {t('list.sub.here', { n: others.length })}</T>}</T>
          {shopping && canEdit && openN > 0 && <Button variant="primary" onPress={() => go(`/lists/${id}/shop`)}>{st('shop.go')}</Button>}
        </Row>
        {(!online || queue > 0) && <View style={{ backgroundColor: c.sunk, borderRadius: 10, padding: 12, marginBottom: 12 }}><T size="sm">{!online ? t('list.offline') : t('list.queued', { n: queue })}</T></View>}
        {canEdit && !dock && <AddBar listId={id} top />}
        <OnList detail={detail} onEdit={setEditing} canEdit={canEdit} layout={layout} />
        {shopping && canEdit && <SoonAgain listId={id} openCount={detail.items.length} />}
        {shopping && <Basket detail={detail} onEdit={setEditing} canEdit={canEdit} layout={layout} />}
        {canEdit && <Catalog listId={id} />}
      </Screen>
      {editing && <ItemSheet key={editing.id} listId={id} item={editing} kind={list.kind} onClose={() => setEditing(null)} />}
      <Sheet open={sheet === 'pick'} onClose={close} title={t('list.pick.title')}>
        <Col>
          {lists.map((l) => <Line key={l.id} lead={<Icon name={l.icon} size={40} />} title={l.name} sub={t(`kind.${l.kind}` as 'kind.pantry')} current={l.id === id} end={l.id === id ? undefined : l.openCount || undefined} onPress={() => { close(); go(`/lists/${l.id}`); }} />)}
          <Line lead="plus" title={t('nav.newList')} last onPress={() => { close(); newListOpen.set(true); }} />
          {sheet === 'pick' && <Archived />}
        </Col>
      </Sheet>
      <Sheet open={sheet === 'more'} onClose={close} title={t('list.more')}>
        <Col>
          {shopping && detail.members.length > 1 && <Line lead="bell" title={t('list.notify')} chevron onPress={to('notify')} />}
          <Line lead="history" title={t('list.activity')} chevron onPress={to('activity')} />
          <Line lead="gear" title={t('list.settings')} chevron onPress={to('settings')} />
          <Line lead="chart" title={L('Statistik & Einkäufe', 'Statistics & trips')} chevron onPress={() => { close(); go('/stats'); }} />
          <Line lead="file" title={L('Bons', 'Receipts')} chevron onPress={() => { close(); go('/bons'); }} />
          {canEdit && shopping && aiOn && <Line lead="camera" title={st('shop.receipt')} chevron onPress={to('receipt')} />}
          {canEdit && <Line lead="undo" title={undoSteps ? t('undo.count', { n: undoSteps }) : t('undo.empty')} disabled={!undoSteps} last onPress={() => { close(); void undoAndTell(id); }} />}
        </Col>
        <Field label={t('list.more.view')}><Segmented label={t('list.more.view')} value={layout} options={[{ value: 'raster', label: t('layout.raster') }, { value: 'zeilen', label: t('layout.zeilen') }]} onChange={setListLayout} /></Field>
        {shopping && canEdit && <StorePicker detail={detail} />}
      </Sheet>
      <ReceiptSheet open={sheet === 'receipt'} listId={id} onClose={close} />
      <ListSettings open={sheet === 'settings'} detail={detail} lists={lists} onClose={close} />
      {list.role === 'owner' && <QuickShare open={sheet === 'qshare'} listId={id} listName={list.name} onClose={close} />}
      <ShareList open={sheet === 'share'} detail={detail} onClose={close} onGuest={to('qshare')} onNotify={shopping ? to('notify') : undefined} />
      <NotifySheet open={sheet === 'notify'} listId={id} onClose={close} />
      <ActivitySheet open={sheet === 'activity'} listId={id} onClose={close} />
    </>
  );
}

/** Geschäft für diesen Einkauf: bestimmt die Reihenfolge der Bereiche. Kiepe lernt sie beim Abhaken. */
function StorePicker({ detail }: { detail: ListDetail }) {
  const [stores, setStores] = useState<Array<{ id: string; name: string }>>([]);
  useEffect(() => { get<{ stores: Array<{ id: string; name: string }> }>('/api/stores').then((r) => setStores(r.stores)).catch(() => undefined); }, [detail.list.id]);
  const cur = detail.list.store;
  const options = [...stores, ...(cur && !stores.some((s) => s.id === cur.id) ? [{ id: cur.id, name: cur.name }] : [])];
  if (!options.length) return null;
  return <Field label={t('list.more.store')} hint={t('store.pick')}><Select label={t('list.more.store')} value={cur?.id ?? ''} onChange={(v) => void updateList(detail.list.id, { storeId: v || null }).catch(errorToast)} options={[{ value: '', label: t('store.none') }, ...options.map((s) => ({ value: s.id, label: s.name }))]} /></Field>;
}

interface Soon { key: string; name: string; reason: string; catalogId?: string | null; product?: string | null }
/** Nachkauf-Vorschläge: erst nach der Lernphase und nur bei hohem Vertrauen. */
const SoonAgain = memo(function SoonAgain({ listId, openCount }: { listId: string; openCount: number }) {
  useStore((s) => s.catalog);
  const [items, setItems] = useState<Soon[]>([]);
  useEffect(() => {
    let live = true;
    get<{ learning?: boolean; suggestions?: Soon[] }>('/api/repurchase?limit=6').then((r) => { if (live && !r.learning) setItems(r.suggestions ?? []); }).catch(() => undefined);
    return () => { live = false; };
  }, [listId, openCount]);
  if (!items.length) return null;
  return (
    <Col style={{ marginBottom: 24 }}>
      <SectionTitle>{t('soon.title')}</SectionTitle>
      {items.map((x) => <Line key={x.key} lead={<ItemPic item={{ name: x.name, icon: null, catalogId: x.catalogId ?? null }} size={40} />} title={x.name} sub={[x.product, x.reason].filter(Boolean).join(' · ')} end={<Glyph name="plus" />} onPress={() => { buzz.light(); setItems((y) => y.filter((z) => z.key !== x.key)); void addItems(listId, [{ name: x.name }]).catch(errorToast); }} />)}
      <Link size="sm" style={{ paddingVertical: 10 }} onPress={() => go('/artikel')}>{t('soon.fix')}</Link>
    </Col>
  );
});

function sectionOrder(detail: ListDetail, categories: { id: string }[]): string[] {
  const own = detail.list.store?.sectionOrder?.length ? detail.list.store.sectionOrder : detail.list.sectionOrder;
  return [...new Set([...own, ...categories.map((c) => c.id).filter((c) => !own.includes(c)), 'other'])];
}

const collator = new Intl.Collator('de');

interface GroupProps { id: string; label: string; items: Item[]; layout: ListLayout; width: `${number}%`; pantry: boolean; canEdit: boolean; lit: string | null; onTap: (i: Item) => void; onEdit: (i: Item) => void }
const sameItems = (a: Item[], b: Item[]) => a.length === b.length && a.every((x, i) => x === b[i]);
/** Ein Regal mit Überschrift. Ändert sich ein Artikel, zeichnen die anderen Regale nicht mit. */
const Group = memo(function Group({ id, label, items, layout, width, pantry, canEdit, lit, onTap, onEdit }: GroupProps) {
  useStore((s) => s.catalog);
  return (
    <Col gap={layout === 'zeilen' ? 0 : 8} style={{ marginBottom: 16 }}>
      {!!id && <SectionTitle n={items.filter((i) => i.status === 'open').length}>{label}</SectionTitle>}
      <Shelf>
        {items.map((i) => (
          <Tile key={i.id} item={i} layout={layout} width={width} highlight={i.id === lit} state={i.status === 'done' ? 'done' : pantry ? 'pantry' : 'on'} disabled={!canEdit} onTap={onTap} onEdit={onEdit}
            swipe={layout === 'zeilen' && canEdit && !pantry && i.status === 'open'} stock={pantry ? i.stock ?? 2 : undefined} />
        ))}
      </Shelf>
    </Col>
  );
}, (a, b) => sameItems(a.items, b.items) && (Object.keys(a) as Array<keyof GroupProps>).every((k) => k === 'items' || Object.is(a[k], b[k])));

function OnList({ detail, onEdit, canEdit, layout }: { detail: ListDetail; onEdit: (i: Item) => void; canEdit: boolean; layout: ListLayout }) {
  const { list } = detail;
  const categories = useStore((s) => s.catalog.categories);
  const lists = useStore((s) => s.lists);
  const hl = useStore((s) => s.highlight);
  const [, tick] = useState(0);
  const width = useColumns();
  const known = useKnownPrices();
  const today = dayOf(new Date());
  const lit = hl && hl.listId === list.id && Date.now() - hl.at < 2500 ? hl.itemId : null;
  useEffect(() => { if (!lit) return; const id = setTimeout(() => tick((n) => n + 1), 2600); return () => clearTimeout(id); }, [hl?.at]);

  // Federstrich: Abgehaktes bleibt 600 ms durchgestrichen an seinem Platz und wandert dann in den Korb
  const undoOf = useRef(new Map<string, string>());
  const co = useRef<Checkoff | null>(null);
  if (!co.current) co.current = new Checkoff((id) => { undoOf.current.delete(id); tick((n) => n + 1); }, () => tick((n) => n + 1));
  useEffect(() => () => co.current?.dispose(), []);
  const waiting = new Set(co.current.ids());
  const open = detail.items.filter((i) => (i.status === 'open' && (!i.dueDate || i.dueDate <= today)) || (i.status === 'done' && waiting.has(i.id)));
  const planned = detail.items.filter((i) => i.status === 'open' && i.dueDate && i.dueDate > today);
  const edit = useStable((x: Item) => { dismissHint('list.longpress'); onEdit(detail.items.find((i) => i.id === x.id) ?? x); });
  const unplan = useStable((i: Item) => void updateItem(list.id, i.id, { dueDate: null }).catch(errorToast));

  const tap = useStable((i: Item) => {
    if (!canEdit) return;
    if (list.kind === 'pantry') { buzz.tap(); void updateItem(list.id, i.id, { stock: nextStock(i.stock) }).catch(errorToast); return; }
    if (co.current!.cancel(i.id)) { // zweiter Tipp innerhalb der Frist nimmt es zurück
      setState({ toasts: [] });
      const e = undoOf.current.get(i.id);
      undoOf.current.delete(i.id);
      buzz.tap();
      void undo(list.id, e).catch(errorToast);
      return;
    }
    if (i.status === 'done') return;
    buzz.light();
    co.current!.start(i.id);
    void setStatus(list.id, i, 'done').catch(errorToast);
    const entry = lastUndo(list.id);
    if (entry) undoOf.current.set(i.id, entry.id);
    setState({ toasts: [] });
    toast(`${i.name} ✓`, { label: t('undo.button'), run: () => { co.current!.cancel(i.id); undoOf.current.delete(i.id); void undoAndTell(list.id, entry?.id); } });
  });

  const groups = useMemo(() => {
    const sorted = [...open];
    const byName = (a: Item, b: Item) => collator.compare(a.name, b.name);
    if (list.sortMode === 'recipe') {
      const by = new Map<string, Item[]>();
      for (const i of sorted.sort(byName)) { const r = recipesOfSpec(i.spec ?? '')[0] ?? ''; by.set(r, [...(by.get(r) ?? []), i]); }
      return [...by.keys()].sort((a, b) => (!a ? 1 : !b ? -1 : collator.compare(a, b))).map((r) => ({ id: `r:${r}`, label: r || t('sort.noRecipe'), items: by.get(r)! }));
    }
    if (list.sortMode !== 'section') {
      sorted.sort(list.sortMode === 'alpha' ? byName : list.sortMode === 'manual' ? (a, b) => a.position - b.position : (a, b) => b.updatedAt - a.updatedAt);
      return [{ id: '', label: '', items: sorted }];
    }
    const order = sectionOrder(detail, categories);
    const by = new Map<string, Item[]>();
    for (const i of sorted) { const k = order.includes(i.category ?? '') ? i.category! : 'other'; by.set(k, [...(by.get(k) ?? []), i]); }
    return order.filter((k) => by.has(k)).map((k) => ({ id: k, label: categoryName(k), items: by.get(k)!.sort(byName) }));
  }, [detail, categories, [...waiting].join(), getLang()]);

  const openItems = open.filter((i) => i.status === 'open');
  const sum = useMemo(() => sumPrices(known, openItems, list.store?.name), [known, detail]);
  const shoppingLists = lists.filter((l) => l.kind === 'shopping');
  const low = open.filter((i) => i.stock === 0 || i.stock === 1);
  const manual = list.sortMode === 'manual' && canEdit && open.length > 1;

  return (
    <Col gap={8} style={{ marginBottom: 24 }}>
      {list.kind === 'pantry' && <T size="sm" tone="ink2">{t('list.pantry.hint')}</T>}
      {open.length > 0 && canEdit && list.kind !== 'pantry' && <Hint id="list.longpress" text={ix('hint.list')} />}
      {list.kind === 'template' && <TemplateBar detail={detail} />}
      {manual && <T size="sm" tone="ink2">{L('Eigene Reihenfolge: Artikel am Griff ziehen.', 'Custom order: drag items by the handle.')}</T>}
      {!open.length ? (detail.items.some((i) => i.status === 'done') && list.kind === 'shopping' ? (
        <Empty photo="bread" title={ix('empty.basket.h')} action={canEdit && <Button variant="primary" onPress={() => clearDoneWithUndo(list.id, ix('empty.basket.done'), t('undo.button'))}>{ix('empty.basket.act')}</Button>}>{ix('empty.basket.b')}</Empty>
      ) : (
        <Empty photo="apple" title={ix('empty.list.h')} action={canEdit && <Button variant="primary" icon="plus" onPress={() => focusAdd.set(focusAdd.get() + 1)}>{ix('empty.list.act')}</Button>}>{ix('empty.list.b')}</Empty>
      )) : manual ? <ManualRows items={groups[0].items} render={(i, grip) => <Tile still item={i} layout="zeilen" grip={grip} state={i.status === 'done' ? 'done' : 'on'} onTap={tap} onEdit={edit} />} onOrder={(ids) => void reorderItems(list.id, ids).catch(errorToast)} />
        : groups.map((g) => <Group key={g.id} id={g.id} label={g.label} items={g.items} layout={layout} width={width} pantry={list.kind === 'pantry'} canEdit={canEdit} lit={g.items.some((i) => i.id === lit) ? lit : null} onTap={tap} onEdit={edit} />)}
      {list.kind === 'pantry' && low.length > 0 && shoppingLists.length > 0 && (
        <Button variant="primary" icon="plus" onPress={async () => {
          const target = shoppingLists[0];
          try { await addItems(target.id, low.map((i) => ({ name: i.name, catalogId: i.catalogId, icon: i.icon, category: i.category, spec: i.spec }))); toast(`${low.length} → ${target.name}`); } catch (e) { errorToast(e); }
        }}>{`${t('list.toShopping')} (${low.length})`}</Button>
      )}
      {planned.length > 0 && (
        <Col gap={8}>
          <SectionTitle n={planned.length}>{t('list.planned')}</SectionTitle>
          <Shelf>{planned.map((i) => <Tile key={i.id} item={{ ...i, spec: showDay(i.dueDate!.slice(0, 10), { day: 'numeric', month: 'short' }) }} layout={layout} width={width} state="off" disabled={!canEdit} onTap={unplan} onEdit={edit} />)}</Shelf>
        </Col>
      )}
      {list.kind === 'shopping' && openItems.length > 0 && canEdit && (
        <Row between gap={8} wrap>
          {sum.cents > 0 || list.budgetCents ? (
            <T size="sm" num tone={list.budgetCents && sum.cents > list.budgetCents ? 'danger' : 'ink2'} accessibilityLabel={L(`${sum.known} von ${sum.count} Artikeln mit Preis`, `${sum.known} of ${sum.count} items priced`)}>
              {sum.cents > 0 ? `≈ ${formatMoney(sum.cents, list.currency, getLang())}${sum.known < sum.count ? ` (${sum.known}/${sum.count})` : ''}` : ''}{list.budgetCents ? ` · ${t('list.budget')} ${formatMoney(list.budgetCents, list.currency, getLang())}` : ''}
            </T>
          ) : <View />}
          <Button variant="quiet" icon="check" onPress={async () => {
            const ids = openItems.filter((i) => !i.id.startsWith('tmp-')).map((i) => i.id);
            try { await post(`/api/lists/${list.id}/bulk`, { action: 'complete_all' }); } catch (e) { errorToast(e); return; }
            buzz.done();
            if (ids.length) { const entry = recordUndo(list.id, { kind: 'bulk', ids }); toast(t('undo.what.bulk', { n: ids.length }), { label: t('undo.button'), run: () => void undoAndTell(list.id, entry.id) }); }
            await refreshList(list.id);
            if (detail.members.length > 1) await post(`/api/lists/${list.id}/notify`, { type: 'done' }).catch(() => undefined);
          }}>{t('list.done')}</Button>
        </Row>
      )}
    </Col>
  );
}

/** Eigene Reihenfolge: am Griff ziehen; die Linie zeigt, wo der Artikel landet. */
const ROW = 57;
function ManualRows({ items, render, onOrder }: { items: Item[]; render: (i: Item, grip: ReactNode) => ReactNode; onOrder: (ids: string[]) => void }) {
  const [drag, setDrag] = useState<{ id: string; to: number } | null>(null);
  const { c } = useTheme();
  const ids = items.map((i) => i.id);
  const from = drag ? ids.indexOf(drag.id) : -1;
  return (
    <View>
      {items.map((i, n) => <DragRow key={i.id} n={n} count={items.length} onMove={(to) => { if (to !== drag?.to || drag?.id !== i.id) buzz.tap(); setDrag({ id: i.id, to }); }} onEnd={(to) => { setDrag(null); const next = moveId(ids, i.id, to); if (!sameOrder(ids, next)) onOrder(next); }} label={t('item.drag', { name: i.name })}>{(grip) => render(i, grip)}</DragRow>)}
      {drag && <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, height: 2, top: (drag.to + (drag.to > from ? 1 : 0)) * ROW - 1, backgroundColor: c.accent }} />}
    </View>
  );
}
function DragRow({ n, count, onMove, onEnd, label, children }: { n: number; count: number; onMove: (to: number) => void; onEnd: (to: number) => void; label: string; children: (grip: ReactNode) => ReactNode }) {
  const y = useSharedValue(0);
  const at = useSharedValue(n);
  const { c } = useTheme();
  const pan = usePanGesture({
    minDistance: 2,
    onUpdate: (e) => { 'worklet'; y.value = e.translationY; const to = Math.max(0, Math.min(count - 1, Math.round(n + e.translationY / ROW))); if (to !== at.value) { at.value = to; scheduleOnRN(onMove, to); } },
    onDeactivate: () => { 'worklet'; scheduleOnRN(onEnd, at.value); y.value = 0; at.value = n; },
  });
  const a = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }], zIndex: y.value ? 2 : 0, opacity: y.value ? 0.85 : 1 }));
  return (
    <Animated.View style={[{ minHeight: ROW }, a]} accessibilityActions={[{ name: 'increment', label }, { name: 'decrement', label }]} onAccessibilityAction={(e) => onEnd(Math.max(0, Math.min(count - 1, n + (e.nativeEvent.actionName === 'increment' ? 1 : -1))))}>
      {children(
        <GestureDetector gesture={pan}><View collapsable={false} accessibilityLabel={label} style={{ position: 'absolute', left: -10, top: 0, bottom: 0, width: 38, alignItems: 'center', justifyContent: 'center' }}><Glyph name="rows" size={16} color={c.ink3} /></View></GestureDetector>,
      )}
    </Animated.View>
  );
}

function TemplateBar({ detail }: { detail: ListDetail }) {
  const all = useStore((s) => s.lists);
  const lists = all.filter((l) => l.kind === 'shopping');
  const [target, setTarget] = useState(lists[0]?.id ?? '');
  return (
    <Col gap={8} style={{ marginBottom: 16 }}>
      <T size="sm" tone="ink2">{t('list.template.hint')}</T>
      <Row gap={8}>
        <View style={{ flex: 1 }}><Select label={t('nav.lists')} value={target} onChange={setTarget} options={lists.map((l) => ({ value: l.id, label: l.name }))} /></View>
        <Button variant="primary" disabled={!target} onPress={async () => {
          try { const r = await post<{ added: number }>(`/api/lists/${target}/apply`, { sourceListId: detail.list.id, onlyOpen: true }); toast(`${r.added} → ${lists.find((l) => l.id === target)?.name}`); } catch (e) { errorToast(e); }
        }}>{t('list.useTemplate')}</Button>
      </Row>
    </Col>
  );
}

/** „Im Korb“: eingeklappt mit Anzahl. Ein Tipp legt einen Artikel zurück auf die Liste. */
function Basket({ detail, onEdit, canEdit, layout }: { detail: ListDetail; onEdit: (i: Item) => void; canEdit: boolean; layout: ListLayout }) {
  const [open, setOpen] = useState(false);
  const width = useColumns();
  const back = useStable((i: Item) => { buzz.tap(); void setStatus(detail.list.id, i, 'open').catch(errorToast); });
  const edit = useStable(onEdit);
  const done = detail.items.filter((i) => i.status === 'done').sort((a, b) => (b.doneAt ?? 0) - (a.doneAt ?? 0)).slice(0, 36);
  if (!done.length) return null;
  return (
    <Col gap={8} style={{ marginBottom: 24 }}>
      <SectionTitle n={done.length} open={open} onToggle={() => setOpen(!open)}>{t('list.basket')}</SectionTitle>
      {open && <Shelf>{done.map((i) => <Tile key={i.id} item={i} layout={layout} width={width} state="done" disabled={!canEdit} onTap={back} onEdit={edit} />)}</Shelf>}
    </Col>
  );
}

/** Katalog: Bereiche als Zeilen; ein Bereich öffnet sich als Blatt mit allen Artikeln. */
const NONE: Item[] = [];
const Catalog = memo(function Catalog({ listId }: { listId: string }) {
  const catalog = useStore((s) => s.catalog);
  const [cat, setCat] = useState<string | null>(null);
  const [shown, setShown] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const items = useStore((s) => (cat ? s.details[listId]?.items : undefined)) ?? NONE;
  const { height, width: w } = useWindowDimensions();
  const visible = useMemo(() => catalog.items.filter((i) => !i.hidden), [catalog]);
  const count = useMemo(() => { const m = new Map<string, number>(); for (const i of visible) m.set(i.c, (m.get(i.c) ?? 0) + 1); return m; }, [visible]);
  const onList = useMemo(() => new Set(items.filter((i) => i.status === 'open').map((i) => normalize(i.name))), [items]);
  const data = useMemo(() => (q.trim() ? getMatcher().search(q, 60).map((r) => r.item).filter((i) => i.c === shown) : visible.filter((i) => i.c === shown)), [q, shown, visible]);
  const add = useStable(({ it }: { it: CatalogItem }) => {
    buzz.light();
    const ex = items.find((i) => normalize(i.name) === normalize(it.de) && i.status === 'open');
    if (ex) { void setStatus(listId, ex, 'done').catch(errorToast); return; }
    void addItems(listId, [{ name: it.de, catalogId: it.id, icon: it.i, category: it.c, spec: '' }]).catch(errorToast);
  });
  const cats = catalog.categories.filter((c) => count.get(c.id));
  const cols = w < 720 ? 3 : 4;
  const cur = cats.find((c) => c.id === shown);
  const label = (c: { de: string; en: string }) => (getLang() === 'en' ? c.en : c.de);
  return (
    <Col>
      <SectionTitle>{t('list.catalog')}</SectionTitle>
      {cats.map((c, i) => <Line key={c.id} lead={<Icon name={c.icon} size={40} />} title={label(c)} end={count.get(c.id)} chevron last={i === cats.length - 1} onPress={() => { setQ(''); setShown(c.id); setCat(c.id); }} />)}
      <Sheet open={!!cat} onClose={() => setCat(null)} title={cur ? label(cur) : ''} plain full>
        <View style={{ height: height * 0.8 }}>
          <View style={{ paddingHorizontal: 20, paddingTop: 12, paddingBottom: 4 }}><Input value={q} onChangeText={setQ} placeholder={t('common.search')} autoCorrect={false} clearButtonMode="while-editing" /></View>
          <FlatList data={data} numColumns={cols} keyExtractor={(i) => i.id} keyboardShouldPersistTaps="handled" initialNumToRender={18} windowSize={7} contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 8, paddingBottom: 40 }} extraData={onList}
            renderItem={({ item: it }) => <Tile still item={{ icon: it.i, name: it.de, catalogId: it.id, it } as TileItem} width={`${Math.floor(1e5 / cols) / 1000}%`} state="off" listed={onList.has(normalize(it.de))} onTap={add} />}
            ListEmptyComponent={<T tone="ink2" center style={{ padding: 24 }}>{t('list.noResults', { q })}</T>} />
        </View>
      </Sheet>
    </Col>
  );
});

/** Archivierte Listen: zurückholen mit einem Tipp. */
function Archived() {
  const [open, setOpen] = useState(false);
  const [lists, setLists] = useState<ListSummary[]>([]);
  useEffect(() => { get<{ lists: ListSummary[] }>('/api/lists?archived=1').then((r) => setLists(r.lists)).catch(() => undefined); }, []);
  if (!lists.length) return null;
  return (
    <Col style={{ marginTop: 16 }}>
      <SectionTitle n={lists.length} open={open} onToggle={() => setOpen(!open)}>{L('Archiviert', 'Archived')}</SectionTitle>
      {open && lists.map((l) => <Line key={l.id} lead={<Icon name={l.icon} size={40} />} title={l.name} end={<Button variant="quiet" onPress={async () => { try { await updateList(l.id, { archived: false }); await refreshLists(); setLists(lists.filter((x) => x.id !== l.id)); } catch (e) { errorToast(e); } }}>{L('Zurückholen', 'Restore')}</Button>} />)}
    </Col>
  );
}
