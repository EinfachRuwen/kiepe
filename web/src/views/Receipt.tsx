// Kassenbon scannen: Foto -> Positionen -> Zuordnung prüfen -> übernehmen. Texte lokal (de/en).
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import './receipt.css';
import { errorToast, getMatcher, refreshList, toast, useStore, type ListDetail } from '../store';
import { get, post } from '../api';
import { getLang } from '../i18n';
import { formatMoney } from '../lib/device';
import { normalize } from '../../../shared/normalize';
import { prepareImage } from '../recipes/image';
import { refreshKnownPrices } from '../lib/prices';
import { Button, Glyph, Sheet, Spinner } from '../ui';

const de = {
  title: 'Kassenbon', link: 'Kassenbon fotografieren', hint: 'Foto vom Bon: Kiepe liest die Positionen, hakt Gekauftes ab und merkt sich die Preise.',
  camera: 'Foto aufnehmen', file: 'Aus Fotos wählen', reading: 'Bon wird gelesen …', total: 'Summe', bon: 'laut Bon {sum}', apply: 'Übernehmen', again: 'Anderes Foto',
  unsure: 'unsicher', none: 'nicht zugeordnet', change: 'Zuordnung ändern', search: 'Artikel suchen', noMatch: 'Nur Preis speichern', onList: 'auf der Liste',
  done: '{n} abgehakt, {p} Preise gespeichert', bad: 'Das Foto konnte nicht gelesen werden.', prices: 'Preise', pItem: 'Artikel', pLast: 'Letzter Preis', pChange: 'Seit {d} Tagen',
  pHint: 'Aus gescannten Kassenbons. Prozent gegenüber dem ersten Preis im Zeitraum.', include: 'Position übernehmen', dupe: 'Diesen Bon gibt es schon, er wurde nicht doppelt gezählt.',
  pairT: 'Gehört das zusammen?', pairHint: 'Diese Einträge sind noch offen, diese Produkte vom Bon hatten keinen. Was davon ist dasselbe? Kiepe merkt es sich für die nächsten Bons.',
  pairNone: 'nichts davon', pairSave: 'Merken und abhaken', pairSkip: 'Überspringen', pairDone: '{n} abgehakt und gemerkt',
};
const en: typeof de = {
  title: 'Receipt', link: 'Photograph receipt', hint: 'Photo of the receipt: Kiepe reads the lines, checks off what you bought and remembers the prices.',
  camera: 'Take photo', file: 'Choose from photos', reading: 'Reading receipt …', total: 'Total', bon: 'on receipt {sum}', apply: 'Apply', again: 'Other photo',
  unsure: 'unsure', none: 'not matched', change: 'Change match', search: 'Search items', noMatch: 'Save price only', onList: 'on the list',
  done: '{n} checked off, {p} prices saved', bad: 'The photo could not be read.', prices: 'Prices', pItem: 'Item', pLast: 'Last price', pChange: 'Last {d} days',
  pHint: 'From scanned receipts. Percent compared with the first price in the period.', include: 'Include line', dupe: 'This receipt was already added and was not counted twice.',
  pairT: 'Does this belong together?', pairHint: 'These items are still open and these products from the receipt had none. Which are the same? Kiepe remembers it for the next receipts.',
  pairNone: 'none of these', pairSave: 'Remember and check off', pairSkip: 'Skip', pairDone: '{n} checked off and remembered',
};
type K = keyof typeof de;
const rt = (k: K, v?: Record<string, string | number>) => { let s: string = (getLang() === 'en' ? en : de)[k]; for (const [a, b] of Object.entries(v ?? {})) s = s.replaceAll(`{${a}}`, String(b)); return s; };

let aiOn: boolean | null = null;
/** Ist Workers AI eingerichtet? Ohne KI bleiben die Einstiege versteckt. */
export function useAiEnabled(): boolean {
  const [on, setOn] = useState(aiOn === true);
  useEffect(() => { if (aiOn === null) void get<{ enabled: boolean }>('/api/ai').then((r) => { aiOn = !!r.enabled; setOn(aiOn); }).catch(() => { aiOn = false; }); }, []);
  return on;
}

