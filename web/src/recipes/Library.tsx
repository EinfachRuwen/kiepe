// Rezeptbibliothek als Bücherregal: Suche, Filter als Wörter, das nächste geplante Gericht breit, darunter Cover.
// Kochbücher, Ordner (auch intelligente), Tags, Sortierung und Mehrfachauswahl liegen hinter „Mehr“ und „Optionen“.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Button, Glyph, IconButton, Segmented, Sheet, Spinner, Switch, Field, confirmDialog, relTime } from '../ui';
import { navigate } from '../router';
import { del, get, patch, post } from '../api';
import { errorToast, toast, useStore } from '../store';
import { useIngredientImage } from '../lib/ingimg';
import { rt } from './i18n';
import { loadLibrary, recentlyViewed, removeLocal, useLibrary, usePrefs, type Folder, type Library, type Recipe } from './data';
import { RecipeImage, TagChip, lang, mins } from './parts';
import { isOld, isQuick, isVegetarian, type QuickFilter } from './filters';
import { ingredientIdFromUrl } from './mise-core';
import { matchQuery, matchRule, score, sortRecipes, tagCounts, type FolderRule, type SortMode } from '../../../shared/recipe/search';
import { totalTime } from '../../../shared/recipe/model';
import { parseIngredient } from '../../../shared/recipe/ingredient';
import { BookSheet, NewBookSheet } from './Books';
import { exportRecipes } from './share';
import { useCookHave, useIngredientId } from './pantry';
import { availability, cmpAvailability, seasonCounts, type Availability } from '../../../shared/recipe/suggest';
import { normalize } from '../../../shared/normalize';
import { EmptyState } from '../views/EmptyState';
import { ix } from '../lib/introText';
import { seasonName } from '../../../shared/seasons';

/** Dateien, die per Drag & Drop auf der Bibliothek landen, wandern zur Import-Seite. */
export let pendingFiles: File[] = [];
export const setPendingFiles = (f: File[]) => { pendingFiles = f; };
export const takePendingFiles = () => { const f = pendingFiles; pendingFiles = []; return f; };

type Collection = { kind: 'all' } | { kind: 'fav' } | { kind: 'recent' } | { kind: 'folder'; id: string };
interface PlannedEntry { recipeId: string; day: string; slot: string }

const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Das nächste geplante Gericht ab heute (Abendessen vor anderen Mahlzeiten des Tages). */
function useNextPlanned(): PlannedEntry | null {
  const [next, setNext] = useState<PlannedEntry | null>(null);
  useEffect(() => {
    const from = isoDay(new Date());
    const to = isoDay(new Date(Date.now() + 14 * 864e5));
    get<{ entries: Array<PlannedEntry & { recipeId: string | null }> }>(`/api/mealplan?from=${from}&to=${to}`)
      .then((r) => {
        const rank = (s: string) => (s === 'dinner' ? 0 : s === 'lunch' ? 1 : 2);
        const e = r.entries.filter((x) => x.recipeId && x.day >= from).sort((a, b) => a.day.localeCompare(b.day) || rank(a.slot) - rank(b.slot))[0];
        setNext(e ? { recipeId: e.recipeId!, day: e.day, slot: e.slot } : null);
      })
      .catch(() => setNext(null));
  }, []);
  return next;
}

/** „heute Abend geplant“, „morgen Mittag geplant“, „Do., 5. Dez. Abend geplant“. */
function plannedLabel(p: PlannedEntry): string {
  const today = isoDay(new Date());
  const tomorrow = isoDay(new Date(Date.now() + 864e5));
  const de = lang() === 'de';
  const slot = rt(`slot.${p.slot}` as any).toLowerCase();
  const day = p.day === today ? (de ? 'heute' : 'today') : p.day === tomorrow ? (de ? 'morgen' : 'tomorrow') : new Date(`${p.day}T12:00:00`).toLocaleDateString(lang(), { weekday: 'short', day: 'numeric', month: 'short' });
  return de ? `${day} ${p.slot === 'dinner' ? 'Abend' : slot} geplant` : `planned for ${day}, ${slot}`;
}

