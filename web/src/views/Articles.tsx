// Meine Artikel: wie du Dinge aufschreibst („Wasser“, „Aufschnitt“) und welche Produkte vom Kassenbon dazugehören.
// Daraus kommen „Bald wieder nötig“, Preise und Statistik. Konzept: docs/konzept/ARTIKEL-UND-PRODUKTE.md.
// Oben der Eingang (Produkte ohne eigenes Wort), darunter der Wortschatz mit Umbenennen, Zusammenlegen und Lösen.
import { useEffect, useMemo, useState } from 'preact/hooks';
import './articles.css';
import { tx, type ArticlesKey as K } from '../lib/articlesText';
import { errorToast, toast } from '../store';
import { getLang } from '../i18n';
import { del, get, patch, post } from '../api';
import { formatMoney } from '../lib/device';
import { Button, Glyph, ItemPic, Sheet, Spinner, confirmDialog } from '../ui';

const money = (c: number | null | undefined) => (c == null ? '' : formatMoney(c, 'EUR', getLang()));

interface Inbox { id: string; name: string; store: string | null; purchases: number; lastAt: string; lastCents: number | null; suggestion: string | null }
interface Prod { id: string; name: string; store: string | null; source: string | null; purchases: number; lastCents: number | null }
interface Article { id: string; name: string; catalogId: string | null; icon: string | null; aliases: string[]; products: Prod[]; purchases: number }

export function Articles() {
  const [inbox, setInbox] = useState<Inbox[] | null>(null);
  const [arts, setArts] = useState<Article[] | null>(null);
  const [all, setAll] = useState(false);
  const [rev, setRev] = useState(0);
  const [ask, setAsk] = useState<Inbox[] | null>(null);
  const [selecting, setSelecting] = useState(false);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [q, setQ] = useState('');
  useEffect(() => {
    let live = true;
    Promise.all([get<{ products: Inbox[] }>(`/api/articles/inbox${all ? '?all=1' : ''}`), get<{ articles: Article[] }>('/api/articles')])
      .then(([i, a]) => { if (live) { setInbox(i.products); setArts(a.articles); } })
      .catch(errorToast);
    return () => { live = false; };
  }, [all, rev]);
  const reload = () => setRev((r) => r + 1);
  const shown = useMemo(() => {
    const n = q.trim().toLowerCase();
    if (!arts || !n) return arts ?? [];
    return arts.filter((a) => a.name.toLowerCase().includes(n) || a.aliases.some((x) => x.includes(n)) || a.products.some((p) => p.name.toLowerCase().includes(n)));
  }, [arts, q]);

  const toggle = (id: string) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const assigned = (ids: string[], word: string) => {
    setInbox((x) => x?.filter((p) => !ids.includes(p.id)) ?? null);
    setSel(new Set()); setSelecting(false); setAsk(null);
    toast(tx('saved', { w: word }));
    reload();
  };

  return (
    <div class="page ar-page">
      <header class="page-head"><h1 class="grow">{tx('title')}</h1></header>
      <p class="ar-intro">{tx('intro')}</p>

      <section class="st-card ar-card">
        <div class="ar-head">
          <h2>{tx('inbox')}{inbox?.length ? <span class="ar-count">{inbox.length}</span> : null}</h2>
          {inbox && inbox.length > 1 && <Button variant="quiet" onClick={() => { setSelecting(!selecting); setSel(new Set()); }}>{selecting ? tx('selectDone') : tx('select')}</Button>}
        </div>
        <p class="ar-hint">{tx('inboxHint')}</p>
        <label class="ar-check"><input type="checkbox" checked={all} onChange={(e) => setAll((e.target as HTMLInputElement).checked)} /> {tx('guesses')}</label>
        {!inbox ? <Spinner /> : !inbox.length ? <p class="ar-empty">{tx('inboxEmpty')}</p> : (
          <ul class="ar-inbox">
            {inbox.map((p) => (
              <li key={p.id}>
                <button type="button" class={`ar-prod ${sel.has(p.id) ? 'is-sel' : ''}`} aria-pressed={selecting ? sel.has(p.id) : undefined} onClick={() => (selecting ? toggle(p.id) : setAsk([p]))}>
                  {selecting && <span class="ar-box" aria-hidden="true">{sel.has(p.id) && <Glyph name="check" size={14} />}</span>}
                  <span class="grow">
                    <strong>{p.name}</strong>
                    <small>{[tx('times', { n: p.purchases }), p.store && tx('at', { s: p.store }), p.lastCents ? tx('last', { v: money(p.lastCents) }) : ''].filter(Boolean).join(' · ')}</small>
                    {p.suggestion && <small class="ar-guess">{tx('guessHint', { s: p.suggestion })}</small>}
                  </span>
                  {!selecting && <Glyph name="chevron" size={18} />}
                </button>
              </li>
            ))}
          </ul>
        )}
        {selecting && sel.size > 0 && (
          <div class="ar-bar"><Button variant="primary" onClick={() => setAsk(inbox!.filter((p) => sel.has(p.id)))}>{tx('assignSel', { n: sel.size })}</Button></div>
        )}
      </section>

      <section class="st-card ar-card">
        <div class="ar-head"><h2>{tx('words')}</h2></div>
        {arts && arts.length > 8 && (
          <label class="ar-search"><Glyph name="search" size={18} /><input class="input" type="search" placeholder={tx('search')} value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)} /></label>
        )}
        {!arts ? <Spinner /> : !arts.length ? <p class="ar-empty">{tx('none')}</p> : (
          <ul class="ar-words">{shown.map((a) => <Word key={a.id} a={a} all={arts} onChange={reload} />)}</ul>
        )}
      </section>

      {ask && <AskWord products={ask} words={arts?.map((a) => a.name) ?? []} onClose={() => setAsk(null)} onDone={assigned} />}
    </div>
  );
}

