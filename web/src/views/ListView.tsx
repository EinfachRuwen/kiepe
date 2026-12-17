import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { scrollByY } from '../lib/viewport';
import { applyQty, hasOpt, hasQty, splitSpec, suggestSpecs, toggleOpt } from '../../../shared/specs';
import { categoryHue } from '../designs';
import { recipesOfSpec } from '../../../shared/recipe/combine';
import { sumPrices, useKnownPrices } from '../lib/prices';
import { clearDoneWithUndo, addPosFor, realCatalogId, rememberOwn, addItems, bumpQuantity, catalogItem, categoryName, connectLive, entryToInput, errorToast, getMatcher, itemLabel, learn, listLayout, refreshList, reorderItems, setListLayout, setState, setStatus, toast, undo, undoCount, undoLabel, lastUndo, recordUndo, updateItem, updateList, useStore, refreshLists, type ListSummary, type AddInput, type Item, type ListDetail, type ListLayout } from '../store';
import { Checkoff } from '../lib/checkoff';
import { DESKTOP_MIN } from '../lib/prefs';
import { parseInput, parseEntry, splitInput } from '../../../shared/parser';
import type { CatalogItem } from '../../../shared/types';
import { normalize } from '../../../shared/normalize';
import { moveId, sameOrder } from '../lib/reorder';
import { createTapGuard, type TapGuard } from '../lib/tapguard';
import { t, getLang } from '../i18n';
import { QuickShare } from './QuickShare';
import { ShareList } from './ShareList';
import { Button, Field, Glyph, Icon, IconButton, ItemPic, Segmented, Sheet, Spinner } from '../ui';
import { listen, lookupProduct, scanBarcode, scannerSupported, speechSupported, formatMoney } from '../lib/device';
import { ItemSheet } from './ItemSheet';
import { ReceiptSheet, useAiEnabled } from './Receipt';
import { ListSettings, NotifySheet, ActivitySheet } from './ListSettings';
import { get, post } from '../api';
import { navigate } from '../router';
import { attachSwipe } from '../lib/swipe';
import { st } from '../lib/shopText';
import { dismissHint } from '../lib/hints';
import { ix } from '../lib/introText';
import { Hint } from './Hint';
import { EmptyState } from './EmptyState';
import './swipe.css';

// Vorrat: Tippen zählt den Bestand herunter (voll -> genug -> wenig -> leer -> voll)
const nextStock = (s: number | null) => (s === null ? 2 : s === 0 ? 3 : s - 1);

/** Ab 900 px (Desktop) steht die Eingabe oben, darunter in der Daumenzone. */
function useWide(): boolean {
  const q = `(min-width: ${DESKTOP_MIN}px)`;
  const [w, setW] = useState(() => matchMedia(q).matches);
  useEffect(() => {
    const m = matchMedia(q);
    const f = () => setW(m.matches);
    m.addEventListener('change', f);
    return () => m.removeEventListener('change', f);
  }, []);
  return w;
}