interface Match { itemId?: string; name: string; confidence: number }
interface Line { text: string; priceCents: number; quantity?: number | null; match: Match | null; on: boolean; picked?: boolean }
interface Leftovers { items: Array<{ id: string; name: string }>; products: Array<{ id: string; name: string; priceCents: number }> }
interface Read { lines: Array<Omit<Line, 'on'>>; total: number; store: string; date: string | null }
const toDataUrl = (b: Blob) => new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = rej; r.readAsDataURL(b); });
const UNSURE = 0.8;

/** Textlink bzw. Zeile, die den Kassenbon-Dialog öffnet. Ohne Workers AI wird nichts gezeigt. */
export function ReceiptEntry({ listId, variant, onOpen }: { listId: string; variant: 'link' | 'line'; onOpen?: () => void }) {
  const on = useAiEnabled();
  const [open, setOpen] = useState(false);
  if (!on) return null;
  const go = () => { onOpen?.(); setOpen(true); };
  return (
    <>
      {variant === 'link'
        ? <button type="button" class="rc-link" onClick={go}>{rt('link')}</button>
        : <button type="button" class="line" onClick={go}><Glyph name="camera" size={24} /><span>{rt('link')}</span><Glyph name="forward" size={18} /></button>}
      <ReceiptSheet open={open} listId={listId} onClose={() => setOpen(false)} />
    </>
  );
}

