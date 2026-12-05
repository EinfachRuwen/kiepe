import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import './shop.css';
import { splitSpec } from '../../../shared/specs';
import { categoryName, connectLive, errorToast, itemLabel, lastUndo, refreshList, removeItem, setState, setStatus, toast, undo, updateList, useStore, type Item, type ListDetail } from '../store';
import { Checkoff } from '../lib/checkoff';
import { renderCode } from '../lib/barcode';
import { formatMoney } from '../lib/device';
import { priceFor, sumPrices, useKnownPrices } from '../lib/prices';
import { applyStoreAnswers, markAsked, QUESTIONS, sortCardsFor, wasAsked, type Card, type StoreAnswers } from '../lib/storeQuestions';
import { st } from '../lib/shopText';
import { dismissHint } from '../lib/hints';
import { ix } from '../lib/introText';
import { moveAisle, numberAisles, readAisleNames, writeAisleName } from '../lib/aisles';
import { createTapGuard, type TapGuard } from '../lib/tapguard';
import { Hint } from './Hint';
import { navigate } from '../router';
import { getLang } from '../i18n';
import { Button, Field, Glyph, IconButton, ItemPic, Segmented, Sheet, Spinner, Switch } from '../ui';
import { get, patch, post } from '../api';
import { ReceiptEntry } from './Receipt';

interface StoreOpt { id: string; name: string }

const PREF_GOING = 'kiepe.shop.notifyGoing';
const goingOn = () => { try { return localStorage.getItem(PREF_GOING) !== '0'; } catch { return true; } };

/** Reihenfolge der Bereiche: die des Ladens (gelernt oder eigene), sonst die der Liste; nicht genannte folgen. */
const storeIdOf = (d?: ListDetail) => d?.list.store?.id ?? null;

function orderFor(detail: ListDetail, categories: { id: string }[]): string[] {
  const own = detail.list.store?.sectionOrder?.length ? detail.list.store.sectionOrder : detail.list.sectionOrder;
  const rest = categories.map((c) => c.id).filter((c) => !own.includes(c));
  return [...new Set([...own, ...rest, 'other'])];
}

/** Bildschirm anlassen (Muster wie im Kochmodus) */
function useWakeLock() {
  useEffect(() => {
    if (!('wakeLock' in navigator)) return;
    let lock: { release: () => Promise<void> } | null = null;
    let alive = true;
    const req = async () => { try { lock = await (navigator as any).wakeLock.request('screen'); } catch { /* z. B. Energiesparmodus */ } };
    const onVis = () => { if (document.visibilityState === 'visible' && alive) void req(); };
    void req();
    document.addEventListener('visibilitychange', onVis);
    return () => { alive = false; document.removeEventListener('visibilitychange', onVis); void lock?.release().catch(() => undefined); };
  }, []);
}