export function ListView({ id }: { id: string }) {
  const detail = useStore((s) => s.details[id]);
  const lists = useStore((s) => s.lists);
  const online = useStore((s) => s.online);
  const queue = useStore((s) => s.queue);
  const presence = useStore((s) => s.presence[id] ?? []);
  const me = useStore((s) => s.me);
  const [editing, setEditing] = useState<Item | null>(null);
  const [sheet, setSheet] = useState<'' | 'settings' | 'notify' | 'activity' | 'qshare' | 'share' | 'pick' | 'more' | 'receipt'>('');
  const [filter, setFilter] = useState('');
  const wide = useWide();
  const dock = addPosFor(wide ? DESKTOP_MIN : 0) === 'bottom';
  const canEditNow = !!detail && detail.list.role !== 'viewer';
  const docked = dock && canEditNow;

  useEffect(() => {
    void refreshList(id);
    connectLive(id);
  }, [id]);
  // Strg/Cmd+Z: letzten eigenen Schritt rückgängig machen (nicht in Eingabefeldern, dort gilt das Rückgängig des Browsers)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== 'z') return;
      if ((e.target as HTMLElement).closest('input,textarea,select,[contenteditable]')) return;
      e.preventDefault();
      void undoAndTell(id);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [id]);
  // Die Eingabeleiste unten schiebt die Hinweise (Rückgängig) nach oben
  useEffect(() => {
    if (!docked) return;
    document.body.dataset.dock = '1';
    return () => { delete document.body.dataset.dock; };
  }, [docked]);
  const undoSteps = useStore(() => undoCount(id));

  if (!detail) {
    return <div class="center-pad"><Spinner /></div>;
  }
  const { list } = detail;
  const canEdit = list.role !== 'viewer';
  const others = presence.filter((u) => u !== me?.id);
  const today = new Date().toISOString().slice(0, 10);
  const openN = detail.items.filter((i) => i.status === 'open' && (!i.dueDate || i.dueDate <= today)).length;
  const doneN = detail.items.filter((i) => i.status === 'done').length;
  const names = detail.members.filter((m) => m.id !== me?.id).map((m) => m.name.split(' ')[0]);
  const countText = list.kind !== 'shopping' ? t('list.sub.items', { n: detail.items.length })
    : !openN && doneN ? t('list.sub.allBasket') : !openN ? t('list.sub.nothing') : doneN ? t('list.sub.open', { open: openN, total: openN + doneN }) : t('list.sub.openOnly', { n: openN });
  const sub = [list.kind !== 'shopping' ? t(`kind.${list.kind}` as any) : '', countText, names.length ? t('list.sub.with', { names: names.join(', ') }) : ''].filter(Boolean).join(' · ');
  const nextLayout: ListLayout = listLayout === 'raster' ? 'zeilen' : 'raster';
  const aiOn = useAiEnabled();
  const close = () => setSheet('');

  return (
    <div class={`listview theme-${list.theme} ${docked ? 'has-dock' : ''}`}>
      <header class="list-head">
        <div class="list-title-block">
          <button type="button" class="list-name" aria-haspopup="dialog" aria-label={`${list.name}: ${t('list.pick')}`} onClick={() => setSheet('pick')}>
            <h1>{list.name}</h1><Glyph name="chevron" size={20} />
          </button>
          <div class="list-subrow">
          <p class="list-sub">
              {sub}
              {others.length > 0 && <span class="live-dot" title={detail.members.filter((m) => others.includes(m.id)).map((m) => m.name).join(', ')}> · {t('list.sub.here', { n: others.length })}</span>}
            </p>
            {list.kind === 'shopping' && canEdit && openN > 0 && (
              <Button variant="primary" class="list-shop" onClick={() => navigate(`/lists/${id}/shop`)}>{st('shop.go')}</Button>
            )}
          </div>
        </div>
        <div class="list-actions">
          <IconButton icon={nextLayout === 'zeilen' ? 'rows' : 'grid'} label={t(nextLayout === 'zeilen' ? 'layout.toRows' : 'layout.toGrid')} onClick={() => setListLayout(nextLayout)} />
          {list.kind === 'shopping' && detail.members.length > 1 && <IconButton icon="bell" label={t('list.notify')} onClick={() => setSheet('notify')} />}
          <IconButton icon="share" label={t('list.share')} onClick={() => setSheet('share')} />
          <IconButton icon="more" label={t('list.more')} onClick={() => setSheet('more')} />
        </div>
      </header>
      {(!online || queue > 0) && <p class="banner">{!online ? t('list.offline') : t('list.queued', { n: queue })}</p>}
      {canEdit && !dock && <AddBar listId={id} filter={filter} setFilter={setFilter} />}
      <div class="list-columns">
        <section class="list-main" aria-label={t('list.onList')}>
          <OnList detail={detail} onEdit={setEditing} canEdit={canEdit} layout={listLayout} />
          {list.kind === 'shopping' && canEdit && <SoonAgain listId={id} openCount={detail.items.length} />}
          {list.kind === 'shopping' && <Basket detail={detail} onEdit={setEditing} canEdit={canEdit} layout={listLayout} />}
        </section>
        <aside class="list-aside" aria-label={t('list.catalog')}>
          {canEdit && <CatalogBrowser listId={id} detail={detail} filter={filter} />}
        </aside>
      </div>
      {canEdit && dock && <AddBar listId={id} filter={filter} setFilter={setFilter} bottom />}
      {editing && <ItemSheet listId={id} item={editing} kind={list.kind} onClose={() => setEditing(null)} />}
      <Sheet open={sheet === 'pick'} onClose={close} title={t('list.pick.title')}>
        <div class="lines">
          {lists.map((l) => (
            <a key={l.id} href={`/lists/${l.id}`} class={`line ${l.id === id ? 'is-current' : ''}`} aria-current={l.id === id ? 'page' : undefined} onClick={close}>
              <Icon name={l.icon} size={40} />
              <span>{l.name}<br /><small>{t(`kind.${l.kind}` as any)}</small></span>
              <span class="line-n">{l.id === id ? <Glyph name="check" size={18} /> : l.openCount || ''}</span>
            </a>
          ))}
          <button type="button" class="line" onClick={() => { close(); window.dispatchEvent(new Event('kiepe:newlist')); }}>
            <Glyph name="plus" size={24} /><span>{t('nav.newList')}</span><span />
          </button>
          {sheet === 'pick' && <ArchivedLists />}
        </div>
      </Sheet>
      <Sheet open={sheet === 'more'} onClose={() => setSheet((v) => (v === 'more' ? '' : v))} title={t('list.more')}>
        <div class="more-sheet">
          <div class="lines">
            {list.kind === 'shopping' && <button type="button" class="line" onClick={() => setSheet('notify')}><Glyph name="bell" size={24} /><span>{t('list.notify')}</span><Glyph name="forward" size={18} /></button>}
            <button type="button" class="line" onClick={() => setSheet('activity')}><Glyph name="history" size={24} /><span>{t('list.activity')}</span><Glyph name="forward" size={18} /></button>
            <button type="button" class="line" onClick={() => setSheet('settings')}><Glyph name="gear" size={24} /><span>{t('list.settings')}</span><Glyph name="forward" size={18} /></button>
            <a class="line" href="/stats"><Glyph name="chart" size={24} /><span>{getLang() === 'en' ? 'Statistics & trips' : 'Statistik & Einkäufe'}</span><Glyph name="forward" size={18} /></a>
            <a class="line" href="/bons"><Glyph name="file" size={24} /><span>{getLang() === 'en' ? 'Receipts' : 'Bons'}</span><Glyph name="forward" size={18} /></a>
            {canEdit && list.kind === 'shopping' && aiOn && <button type="button" class="line" onClick={() => setSheet('receipt')}><Glyph name="camera" size={24} /><span>{st('shop.receipt')}</span><Glyph name="forward" size={18} /></button>}
            {canEdit && (
              <button type="button" class="line" disabled={!undoSteps} onClick={() => { close(); void undoAndTell(id); }}>
                <Glyph name="undo" size={24} /><span>{undoSteps ? t('undo.count', { n: undoSteps }) : t('undo.empty')}</span><span />
              </button>
            )}
          </div>
          <Field label={t('list.more.view')}>
            <Segmented label={t('list.more.view')} value={listLayout} options={[{ value: 'raster', label: t('layout.raster') }, { value: 'zeilen', label: t('layout.zeilen') }]} onChange={(v) => setListLayout(v)} />
          </Field>
          {list.kind === 'shopping' && canEdit && <StorePicker detail={detail} />}
        </div>
      </Sheet>
      <ReceiptSheet open={sheet === 'receipt'} listId={id} onClose={() => setSheet((v) => (v === 'receipt' ? '' : v))} />
      <ListSettings open={sheet === 'settings'} detail={detail} lists={lists} onClose={close} />
      {list.role === 'owner' && <QuickShare open={sheet === 'qshare'} listId={id} listName={list.name} onClose={close} />}
      <ShareList open={sheet === 'share'} detail={detail} onClose={close} onGuest={() => setSheet('qshare')} onNotify={list.kind === 'shopping' ? () => setSheet('notify') : undefined} />
      <NotifySheet open={sheet === 'notify'} listId={id} onClose={close} />
      <ActivitySheet open={sheet === 'activity'} listId={id} onClose={close} />
    </div>
  );
}

/**
 * Geschäft für diesen Einkauf: bestimmt die Bereichs-Reihenfolge. Kiepe lernt sie aus der Reihenfolge, in der
 * im gewählten Geschäft abgehakt wird (Einstellungen → Geschäfte).
 */
function StorePicker({ detail }: { detail: ListDetail }) {
  const [stores, setStores] = useState<Array<{ id: string; name: string }> | null>(null);
  useEffect(() => { get<{ stores: Array<{ id: string; name: string }> }>('/api/stores').then((r) => setStores(r.stores)).catch(() => setStores([])); }, [detail.list.id]);
  const cur = detail.list.store;
  const options = [...(stores ?? []), ...(cur && !stores?.some((s) => s.id === cur.id) ? [{ id: cur.id, name: cur.name }] : [])];
  if (!options.length) return null;
  return (
    <Field label={t('list.more.store')} hint={t('store.pick')}>
      <select class="input store-pick" value={cur?.id ?? ''}
        onChange={(e) => void updateList(detail.list.id, { storeId: (e.target as HTMLSelectElement).value || null }).catch(errorToast)}>
        <option value="">{t('store.none')}</option>
        {options.map((s) => <option value={s.id}>{s.name}</option>)}
      </select>
    </Field>
  );
}

