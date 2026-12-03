// Einstieg in drei Schritten (docs/konzept/KONZEPT.md §14): Name, Haushalt, erste Liste.
// Raum „Tisch“, ein Schritt pro Bildschirm, eine Primäraktion, jeder Schritt überspringbar.
import { useEffect, useRef, useState } from 'preact/hooks';
import './onboarding.css';
import { get, patch, post } from '../api';
import { addItems, applyUser, createList, entryToInput, errorToast, getMatcher, getState, itemLabel, refreshList, removeItem, setState, setStatus, toast, useStore, type Item } from '../store';
import { parseEntry } from '../../../shared/parser';
import { normalize } from '../../../shared/normalize';
import { Button, ItemPic, copyText } from '../ui';
import { Qr } from '../recipes/share';
import { ix } from '../lib/introText';
import { STARTER_ITEMS, markOnboarded } from '../lib/hints';
import { safeSet } from '../lib/storage';

interface H { id: string; name: string }
type Choice = '' | 'alone' | 'with' | 'later';

export function Onboarding({ onDone }: { onDone: () => void }) {
  const me = useStore((s) => s.me)!;
  const [step, setStep] = useState(1);
  const finish = () => { markOnboarded(me.id); onDone(); };
  const next = () => setStep((s) => s + 1);
  return (
    <div class="onb">
      <header class="onb-head">
        <p class="onb-n" aria-live="polite">{ix('ob.of', { n: step })}</p>
        {step < 3 && <button type="button" class="onb-skip" onClick={next}>{ix('ob.skip')}</button>}
      </header>
      <main class="onb-body" key={step}>
        {step === 1 && <NameStep onNext={next} />}
        {step === 2 && <HouseholdStep onNext={next} />}
        {step === 3 && <ListStep onDone={finish} />}
      </main>
    </div>
  );
}

function NameStep({ onNext }: { onNext: () => void }) {
  const me = useStore((s) => s.me)!;
  const [name, setName] = useState(me.name);
  const [busy, setBusy] = useState(false);
  const go = async () => {
    const v = name.trim();
    if (v && v !== me.name) {
      setBusy(true);
      try {
        await patch('/api/me', { name: v });
        const u = { ...getState().me!, name: v };
        applyUser(u); setState({ me: u }); safeSet('kiepe.me', JSON.stringify(u));
      } catch (e) { errorToast(e); setBusy(false); return; }
    }
    onNext();
  };
  return (
    <form class="onb-step" onSubmit={(e) => { e.preventDefault(); void go(); }}>
      <h1>{ix('ob.name.h')}</h1>
      <p class="onb-sub">{ix('ob.name.sub')}</p>
      <input class="input onb-input" value={name} maxLength={60} autoComplete="name" aria-label={ix('ob.name.label')} onInput={(e) => setName((e.target as HTMLInputElement).value)} />
      <Button variant="primary" type="submit" disabled={busy || !name.trim()}>{ix('ob.next')}</Button>
    </form>
  );
}

function HouseholdStep({ onNext }: { onNext: () => void }) {
  const me = useStore((s) => s.me)!;
  const [choice, setChoice] = useState<Choice>('');
  const [link, setLink] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const pick = async (c: Choice) => {
    if (c !== 'with') { onNext(); return; }
    setChoice(c); setBusy(true);
    try {
      let h = (await get<{ household: H | null }>('/api/household')).household;
      if (!h) {
        const r = await post<{ id: string }>('/api/household', { name: ix('ob.house.name', { n: me.name }) });
        h = { id: r.id, name: '' };
      }
      const r = await post<{ url: string }>('/api/household/invite', {});
      setLink(r.url);
    } catch (e) { errorToast(e); setChoice(''); } finally { setBusy(false); }
  };
  if (choice === 'with' && link) {
    return (
      <div class="onb-step">
        <h1>{ix('ob.house.with')}</h1>
        <p class="onb-sub">{ix('ob.house.link')}</p>
        <div class="onb-qr"><Qr text={link} size={160} /></div>
        <input class="input" readOnly value={link} aria-label={ix('ob.house.linkLabel')} onFocus={(e) => (e.target as HTMLInputElement).select()} />
        <button type="button" class="onb-link" onClick={async () => toast((await copyText(link)) ? ix('ob.house.copied') : link)}>{ix('ob.house.copy')}</button>
        <Button variant="primary" onClick={onNext}>{ix('ob.next')}</Button>
      </div>
    );
  }
  const opts: Array<[Choice, string, string]> = [['alone', 'ob.house.alone', 'ob.house.aloneSub'], ['with', 'ob.house.with', 'ob.house.withSub'], ['later', 'ob.house.later', 'ob.house.laterSub']];
  return (
    <div class="onb-step">
      <h1>{ix('ob.house.h')}</h1>
      <div class="onb-opts">
        {opts.map(([c, k, sub]) => (
          <button type="button" class="onb-opt" key={c} disabled={busy} onClick={() => void pick(c)}>
            <b>{ix(k as 'ob.house.alone')}</b><small>{ix(sub as 'ob.house.aloneSub')}</small>
          </button>
        ))}
      </div>
    </div>
  );
}