export function RecipeLibrary() {
  const lib = useLibrary();
  const [prefs, setPrefs] = usePrefs();
  const [q, setQ] = useState(() => new URLSearchParams(location.search).get('q') ?? '');
  const [coll, setColl] = useState<Collection>({ kind: 'all' });
  const [quick, setQuick] = useState<QuickFilter>(() => (new URLSearchParams(location.search).get('cook') ? 'cook' : 'all'));
  /** Reste-Ideen: nur Rezepte mit dieser Zutat (/recipes?uses=Sahne) */
  const [uses, setUses] = useState(() => new URLSearchParams(location.search).get('uses') ?? '');
  useEffect(() => {
    const p = new URLSearchParams(location.search);
    if (p.get('cook')) { setQuick('cook'); setUses(''); setColl({ kind: 'all' }); }
    else if (p.get('uses')) { setUses(p.get('uses') ?? ''); setQuick('all'); setColl({ kind: 'all' }); }
  }, [location.search]);
  const [tags, setTags] = useState<string[]>([]);
  const [select, setSelect] = useState<Set<string> | null>(null);
  const [folderSheet, setFolderSheet] = useState<Folder | 'new' | null>(null);
  const [bookSheet, setBookSheet] = useState<string | null>(null);
  const [newBook, setNewBook] = useState(false);
  const [sheet, setSheet] = useState<'books' | 'more' | 'options' | null>(null);
  const planned = useNextPlanned();
  const img = useIngredientImage();
  const vegCache = useRef(new Map<string, boolean>());
  const imgReady = img('Zwiebel') !== null;
  const has = useCookHave();
  const idOf = useIngredientId();
  const details = useStore((s) => s.details);
  const month = new Date().getMonth() + 1;
  useEffect(() => { vegCache.current.clear(); }, [imgReady]);
  // /recipes?book=<id> (z. B. nach dem Annehmen einer Kochbuch-Einladung): dieses Kochbuch zeigen
  useEffect(() => {
    const b = new URLSearchParams(location.search).get('book');
    if (b && lib?.cookbooks.some((x) => x.id === b)) { setPrefs({ book: b }); history.replaceState(null, '', '/recipes'); }
  }, [lib]);
  const [dragging, setDragging] = useState(false);

  // Link einfügen (Strg+V außerhalb von Feldern) startet den Import
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if ((e.target as HTMLElement).closest('input,textarea,[contenteditable]')) return;
      const text = e.clipboardData?.getData('text') ?? '';
      if (/^https?:\/\/\S+$/.test(text.trim())) { e.preventDefault(); navigate(`/recipes/import?url=${encodeURIComponent(text.trim())}`); }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, []);

  const books = lib?.cookbooks ?? [];
  const bookFilter = prefs.book !== 'all' && books.some((b) => b.id === prefs.book) ? prefs.book : 'all';
  const activeBook = books.find((b) => b.id === bookFilter);
  const inBook = useMemo(() => (lib?.recipes ?? []).filter((r) => bookFilter === 'all' || r.cookbookId === bookFilter || !!r.sharedIn?.includes(bookFilter)), [lib, bookFilter]);
  const folders = (lib?.folders ?? []).filter((f) => bookFilter === 'all' || f.cookbookId === bookFilter);
  const tagColor = (name: string) => lib?.tagColors.find((t) => t.name.toLowerCase() === name.toLowerCase())?.color;
  const veg = (r: Recipe) => {
    const key = `${r.id}:${r.updatedAt}`;
    let v = vegCache.current.get(key);
    if (v === undefined) { v = isVegetarian(r.tags, r.ingredients.map((l) => { const g = parseIngredient(l); return g.section ? null : ingredientIdFromUrl(img(g.name)); })); vegCache.current.set(key, v); }
    return v;
  };

  const avail = useMemo(() => {
    const m = new Map<string, Availability>();
    if (quick === 'cook' || uses.trim()) for (const r of inBook) m.set(r.id, availability(r, has));
    return m;
  }, [inBook, quick, uses, imgReady, details]);

  const shown = useMemo(() => {
    let list = inBook;
    if (coll.kind === 'fav') list = list.filter((r) => r.favorite);
    if (coll.kind === 'recent') { const ids = recentlyViewed(); list = ids.map((id) => list.find((r) => r.id === id)).filter(Boolean) as Recipe[]; }
    if (coll.kind === 'folder') {
      const f = folders.find((x) => x.id === coll.id);
      if (f) list = list.filter((r) => (f.rule ? r.cookbookId === f.cookbookId && matchRule(r, f.rule) : r.folderIds.includes(f.id)));
    }
    if (quick === 'fast') list = list.filter(isQuick);
    if (quick === 'veg') list = list.filter(veg);
    if (quick === 'old') list = list.filter((r) => isOld(r));
    if (quick === 'season') list = list.filter((r) => { const c = seasonCounts(r, idOf, month); return c.in > 0 && c.in >= c.out; });
    if (uses.trim()) {
      const want = normalize(uses.trim());
      const wantId = idOf(uses.trim());
      list = list.filter((r) => r.ingredients.some((l) => { const g = parseIngredient(l); if (g.section) return false; const n = normalize(g.name.replace(/\[\[|\]\]/g, '')); return n.includes(want) || (!!wantId && idOf(g.name) === wantId); }));
    }
    if (tags.length) list = list.filter((r) => matchRule(r, { tags }));
    if (q.trim()) list = list.filter((r) => matchQuery(r, q)).sort((a, b) => score(b, q) - score(a, q));
    else if (quick === 'cook' || uses.trim()) list = [...list].map((r) => ({ r, av: avail.get(r.id) ?? availability(r, has) })).sort(cmpAvailability).map((x) => x.r as Recipe);
    else if (quick === 'season') list = [...list].sort((a, b) => seasonCounts(b, idOf, month).in - seasonCounts(a, idOf, month).in);
    else if (quick === 'old') list = [...list].sort((a, b) => (a.lastCookedAt ?? 0) - (b.lastCookedAt ?? 0));
    else if (quick === 'fast') list = [...list].sort((a, b) => (totalTime(a) ?? 0) - (totalTime(b) ?? 0));
    else if (coll.kind !== 'recent') list = sortRecipes(list, prefs.sort as SortMode, lang());
    return list;
  }, [inBook, coll, quick, uses, tags, q, prefs.sort, folders, imgReady, avail, month]);

  /** „Jetzt gut“: Saisonzutaten, die in den eigenen Rezepten am häufigsten vorkommen */
  const nowGood = useMemo(() => {
    const n = new Map<string, number>();
    for (const r of inBook) for (const id of seasonCounts(r, idOf, month).ids) n.set(id, (n.get(id) ?? 0) + 1);
    return [...n.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, 3).map(([id]) => seasonName(id));
  }, [inBook, imgReady, month]);

  const topTags = useMemo(() => tagCounts(inBook).slice(0, 24), [inBook]);
  const folderCount = (f: Folder) => (f.rule ? inBook.filter((r) => r.cookbookId === f.cookbookId && matchRule(r, f.rule)).length : inBook.filter((r) => r.folderIds.includes(f.id)).length);

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const files = [...(e.dataTransfer?.files ?? [])];
    const url = e.dataTransfer?.getData('text/uri-list') || e.dataTransfer?.getData('text/plain');
    if (files.length) { pendingFiles = files; navigate('/recipes/import?tab=files'); }
    else if (url && /^https?:/.test(url.trim())) navigate(`/recipes/import?url=${encodeURIComponent(url.trim())}`);
  };

  if (!lib) return <div class="page r-room r-room-book"><Spinner /></div>;
  const toggleSel = (id: string) => { const s = new Set(select); s.has(id) ? s.delete(id) : s.add(id); setSelect(s); };
  const selected = select ? shown.filter((r) => select.has(r.id)) : [];
  const plain = quick === 'all' && !uses.trim() && coll.kind === 'all' && !tags.length && !q.trim() && !select;
  const featured = plain && planned ? shown.find((r) => r.id === planned.recipeId) ?? null : null;
  const grid = featured ? shown.filter((r) => r.id !== featured.id) : shown;
  const activeColl = coll.kind === 'fav' ? rt('coll.fav') : coll.kind === 'recent' ? rt('coll.recent') : coll.kind === 'folder' ? folders.find((f) => f.id === coll.id)?.name ?? '' : '';
  const word = (id: QuickFilter, label: string) => (
    <button type="button" class={`r-word ${quick === id && coll.kind === 'all' ? 'is-on' : ''}`} aria-pressed={quick === id && coll.kind === 'all'} onClick={() => { setQuick(id); setUses(''); setColl({ kind: 'all' }); setTags([]); }}>{label}</button>
  );

  return (
    <div class={`page r-library r-room r-room-book ${dragging ? 'is-dragging' : ''}`} onDragOver={(e) => { if (e.dataTransfer?.types.includes('Files') || e.dataTransfer?.types.includes('text/uri-list')) { e.preventDefault(); setDragging(true); } }} onDragLeave={(e) => { if (!(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node)) setDragging(false); }} onDrop={onDrop}>
      <header class="r-lib-head">
        <div class="r-lib-top">
          {books.length > 0 ? (
            <button type="button" class="r-switch" aria-haspopup="dialog" aria-label={rt('lib.switchBook')} onClick={() => setSheet('books')}>
              <span>{activeBook ? activeBook.name : rt('lib.allBooks')}</span><Glyph name="chevron" size={16} />
            </button>
          ) : <span />}
          <span class="grow" />
          <IconButton icon="plus" label={rt('lib.add')} class="r-lib-add" onClick={() => navigate('/recipes/import')} />
          <IconButton icon="more" label={rt('lib.options')} onClick={() => setSheet('options')} />
        </div>
        <h1>{rt('lib.title')}</h1>
        <p class="r-lib-count">{rt('lib.count', { n: inBook.length })}</p>
      </header>

      {lib.recipes.length > 0 && <>
        <label class="r-search">
          <Glyph name="search" size={18} />
          <input type="search" value={q} placeholder={rt('lib.searchN', { n: inBook.length })} aria-label={rt('lib.searchLabel')} onInput={(e) => setQ((e.target as HTMLInputElement).value)} />
        </label>

        <nav class="r-words" aria-label={rt('filter.label')}>
          {word('all', rt('filter.all'))}
          {word('fast', rt('filter.fast'))}
          {word('veg', rt('filter.veg'))}
          {word('old', rt('filter.old'))}
          {word('season', rt('filter.season'))}
          {word('cook', rt('filter.cook'))}
          <button type="button" class={`r-word r-word-more ${coll.kind !== 'all' ? 'is-on' : ''}`} aria-haspopup="dialog" onClick={() => setSheet('more')}>
            <span>{activeColl || rt('filter.more')}</span><Glyph name="chevron" size={14} />
          </button>
        </nav>
        {uses.trim() && <p class="r-tagline">{rt('lib.uses', { x: uses.trim() })} <button type="button" class="link" onClick={() => { setUses(''); history.replaceState(null, '', '/recipes'); }}>{rt('lib.clearUses')}</button></p>}
        {nowGood.length > 0 && plain && !q.trim() && <p class="r-now">{rt('lib.nowGood', { list: nowGood.join(', ') })}</p>}
        {tags.length > 0 && (
          <p class="r-tagline">{tags.join(' · ')} <button type="button" class="link" onClick={() => setTags([])}>{rt('lib.clearTags')}</button></p>
        )}
      </>}

      {featured && (
        <a class="r-feature" href={`/recipes/${featured.id}`}>
          <span class="r-card-media" data-vt="img"><RecipeImage src={featured.image} title={featured.title} recipe={featured} class="r-cover r-cover-wide" /></span>
          <span class="r-card-body">
            <strong class="r-card-title r-card-title-lg" data-vt="title">{featured.title}</strong>
            <span class="r-card-meta">{[plannedLabel(planned!), totalTime(featured) ? mins(totalTime(featured)) : ''].filter(Boolean).join(' · ')}</span>
          </span>
        </a>
      )}

      {!lib.recipes.length ? <EmptyLibrary /> : !grid.length && !featured ? (
        <div class="r-none"><p>{q ? rt('lib.noMatch', { q }) : uses.trim() ? rt('lib.noUses', { x: uses.trim() }) : quick === 'fast' ? rt('lib.noneFast') : quick === 'season' ? rt('lib.noSeason') : rt('lib.emptyColl')}</p>{q && <button type="button" class="link" onClick={() => setQ('')}>{rt('lib.clearSearch')}</button>}</div>
      ) : (
        <ul class={`r-grid ${prefs.view === 'list' ? 'is-list' : ''}`}>
          {grid.map((r) => (
            <li key={r.id}>
              <RecipeCard r={r} quick={quick} note={availNote(avail.get(r.id))} selectable={!!select} selected={!!select?.has(r.id)} onSelect={() => toggleSel(r.id)} />
            </li>
          ))}
        </ul>
      )}

      {select && (
        <div class="r-selbar" role="toolbar" aria-label={rt('lib.selection')}>
          <span><strong>{select.size}</strong> {rt('lib.selected')}</span>
          <button type="button" class="link" onClick={() => setSelect(new Set(select.size === shown.length ? [] : shown.map((r) => r.id)))}>{select.size === shown.length ? rt('lib.selectNone') : rt('lib.selectAll')}</button>
          <span class="grow" />
          <SelFolderMenu lib={lib} recipes={selected} onDone={() => setSelect(null)} />
          <Button icon="download" disabled={!selected.length} onClick={() => exportRecipes(selected, 'pdf', lib).catch(errorToast)}>PDF</Button>
          <Button icon="file" disabled={!selected.length} onClick={() => exportRecipes(selected, 'markdown', lib).catch(errorToast)}>Markdown</Button>
          <Button variant="danger" icon="trash" disabled={!selected.length} onClick={async () => {
            if (!confirmDialog(rt('lib.deleteMany', { n: selected.length }))) return;
            for (const r of selected) { await del(`/api/recipes/${r.id}`).catch(errorToast); removeLocal(r.id); }
            setSelect(null);
            toast(rt('lib.deleted', { n: selected.length }));
            void loadLibrary(true);
          }}>{rt('common.delete')}</Button>
          <Button variant="quiet" onClick={() => setSelect(null)}>{rt('common.done')}</Button>
        </div>
      )}

      <Sheet open={sheet === 'books'} onClose={() => setSheet(null)} title={rt('books.title')}>
        <ul class="r-rows">
          <li><button type="button" class={`r-row ${bookFilter === 'all' ? 'is-on' : ''}`} onClick={() => { setPrefs({ book: 'all' }); setColl({ kind: 'all' }); setSheet(null); }}><Glyph name="book" /><span class="grow">{rt('lib.allBooks')}</span><small>{lib.recipes.length}</small></button></li>
          {books.map((b) => (
            <li><button type="button" class={`r-row ${bookFilter === b.id ? 'is-on' : ''}`} onClick={() => { setPrefs({ book: b.id }); setColl({ kind: 'all' }); setSheet(null); }}><Glyph name={b.memberCount > 1 ? 'users' : 'book'} /><span class="grow">{b.name}</span><small>{b.recipeCount}</small></button></li>
          ))}
          {activeBook && <li><button type="button" class="r-row" onClick={() => { setSheet(null); setBookSheet(activeBook.id); }}><Glyph name="gear" /><span class="grow">{rt('books.settings')}</span></button></li>}
          <li><button type="button" class="r-row" onClick={() => { setSheet(null); setNewBook(true); }}><Glyph name="plus" /><span class="grow">{rt('books.new')}</span></button></li>
        </ul>
      </Sheet>

      <Sheet open={sheet === 'more'} onClose={() => setSheet(null)} title={rt('filter.moreTitle')}>
        <ul class="r-rows">
          <li><button type="button" class={`r-row ${coll.kind === 'all' ? 'is-on' : ''}`} onClick={() => { setColl({ kind: 'all' }); setSheet(null); }}><Glyph name="book" /><span class="grow">{rt('coll.all')}</span><small>{inBook.length}</small></button></li>
          <li><button type="button" class={`r-row ${coll.kind === 'fav' ? 'is-on' : ''}`} onClick={() => { setColl({ kind: 'fav' }); setQuick('all'); setSheet(null); }}><Glyph name="heart" /><span class="grow">{rt('coll.fav')}</span><small>{inBook.filter((r) => r.favorite).length}</small></button></li>
          <li><button type="button" class={`r-row ${coll.kind === 'recent' ? 'is-on' : ''}`} onClick={() => { setColl({ kind: 'recent' }); setQuick('all'); setSheet(null); }}><Glyph name="history" /><span class="grow">{rt('coll.recent')}</span></button></li>
          {folders.map((f) => (
            <li class="r-row-wrap">
              <button type="button" class={`r-row ${coll.kind === 'folder' && coll.id === f.id ? 'is-on' : ''}`} onClick={() => { setColl({ kind: 'folder', id: f.id }); setQuick('all'); setSheet(null); }}><Glyph name={f.rule ? 'sort' : 'folder'} /><span class="grow">{f.name}</span><small>{folderCount(f)}</small></button>
              <IconButton icon="edit" label={rt('folder.edit')} onClick={() => { setSheet(null); setFolderSheet(f); }} />
            </li>
          ))}
          <li><button type="button" class="r-row" onClick={() => { setSheet(null); setFolderSheet('new'); }}><Glyph name="plus" /><span class="grow">{rt('folder.new')}</span></button></li>
        </ul>
        {topTags.length > 0 && (
          <div class="r-tagbar" role="group" aria-label={rt('lib.tags')}>
            {topTags.map((t) => <TagChip name={t.name} color={tagColor(t.name)} active={tags.includes(t.name)} onClick={() => setTags(tags.includes(t.name) ? tags.filter((x) => x !== t.name) : [...tags, t.name])} />)}
          </div>
        )}
      </Sheet>

      <Sheet open={sheet === 'options'} onClose={() => setSheet(null)} title={rt('lib.options')}>
        <div class="form">
          <Field label={rt('lib.sort')}>
            <select class="input r-sort" value={prefs.sort} onChange={(e) => setPrefs({ sort: (e.target as HTMLSelectElement).value })}>
              {(['recent', 'added', 'title', 'cooked', 'lastCooked', 'time', 'rating'] as const).map((s) => <option value={s}>{rt(`sort.${s}`)}</option>)}
            </select>
          </Field>
          <Field label={rt('lib.view')}>
            <Segmented label={rt('lib.view')} value={prefs.view} onChange={(v) => setPrefs({ view: v })} options={[{ value: 'grid', label: rt('lib.grid') }, { value: 'list', label: rt('lib.list') }]} />
          </Field>
        </div>
        <ul class="r-rows">
          <li><button type="button" class="r-row" onClick={() => { setSheet(null); setSelect(new Set()); }}><Glyph name="check" /><span class="grow">{rt('lib.select')}</span></button></li>
          <li><button type="button" class="r-row" onClick={() => navigate('/recipes/discover')}><Glyph name="globe" /><span class="grow">{rt('discover.open')}</span></button></li>
          <li><OfflineRow lib={lib} /></li>
        </ul>
      </Sheet>

      {dragging && <div class="r-dropzone" aria-hidden="true"><Glyph name="upload" size={40} /><p>{rt('import.dropHere')}</p></div>}
      {folderSheet && <FolderSheet lib={lib} folder={folderSheet === 'new' ? null : folderSheet} defaultBook={bookFilter !== 'all' ? bookFilter : lib.cookbooks[0]?.id} onClose={() => setFolderSheet(null)} onDeleted={() => setColl({ kind: 'all' })} />}
      {bookSheet && <BookSheet id={bookSheet} onClose={() => setBookSheet(null)} />}
      <NewBookSheet open={newBook} onClose={() => setNewBook(false)} onCreated={(id) => setPrefs({ book: id })} />
    </div>
  );
}