const canEditFor = (d?: ListDetail) => !!d && d.list.role !== 'viewer';

/** Macht einen Schritt rückgängig (den neuesten oder einen bestimmten) und sagt, was passiert ist. */
export async function undoAndTell(listId: string, entryId?: string) {
  try {
    const e = await undo(listId, entryId);
    toast(e ? t('undo.undone', { what: undoLabel(e) }) : t('undo.empty'));
  } catch (err) { errorToast(err); }
}

/** Fügt hinzu; steht ein Artikel schon offen auf der Liste, wird er hervorgehoben und "Menge +1" angeboten. */
export async function addAndNotify(listId: string, inputs: AddInput[]) {
  const { already } = await addItems(listId, inputs);
  if (already.length === 1) {
    const it = already[0];
    toast(t('add.already', { name: itemLabel(it) }), { label: t('add.more'), run: () => void bumpQuantity(listId, it).catch(errorToast) });
  } else if (already.length > 1) {
    toast(t('add.alreadyMany', { n: already.length }));
  }
}

// ---------- Eingabe ----------
interface Soon { key: string; name: string; reason: string; confidence: number; catalogId?: string | null; product?: string | null }
/** Nachkauf-Vorschläge: erscheint erst nach der Lernphase und nur bei hohem Vertrauen. */
function SoonAgain({ listId, openCount }: { listId: string; openCount: number }) {
  const [items, setItems] = useState<Soon[]>([]);
  useEffect(() => {
    let live = true;
    fetch('/api/repurchase?limit=6', { headers: { accept: 'application/json' }, credentials: 'same-origin' })
      .then((r) => (r.ok ? r.json() : null))
      .then((r) => { if (live && r && !r.learning) setItems(r.suggestions ?? []); })
      .catch(() => undefined);
    return () => { live = false; };
  }, [listId, openCount]);
  if (!items.length) return null;
  return (
    <div class="soon-again" role="group" aria-label={t('soon.title')}>
      <h2 class="section-title">{t('soon.title')}</h2>
      <div class="lines">
        {items.map((x) => (
          <button type="button" class="line" key={x.key} onClick={() => { setItems((y) => y.filter((z) => z.key !== x.key)); void addItems(listId, [{ name: x.name }]).catch(errorToast); }}>
            <ItemPic item={{ name: x.name, icon: null, catalogId: x.catalogId ?? null }} size={40} />
            <span>{x.name}{(x.reason || x.product) && <><br /><small>{[x.product, x.reason].filter(Boolean).join(' · ')}</small></>}</span>
            <Glyph name="plus" size={20} />
          </button>
        ))}
      </div>
      <a class="soon-fix" href="/artikel">{t('soon.fix')}</a>
    </div>
  );
}