/** Einkaufsmodus (Raum „Laden“): dunkel, große Zeilen, nur was noch fehlt, Gänge in der Reihenfolge des Ladens. */
export function ShopMode({ listId }: { listId: string }) {
  const detail = useStore((s) => s.details[listId]);
  const categories = useStore((s) => s.catalog.categories);
  const known = useKnownPrices();
  const [, tick] = useState(0);
  const [sheet, setSheet] = useState<'' | 'store' | 'finish' | 'card'>('');
  const [asking, setAsking] = useState(false);
  const [aisle, setAisle] = useState('');
  const aisleScope = storeIdOf(detail) ?? `list.${listId}`;
  const [aisleNames, setAisleNames] = useState(() => readAisleNames(aisleScope));
  useEffect(() => { setAisleNames(readAisleNames(aisleScope)); }, [aisleScope]);
  const entries = useRef(new Map<string, string>());
  const trip = useRef(new Set<string>());
  const co = useRef<Checkoff | null>(null);
  if (!co.current) co.current = new Checkoff(() => tick((n) => n + 1), () => tick((n) => n + 1));

  useWakeLock();
  useEffect(() => { void refreshList(listId); connectLive(listId); }, [listId]);
  useEffect(() => () => co.current?.dispose(), []);
  useEffect(() => {
    document.body.dataset.shop = '1';
    return () => { delete document.body.dataset.shop; };
  }, []);

  const list = detail?.list;
  const canEdit = !!list && list.role !== 'viewer';
  const storeId = list?.store?.id ?? null;

  // Beim Betreten: „Ich gehe einkaufen“ (einmal pro Einkauf, abschaltbar)
  useEffect(() => {
    if (!detail || !canEdit || detail.members.length < 2 || !goingOn()) return;
    const k = `kiepe.shop.going.${listId}`;
    try { const at = Number(sessionStorage.getItem(k) ?? 0); if (Date.now() - at < 3 * 3600_000) return; sessionStorage.setItem(k, String(Date.now())); } catch { /* ignorieren */ }
    void post(`/api/lists/${listId}/notify`, { type: 'going' }).catch(() => undefined);
  }, [!!detail, canEdit, detail?.members.length]);

  // Drei Fragen beim ersten Einkauf in diesem Laden
  useEffect(() => { if (storeId && canEdit && !wasAsked(storeId)) setAsking(true); }, [storeId, canEdit]);

  const today = new Date().toISOString().slice(0, 10);
  const data = useMemo(() => {
    if (!detail) return null;
    const pending = new Set(co.current!.ids());
    const items = detail.items.filter((i) => !i.dueDate || i.dueDate <= today);
    const visible = items.filter((i) => i.status === 'open' || (i.status === 'done' && pending.has(i.id)));
    const order = orderFor(detail, categories);
    const bucket = (i: Item) => (order.includes(i.category ?? '') ? i.category! : 'other');
    const by = new Map<string, Item[]>();
    for (const i of visible) by.set(bucket(i), [...(by.get(bucket(i)) ?? []), i]);
    // Gangnummer = fortlaufend über die Gänge dieses Einkaufs (kein „Gang 2“ ohne „Gang 1“)
    const groups = numberAisles(order.filter((c) => by.has(c)).map((c) => ({ id: c, items: by.get(c)!.sort((a, b) => a.name.localeCompare(b.name, 'de')) })));
    return { groups, items, order };
  }, [detail, categories, today, co.current!.ids().join()]);

  if (!detail || !list || !data) return <div class="shop"><div class="center-pad"><Spinner /></div></div>;

  const openItems = data.items.filter((i) => i.status === 'open');
  for (const i of openItems) trip.current.add(i.id);
  const tripItems = data.items.filter((i) => trip.current.has(i.id));
  const bought = tripItems.filter((i) => i.status === 'done');
  const notBought = tripItems.filter((i) => i.status === 'open');
  const store = detail.list.store?.name;
  const priced = tripItems.filter((i) => priceFor(known, i, store));
  const total = sumPrices(known, tripItems, store).cents;
  const boughtSum = sumPrices(known, bought, store).cents;
  const money = (c: number) => formatMoney(c, list.currency, getLang());

  const tap = (i: Item) => {
    if (!canEdit) return;
    if (co.current!.cancel(i.id)) { // zweiter Tipp innerhalb der Frist: zurücknehmen
      const eid = entries.current.get(i.id);
      entries.current.delete(i.id);
      void undo(list.id, eid).catch(errorToast);
      return;
    }
    if (i.status === 'done') return;
    navigator.vibrate?.(8);
    dismissHint('shop.strike');
    co.current!.start(i.id);
    void setStatus(list.id, i, 'done').catch(errorToast);
    const entry = lastUndo(list.id);
    if (entry) entries.current.set(i.id, entry.id);
  };

  const finish = async (remove: boolean) => {
    try {
      if (remove) for (const i of notBought) await removeItem(list.id, i.id);
      if (detail.members.length > 1) await post(`/api/lists/${list.id}/notify`, { type: 'done' }).catch(() => undefined);
      setSheet('');
      toast(st('shop.finished'));
      navigate(`/lists/${list.id}`);
    } catch (e) { errorToast(e); }
  };

  if (asking && storeId && list.store) {
    return (
      <div class="shop">
        <StoreQuestions detail={detail} categories={categories} onDone={() => { markAsked(storeId); setAsking(false); }} onClose={() => navigate(`/lists/${list.id}`)} />
      </div>
    );
  }

  return (
    <div class="shop">
      <header class="shop-head">
        <IconButton icon="close" label={st('shop.close')} onClick={() => navigate(`/lists/${list.id}`)} />
        <button type="button" class="shop-store" aria-haspopup="dialog" aria-label={`${list.store?.name ?? st('shop.noStore')}: ${st('shop.store')}`} onClick={() => setSheet('store')}>
          <span>{list.store?.name ?? st('shop.noStore')}</span><Glyph name="chevron" size={16} />
        </button>
        <span class="shop-count" aria-label={`${openItems.length} ${st('shop.open')}`}><b>{openItems.length}</b><small>{st('shop.open')}</small></span>
      </header>
      <main class="shop-body">
        {!data.groups.length ? (
          <div class="shop-empty"><p>{st('shop.empty')}</p><small>{st('shop.emptyHint')}</small></div>
        ) : <Hint id="shop.strike" text={ix('hint.shop')} />}
        {data.groups.map((g) => (
          <section class="shop-section" key={g.id}>
            <AisleHead n={g.n} name={aisleNames[g.id] ?? categoryName(g.id)} editable={canEdit} onOpen={() => setAisle(g.id)} />
            {g.items.map((i) => {
              const parts = splitSpec(i.spec ?? '');
              const p = priceFor(known, i, store);
              return (
                <button type="button" key={i.id} class={`shop-row ${i.status === 'done' ? 'is-done' : ''}`} disabled={!canEdit} onClick={() => tap(i)}>
                  <ItemPic item={i} size={56} />
                  <span class="shop-name"><span class="t">{itemLabel(i)}</span>{(parts.rest.length > 0 || p) && <small>{[...parts.rest, ...(p ? [`${p.estimated ? '≈ ' : ''}${money(p.cents)}${p.product ? ` ${p.product}` : ''}`] : [])].join(' · ')}</small>}</span>
                  <span class="shop-qty">{parts.qty}</span>
                </button>
              );
            })}
          </section>
        ))}
      </main>
      <footer class="shop-foot">
        <div class="shop-sum">
          <CardButton storeName={list.store?.name ?? ''} onOpen={() => setSheet('card')} />
          {priced.length > 0 && <span class="shop-total"><small>{st('shop.sum')}</small><b>≈ {money(total)}</b></span>}
        </div>
        <Button variant="primary" class="shop-done" onClick={() => setSheet('finish')}>{st('shop.done')}</Button>
      </footer>

      <AisleSheet id={aisle} detail={detail} order={data.order} visible={data.groups.map((g) => g.id)} names={aisleNames} scope={aisleScope}
        onNames={setAisleNames} onClose={() => setAisle('')} />
      <StoreSheet open={sheet === 'store'} detail={detail} onClose={() => setSheet('')} />
      <Sheet open={sheet === 'finish'} onClose={() => setSheet('')} title={priced.length ? st('shop.finishSum', { bought: bought.length, total: tripItems.length, sum: money(boughtSum) }) : st('shop.finish', { bought: bought.length, total: tripItems.length })}>
        <FinishBody listId={list.id} notBought={notBought} onFinish={finish} onBack={() => setSheet('')} />
      </Sheet>
      <CardSheet open={sheet === 'card'} storeName={list.store?.name ?? ''} onClose={() => setSheet('')} />
    </div>
  );
}

