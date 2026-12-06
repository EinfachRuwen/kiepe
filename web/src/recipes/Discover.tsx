// Entdecken: neue Rezepte aus abonnierten Blogs (RSS/Atom, ohne Feed über die Sitemap). Ein Tipp holt das Rezept über den Link-Import.
// Mit Suche, Blog- und Gruppenfiltern (Auswahl sichtbar), Sortierung, Zeitraum, „Neu“ und „In Kiepe“-Markierung, Ausblenden und Blog-Verwaltung.
import { useEffect, useMemo, useState } from 'preact/hooks';
import { Button, Field, Glyph, IconButton, Segmented, Sheet, Spinner, Switch, confirmDialog } from '../ui';
import { del, get, post } from '../api';
import { errorToast, toast } from '../store';
import { navigate } from '../router';
import { rt } from './i18n';
import { RecipeImage, lang } from './parts';
import { useLibrary } from './data';
import {
  CATEGORIES, DEFAULT_STATE, anyFilter, applyFilters, baseFilter, categoriesOf, isFresh, isSaved, normLink, pruneFeeds, sheetFilterCount, toggleFeed,
  type DItem, type DState, type Range, type Sort,
} from './discover-core';

interface Feed { id: string; url: string; title: string; error: string | null }
type Item = DItem;
interface Data { feeds: Feed[]; items: Item[] }

/** Blogs mit funktionierendem Feed als Starthilfe (alle frei erreichbar). */
const SUGGESTIONS: Array<{ name: string; url: string }> = [
  { name: 'Eat this!', url: 'https://www.eat-this.org/feed/' },
  { name: 'Emmi kocht einfach', url: 'https://emmikochteinfach.de/feed/' },
  { name: 'Küchengötter', url: 'https://www.kuechengoetter.de/rezepte.rss' },
  { name: 'essen & trinken', url: 'https://www.essen-und-trinken.de/feed/rss/' },
  { name: 'Kitchen Stories', url: 'https://www.kitchenstories.com/de/rss' },
  { name: 'Backen macht glücklich', url: 'https://www.backenmachtgluecklich.de/feed' },
  { name: 'Malteskitchen', url: 'https://www.malteskitchen.de/feed/' },
  { name: 'smitten kitchen', url: 'https://smittenkitchen.com/feed/' },
];