function AddBar({ listId, filter, setFilter, bottom }: { listId: string; filter: string; setFilter: (s: string) => void; bottom?: boolean }) {
  const [text, setText] = useState('');
  const [active, setActive] = useState(0);
  const [listening, setListening] = useState(false);
  const [paste, setPaste] = useState(false);
  const [scan, setScan] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const matcher = getMatcher();
  const [just, setJust] = useState<{ name: string; category: string } | null>(null);
  useEffect(() => { if (!just) return; const id = setTimeout(() => setJust(null), 25000); return () => clearTimeout(id); }, [just]);

  const parts = splitInput(text);
  const multi = parts.length > 1;
  const last = parts[parts.length - 1] ?? '';
  const lastParsed = last ? parseEntry(last) : null; // ohne Matcher: Menge abtrennen
  const query = lastParsed ? lastParsed.name : '';
  const suggestions = useMemo(() => (query.length >= 1 && !multi ? matcher.search(query, 8) : []), [query, multi]);

  useEffect(() => { setFilter(multi ? '' : query); setActive(0); }, [query, multi]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === '/' && !(e.target as HTMLElement).closest('input,textarea,select')) { e.preventDefault(); inputRef.current?.focus(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Schutz gegen doppeltes Absenden (Enter-Wiederholung, Enter + Klick, Tastatur-Eigenheiten auf Android):
  // dieselbe Eingabe innerhalb kurzer Zeit wird nur einmal übernommen.
  const lastSubmit = useRef({ key: '', at: 0 });
  const once = (key: string) => {
    const t0 = Date.now();
    if (lastSubmit.current.key === key && t0 - lastSubmit.current.at < 1500) return false;
    lastSubmit.current = { key, at: t0 };
    return true;
  };
  const clearInput = () => { setText(''); if (inputRef.current) inputRef.current.value = ''; };

  const submitAll = async (raw = text) => {
    const entries = parseInput(raw, matcher);
    if (!entries.length || !once(`all:${raw.trim().toLowerCase()}`)) return;
    clearInput();
    const inputs = entries.map(entryToInput);
    if (inputs.length === 1) setJust({ name: inputs[0].name, category: inputs[0].category ?? 'other' });
    await addAndNotify(listId, inputs).catch(errorToast);
  };

  const customName = query ? query.charAt(0).toUpperCase() + query.slice(1) : '';
  /** Eigener Artikel genau so, wie er getippt wurde (ohne Korrektur) */
  const addCustom = async () => {
    if (!customName || !once(`custom:${customName.toLowerCase()}`)) return;
    const hint = matcher.best(customName, 0.5);
    clearInput();
    setJust({ name: customName, category: hint?.item.c ?? 'other' });
    await addAndNotify(listId, [{ name: customName, catalogId: null, icon: hint?.item.i ?? 'basket', category: hint?.item.c ?? 'other', spec: lastParsed?.spec ?? '' }]).catch(errorToast);
    void learn(customName, { name: customName, icon: hint?.item.i ?? 'basket', category: hint?.item.c ?? 'other' });
    rememberOwn(customName, hint?.item.i ?? 'basket', hint?.item.c ?? 'other');
  };

  const pick = async (item: CatalogItem) => {
    const spec = lastParsed?.spec ?? '';
    // Korrektur lernen, wenn nicht der erste Vorschlag gewählt wurde
    if (!once(`pick:${item.id}:${spec}`)) return;
    if (query && suggestions[0] && suggestions[0].item.id !== item.id && realCatalogId(item.id)) void learn(query, { catalogId: item.id });
    clearInput();
    setJust({ name: item.de, category: item.c });
    await addAndNotify(listId, [{ name: item.de, catalogId: realCatalogId(item.id), icon: item.i, category: item.c, spec }]).catch(errorToast);
    inputRef.current?.focus();
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(a + 1, suggestions.length)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
    else if (e.key === 'Escape') { setText(''); }
    else if (e.key === 'Enter') {
      e.preventDefault();
      // Eingabemethoden (IME, Autokorrektur) melden Enter auch während des Zusammensetzens
      if (e.isComposing || e.keyCode === 229 || e.repeat) return;
      if (!multi && active === suggestions.length && suggestions.length) void addCustom();
      else if (!multi && suggestions.length && active > 0) void pick(suggestions[active].item);
      else void submitAll();
    }
  };

  const startVoice = () => {
    if (listening) return;
    setListening(true);
    let finalText = '';
    listen(getLang(), (tx, fin) => { setText(tx); if (fin) finalText = tx; }, () => {
      setListening(false);
      if (finalText) void submitAll(finalText);
    });
  };

  return (
    <div class={`addbar ${bottom ? 'addbar-bottom' : ''}`}>
      <div class="addbar-row">
        <Glyph name="plus" />
        <input
          ref={inputRef}
          class="addbar-input"
          value={text}
          placeholder={listening ? t('add.listening') : t('add.placeholder')}
          aria-label={t('add.placeholder')}
          enterkeyhint="done"
          autocomplete="off"
          onInput={(e) => setText((e.target as HTMLInputElement).value)}
          onKeyDown={onKey}
        />
        {speechSupported() && <IconButton icon="mic" label={t('add.voice')} active={listening} onClick={startVoice} />}
        {scannerSupported() && <IconButton icon="scan" label={t('add.scan')} onClick={() => setScan(true)} />}
        <IconButton icon="paste" label={t('add.paste')} onClick={() => setPaste(true)} />
      </div>
      {!text && just && <QuickSpec listId={listId} name={just.name} category={just.category} onDone={() => { setJust(null); inputRef.current?.focus(); }} />}
      {text && (
        <div class="suggest" role="listbox">
          {multi ? (
            <div class="suggest-preview">
              {parseInput(text, matcher).map((p) => (
                <div class="suggest-item">
                  <ItemPic item={{ name: p.name, icon: p.item?.i ?? p.hint?.i ?? matcher.guessIcon(p.name), catalogId: p.item?.id ?? null }} size={40} />
                  <span class="suggest-name">{p.name}{p.spec && <em>{p.spec}</em>}</span>
                  <span />
                </div>
              ))}
              <p class="suggest-hint">{t('add.enterHint')}</p>
            </div>
          ) : (
            <>
              {suggestions.map((s, i) => (
                <button type="button" role="option" aria-selected={i === active} class={`suggest-item ${i === active ? 'is-active' : ''}`} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(s.item)}>
                  <ItemPic item={{ name: s.item.de, icon: s.item.i, catalogId: s.item.id }} size={40} />
                  <span class="suggest-name">{getLang() === 'en' ? s.item.en : s.item.de}{lastParsed?.spec && <em>{lastParsed.spec}</em>}</span>
                  <small>{categoryName(s.item.c)}</small>
                </button>
              ))}
              <button type="button" class={`suggest-item ${active === suggestions.length ? 'is-active' : ''}`} onClick={addCustom}>
                <ItemPic item={{ name: customName, icon: getMatcher().guessIcon(query), catalogId: null }} size={40} />
                <span class="suggest-name">{t('add.custom', { name: customName })}</span>
                <span />
              </button>
            </>
          )}
        </div>
      )}
      <PasteSheet open={paste} onClose={() => setPaste(false)} onSubmit={(s) => { setPaste(false); void submitAll(s); }} />
      {scan && <ScanSheet onClose={() => setScan(false)} onCode={async (code) => {
        setScan(false);
        const name = await lookupProduct(code);
        if (name) await submitAll(name);
        else toast(getLang() === 'en' ? `Product ${code} not found` : `Produkt ${code} nicht gefunden`);
      }} />}
    </div>
  );
}

/** Direkt nach dem Hinzufügen: Menge und Sorte mit einem Tipp setzen, das Eingabefeld bleibt für den nächsten Artikel bereit. */
function QuickSpec({ listId, name, category, onDone }: { listId: string; name: string; category: string; onDone: () => void }) {
  const item = useStore((s) => s.details[listId]?.items.find((i) => normalize(i.name) === normalize(name) && i.status === 'open'));
  const sug = useMemo(() => suggestSpecs(name, category), [name, category]);
  if (!item) return null;
  const spec = item.spec ?? '';
  const set = (v: string) => void updateItem(listId, item.id, { spec: v }).catch(errorToast);
  return (
    <div class="quickspec" role="group" aria-label={t('item.specSuggest')}>
      <div class="quickspec-head"><strong>{name}</strong>{spec && <em>{spec}</em>}<button type="button" class="quickspec-done" onClick={onDone}>{t('quickspec.done')}</button></div>
      <div class="spec-sug-row">
        {sug.qty.slice(0, 8).map((q) => <button type="button" class={`spec-chip ${hasQty(spec, q) ? 'is-on' : ''}`} onClick={() => set(applyQty(spec, q))}>{q}</button>)}
      </div>
      <div class="spec-sug-row">
        {sug.opts.slice(0, 10).map((o) => <button type="button" class={`spec-chip ${hasOpt(spec, o) ? 'is-on' : ''}`} onClick={() => set(toggleOpt(spec, o))}>{o}</button>)}
      </div>
    </div>
  );
}

function PasteSheet({ open, onClose, onSubmit }: { open: boolean; onClose: () => void; onSubmit: (s: string) => void }) {
  const [v, setV] = useState('');
  const n = splitInput(v).length;
  return (
    <Sheet open={open} onClose={onClose} title={t('add.paste')}>
      <textarea class="input" rows={8} value={v} placeholder={'Milch\n2 kg Kartoffeln\n- Brot\n…'} onInput={(e) => setV((e.target as HTMLTextAreaElement).value)} />
      <div class="sheet-actions">
        <Button variant="primary" disabled={!n} onClick={() => { onSubmit(v); setV(''); }}>{getLang() === 'en' ? `Add ${n} items` : `${n} Artikel hinzufügen`}</Button>
      </div>
    </Sheet>
  );
}

export function ScanSheet({ onClose, onCode }: { onClose: () => void; onCode: (code: string, format: string) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    const ctrl = new AbortController();
    scanBarcode(video.current!, ctrl.signal).then((r) => { if (r) onCode(r.value, r.format); }).catch((e) => setErr(String(e?.message ?? e)));
    return () => ctrl.abort();
  }, []);
  return (
    <Sheet open onClose={onClose} title={t('add.scan')}>
      <video ref={video} class="scan-video" muted playsInline />
      {err && <p class="error">{err}</p>}
    </Sheet>
  );
}