/** „Alles da“, „Dir fehlt nur Sahne“, „3 fehlen“ */
export function availNote(av?: Availability): string {
  if (!av) return '';
  if (!av.missing.length) return rt('cook.all');
  if (av.missing.length === 1) return rt('cook.one', { a: av.missing[0] });
  if (av.missing.length === 2) return rt('cook.two', { a: av.missing[0], b: av.missing[1] });
  return rt('cook.n', { n: av.missing.length });
}

/** Cover: Foto oder Mise en place, Titel in Vollkorn, darunter eine Meta-Zeile (Herkunft, Zeit oder „7 mal gekocht“). */
export function RecipeCard({ r, quick, note, selectable, selected, onSelect }: { r: Recipe; quick?: QuickFilter; note?: string; selectable?: boolean; selected?: boolean; onSelect?: () => void }) {
  const t = totalTime(r);
  const origin = r.sourceName || r.tags[0] || '';
  const meta = [
    note ? note : quick === 'old' ? (r.lastCookedAt ? relTime(r.lastCookedAt, lang()) : '') : origin || (r.cookedCount > 0 ? rt('lib.timesCooked', { n: r.cookedCount }) : ''),
    t ? mins(t) : '',
  ].filter(Boolean).join(' · ');
  const content = (
    <>
      <span class="r-card-media" data-vt="img">
        <RecipeImage src={r.image} title={r.title} recipe={r} class="r-cover" />
        {r.favorite && <span class="r-card-fav" role="img" aria-label={rt('coll.fav')}><Glyph name="heart" size={15} /></span>}
      </span>
      <span class="r-card-body">
        <strong class="r-card-title" data-vt="title">{r.title}</strong>
        {meta && <span class="r-card-meta">{meta}</span>}
      </span>
    </>
  );
  if (selectable) {
    return (
      <label class={`r-card is-selectable ${selected ? 'is-selected' : ''}`}>
        <input type="checkbox" class="r-card-check" checked={selected} onChange={onSelect} aria-label={r.title} />
        {content}
      </label>
    );
  }
  return <a class="r-card" href={`/recipes/${r.id}`}>{content}</a>;
}