function FinishBody({ listId, notBought, onFinish, onBack }: { listId: string; notBought: Item[]; onFinish: (remove: boolean) => void; onBack: () => void }) {
  const [mode, setMode] = useState<'keep' | 'remove'>('keep');
  const [busy, setBusy] = useState(false);
  return (
    <>
      {notBought.length > 0 ? (
        <>
          <h3 class="shop-sheet-h">{st('shop.rest')}</h3>
          <ul class="shop-rest">{notBought.map((i) => <li key={i.id}><ItemPic item={i} size={40} /><span>{itemLabel(i)}</span><small>{splitSpec(i.spec ?? '').qty}</small></li>)}</ul>
          <Segmented label={st('shop.rest')} value={mode} options={[{ value: 'keep', label: st('shop.keep') }, { value: 'remove', label: st('shop.remove') }]} onChange={setMode} />
        </>
      ) : <p>{st('shop.allBought')}</p>}
      <ReceiptEntry listId={listId} variant="link" />
      <div class="sheet-actions split">
        <Button variant="quiet" onClick={onBack}>{st('shop.back')}</Button>
        <Button variant="primary" disabled={busy} onClick={() => { setBusy(true); void Promise.resolve(onFinish(mode === 'remove')).finally(() => setBusy(false)); }}>{st('shop.complete')}</Button>
      </div>
    </>
  );
}