// ---------- Regal: Kacheln und Zeilen ----------
// Long-Press über den TapGuard: Der Timer muss bei Scrollen (pointercancel) und bei
// Bewegung sterben, sonst öffnet sich mitten beim Wischen das Bearbeiten-Sheet.
function useLongPress(onLong: () => void) {
  const cb = useRef(onLong);
  cb.current = onLong;
  const ref = useRef<TapGuard | null>(null);
  if (!ref.current) ref.current = createTapGuard(() => cb.current());
  const g = ref.current;
  return {
    onPointerDown: (e: PointerEvent) => g.down(e.clientX, e.clientY),
    onPointerMove: (e: PointerEvent) => g.move(e.clientX, e.clientY),
    onPointerUp: () => g.up(),
    onPointerLeave: () => g.cancel(),
    onPointerCancel: () => g.cancel(),
    onContextMenu: (e: Event) => { e.preventDefault(); g.contextMenu(); },
    wasLong: () => g.wasLong(),
    wasMoved: () => g.wasMoved(),
  };
}

export interface DragHandle { onPointerDown: (e: PointerEvent) => void; onPointerMove: (e: PointerEvent) => void; onPointerUp: (e: PointerEvent) => void; onKeyDown: (e: KeyboardEvent) => void; dragging: boolean }

export type TileState = 'on' | 'off' | 'pantry' | 'done';
type TileItem = { icon: string | null; iconManual?: number | boolean | null; name: string; spec?: string; catalogId: string | null; photoId?: string | null };

/**
 * Ein Artikel im Regal: freigestelltes Foto mit Name und Menge darunter (Raster) oder Zeile mit Foto 40, Name, Angabe und Menge rechts.
 * state „done“ zeigt den Federstrich (Linie durch den Namen, Foto blass). Details: langes Drücken am Handy, „…“ am Desktop.
 */
export function Tile({ item, state, layout = 'raster', onTap, onEdit, drag, dragId, disabled, extra, highlight, listed, swipe }: { item: TileItem; state: TileState; layout?: ListLayout; onTap: () => void; onEdit?: () => void; drag?: DragHandle; dragId?: string; disabled?: boolean; extra?: preact.ComponentChildren; highlight?: boolean; listed?: boolean; swipe?: { onRight: () => void; onLeft: () => void } }) {
  const lp = useLongPress(() => onEdit?.());
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { if (highlight) ref.current?.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); }, [highlight]);
  const rows = layout === 'zeilen';
  const swipeRef = useRef(swipe);
  swipeRef.current = swipe;
  const swipeOn = !!swipe && rows && !disabled && !drag;
  useEffect(() => {
    const root = ref.current;
    const move = root?.querySelector<HTMLElement>('.tile-hit');
    if (!swipeOn || !root || !move) return;
    return attachSwipe(root, { move, onRight: () => swipeRef.current?.onRight(), onLeft: () => swipeRef.current?.onLeft() });
  }, [swipeOn]);
  const label = itemLabel({ catalogId: item.catalogId, name: item.name });
  const parts = rows ? splitSpec(item.spec ?? '') : null;
  return (
    <div ref={ref} data-item-id={drag ? dragId : undefined} data-flip={dragId} class={`tile ${rows ? 'tile-row' : 'tile-grid'} tile-${state} ${state === 'done' ? 'is-done' : ''} ${listed ? 'tile-listed' : ''} ${highlight ? 'is-highlight' : ''} ${drag ? 'has-grip' : ''} ${drag?.dragging ? 'is-dragging' : ''} ${swipeOn ? 'has-swipe' : ''}`}>
      {swipeOn && (
        <>
          <span class="swipe-bg is-right" aria-hidden="true"><Glyph name="check" size={20} />{st('swipe.check')}</span>
          <span class="swipe-bg is-left" aria-hidden="true">{st('swipe.details')}<Glyph name="more" size={20} /></span>
        </>
      )}
      <button
        type="button"
        class="tile-hit"
        disabled={disabled}
        onPointerDown={lp.onPointerDown}
        onPointerMove={lp.onPointerMove}
        onPointerUp={lp.onPointerUp}
        onPointerLeave={lp.onPointerLeave}
        onPointerCancel={lp.onPointerCancel}
        onContextMenu={lp.onContextMenu}
        onClick={() => { if (lp.wasLong() || lp.wasMoved()) return; onTap(); }}
      >
        <ItemPic item={item} size={rows ? 40 : 72} />
        {rows ? (
          <>
            <span class="row-text">
              <span class="row-name"><span class="t">{label}</span></span>
              {(parts!.rest.length > 0 || extra) && <span class="row-sub">{parts!.rest.join(' · ')}{extra}</span>}
            </span>
            <span class="row-qty">{parts!.qty}</span>
          </>
        ) : (
          <>
            <span class="tile-name"><span class="t">{label}</span></span>
            {item.spec && <span class="tile-spec">{item.spec}</span>}
            {extra}
          </>
        )}
        {item.photoId && <span class="tile-photo-dot" aria-hidden="true" />}
      </button>
      {onEdit && !disabled && (
        <button type="button" class="tile-more" aria-label={`${t('item.details')}: ${item.name}`} onClick={onEdit}><Glyph name="more" size={20} /></button>
      )}
      {drag && !disabled && (
        <button type="button" class="tile-grip" aria-label={t('item.drag', { name: item.name })} title={t('item.drag', { name: item.name })}
          onPointerDown={drag.onPointerDown} onPointerMove={drag.onPointerMove} onPointerUp={drag.onPointerUp} onPointerCancel={drag.onPointerUp} onKeyDown={drag.onKeyDown}>
          <svg viewBox="0 0 12 16" width="10" height="14" aria-hidden="true"><g fill="currentColor"><circle cx="3" cy="3" r="1.4" /><circle cx="9" cy="3" r="1.4" /><circle cx="3" cy="8" r="1.4" /><circle cx="9" cy="8" r="1.4" /><circle cx="3" cy="13" r="1.4" /><circle cx="9" cy="13" r="1.4" /></g></svg>
        </button>
      )}
    </div>
  );
}

function sectionOrder(detail: ListDetail, categories: { id: string }[]): string[] {
  const own = detail.list.store?.sectionOrder?.length ? detail.list.store.sectionOrder : detail.list.sectionOrder;
  const rest = categories.map((c) => c.id).filter((c) => !own.includes(c));
  // 'other' steckt meist schon in den Katalog-Kategorien: ohne Set kam „Sonstiges“ doppelt
  return [...new Set([...own, ...rest, 'other'])];
}

const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** FLIP: Elemente von ihrer alten Position an die neue gleiten lassen (320 ms, eine Kurve). */
function playFlip(root: HTMLElement, before: Map<string, DOMRect>) {
  root.querySelectorAll<HTMLElement>('[data-flip]').forEach((el) => {
    const old = before.get(el.dataset.flip!);
    if (!old) return;
    const now = el.getBoundingClientRect();
    const dx = old.left - now.left, dy = old.top - now.top;
    if (!dx && !dy) return;
    el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { duration: 320, easing: 'cubic-bezier(0.2, 0, 0, 1)' });
  });
}