/** Sheet „Wie schreibst du das auf?“ mit Vorschlägen (Listen-Wörter, Katalog) und freiem Feld. */
function AskWord({ products, words, onClose, onDone }: { products: Inbox[]; words: string[]; onClose: () => void; onDone: (ids: string[], word: string) => void }) {
  const [word, setWord] = useState('');
  const [chips, setChips] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    const first = products[0];
    const own = products.map((p) => p.suggestion).filter((x): x is string => !!x);
    get<{ words: string[] }>(`/api/products/${encodeURIComponent(first.id)}/suggest`)
      .then((r) => { if (live) setChips([...new Set([...own, ...r.words])].slice(0, 8)); })
      .catch(() => { if (live) setChips(own); });
    return () => { live = false; };
  }, [products]);
  const save = async (w: string) => {
    const v = w.trim();
    if (!v || busy) return;
    setBusy(true);
    try {
      const ids = products.map((p) => p.id);
      await post('/api/products/assign', { productIds: ids, word: v });
      onDone(ids, v);
    } catch (e) { errorToast(e); setBusy(false); }
  };
  return (
    <Sheet open onClose={onClose} title={products.length > 1 ? tx('askMany', { n: products.length }) : tx('ask')}>
      <ul class="ar-asklist">{products.slice(0, 6).map((p) => <li key={p.id}>{p.name}{p.store ? <small> · {p.store}</small> : null}</li>)}{products.length > 6 && <li>…</li>}</ul>
      {chips.length > 0 && <div class="ar-chips">{chips.map((c) => <button type="button" key={c} class="ar-chip" disabled={busy} onClick={() => void save(c)}>{c}</button>)}</div>}
      <form class="ar-form" onSubmit={(e) => { e.preventDefault(); void save(word); }}>
        <label class="field"><span class="field-label">{tx('word')}</span>
          <input class="input" list="ar-wordlist" value={word} placeholder={tx('wordPh')} autoFocus onInput={(e) => setWord((e.target as HTMLInputElement).value)} maxLength={80} />
        </label>
        <datalist id="ar-wordlist">{words.map((w) => <option key={w} value={w} />)}</datalist>
        <div class="ar-actions">
          <Button variant="quiet" onClick={onClose}>{tx('skip')}</Button>
          <Button variant="primary" type="submit" disabled={!word.trim() || busy}>{tx('save')}</Button>
        </div>
      </form>
    </Sheet>
  );
}