/** Ladenwahl: vorhandene Läden, „kein Laden“, neuer Laden, Benachrichtigung an/aus */
function StoreSheet({ open, detail, onClose }: { open: boolean; detail: ListDetail; onClose: () => void }) {
  const [stores, setStores] = useState<StoreOpt[] | null>(null);
  const [name, setName] = useState('');
  const [going, setGoing] = useState(goingOn());
  const cur = detail.list.store?.id ?? '';
  useEffect(() => { if (open) get<{ stores: StoreOpt[] }>('/api/stores').then((r) => setStores(r.stores)).catch(() => setStores([])); }, [open]);
  const choose = (id: string) => { onClose(); void updateList(detail.list.id, { storeId: id || null }).catch(errorToast); };
  const create = async () => {
    const n = name.trim();
    if (!n) return;
    try { const r = await post<{ id: string }>('/api/stores', { name: n }); setName(''); choose(r.id); } catch (e) { errorToast(e); }
  };
  return (
    <Sheet open={open} onClose={onClose} title={st('shop.storeTitle')}>
      <p class="hint">{st('shop.storeHint')}</p>
      <div class="lines">
        {[{ id: '', name: st('shop.storeNone') }, ...(stores ?? [])].map((s) => (
          <button type="button" class="line no-lead" key={s.id || 'none'} aria-current={s.id === cur ? 'true' : undefined} onClick={() => choose(s.id)}>
            <span>{s.name}</span>{s.id === cur ? <Glyph name="check" size={18} /> : <span />}
          </button>
        ))}
      </div>
      <div class="shop-newstore">
        <input class="input" value={name} placeholder={st('shop.storeNewPh')} aria-label={st('shop.storeNew')} onInput={(e) => setName((e.target as HTMLInputElement).value)} onKeyDown={(e) => { if (e.key === 'Enter') void create(); }} />
        <Button disabled={!name.trim()} onClick={() => void create()}>{st('shop.storeAdd')}</Button>
      </div>
      {detail.members.length > 1 && (
        <Switch checked={going} onChange={(v) => { setGoing(v); try { localStorage.setItem(PREF_GOING, v ? '1' : '0'); } catch { /* ignorieren */ } }} label={st('shop.going')} />
      )}
    </Sheet>
  );
}

// ---------- Kundenkarte ----------
function useCards(enabled: boolean, storeName: string): Card[] {
  const [cards, setCards] = useState<Card[]>([]);
  useEffect(() => { if (enabled) get<{ cards: Card[] }>('/api/cards').then((r) => setCards(sortCardsFor(r.cards, storeName))).catch(() => undefined); }, [enabled, storeName]);
  return cards;
}
function CardButton({ storeName, onOpen }: { storeName: string; onOpen: () => void }) {
  const cards = useCards(true, storeName);
  if (!cards.length) return null;
  return <button type="button" class="shop-cardbtn" aria-label={st('shop.card')} onClick={onOpen}><Glyph name="card" size={20} /></button>;
}
function CardSheet({ open, storeName, onClose }: { open: boolean; storeName: string; onClose: () => void }) {
  const cards = useCards(open, storeName);
  const [pick, setPick] = useState(0);
  useEffect(() => { if (open) setPick(0); }, [open]);
  const c = cards[pick];
  return (
    <Sheet open={open} onClose={onClose} title={c?.name ?? st('shop.card')}>
      {!c ? <p class="hint">{st('shop.cardNone')}</p> : (
        <>
          <div class={`code-view code-${c.format}`} dangerouslySetInnerHTML={{ __html: renderCode(c.format, c.code) ?? '' }} />
          <p class="code-text">{c.code}</p>
          {cards.length > 1 && (
            <div class="lines" aria-label={st('shop.cardOther')}>
              {cards.map((x, n) => n === pick ? null : <button type="button" class="line no-lead" key={x.id} onClick={() => setPick(n)}><span>{x.name}</span><Glyph name="forward" size={18} /></button>)}
            </div>
          )}
        </>
      )}
    </Sheet>
  );
}