/** Das durchgestrichene Abbild des Artikels gleitet nach unten in Richtung „Im Korb“ und verblasst. */
function flyToBasket(ghost: HTMLElement, from: DOMRect) {
  const target = document.querySelector('.basket .section-title')?.getBoundingClientRect();
  const dx = target ? target.left + 24 - from.left : 0;
  const dy = target ? target.top - from.top : 96;
  document.body.appendChild(ghost);
  const done = () => ghost.remove();
  const anim = ghost.animate([{ transform: 'none', opacity: 1 }, { transform: `translate(${dx}px, ${dy}px) scale(0.5)`, opacity: 0 }], { duration: 320, easing: 'cubic-bezier(0.2, 0, 0, 1)', fill: 'forwards' });
  anim.onfinish = done; anim.oncancel = done;
}

function OnList({ detail, onEdit, canEdit, layout }: { detail: ListDetail; onEdit: (i: Item) => void; canEdit: boolean; layout: ListLayout }) {
  const edit = (i: Item) => { dismissHint('list.longpress'); onEdit(i); };
  const categories = useStore((s) => s.catalog.categories);
  const hl = useStore((s) => s.highlight);
  const [, tick] = useState(0);
  const highlightId = hl && hl.listId === detail.list.id && Date.now() - hl.at < 2500 ? hl.itemId : null;
  useEffect(() => { if (!highlightId) return; const tm = setTimeout(() => tick((n) => n + 1), 2600); return () => clearTimeout(tm); }, [hl?.at]);
  const lists = useStore((s) => s.lists);
  const { list } = detail;
  const rootRef = useRef<HTMLDivElement>(null);
  const today = new Date().toISOString().slice(0, 10);

  // Federstrich: gerade abgehakte Artikel bleiben 600 ms durchgestrichen an ihrem Platz, dann gleiten sie in „Im Korb“
  const settle = useRef<{ before: Map<string, DOMRect>; ghost: HTMLElement | null; from: DOMRect | null } | null>(null);
  const [settleSeq, setSettleSeq] = useState(0);
  const entries = useRef(new Map<string, string>()); // Artikel → Rückgängig-Eintrag des Abhakens
  const co = useRef<Checkoff | null>(null);
  if (!co.current) {
    co.current = new Checkoff((id) => {
      entries.current.delete(id);
      const root = rootRef.current;
      if (root && !reducedMotion()) {
        const before = new Map<string, DOMRect>();
        root.querySelectorAll<HTMLElement>('[data-flip]').forEach((el) => before.set(el.dataset.flip!, el.getBoundingClientRect()));
        const node = root.querySelector<HTMLElement>(`[data-flip="${CSS.escape(id)}"]`);
        let ghost: HTMLElement | null = null, from: DOMRect | null = null;
        if (node) {
          from = node.getBoundingClientRect();
          ghost = node.cloneNode(true) as HTMLElement;
          ghost.classList.add('fly-ghost');
          Object.assign(ghost.style, { left: `${from.left}px`, top: `${from.top}px`, width: `${from.width}px`, height: `${from.height}px` });
        }
        settle.current = { before, ghost, from };
      }
      setSettleSeq((n) => n + 1);
    }, () => tick((n) => n + 1));
  }
  useEffect(() => () => co.current?.dispose(), []);
  useLayoutEffect(() => {
    const st = settle.current;
    if (!st) return;
    settle.current = null;
    if (rootRef.current) playFlip(rootRef.current, st.before);
    if (st.ghost && st.from) flyToBasket(st.ghost, st.from);
  }, [settleSeq]);

  const pendingIds = new Set(co.current.ids());
  const open = detail.items.filter((i) => (i.status === 'open' && (!i.dueDate || i.dueDate <= today)) || (i.status === 'done' && pendingIds.has(i.id)));
  const planned = detail.items.filter((i) => i.status === 'open' && i.dueDate && i.dueDate > today);

  const tap = (i: Item) => {
    if (!canEdit) return;
    if (list.kind === 'pantry') {
      const s = nextStock(i.stock);
      void updateItem(list.id, i.id, { stock: s }).catch(errorToast);
      return;
    }
    // Zweiter Tipp innerhalb der Frist: ohne Bewegung zurücknehmen
    if (co.current!.cancel(i.id)) {
      setState({ toasts: [] });
      const eid = entries.current.get(i.id);
      entries.current.delete(i.id);
      void undo(list.id, eid).catch(errorToast);
      return;
    }
    if (i.status === 'done') return;
    navigator.vibrate?.(8);
    co.current!.start(i.id);
    void setStatus(list.id, i, 'done').catch(errorToast);
    const entry = lastUndo(list.id);
    if (entry) entries.current.set(i.id, entry.id);
    setState({ toasts: [] }); // nur der letzte Hinweis; ältere Schritte bleiben über „Mehr“ und Strg+Z erreichbar
    toast(`${i.name} ✓`, { label: t('undo.button'), run: () => { co.current!.cancel(i.id); entries.current.delete(i.id); void undoAndTell(list.id, entry?.id); } });
  };

  // ---------- Drag & Drop (nur bei „Eigene Reihenfolge“) ----------
  const manual = list.sortMode === 'manual' && canEdit;
  const [drag, setDrag] = useState<{ id: string; order: string[]; start: string[] } | null>(null);
  const dragRef = useRef<typeof drag>(null);
  const manualOrder = () => [...open].sort((a, b) => a.position - b.position).map((i) => i.id);
  const setDragBoth = (d: typeof drag) => { dragRef.current = d; setDrag(d); };
  const dragFor = (i: Item): DragHandle | undefined => (!manual ? undefined : {
    dragging: drag?.id === i.id,
    onPointerDown: (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
      const order = manualOrder();
      setDragBoth({ id: i.id, order, start: order });
    },
    onPointerMove: (e) => {
      const d = dragRef.current;
      if (!d) return;
      if (e.clientY < 80) scrollByY(-14);
      else if (e.clientY > window.innerHeight - 80) scrollByY(14);
      const over = (document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-item-id]') as HTMLElement | null)?.dataset.itemId;
      if (!over || over === d.id || !d.order.includes(over)) return;
      setDragBoth({ ...d, order: moveId(d.order, d.id, d.order.indexOf(over)) });
    },
    onPointerUp: () => {
      const d = dragRef.current;
      setDragBoth(null);
      if (d && !sameOrder(d.order, d.start)) void reorderItems(list.id, d.order).catch(errorToast);
    },
    onKeyDown: (e) => {
      const step = e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : 0;
      if (!step) return;
      e.preventDefault();
      const order = manualOrder();
      const next = moveId(order, i.id, order.indexOf(i.id) + step);
      if (sameOrder(order, next)) return;
      void reorderItems(list.id, next).catch(errorToast);
      requestAnimationFrame(() => (document.querySelector(`[data-item-id="${i.id}"] .tile-grip`) as HTMLElement | null)?.focus());
    },
  });

  const groups = useMemo(() => {
    let sorted = [...open];
    if (list.sortMode === 'alpha') sorted.sort((a, b) => a.name.localeCompare(b.name, 'de'));
    else if (list.sortMode === 'added') sorted.sort((a, b) => b.updatedAt - a.updatedAt);
    else if (list.sortMode === 'manual' && drag) sorted.sort((a, b) => drag.order.indexOf(a.id) - drag.order.indexOf(b.id));
    else if (list.sortMode === 'manual') sorted.sort((a, b) => a.position - b.position);
    if (list.sortMode === 'recipe') {
      // nach Rezept gruppieren (Angabe „für …“), Artikel mehrerer Rezepte beim ersten
      const by = new Map<string, Item[]>();
      for (const i of sorted.sort((a, b) => a.name.localeCompare(b.name, 'de'))) {
        const r = recipesOfSpec(i.spec ?? '')[0] ?? '';
        by.set(r, [...(by.get(r) ?? []), i]);
      }
      return [...by.keys()].sort((a, b) => (!a ? 1 : !b ? -1 : a.localeCompare(b, 'de'))).map((r) => ({ id: `r:${r}`, label: r || t('sort.noRecipe'), items: by.get(r)! }));
    }
    if (list.sortMode !== 'section') return [{ id: '', label: undefined as string | undefined, items: sorted }];
    const order = sectionOrder(detail, categories);
    const by = new Map<string, Item[]>();
    for (const i of sorted) {
      const c = order.includes(i.category ?? '') ? i.category! : 'other';
      by.set(c, [...(by.get(c) ?? []), i]);
    }
    return order.filter((c) => by.has(c)).map((c) => ({ id: c, label: undefined as string | undefined, items: by.get(c)!.sort((a, b) => a.name.localeCompare(b.name, 'de')) }));
  }, [detail, categories, drag, settleSeq, pendingIds.size]);

  const openItems = open.filter((i) => i.status === 'open');
  const known = useKnownPrices();
  const sum = sumPrices(known, openItems, detail.list.store?.name);
  const total = sum.cents;
  const shoppingLists = lists.filter((l) => l.kind === 'shopping');
  const gridClass = layout === 'zeilen' ? 'tiles tiles-rows' : 'tiles';

  return (
    <div class="onlist" ref={rootRef}>
      {list.kind === 'pantry' && <p class="hint">{t('list.pantry.hint')}</p>}
      {open.length > 0 && canEdit && list.kind !== 'pantry' && <Hint id="list.longpress" text={ix('hint.list')} />}
      {list.kind === 'template' && <TemplateBar detail={detail} />}
      {manual && open.length > 1 && <p class="hint">{t('list.dragHint')}</p>}
      {!open.length ? (
        detail.items.some((i) => i.status === 'done') && list.kind === 'shopping'
          ? (
            <EmptyState photo="bread" title={ix('empty.basket.h')} action={canEdit && (
              <Button variant="primary" onClick={() => clearDoneWithUndo(list.id, ix('empty.basket.done'), t('undo.button'))}>{ix('empty.basket.act')}</Button>
            )}>{ix('empty.basket.b')}</EmptyState>
          )
          : (
            <EmptyState photo="apple" title={ix('empty.list.h')} action={canEdit && (
              <Button variant="primary" icon="plus" onClick={() => document.querySelector<HTMLInputElement>('.addbar-input')?.focus()}>{ix('empty.list.act')}</Button>
            )}>{ix('empty.list.b')}</EmptyState>
          )
      ) : (
        groups.map((g) => (
          <div class="section" key={g.id}>
            {g.id && <h2 class="section-title"><span>{g.label ?? categoryName(g.id)}</span><span class="n">{g.items.filter((i) => i.status === 'open').length}</span></h2>}
            <div class={gridClass}>
              {g.items.map((i) => (
                <Tile key={i.id} item={i} layout={layout} highlight={i.id === highlightId} state={i.status === 'done' ? 'done' : list.kind === 'pantry' ? 'pantry' : 'on'} disabled={!canEdit} onTap={() => tap(i)} onEdit={() => edit(i)}
                  drag={dragFor(i)} dragId={i.id}
                  swipe={layout === 'zeilen' && canEdit && list.kind !== 'pantry' && i.status === 'open' ? { onRight: () => tap(i), onLeft: () => edit(i) } : undefined}
                  extra={list.kind === 'pantry' ? <span class={`stock stock-${i.stock ?? 2}`}>{t(`stock.${i.stock ?? 2}` as any)}</span> : undefined} />
              ))}
            </div>
          </div>
        ))
      )}
      {list.kind === 'pantry' && open.some((i) => i.stock === 0 || i.stock === 1) && shoppingLists.length > 0 && (
        <div class="row-actions">
          <Button variant="primary" icon="plus" onClick={async () => {
            const target = shoppingLists[0];
            const low = open.filter((i) => i.stock === 0 || i.stock === 1);
            await addItems(target.id, low.map((i) => ({ name: i.name, catalogId: i.catalogId, icon: i.icon, category: i.category, spec: i.spec }))).catch(errorToast);
            toast(`${low.length} → ${target.name}`);
          }}>{t('list.toShopping')} ({open.filter((i) => i.stock === 0 || i.stock === 1).length})</Button>
        </div>
      )}
      {planned.length > 0 && (
        <div class="section">
          <h2 class="section-title"><span>{t('list.planned')}</span><span class="n">{planned.length}</span></h2>
          <div class={gridClass}>
            {planned.map((i) => (
              <Tile key={i.id} item={{ ...i, spec: new Date(i.dueDate!).toLocaleDateString(getLang(), { day: 'numeric', month: 'short' }) }} layout={layout} state="off" disabled={!canEdit} onTap={() => updateItem(list.id, i.id, { dueDate: null })} onEdit={() => edit(i)} />
            ))}
          </div>
        </div>
      )}
      {list.kind === 'shopping' && openItems.length > 0 && canEdit && (
        <div class="list-footer">
          {(total > 0 || list.budgetCents) && (
            <p class="budget">
              {total > 0 && <span title={getLang() === 'en' ? `${sum.known} of ${sum.count} items priced${sum.estimated ? `, ${sum.estimated} from previous purchases` : ''}` : `${sum.known} von ${sum.count} Artikeln mit Preis${sum.estimated ? `, ${sum.estimated} aus früheren Einkäufen` : ''}`}>≈ {formatMoney(total, list.currency, getLang())}{sum.known < sum.count ? <small> ({sum.known}/{sum.count})</small> : null}</span>}
              {list.budgetCents ? <span> · {t('list.budget')} {formatMoney(list.budgetCents, list.currency, getLang())}</span> : null}
            </p>
          )}
          <Button variant="quiet" icon="check" onClick={async () => {
            const ids = openItems.filter((i) => !i.id.startsWith('tmp-')).map((i) => i.id);
            const ok = await post(`/api/lists/${list.id}/bulk`, { action: 'complete_all' }).then(() => true, (e) => { errorToast(e); return false; });
            if (ok && ids.length) {
              const entry = recordUndo(list.id, { kind: 'bulk', ids });
              toast(t('undo.what.bulk', { n: ids.length }), { label: t('undo.button'), run: () => void undoAndTell(list.id, entry.id) });
            }
            await refreshList(list.id);
            if (detail.members.length > 1) await post(`/api/lists/${list.id}/notify`, { type: 'done' }).catch(() => undefined);
          }}>{t('list.done')}</Button>
        </div>
      )}
    </div>
  );
}