/** Standardliste des Kontos: gemerkte, sonst erste Einkaufsliste, sonst neu. */
async function targetList(): Promise<string> {
  const s = getState();
  const id = s.lists.find((l) => l.id === s.me?.default_list_id)?.id ?? s.lists.find((l) => l.kind === 'shopping')?.id;
  return id ?? createList(ix('ob.list.h'), 'shopping');
}

function ListStep({ onDone }: { onDone: () => void }) {
  const [listId, setListId] = useState<string | null>(null);
  const detail = useStore((s) => (listId ? s.details[listId] : undefined));
  const started = useRef(false);
  const addedRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void (async () => {
      try {
        const id = await targetList();
        await refreshList(id);
        // Steht ein Artikel schon auf der Liste (Einstieg erneut gezeigt), bleibt er unberührt: nur Fehlende anlegen
        const have = new Set((getState().details[id]?.items ?? []).map((i) => normalize(i.name)));
        const missing = STARTER_ITEMS.filter((n) => !have.has(normalize(n)));
        addedRef.current = new Set(missing.map((n) => normalize(n)));
        if (missing.length) await addItems(id, missing.map((n) => entryToInput(parseEntry(n, getMatcher()))));
        setListId(id);
      } catch (e) { errorToast(e); }
    })();
  }, []);
  const mine = (detail?.items ?? []).filter((i) => (STARTER_ITEMS as readonly string[]).some((n) => normalize(n) === normalize(i.name)));
  const rows: Array<Item | string> = STARTER_ITEMS.map((n) => mine.find((i) => normalize(i.name) === normalize(n)) ?? n);
  const without = async () => {
    if (listId) for (const i of mine.filter((x) => addedRef.current.has(normalize(x.name)))) await removeItem(listId, i.id, { record: false }).catch(() => undefined);
    onDone();
  };
  return (
    <div class="onb-step">
      <h1>{ix('ob.list.h')}</h1>
      <p class="onb-sub">{ix('ob.list.sub')}</p>
      <ul class="onb-items">
        {rows.map((r) => typeof r === 'string'
          ? <li key={r}><button type="button" class="onb-row" disabled><ItemPic item={{ name: r, icon: getMatcher().guessIcon(r), catalogId: null }} size={48} /><span class="row-name"><span class="t">{r}</span></span></button></li>
          : (
            <li key={r.id} class={r.status === 'done' ? 'is-done' : ''}>
              <button type="button" class="onb-row" aria-pressed={r.status === 'done'} onClick={() => { navigator.vibrate?.(8); void setStatus(listId!, r, r.status === 'done' ? 'open' : 'done').catch(errorToast); }}>
                <ItemPic item={r} size={48} /><span class="row-name"><span class="t">{itemLabel(r)}</span></span>
              </button>
            </li>
          ))}
      </ul>
      <Button variant="primary" onClick={onDone}>{ix('ob.list.done')}</Button>
      <button type="button" class="onb-link" onClick={() => void without()}>{ix('ob.list.without')}</button>
    </div>
  );
}