export function ReceiptSheet({ open, listId, onClose }: { open: boolean; listId: string; onClose: () => void }) {
  const detail = useStore((s) => s.details[listId]);
  const [phase, setPhase] = useState<'pick' | 'busy' | 'review' | 'pair'>('pick');
  const [rest, setRest] = useState<Leftovers | null>(null);
  const [read, setRead] = useState<Read | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [edit, setEdit] = useState(-1);
  const [busy, setBusy] = useState(false);
  const [photo, setPhoto] = useState<string | null>(null);
  const cam = useRef<HTMLInputElement>(null);
  const pick = useRef<HTMLInputElement>(null);
  useEffect(() => { if (open) { setPhase('pick'); setRead(null); setLines([]); setEdit(-1); setRest(null); } }, [open]);

  const scan = async (file: File | undefined) => {
    if (!file) return;
    setPhase('busy');
    try {
      const small = await prepareImage(file, 1800);
      if (!small) throw new Error(rt('bad'));
      const image = await toDataUrl(small);
      setPhoto(image);
      const r = await post<Read>(`/api/lists/${listId}/receipt`, { image, ...(detail?.list.store ? { storeId: detail.list.store.id } : {}) });
      setRead(r);
      setLines(r.lines.map((l) => ({ ...l, on: !!l.match })));
      setPhase('review');
    } catch (e) { errorToast(e); setPhase('pick'); }
  };

  const sum = lines.reduce((s, l) => s + (l.on ? l.priceCents : 0), 0);
  const money = (c: number) => formatMoney(c, 'EUR', getLang());
  const apply = async () => {
    setBusy(true);
    try {
      const chosen = lines.filter((l) => l.on);
      // raw/product: der Bon-Text bleibt das Produkt; ein selbst gewählter Katalog-Artikel ist dein Wort dafür
      const r = await post<{ checked: number; saved: number; duplicate?: boolean; leftovers?: Leftovers }>(`/api/lists/${listId}/receipt/apply`, {
        lines: chosen.map((l) => ({
          ...(l.match?.itemId ? { itemId: l.match.itemId } : {}), name: l.match?.name ?? l.text, priceCents: l.priceCents, check: true, ...(l.quantity ? { quantity: l.quantity } : {}),
          raw: l.text, product: l.text, ...(l.picked && l.match && !l.match.itemId ? { article: l.match.name } : {}),
        })),
        ...(detail?.list.store ? { storeId: detail.list.store.id } : {}), ...(read?.date ? { date: read.date } : {}),
        ...(photo ? { file: photo } : {}), // Original in die Bon-Ablage
      });
      await refreshList(listId).catch(() => undefined);
      refreshKnownPrices();
      toast(r.duplicate ? rt('dupe') : rt('done', { n: r.checked, p: r.saved }));
      if (!r.duplicate && r.leftovers?.items.length && r.leftovers.products.length) { setRest(r.leftovers); setPhase('pair'); }
      else onClose();
    } catch (e) { errorToast(e); } finally { setBusy(false); }
  };
  const setLine = (i: number, patch: Partial<Line>) => setLines(lines.map((l, j) => (j === i ? { ...l, ...patch } : l)));

  return (
    <Sheet open={open} onClose={onClose} title={rt('title')} wide>
      <div class="rc">
        {phase === 'pick' && (
          <div class="rc-pick">
            <p>{rt('hint')}</p>
            <Button variant="primary" onClick={() => cam.current?.click()}><Glyph name="camera" size={20} /> {rt('camera')}</Button>
            <Button variant="quiet" onClick={() => pick.current?.click()}>{rt('file')}</Button>
            <input ref={cam} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { void scan((e.target as HTMLInputElement).files?.[0]); (e.target as HTMLInputElement).value = ''; }} />
            <input ref={pick} type="file" accept="image/*" hidden onChange={(e) => { void scan((e.target as HTMLInputElement).files?.[0]); (e.target as HTMLInputElement).value = ''; }} />
          </div>
        )}
        {phase === 'busy' && <div class="rc-busy" role="status"><Spinner /><span>{rt('reading')}</span></div>}
        {phase === 'review' && read && (
          <>
            {(read.store || read.date) && <div class="rc-meta"><span>{read.store}</span><span>{read.date ? new Date(`${read.date}T12:00:00`).toLocaleDateString(getLang()) : ''}</span></div>}
            <ul class="rc-list">
              {lines.map((l, i) => {
                const unsure = !!l.match && l.match.confidence < UNSURE;
                return (
                  <li key={i} class={`rc-row ${unsure || !l.match ? 'is-unsure' : ''} ${l.on ? '' : 'is-off'}`}>
                    <button type="button" class="rc-check" aria-pressed={l.on} aria-label={`${rt('include')}: ${l.text}`} onClick={() => setLine(i, { on: !l.on })}><span>{l.on && <Glyph name="check" size={16} />}</span></button>
                    <button type="button" class="rc-text" aria-label={`${rt('change')}: ${l.text}`} aria-expanded={edit === i} onClick={() => setEdit(edit === i ? -1 : i)}>
                      <b>{l.match?.name ?? l.text}</b>
                      <small>{l.match ? `${l.text}${unsure ? ` · ${rt('unsure')}` : ''}` : rt('none')}</small>
                    </button>
                    <span class="rc-price">{money(l.priceCents)}</span>
                    {edit === i && <MatchEditor detail={detail} onPick={(m) => { setLine(i, { match: m, on: !!m, picked: true }); setEdit(-1); }} />}
                  </li>
                );
              })}
            </ul>
            <div class="rc-sum"><span>{rt('total')}{read.total ? <small class="muted"> · {rt('bon', { sum: money(read.total) })}</small> : null}</span><strong>{money(sum)}</strong></div>
            <div class="sheet-actions split">
              <Button variant="quiet" onClick={() => setPhase('pick')}>{rt('again')}</Button>
              <Button variant="primary" disabled={busy || !lines.some((l) => l.on)} onClick={() => void apply()}>{rt('apply')}</Button>
            </div>
          </>
        )}
        {phase === 'pair' && rest && <Pairing listId={listId} rest={rest} onDone={onClose} />}
      </div>
    </Sheet>
  );
}