function TemplateBar({ detail }: { detail: ListDetail }) {
  const lists = useStore((s) => s.lists.filter((l) => l.kind === 'shopping'));
  const [target, setTarget] = useState(lists[0]?.id ?? '');
  return (
    <div class="template-bar">
      <p class="hint">{t('list.template.hint')}</p>
      <div class="row-actions">
        <select class="input" value={target} onChange={(e) => setTarget((e.target as HTMLSelectElement).value)} aria-label={t('nav.lists')}>
          {lists.map((l) => <option value={l.id}>{l.name}</option>)}
        </select>
        <Button variant="primary" disabled={!target} onClick={async () => {
          const r = await post<{ added: number }>(`/api/lists/${target}/apply`, { sourceListId: detail.list.id, onlyOpen: true }).catch(errorToast);
          if (r) toast(`${r.added} → ${lists.find((l) => l.id === target)?.name}`);
        }}>{t('list.useTemplate')}</Button>
      </div>
    </div>
  );
}

/** „Im Korb“: abgehakte Artikel, eingeklappt mit Anzahl. Ein Tipp legt einen Artikel zurück auf die Liste. */
function Basket({ detail, onEdit, canEdit, layout }: { detail: ListDetail; onEdit: (i: Item) => void; canEdit: boolean; layout: ListLayout }) {
  const [open, setOpen] = useState(false);
  const done = detail.items.filter((i) => i.status === 'done').sort((a, b) => (b.doneAt ?? 0) - (a.doneAt ?? 0)).slice(0, 36);
  if (!done.length) return null;
  return (
    <div class="section basket">
      <button type="button" class="section-title" aria-expanded={open} aria-label={t('list.basket.toggle', { n: done.length })} onClick={() => setOpen(!open)}>
        <span>{t('list.basket')}</span><span class="n">{done.length}</span><Glyph name="chevron" size={16} />
      </button>
      {open && (
        <div class={layout === 'zeilen' ? 'tiles tiles-rows' : 'tiles'}>
          {done.map((i) => (
            <Tile key={i.id} item={i} layout={layout} dragId={i.id} state="done" disabled={!canEdit} onTap={() => setStatus(detail.list.id, i, 'open').catch(errorToast)} onEdit={() => onEdit(i)} />
          ))}
        </div>
      )}
    </div>
  );
}