// ---------- Drei Ladenfragen ----------
function StoreQuestions({ detail, categories, onDone, onClose }: { detail: ListDetail; categories: { id: string }[]; onDone: () => void; onClose: () => void }) {
  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState<StoreAnswers>({});
  const store = detail.list.store!;
  const q = QUESTIONS[step];

  const finish = async (a: StoreAnswers) => {
    if (Object.keys(a).length) {
      try {
        await patch(`/api/stores/${store.id}`, { sectionOrder: applyStoreAnswers(orderFor(detail, categories), a) });
        await refreshList(detail.list.id);
      } catch (e) { errorToast(e); }
    }
    onDone();
  };
  const next = (a: StoreAnswers) => { if (step + 1 >= QUESTIONS.length) void finish(a); else { setAnswers(a); setStep(step + 1); } };
  const answer = (v: string) => next({ ...answers, [q.id]: v } as StoreAnswers);

  return (
    <>
      <header class="shop-head">
        <IconButton icon="close" label={st('shop.close')} onClick={onClose} />
        <span class="shop-store is-plain"><span>{store.name}</span></span>
        <span />
      </header>
      <main class="shop-body shop-ask" key={q.id}>
        <p class="shop-ask-n">{st('shop.q.of', { n: step + 1, total: QUESTIONS.length })}</p>
        <h1>{st(`shop.q.${q.id}` as any)}</h1>
        <div class="shop-ask-opts">
          {q.options.map((o) => <button type="button" class="shop-opt" key={o} onClick={() => answer(o)}>{st(`shop.q.${q.id}.${o}` as any)}</button>)}
        </div>
        <button type="button" class="shop-skip" onClick={() => next(answers)}>{st('shop.q.skip')}</button>
        <p class="shop-ask-why">{st('shop.q.why')}</p>
      </main>
    </>
  );
}

// ---------- Gänge: umbenennen und verschieben ----------
/** Gangüberschrift: langes Drücken (oder Enter) öffnet das Blatt zum Umbenennen und Verschieben. */
function AisleHead({ n, name, editable, onOpen }: { n: number; name: string; editable: boolean; onOpen: () => void }) {
  const cb = useRef(onOpen);
  cb.current = onOpen;
  const g = useRef<TapGuard | null>(null);
  if (!g.current) g.current = createTapGuard(() => cb.current());
  const guard = g.current;
  return (
    <h2>
      <small>{st('shop.aisle', { n })}</small>
      {editable ? (
        <button type="button" class="shop-aisle" aria-haspopup="dialog" aria-label={`${name}: ${ix('aisle.rename')}`}
          onPointerDown={(e) => guard.down(e.clientX, e.clientY)} onPointerMove={(e) => guard.move(e.clientX, e.clientY)}
          onPointerUp={() => guard.up()} onPointerLeave={() => guard.cancel()} onPointerCancel={() => guard.cancel()}
          onContextMenu={(e) => { e.preventDefault(); guard.contextMenu(); }}
          onClick={(e) => { if (e.detail === 0) onOpen(); }}>{name}</button>
      ) : <span>{name}</span>}
    </h2>
  );
}

function AisleSheet({ id, detail, order, visible, names, scope, onNames, onClose }: { id: string; detail: ListDetail; order: string[]; visible: string[]; names: Record<string, string>; scope: string; onNames: (n: Record<string, string>) => void; onClose: () => void }) {
  const [text, setText] = useState('');
  const last = useRef('');
  if (id && last.current !== id) { last.current = id; setText(names[id] ?? ''); }
  if (!id) last.current = '';
  const storeId = detail.list.store?.id ?? null;
  const at = visible.indexOf(id);
  const move = async (dir: 'up' | 'down') => {
    const next = moveAisle(order, visible, id, dir);
    if (!next || !storeId) return;
    try { await patch(`/api/stores/${storeId}`, { sectionOrder: next }); await refreshList(detail.list.id); } catch (e) { errorToast(e); }
  };
  const save = () => { onNames(writeAisleName(scope, id, text)); onClose(); };
  return (
    <Sheet open={!!id} onClose={onClose} title={ix('aisle.rename')}>
      <form class="form" onSubmit={(e) => { e.preventDefault(); save(); }}>
        <Field label={ix('aisle.name')}>
          <input class="input" value={text} maxLength={40} placeholder={categoryName(id)} onInput={(e) => setText((e.target as HTMLInputElement).value)} />
        </Field>
        <p class="hint">{ix('aisle.local')}</p>
        <div class="shop-aisle-move">
          <Button type="button" icon="up" disabled={!storeId || at <= 0} onClick={() => void move('up')}>{ix('aisle.up')}</Button>
          <Button type="button" icon="down" disabled={!storeId || at < 0 || at >= visible.length - 1} onClick={() => void move('down')}>{ix('aisle.down')}</Button>
        </div>
        {!storeId && <p class="hint">{ix('aisle.noStore')}</p>}
        <div class="sheet-actions split">
          {names[id] ? <Button type="button" variant="quiet" onClick={() => { onNames(writeAisleName(scope, id, '')); onClose(); }}>{ix('aisle.reset')}</Button> : <span />}
          <Button variant="primary" type="submit">{ix('aisle.save')}</Button>
        </div>
      </form>
    </Sheet>
  );
}