/** Ein Wort mit seinen Produkten; aufklappbar mit Umbenennen, Zusammenlegen, Lösen, Löschen. */
function Word({ a, all, onChange }: { a: Article; all: Article[]; onChange: () => void }) {
  const [mode, setMode] = useState<'' | 'rename' | 'merge'>('');
  const [val, setVal] = useState(a.name);
  const [into, setInto] = useState('');
  const others = all.filter((x) => x.id !== a.id);
  const run = async (fn: () => Promise<unknown>, msg: K) => { try { await fn(); toast(tx(msg)); setMode(''); onChange(); } catch (e) { errorToast(e); } };
  const aliases = a.aliases.filter((x) => x !== a.name.toLowerCase()).slice(0, 4);
  return (
    <li>
      <details class="ar-word">
        <summary>
          <ItemPic item={{ name: a.name, icon: a.icon, catalogId: a.catalogId }} size={36} />
          <span class="grow"><strong>{a.name}</strong><small>{[tx('products', { n: a.products.length }), a.purchases ? tx('times', { n: a.purchases }) : ''].filter(Boolean).join(' · ')}</small></span>
          <Glyph name="chevron" size={18} />
        </summary>
        <div class="ar-body">
          {aliases.length > 0 && <p class="ar-hint">{tx('also', { a: aliases.join(', ') })}</p>}
          <ul class="ar-prods">
            {a.products.map((p) => (
              <li key={p.id}>
                <span class="grow">{p.name}<small>{[p.store, p.source ? tx(`src_${p.source}` as K) : '', p.purchases ? tx('times', { n: p.purchases }) : '', money(p.lastCents)].filter(Boolean).join(' · ')}</small></span>
                <button type="button" class="link" onClick={() => void run(() => del(`/api/products/${encodeURIComponent(p.id)}/article`), 'unlinked')}>{tx('unlink')}</button>
              </li>
            ))}
          </ul>
          {mode === 'rename' ? (
            <form class="ar-inline" onSubmit={(e) => { e.preventDefault(); if (val.trim()) void run(() => patch(`/api/articles/${a.id}`, { name: val.trim() }), 'renamed'); }}>
              <input class="input" value={val} placeholder={tx('renamePh')} maxLength={80} autoFocus onInput={(e) => setVal((e.target as HTMLInputElement).value)} />
              <Button variant="primary" type="submit" disabled={!val.trim()}>{tx('rename')}</Button>
              <Button variant="quiet" onClick={() => setMode('')}>{tx('cancel')}</Button>
            </form>
          ) : mode === 'merge' ? (
            <form class="ar-inline" onSubmit={(e) => { e.preventDefault(); if (into) void run(() => post(`/api/articles/${into}/merge`, { from: [a.id] }), 'merged'); }}>
              <select class="input" value={into} aria-label={tx('mergeInto')} onChange={(e) => setInto((e.target as HTMLSelectElement).value)}>
                <option value="">{tx('mergeInto')}</option>
                {others.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
              </select>
              <Button variant="primary" type="submit" disabled={!into}>{tx('merge').replace(' …', '')}</Button>
              <Button variant="quiet" onClick={() => setMode('')}>{tx('cancel')}</Button>
            </form>
          ) : (
            <div class="ar-tools">
              <Button variant="quiet" onClick={() => { setVal(a.name); setMode('rename'); }}>{tx('rename')}</Button>
              {others.length > 0 && <Button variant="quiet" onClick={() => setMode('merge')}>{tx('merge')}</Button>}
              <Button variant="quiet" class="ar-danger" onClick={() => { if (confirmDialog(tx('removeAsk', { w: a.name }))) void run(() => del(`/api/articles/${a.id}`), 'removed'); }}>{tx('remove')}</Button>
            </div>
          )}
        </div>
      </details>
    </li>
  );
}