function CatalogBrowser({ listId, detail, filter }: { listId: string; detail: ListDetail; filter: string }) {
  const catalog = useStore((s) => s.catalog);
  const [openCat, setOpenCat] = useState<string | null>(null);
  const onList = new Set(detail.items.filter((i) => i.status === 'open').map((i) => normalize(i.name)));
  const results = useMemo(() => (filter ? getMatcher().search(filter, 30).map((r) => r.item) : null), [filter, catalog]);
  const add = (it: CatalogItem) => {
    if (onList.has(normalize(it.de))) {
      const ex = detail.items.find((i) => normalize(i.name) === normalize(it.de) && i.status === 'open');
      if (ex) void setStatus(listId, ex, 'done');
      return;
    }
    void addItems(listId, [{ name: it.de, catalogId: it.id, icon: it.i, category: it.c, spec: '' }]).catch(errorToast);
  };
  const tile = (it: CatalogItem) => (
    <Tile key={it.id} item={{ icon: it.i, name: it.de, catalogId: it.id }} state="off" listed={onList.has(normalize(it.de))} onTap={() => add(it)} />
  );
  if (results) {
    return (
      <div class="catalog">
        <h2 class="section-title"><span>{t('list.catalog')}</span></h2>
        {results.length ? <div class="tiles">{results.map(tile)}</div> : <p class="hint">{t('list.noResults', { q: filter })}</p>}
      </div>
    );
  }
  const visible = catalog.items.filter((i) => !i.hidden);
  return (
    <div class="catalog">
      <h2 class="section-title"><span>{t('list.catalog')}</span></h2>
      {catalog.categories.map((c) => {
        const items = visible.filter((i) => i.c === c.id);
        if (!items.length) return null;
        const isOpen = openCat === c.id;
        return (
          <div class={`cat ${isOpen ? 'is-open' : ''}`} key={c.id}>
            <button type="button" class="cat-head" aria-expanded={isOpen} onClick={() => setOpenCat(isOpen ? null : c.id)}>
              <Icon name={c.icon} size={40} />
              <span>{getLang() === 'en' ? c.en : c.de}</span>
              <small>{items.length}</small>
            </button>
            {isOpen && <div class="tiles">{items.slice(0, 400).map(tile)}</div>}
          </div>
        );
      })}
    </div>
  );
}

export { catalogItem };

/** Archivierte Listen in der Listenauswahl: erst auf Wunsch laden, zurückholen mit einem Tipp. */
function ArchivedLists() {
  const [open, setOpen] = useState(false);
  const [lists, setLists] = useState<ListSummary[] | null>(null);
  const en = getLang() === 'en';
  useEffect(() => { get<{ lists: ListSummary[] }>('/api/lists?archived=1').then((r) => setLists(r.lists)).catch(() => setLists([])); }, []);
  if (!lists?.length) return null;
  return (
    <>
      <button type="button" class="line" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Glyph name="folder" size={24} /><span>{en ? 'Archived' : 'Archiviert'}<br /><small>{lists.length} {en ? (lists.length === 1 ? 'list' : 'lists') : (lists.length === 1 ? 'Liste' : 'Listen')}</small></span><Glyph name={open ? 'up' : 'down'} size={18} />
      </button>
      {open && lists.map((l) => (
        <div key={l.id} class="line">
          <Icon name={l.icon} size={40} />
          <span>{l.name}</span>
          <button type="button" class="link" onClick={async () => {
            try { await updateList(l.id, { archived: false }); await refreshLists(); setLists(lists.filter((x) => x.id !== l.id)); } catch (e) { errorToast(e); }
          }}>{en ? 'Restore' : 'Zurückholen'}</button>
        </div>
      ))}
    </>
  );
}
