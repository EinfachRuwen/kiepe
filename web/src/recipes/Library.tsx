// Rezeptbibliothek: Kochbücher, Ordner (auch intelligente), Tags, Suche, Sortierung, Auswahl für Sammelaktionen.
import { useEffect, useMemo, useState } from 'preact/hooks';
import { Button, Glyph, IconButton, Segmented, Sheet, Spinner, Switch, Field, confirmDialog } from '../ui';
import { navigate } from '../router';
import { del, patch, post } from '../api';
import { errorToast, toast } from '../store';
import { rt } from './i18n';
import { loadLibrary, recentlyViewed, removeLocal, useLibrary, usePrefs, type Folder, type Library, type Recipe } from './data';
import { RecipeImage, Stars, TagChip, TimeFacts, lang } from './parts';
import { matchQuery, matchRule, score, sortRecipes, tagCounts, type FolderRule, type SortMode } from '../../../shared/recipe/search';
import { BookSheet, NewBookSheet } from './Books';
import { exportRecipes } from './share';

/** Dateien, die per Drag & Drop auf der Bibliothek landen, wandern zur Import-Seite. */
export let pendingFiles: File[] = [];
export const setPendingFiles = (f: File[]) => { pendingFiles = f; };
export const takePendingFiles = () => { const f = pendingFiles; pendingFiles = []; return f; };

type Collection = { kind: 'all' } | { kind: 'fav' } | { kind: 'recent' } | { kind: 'folder'; id: string };