function SelFolderMenu({ lib, recipes, onDone }: { lib: Library; recipes: Recipe[]; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const books = new Set(recipes.map((r) => r.cookbookId));
  const folders = lib.folders.filter((f) => !f.rule && books.has(f.cookbookId));
  return (
    <>
      <Button icon="folder" disabled={!recipes.length || !folders.length} onClick={() => setOpen(true)}>{rt('folder.addTo')}</Button>
      <Sheet open={open} onClose={() => setOpen(false)} title={rt('folder.addTo')}>
        <ul class="plain-list r-pick">
          {folders.map((f) => (
            <li><button type="button" class="r-pick-row" onClick={async () => {
              await post(`/api/recipe-folders/${f.id}/recipes`, { add: recipes.filter((r) => r.cookbookId === f.cookbookId).map((r) => r.id) }).catch(errorToast);
              toast(rt('folder.added', { n: recipes.length, f: f.name }));
              setOpen(false);
              onDone();
              void loadLibrary(true);
            }}><Glyph name="folder" />{f.name}</button></li>
          ))}
        </ul>
      </Sheet>
    </>
  );
}

function EmptyLibrary() {
  const [url, setUrl] = useState('');
  const go = () => { const u = url.trim(); navigate(u ? `/recipes/import?url=${encodeURIComponent(u)}` : '/recipes/import'); };
  return (
    <EmptyState photo="tomato" title={ix('empty.recipes.h')} action={
      <form class="r-empty-form" onSubmit={(e) => { e.preventDefault(); go(); }}>
        <input class="input" type="url" inputMode="url" autocomplete="off" autocapitalize="off" spellcheck={false} value={url} placeholder={ix('empty.recipes.ph')} aria-label={ix('empty.recipes.b')} onInput={(e) => setUrl((e.target as HTMLInputElement).value)} />
        <Button variant="primary" type="submit">{ix('empty.recipes.act')}</Button>
        <button type="button" class="empty-link" onClick={() => navigate('/recipes/new')}>{ix('empty.recipes.more')}</button>
      </form>
    }>{ix('empty.recipes.b')}</EmptyState>
  );
}

/** Ordner anlegen/bearbeiten, wahlweise als intelligenter Ordner mit Regel. */
function FolderSheet({ lib, folder, defaultBook, onClose, onDeleted }: { lib: Library; folder: Folder | null; defaultBook?: string; onClose: () => void; onDeleted: () => void }) {
  const [name, setName] = useState(folder?.name ?? '');
  const [book, setBook] = useState(folder?.cookbookId ?? defaultBook ?? '');
  const [smart, setSmart] = useState(!!folder?.rule);
  const [rule, setRule] = useState<FolderRule>(folder?.rule ?? {});
  const tags = tagCounts(lib.recipes.filter((r) => r.cookbookId === book));
  const preview = smart ? lib.recipes.filter((r) => r.cookbookId === book && matchRule(r, rule)).length : null;
  const save = async () => {
    try {
      const body = { name: name.trim(), rule: smart ? clean(rule) : null };
      if (folder) await patch(`/api/recipe-folders/${folder.id}`, body);
      else await post('/api/recipe-folders', { ...body, cookbookId: book });
      await loadLibrary(true);
      onClose();
    } catch (e) { errorToast(e); }
  };
  return (
    <Sheet open onClose={onClose} title={folder ? rt('folder.edit') : rt('folder.new')}>
      <form class="form" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <Field label={rt('folder.name')}><input class="input" required maxLength={60} value={name} onInput={(e) => setName((e.target as HTMLInputElement).value)} /></Field>
        {!folder && lib.cookbooks.length > 1 && (
          <Field label={rt('books.one')}>
            <select class="input" value={book} onChange={(e) => setBook((e.target as HTMLSelectElement).value)}>{lib.cookbooks.filter((b) => b.role !== 'viewer').map((b) => <option value={b.id}>{b.name}</option>)}</select>
          </Field>
        )}
        <Switch checked={smart} onChange={setSmart} label={rt('folder.smart')} hint={rt('folder.smartHint')} />
        {smart && (
          <div class="r-rule">
            <Field label={rt('rule.tags')}>
              <div class="r-tagbar">{tags.slice(0, 30).map((t) => <TagChip name={t.name} active={!!rule.tags?.includes(t.name)} onClick={() => setRule({ ...rule, tags: rule.tags?.includes(t.name) ? rule.tags.filter((x) => x !== t.name) : [...(rule.tags ?? []), t.name] })} />)}</div>
            </Field>
            {(rule.tags?.length ?? 0) > 1 && <Segmented label={rt('rule.tags')} value={rule.anyTags ? 'any' : 'all'} onChange={(v) => setRule({ ...rule, anyTags: v === 'any' })} options={[{ value: 'all', label: rt('rule.allTags') }, { value: 'any', label: rt('rule.anyTags') }]} />}
            <div class="grid-2">
              <Field label={rt('rule.maxMinutes')}><input class="input" type="number" min={1} inputMode="numeric" value={rule.maxMinutes ?? ''} onInput={(e) => setRule({ ...rule, maxMinutes: Number((e.target as HTMLInputElement).value) || undefined })} /></Field>
              <Field label={rt('rule.minRating')}>
                <select class="input" value={rule.minRating ?? ''} onChange={(e) => setRule({ ...rule, minRating: Number((e.target as HTMLSelectElement).value) || undefined })}>
                  <option value="">–</option>{[1, 2, 3, 4, 5].map((n) => <option value={n}>{'★'.repeat(n)}</option>)}
                </select>
              </Field>
            </div>
            <Field label={rt('rule.query')} hint={rt('rule.queryHint')}><input class="input" value={rule.query ?? ''} onInput={(e) => setRule({ ...rule, query: (e.target as HTMLInputElement).value || undefined })} /></Field>
            <Switch checked={!!rule.favorite} onChange={(v) => setRule({ ...rule, favorite: v || undefined })} label={rt('rule.favorite')} />
            <Switch checked={!!rule.neverCooked} onChange={(v) => setRule({ ...rule, neverCooked: v || undefined })} label={rt('rule.neverCooked')} />
            <Field label={rt('rule.notCooked')}><input class="input" type="number" min={1} inputMode="numeric" value={rule.notCookedDays ?? ''} onInput={(e) => setRule({ ...rule, notCookedDays: Number((e.target as HTMLInputElement).value) || undefined })} /></Field>
            <p class="hint">{rt('folder.preview', { n: preview ?? 0 })}</p>
          </div>
        )}
        <div class="sheet-actions split">
          {folder ? <Button variant="danger" icon="trash" onClick={async () => { if (!confirmDialog(rt('folder.deleteConfirm', { f: folder.name }))) return; await del(`/api/recipe-folders/${folder.id}`).catch(errorToast); await loadLibrary(true); onDeleted(); onClose(); }}>{rt('common.delete')}</Button> : <span />}
          <Button variant="primary" type="submit" disabled={!name.trim()}>{rt('common.save')}</Button>
        </div>
      </form>
    </Sheet>
  );
}

function clean(r: FolderRule): FolderRule {
  const out: FolderRule = {};
  for (const [k, v] of Object.entries(r)) if (v !== undefined && v !== '' && !(Array.isArray(v) && !v.length)) (out as any)[k] = v;
  return out;
}

/** Alle Rezepte samt Bildern einmal laden: Der Service Worker legt sie dabei für offline ab. */
function OfflineRow({ lib }: { lib: Library }) {
  const [state, setState] = useState<string | null>(null);
  return (
    <button type="button" class="r-row" onClick={async () => {
      if (state) return;
      const all = lib.recipes;
      let n = 0;
      for (const r of all) {
        setState(rt('offline.progress', { n, total: all.length }));
        try {
          const d = await fetch(`/api/recipes/${r.id}`, { credentials: 'same-origin' }).then((x) => x.json());
          const urls = [r.image, ...((d.photos ?? []) as Array<{ url: string }>).map((p) => p.url)].filter((u): u is string => !!u && u.startsWith('/'));
          await Promise.all(urls.map((u) => fetch(u, { credentials: 'same-origin' }).catch(() => undefined)));
        } catch { /* weiter */ }
        n++;
      }
      setState(null);
      toast(rt('offline.done', { n }));
    }}><Glyph name="download" />{state ?? rt('offline.go')}</button>
  );
}