/** Nach dem Bon: offene Einträge und Produkte ohne Wort einander zuordnen („Aufschnitt“ = „Veg. Spicker Grillgemüse“). */
function Pairing({ listId, rest, onDone }: { listId: string; rest: Leftovers; onDone: () => void }) {
  // Vorschlag: der Eintrag, dessen Name im Produktnamen vorkommt (oder umgekehrt), sonst nichts
  const guess = (p: { name: string }) => {
    const pn = normalize(p.name);
    const hit = rest.items.filter((i) => { const n = normalize(i.name); return n.length >= 3 && (pn.includes(n) || n.includes(pn)); });
    return hit.length === 1 ? hit[0].id : '';
  };
  const [pick, setPick] = useState<Record<string, string>>(() => Object.fromEntries(rest.products.map((p) => [p.id, guess(p)])));
  const [busy, setBusy] = useState(false);
  const pairs = Object.entries(pick).filter(([, itemId]) => itemId).map(([productId, itemId]) => ({ productId, itemId }));
  const save = async () => {
    setBusy(true);
    try {
      const r = await post<{ checked: number }>(`/api/lists/${listId}/pairs`, { pairs });
      await refreshList(listId).catch(() => undefined);
      refreshKnownPrices();
      toast(rt('pairDone', { n: r.checked }));
      onDone();
    } catch (e) { errorToast(e); setBusy(false); }
  };
  const money = (c: number) => formatMoney(c, 'EUR', getLang());
  return (
    <div class="rc-pair">
      <h3>{rt('pairT')}</h3>
      <p class="muted">{rt('pairHint')}</p>
      <ul class="rc-list">
        {rest.products.map((p) => (
          <li key={p.id} class="rc-pairrow">
            <span class="rc-text"><b>{p.name}</b><small>{money(p.priceCents)}</small></span>
            <select class="input" value={pick[p.id] ?? ''} aria-label={p.name} onChange={(e) => setPick({ ...pick, [p.id]: (e.target as HTMLSelectElement).value })}>
              <option value="">{rt('pairNone')}</option>
              {rest.items.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
            </select>
          </li>
        ))}
      </ul>
      <div class="sheet-actions split">
        <Button variant="quiet" onClick={onDone}>{rt('pairSkip')}</Button>
        <Button variant="primary" disabled={busy || !pairs.length} onClick={() => void save()}>{rt('pairSave')}</Button>
      </div>
    </div>
  );
}

/** Zuordnung ändern: Artikel der Liste und Katalog durchsuchen. */
function MatchEditor({ detail, onPick }: { detail: ListDetail | undefined; onPick: (m: Match | null) => void }) {
  const [q, setQ] = useState('');
  const items: Array<{ id: string; name: string; status: string }> = detail?.items ?? [];
  const results = useMemo(() => {
    const n = normalize(q);
    const own = items.filter((i) => !n || normalize(i.name).includes(n)).sort((a, b) => (a.status === b.status ? 0 : a.status === 'open' ? -1 : 1)).slice(0, 6)
      .map((i) => ({ key: `i${i.id}`, m: { itemId: i.id, name: i.name, confidence: 1 } as Match, hint: rt('onList') }));
    const cat = n ? getMatcher().search(q, 4).filter((r) => !own.some((o) => normalize(o.m.name) === normalize(r.item.de))).map((r) => ({ key: `c${r.item.id}`, m: { name: r.item.de, confidence: 1 } as Match, hint: '' })) : [];
    return [...own, ...cat];
  }, [q, items.length]);
  return (
    <div class="rc-edit">
      <input class="input" type="search" placeholder={rt('search')} aria-label={rt('search')} value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)} />
      <ul>
        {results.map((r) => <li key={r.key}><button type="button" onClick={() => onPick(r.m)}>{r.m.name}{r.hint ? <small class="muted"> · {r.hint}</small> : null}</button></li>)}
        <li><button type="button" onClick={() => onPick(null)}>{rt('noMatch')}</button></li>
      </ul>
    </div>
  );
}