const host = (u: string) => { try { return new URL(u.replace(/#.*$/, '')).hostname.replace(/^www\./, ''); } catch { return u; } };
const PAGE = 24;

// ---------- gemerkte Einstellungen (nur auf diesem Gerät) ----------
const K_STATE = 'kiepe.discover.state', K_DISMISSED = 'kiepe.discover.dismissed', K_SEEN = 'kiepe.discover.seen', K_VIEW = 'kiepe.discover.view';
const readJson = <T,>(k: string, fallback: T): T => { try { const v = localStorage.getItem(k); return v ? (JSON.parse(v) as T) : fallback; } catch { return fallback; } };
const writeJson = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* Speicher voll oder gesperrt: egal */ } };

const SORTS: Sort[] = ['new', 'old', 'title', 'blog'];
const RANGES: Range[] = ['all', '7', '30'];
function loadState(): DState {
  const s = readJson<Partial<DState>>(K_STATE, {});
  return {
    ...DEFAULT_STATE,
    feeds: Array.isArray(s.feeds) ? s.feeds.filter((x): x is string => typeof x === 'string') : [],
    cat: typeof s.cat === 'string' && CATEGORIES.some((c) => c.id === s.cat) ? s.cat : null,
    range: RANGES.includes(s.range as Range) ? (s.range as Range) : 'all',
    imageOnly: s.imageOnly === true, onlyNew: false, hideSaved: s.hideSaved === true,
    hideWords: typeof s.hideWords === 'string' ? s.hideWords.slice(0, 300) : '',
    sort: SORTS.includes(s.sort as Sort) ? (s.sort as Sort) : 'new',
    q: kept.q,
  };
}
/** Suchtext bleibt beim Zurückkommen vom Import erhalten (solange die App offen ist). */
const kept = { q: '' };
/** „Neu“ gilt gegenüber dem letzten Besuch; innerhalb einer Sitzung bleibt der Stand gleich. */
let sinceSession: number | null = null;

export function Discover() {
  const [data, setData] = useState<Data | null>(null);
  const [loading, setLoading] = useState(true);
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [st, setSt] = useState<DState>(loadState);
  const [view, setView] = useState<'grid' | 'list'>(() => (readJson<string>(K_VIEW, 'grid') === 'list' ? 'list' : 'grid'));
  const [sheet, setSheet] = useState<null | 'filter' | 'blogs'>(null);
  const [shown, setShown] = useState(PAGE);
  const [dismissed, setDismissed] = useState<string[]>(() => readJson<string[]>(K_DISMISSED, []));
  const [showDismissed, setShowDismissed] = useState(false);
  const lib = useLibrary();
  const [since] = useState(() => {
    if (sinceSession === null) sinceSession = readJson<number>(K_SEEN, Date.now() - 2 * 864e5);
    return sinceSession;
  });

  const patch = (p: Partial<DState>) => { setSt((s) => ({ ...s, ...p })); setShown(PAGE); };
  useEffect(() => { kept.q = st.q; const { q: _q, onlyNew: _n, ...rest } = st; writeJson(K_STATE, rest); }, [st]);
  useEffect(() => { writeJson(K_VIEW, view); }, [view]);
  useEffect(() => { writeJson(K_DISMISSED, dismissed.slice(-500)); }, [dismissed]);

  const load = async () => {
    setLoading(true);
    try {
      const d = await get<Data>('/api/recipe-feeds');
      setData(d);
      setSt((s) => (s.feeds.length ? { ...s, feeds: pruneFeeds(s.feeds, d.feeds.map((f) => f.id)) } : s));
      writeJson(K_SEEN, Date.now());
    } catch (e) { errorToast(e); } finally { setLoading(false); }
  };
  useEffect(() => { void load(); }, []);
  const add = async (raw: string) => {
    const u = raw.trim();
    if (!u) return;
    setBusy(u);
    try {
      const r = await post<{ title: string; existing?: boolean }>('/api/recipe-feeds', { url: u });
      toast(rt(r.existing ? 'discover.already' : 'discover.added', { t: r.title }));
      setUrl('');
      await load();
    } catch (err) { errorToast(err); } finally { setBusy(null); }
  };
  const remove = async (f: Feed) => {
    if (!confirmDialog(rt('discover.removeAsk', { t: f.title || host(f.url) }))) return;
    try { await del(`/api/recipe-feeds/${f.id}`); } catch (e) { errorToast(e); return; }
    setSt((s) => ({ ...s, feeds: s.feeds.filter((x) => x !== f.id) }));
    await load();
  };

  // schon in Kiepe gespeicherte Rezepte (Quelladresse) erkennen
  const savedMap = useMemo(() => {
    const m = new Map<string, string>();
    for (const r of lib?.recipes ?? []) if (r.sourceUrl) m.set(normLink(r.sourceUrl), r.id);
    return m;
  }, [lib]);
  const ctx = useMemo(() => ({ now: Date.now(), saved: new Set(savedMap.keys()), dismissed: new Set(dismissed), since, showDismissed }), [savedMap, dismissed, since, showDismissed, data]);

  const all = data?.items ?? [];
  const base = useMemo(() => baseFilter(all, st, ctx), [all, st, ctx]);
  const result = useMemo(() => applyFilters(all, st, ctx), [all, st, ctx]);
  const feedCount = (id: string) => base.filter((i) => i.feedId === id && (!st.cat || categoriesOf(i.title).includes(st.cat))).length;
  const catCount = (id: string) => base.filter((i) => (!st.feeds.length || (!!i.feedId && st.feeds.includes(i.feedId))) && categoriesOf(i.title).includes(id)).length;
  const cats = CATEGORIES.filter((c) => catCount(c.id) > 0 || st.cat === c.id);
  const dismissedHere = all.filter((i) => ctx.dismissed.has(normLink(i.link))).length;
  const hasFeeds = !!data && data.feeds.length > 0;
  const subscribed = new Set((data?.feeds ?? []).map((f) => host(f.url)));
  const suggestions = SUGGESTIONS.filter((s) => !subscribed.has(host(s.url)));
  const filtered = anyFilter(st);
  const reset = () => { setSt({ ...DEFAULT_STATE }); setShown(PAGE); };
  const fmt = (d: number) => new Date(d).toLocaleDateString(lang(), { day: 'numeric', month: 'short' });
  const open = (i: Item) => {
    const own = savedMap.get(normLink(i.link));
    navigate(own ? `/recipes/${own}` : `/recipes/import?url=${encodeURIComponent(i.link)}`);
  };
  const hide = (i: Item) => { setDismissed((d) => [...d, normLink(i.link)]); toast(rt('discover.hidden'), { label: rt('discover.undo'), run: () => setDismissed((d) => d.filter((x) => x !== normLink(i.link))) }); };

  const addForm = (
    <form class="r-url-form" onSubmit={(e) => { e.preventDefault(); void add(url); }}>
      <label class="r-search r-url"><Glyph name="globe" size={18} /><input type="text" inputMode="url" autoCapitalize="off" autoCorrect="off" spellcheck={false} required value={url} placeholder={rt('discover.urlPh')} aria-label={rt('discover.urlPh')} onInput={(e) => setUrl((e.target as HTMLInputElement).value)} /></label>
      <Button variant="primary" type="submit" disabled={!!busy}>{busy === url.trim() && busy ? rt('discover.searching') : rt('discover.add')}</Button>
    </form>
  );
  const suggest = suggestions.length > 0 && (
    <section class="r-discover-suggest">
      <h2 class="r-sec-title">{rt('discover.suggest')}</h2>
      <div class="r-tagbar">
        {suggestions.map((s) => (
          <button type="button" class="r-tag" disabled={!!busy} onClick={() => void add(s.url)}>
            <Glyph name="plus" size={12} />{s.name}{busy === s.url ? ' …' : ''}
          </button>
        ))}
      </div>
    </section>
  );

  return (
    <div class="page r-library r-discover">
      <header class="r-lib-head">
        <div class="r-lib-title"><IconButton icon="back" label={rt('common.back')} onClick={() => navigate('/recipes')} /><h1 class="grow">{rt('discover.title')}</h1>
          {hasFeeds && <IconButton icon="history" label={rt('discover.reload')} onClick={() => void load()} />}
          <IconButton icon="gear" label={rt('discover.manage')} onClick={() => setSheet('blogs')} />
        </div>
      </header>

      {data && !hasFeeds ? (
        <>
          <p class="hint">{rt('discover.hint')}</p>
          {addForm}
          {suggest}
          <p class="muted">{rt('discover.empty')}</p>
        </>
      ) : (
        <>
          <label class="r-search">
            <Glyph name="search" size={18} />
            <input type="search" value={st.q} placeholder={rt('discover.searchPh')} aria-label={rt('discover.searchLabel')} enterKeyHint="search"
              onInput={(e) => patch({ q: (e.target as HTMLInputElement).value })} />
            {st.q && <button type="button" class="r-search-x" aria-label={rt('discover.clearSearch')} onClick={() => patch({ q: '' })}><Glyph name="close" size={16} /></button>}
          </label>

          {hasFeeds && (
            <div class="r-chips" role="group" aria-label={rt('discover.feeds')}>
              <button type="button" class={`r-chip${!st.feeds.length ? ' is-on' : ''}`} aria-pressed={!st.feeds.length} onClick={() => patch({ feeds: [] })}>
                {!st.feeds.length && <Glyph name="check" size={14} />}{rt('discover.allBlogs')}
              </button>
              {data!.feeds.map((f) => {
                const on = st.feeds.includes(f.id);
                return (
                  <button type="button" class={`r-chip${on ? ' is-on' : ''}${f.error ? ' is-broken' : ''}`} aria-pressed={on} title={f.error ?? f.url} onClick={() => patch({ feeds: toggleFeed(st.feeds, f.id) })}>
                    {on && <Glyph name="check" size={14} />}{f.error && <span aria-hidden="true">⚠︎</span>}
                    <span class="r-chip-label">{f.title || host(f.url)}</span><span class="r-chip-n">{feedCount(f.id)}</span>
                  </button>
                );
              })}
            </div>
          )}

          {cats.length > 0 && (
            <div class="r-chips" role="group" aria-label={rt('discover.cats')}>
              {cats.map((c) => {
                const on = st.cat === c.id;
                return (
                  <button type="button" class={`r-chip is-soft${on ? ' is-on' : ''}`} aria-pressed={on} onClick={() => patch({ cat: on ? null : c.id })}>
                    {on && <Glyph name="check" size={14} />}<span class="r-chip-label">{rt(`discover.cat.${c.id}` as any)}</span><span class="r-chip-n">{catCount(c.id)}</span>
                  </button>
                );
              })}
            </div>
          )}

          {data?.feeds.some((f) => f.error) && <p class="hint">{rt('discover.broken')}</p>}

          <div class="r-dbar" role="status" aria-live="polite">
            <span class="r-dcount">{data ? rt(result.length === 1 ? 'discover.countOne' : 'discover.count', { n: result.length, total: all.length }) : ''}</span>
            {filtered && <button type="button" class="r-linkbtn" onClick={reset}>{rt('discover.reset')}</button>}
            <span class="grow" />
            <IconButton icon={view === 'grid' ? 'rows' : 'grid'} label={rt(view === 'grid' ? 'discover.viewList' : 'discover.viewGrid')} onClick={() => setView(view === 'grid' ? 'list' : 'grid')} />
            <button type="button" class={`r-filterbtn${sheetFilterCount(st) ? ' is-on' : ''}`} aria-haspopup="dialog" onClick={() => setSheet('filter')}>
              <Glyph name="sort" size={16} />{rt('discover.filter')}{sheetFilterCount(st) > 0 && <span class="r-filter-n">{sheetFilterCount(st)}</span>}
            </button>
          </div>

          {!data && loading ? <Spinner /> : !result.length ? (
            loading ? <Spinner /> : (
              <div class="r-nothing">
                <p class="muted">{all.length && filtered ? rt('discover.noMatch') : rt('discover.nothing')}</p>
                {all.length > 0 && filtered && <Button onClick={reset}>{rt('discover.reset')}</Button>}
              </div>
            )
          ) : (
            <>
              <ul class={`r-grid${view === 'list' ? ' is-list' : ''}`}>
                {result.slice(0, shown).map((i) => {
                  const saved = isSaved(i, ctx), fresh = isFresh(i, ctx), gone = ctx.dismissed.has(normLink(i.link));
                  return (
                    <li class={`r-disc-item${gone ? ' is-gone' : ''}`} key={i.link}>
                      <a class="r-card" href={savedMap.get(normLink(i.link)) ? `/recipes/${savedMap.get(normLink(i.link))}` : `/recipes/import?url=${encodeURIComponent(i.link)}`} onClick={(e) => { e.preventDefault(); open(i); }}>
                        <span class="r-card-media"><RecipeImage src={i.image} title={i.title} />
                          {(fresh || saved) && <span class={`r-dbadge${saved ? ' is-saved' : ''}`}>{saved ? <><Glyph name="check" size={12} />{rt('discover.saved')}</> : rt('discover.new')}</span>}
                        </span>
                        <span class="r-card-body"><strong class="r-card-title">{i.title}</strong><span class="r-card-meta">{i.feed}{i.date ? ` · ${fmt(i.date)}` : ''}</span></span>
                      </a>
                      {gone
                        ? <button type="button" class="r-disc-x" aria-label={rt('discover.unhide')} title={rt('discover.unhide')} onClick={() => setDismissed((d) => d.filter((x) => x !== normLink(i.link)))}><Glyph name="undo" size={16} /></button>
                        : <button type="button" class="r-disc-x" aria-label={rt('discover.hide', { t: i.title })} title={rt('discover.hideShort')} onClick={() => hide(i)}><Glyph name="close" size={16} /></button>}
                    </li>
                  );
                })}
              </ul>
              {result.length > shown && <div class="r-more"><Button onClick={() => setShown(shown + PAGE)}>{rt('discover.more', { n: Math.min(PAGE, result.length - shown) })}</Button></div>}
            </>
          )}
        </>
      )}

      <Sheet open={sheet === 'filter'} onClose={() => setSheet(null)} title={rt('discover.filter')}>
        <div class="form">
          <Field label={rt('discover.sort')}>
            <select class="input r-sort" value={st.sort} onChange={(e) => patch({ sort: (e.target as HTMLSelectElement).value as Sort })}>
              {SORTS.map((s) => <option value={s}>{rt(`discover.sort.${s}` as any)}</option>)}
            </select>
          </Field>
          <Field label={rt('discover.range')}>
            <Segmented label={rt('discover.range')} value={st.range} onChange={(v) => patch({ range: v })} options={RANGES.map((r) => ({ value: r, label: rt(`discover.range.${r}` as any) }))} />
          </Field>
          <Switch checked={st.onlyNew} onChange={(v) => patch({ onlyNew: v })} label={rt('discover.onlyNew')} hint={rt('discover.onlyNewHint')} />
          <Switch checked={st.imageOnly} onChange={(v) => patch({ imageOnly: v })} label={rt('discover.imageOnly')} />
          <Switch checked={st.hideSaved} onChange={(v) => patch({ hideSaved: v })} label={rt('discover.hideSaved')} hint={rt('discover.hideSavedHint')} />
          <Field label={rt('discover.hideWords')} hint={rt('discover.hideWordsHint')}>
            <input class="input" type="text" value={st.hideWords} placeholder={rt('discover.hideWordsPh')} autoCapitalize="off" autoCorrect="off" spellcheck={false} onInput={(e) => patch({ hideWords: (e.target as HTMLInputElement).value })} />
          </Field>
          {dismissedHere > 0 && (
            <Switch checked={showDismissed} onChange={setShowDismissed} label={rt('discover.showHidden', { n: dismissedHere })} />
          )}
          {dismissed.length > 0 && <button type="button" class="r-linkbtn" onClick={() => { setDismissed([]); setShowDismissed(false); }}>{rt('discover.unhideAll', { n: dismissed.length })}</button>}
        </div>
        <div class="r-sheet-actions">
          <Button onClick={reset}>{rt('discover.reset')}</Button>
          <Button variant="primary" onClick={() => setSheet(null)}>{rt('discover.done', { n: result.length })}</Button>
        </div>
      </Sheet>

      <Sheet open={sheet === 'blogs'} onClose={() => setSheet(null)} title={rt('discover.manage')}>
        <p class="hint">{rt('discover.hint')}</p>
        {addForm}
        {hasFeeds && (
          <ul class="r-rows r-feedlist">
            {data!.feeds.map((f) => (
              <li class="r-row">
                <span class="grow">
                  <strong>{f.title || host(f.url)}</strong>
                  <span class="r-feed-sub">{f.error ? `⚠︎ ${f.error}` : `${host(f.url)} · ${rt('discover.recipesN', { n: all.filter((i) => i.feedId === f.id).length })}`}</span>
                </span>
                <IconButton icon="trash" label={rt('discover.remove', { t: f.title || host(f.url) })} onClick={() => void remove(f)} />
              </li>
            ))}
          </ul>
        )}
        {suggest}
      </Sheet>
    </div>
  );
}