export function RecipeLibrary() {
  const lib = useLibrary();
  const [prefs, setPrefs] = usePrefs();
  const [q, setQ] = useState(() => new URLSearchParams(location.search).get('q') ?? '');
  const [coll, setColl] = useState<Collection>({ kind: 'all' });
  const [tags, setTags] = useState<string[]>([]);
  const [select, setSelect] = useState<Set<string> | null>(null);
  const [folderSheet, setFolderSheet] = useState<Folder | 'new' | null>(null);
  const [bookSheet, setBookSheet] = useState<string | null>(null);
  const [newBook, setNewBook] = useState(false);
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
  const inBook = useMemo(() => (lib?.recipes ?? []).filter((r) => bookFilter === 'all' || r.cookbookId === bookFilter || !!r.sharedIn?.includes(bookFilter)), [lib, bookFilter]);
  const folders = (lib?.folders ?? []).filter((f) => bookFilter === 'all' || f.cookbookId === bookFilter);
  const tagColor = (name: string) => lib?.tagColors.find((t) => t.name.toLowerCase() === name.toLowerCase())?.color;

  const shown = useMemo(() => {
    let list = inBook;
    if (coll.kind === 'fav') list = list.filter((r) => r.favorite);
    if (coll.kind === 'recent') { const ids = recentlyViewed(); list = ids.map((id) => list.find((r) => r.id === id)).filter(Boolean) as Recipe[]; }
    if (coll.kind === 'folder') {
      const f = folders.find((x) => x.id === coll.id);
      if (f) list = list.filter((r) => (f.rule ? r.cookbookId === f.cookbookId && matchRule(r, f.rule) : r.folderIds.includes(f.id)));
    }
    if (tags.length) list = list.filter((r) => matchRule(r, { tags }));
    if (q.trim()) list = list.filter((r) => matchQuery(r, q)).sort((a, b) => score(b, q) - score(a, q));
    else if (coll.kind !== 'recent') list = sortRecipes(list, prefs.sort as SortMode, lang());
    return list;
  }, [inBook, coll, tags, q, prefs.sort, folders]);

  const topTags = useMemo(() => tagCounts(inBook).slice(0, 16), [inBook]);
  const folderCount = (f: Folder) => (f.rule ? inBook.filter((r) => r.cookbookId === f.cookbookId && matchRule(r, f.rule)).length : inBook.filter((r) => r.folderIds.includes(f.id)).length);

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const files = [...(e.dataTransfer?.files ?? [])];
    const url = e.dataTransfer?.getData('text/uri-list') || e.dataTransfer?.getData('text/plain');
    if (files.length) { pendingFiles = files; navigate('/recipes/import?tab=files'); }
    else if (url && /^https?:/.test(url.trim())) navigate(`/recipes/import?url=${encodeURIComponent(url.trim())}`);
  };

  if (!lib) return <div class="page"><Spinner /></div>;
  const toggleSel = (id: string) => { const s = new Set(select); s.has(id) ? s.delete(id) : s.add(id); setSelect(s); };
  const selected = select ? shown.filter((r) => select.has(r.id)) : [];

  return (
    <div class={`page r-library ${dragging ? 'is-dragging' : ''}`} onDragOver={(e) => { if (e.dataTransfer?.types.includes('Files') || e.dataTransfer?.types.includes('text/uri-list')) { e.preventDefault(); setDragging(true); } }} onDragLeave={(e) => { if (!(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node)) setDragging(false); }} onDrop={onDrop}>
      <header class="r-lib-head">
        <div class="r-lib-title">
          <h1>{rt('lib.title')}</h1>
          <span class="muted">{rt('lib.count', { n: inBook.length })}</span>
        </div>
        <div class="r-lib-actions">
          <Button variant="quiet" icon="globe" onClick={() => navigate('/recipes/discover')}>{rt('discover.open')}</Button>
          <Button variant="quiet" icon="calendar" onClick={() => navigate('/plan')}>{rt('plan.short')}</Button>
          <Button variant="primary" icon="plus" onClick={() => navigate('/recipes/import')}><span class="long">{rt('lib.add')}</span><span class="short">{rt('lib.addShort')}</span></Button>
        </div>
      </header>

      {books.length > 0 ? (
        <nav class="r-books" aria-label={rt('books.title')}>
          <button type="button" class={`pill ${bookFilter === 'all' ? 'is-on theme-weide' : ''}`} onClick={() => setPrefs({ book: 'all' })}>{rt('books.all')}</button>
          {books.map((b) => (
            <span class={`r-book-pill theme-${b.color}`}>
              <button type="button" class={`pill theme-${b.color} ${bookFilter === b.id ? 'is-on' : ''}`} onClick={() => setPrefs({ book: b.id })}>
                {b.memberCount > 1 && <Glyph name="users" size={15} />}{b.name}<span class="count">{b.recipeCount}</span>
              </button>
              {bookFilter === b.id && <IconButton icon="gear" label={rt('books.settings')} onClick={() => setBookSheet(b.id)} />}
            </span>
          ))}
          <button type="button" class="pill pill-add" onClick={() => setNewBook(true)}><Glyph name="plus" size={15} />{rt('books.new')}</button>
        </nav>
      ) : null}

      {lib.recipes.length > 0 && <>
      <div class="r-toolbar">
        <label class="r-search">
          <Glyph name="search" size={18} />
          <input type="search" value={q} placeholder={rt('lib.search')} aria-label={rt('lib.searchLabel')} onInput={(e) => setQ((e.target as HTMLInputElement).value)} />
        </label>
        <select class="input r-sort" value={prefs.sort} aria-label={rt('lib.sort')} onChange={(e) => setPrefs({ sort: (e.target as HTMLSelectElement).value })}>
          {(['recent', 'added', 'title', 'cooked', 'lastCooked', 'time', 'rating'] as const).map((s) => <option value={s}>{rt(`sort.${s}`)}</option>)}
        </select>
        <div class="r-view-toggle" role="group" aria-label={rt('lib.view')}>
          <IconButton icon="grid" label={rt('lib.grid')} active={prefs.view === 'grid'} onClick={() => setPrefs({ view: 'grid' })} />
          <IconButton icon="rows" label={rt('lib.list')} active={prefs.view === 'list'} onClick={() => setPrefs({ view: 'list' })} />
        </div>
        <Button variant="quiet" onClick={() => setSelect(select ? null : new Set())}>{select ? rt('common.done') : rt('lib.select')}</Button>
        <OfflineButton lib={lib} />
      </div>

      <nav class="r-colls" aria-label={rt('lib.collections')}>
        <CollBtn on={coll.kind === 'all'} onClick={() => setColl({ kind: 'all' })} label={rt('coll.all')} n={inBook.length} />
        <CollBtn on={coll.kind === 'fav'} onClick={() => setColl({ kind: 'fav' })} label={rt('coll.fav')} icon="heart" n={inBook.filter((r) => r.favorite).length} />
        <CollBtn on={coll.kind === 'recent'} onClick={() => setColl({ kind: 'recent' })} label={rt('coll.recent')} icon="history" />
        {folders.map((f) => (
          <CollBtn on={coll.kind === 'folder' && coll.id === f.id} onClick={() => setColl({ kind: 'folder', id: f.id })} onEdit={() => setFolderSheet(f)} label={f.name} icon={f.rule ? 'sort' : 'folder'} n={folderCount(f)} />
        ))}
        <button type="button" class="r-coll r-coll-add" onClick={() => setFolderSheet('new')}><Glyph name="plus" size={16} />{rt('folder.new')}</button>
      </nav>
      </>}

      {topTags.length > 0 && (
        <div class="r-tagbar" role="group" aria-label={rt('lib.tags')}>
          {topTags.map((t) => <TagChip name={t.name} color={tagColor(t.name)} active={tags.includes(t.name)} onClick={() => setTags(tags.includes(t.name) ? tags.filter((x) => x !== t.name) : [...tags, t.name])} />)}
          {tags.length > 0 && <button type="button" class="link" onClick={() => setTags([])}>{rt('lib.clearTags')}</button>}
        </div>
      )}

      {!lib.recipes.length ? <EmptyLibrary /> : !shown.length ? (
        <div class="r-none"><p>{q ? rt('lib.noMatch', { q }) : rt('lib.emptyColl')}</p>{q && <button type="button" class="link" onClick={() => setQ('')}>{rt('lib.clearSearch')}</button>}</div>
      ) : (
        <ul class={`r-grid ${prefs.view === 'list' ? 'is-list' : ''}`}>
          {shown.map((r) => (
            <li key={r.id}>
              <RecipeCard r={r} tagColor={tagColor} selectable={!!select} selected={!!select?.has(r.id)} onSelect={() => toggleSel(r.id)} />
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
        </div>
      )}

      {dragging && <div class="r-dropzone" aria-hidden="true"><Glyph name="upload" size={40} /><p>{rt('import.dropHere')}</p></div>}
      {folderSheet && <FolderSheet lib={lib} folder={folderSheet === 'new' ? null : folderSheet} defaultBook={bookFilter !== 'all' ? bookFilter : lib.cookbooks[0]?.id} onClose={() => setFolderSheet(null)} onDeleted={() => setColl({ kind: 'all' })} />}
      {bookSheet && <BookSheet id={bookSheet} onClose={() => setBookSheet(null)} />}
      <NewBookSheet open={newBook} onClose={() => setNewBook(false)} onCreated={(id) => setPrefs({ book: id })} />
    </div>
  );
}

function CollBtn({ on, onClick, onEdit, label, n, icon }: { on: boolean; onClick: () => void; onEdit?: () => void; label: string; n?: number; icon?: string }) {
  return (
    <span class={`r-coll-wrap ${on ? 'is-on' : ''}`}>
      <button type="button" class={`r-coll ${on ? 'is-on' : ''}`} aria-pressed={on} onClick={onClick}>
        {icon && <Glyph name={icon} size={16} />}<span>{label}</span>{n !== undefined && <span class="r-coll-n">{n}</span>}
      </button>
      {on && onEdit && <IconButton icon="edit" label={rt('folder.edit')} onClick={onEdit} />}
    </span>
  );
}

export function RecipeCard({ r, tagColor, selectable, selected, onSelect }: { r: Recipe; tagColor: (n: string) => string | undefined; selectable?: boolean; selected?: boolean; onSelect?: () => void }) {
  const content = (
    <>
      <span class="r-card-media">
        <RecipeImage src={r.image} title={r.title} />
        {r.favorite && <span class="r-card-fav" aria-label={rt('coll.fav')}><Glyph name="heart" size={16} /></span>}
      </span>
      <span class="r-card-body">
        <strong class="r-card-title">{r.title}</strong>
        <span class="r-card-meta">
          <TimeFacts r={r} compact />
          {r.rating > 0 && <Stars value={r.rating} size={13} />}
          {r.cookedCount > 0 && <span class="r-fact">{rt('card.cooked', { n: r.cookedCount })}</span>}
        </span>
        {r.tags.length > 0 && <span class="r-card-tags">{r.tags.slice(0, 3).map((t) => <TagChip name={t} color={tagColor(t)} />)}</span>}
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
  return (
    <div class="r-empty">
      <h2>{rt('empty.title')}</h2>
      <p>{rt('empty.body')}</p>
      <div class="r-empty-actions">
        <Button variant="primary" icon="link" onClick={() => navigate('/recipes/import')}>{rt('empty.link')}</Button>
        <Button icon="upload" onClick={() => navigate('/recipes/import?tab=files')}>{rt('empty.files')}</Button>
        <Button icon="edit" onClick={() => navigate('/recipes/new')}>{rt('empty.write')}</Button>
      </div>
      <p class="muted">{rt('empty.drop')}</p>
    </div>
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
function OfflineButton({ lib }: { lib: Library }) {
  const [state, setState] = useState<string | null>(null);
  return (
    <IconButton icon="download" label={state ?? rt('offline.go')} onClick={async () => {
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
    }} />
  );
}
