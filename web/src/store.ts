import { createContext } from 'preact';
import { useContext, useEffect, useRef, useState } from 'preact/hooks';
import { api, CLIENT_ID, clearQueue, del, flushQueue, get, getIfChanged, getSaverLevel, newIdempotencyKey, onQueueChange, patch, post, queued, setCsrf } from './api';
import { findOpen, isTemp, itemKey, mergeItems, reuse } from './lib/merge';
import { safeJson, safeRemove, safeSet } from './lib/storage';
import { applyAccent, applyTheme, clearApiCache, isOnline, isVisible, onConnectivity, onResume, openLive, sessionStore, shareText } from './lib/platform';
import { bumpSpec, stepSpec } from '../../shared/quantity';
import { listToText } from './lib/shareText';
import { UndoStack, diffBefore, type UndoAction, type UndoEntry, type UndoItem } from './lib/undo';
import { builtinCatalog } from '../../shared/catalog';
import { applyOverrides } from '../../shared/overrides';
import { Matcher } from '../../shared/matcher';
import { normalize } from '../../shared/normalize';
import type { Catalog, CatalogItem, Lang } from '../../shared/types';
import { parseEntry, type ParsedEntry } from '../../shared/parser';
import { getLang, setLang, t } from './i18n';
import { resolveAddPos, resolveIconStyle, resolveListLayout, type AddPos, type IconStyle, type ListLayout } from './lib/prefs';
import iconData from '../../shared/icons.json';
import picData from '../../shared/pics.json';
import { classifyIcon, displayIcon, type IconContext, type IconKind } from '../../shared/iconrules';

// ---------- Typen ----------
export interface LegalInfo { mode: 'off' | 'url' | 'markdown'; url: string | null }
export interface Instance { name: string; accent: string; welcomeText: string; registrationOpen: boolean; setupRequired: boolean; emailEnabled: boolean; userDirectory?: boolean; vapidPublicKey: string; version: string; legal?: { imprint: LegalInfo; privacy: LegalInfo } }
export interface User { id: string; email: string; name: string; role: 'admin' | 'user'; lang: Lang; theme: 'system' | 'light' | 'dark'; email_verified: number; notify_push: number; notify_digest: number; default_list_id: string | null; show_intro?: number }
export interface ListSummary { id: string; name: string; kind: 'shopping' | 'pantry' | 'template'; theme: string; icon: string; sortMode: string; sectionOrder: string[]; storeId: string | null; budgetCents: number | null; currency: string; role: 'owner' | 'editor' | 'viewer'; openCount?: number; memberCount?: number; ownerId: string }
export interface Item { id: string; name: string; catalogId: string | null; icon: string | null; iconManual?: number | boolean | null; category: string | null; spec: string; photoId: string | null; status: 'open' | 'done'; priceCents: number | null; stock: number | null; dueDate: string | null; recurDays: number | null; position: number; addedBy: string | null; doneBy: string | null; createdAt: number; updatedAt: number; doneAt: number | null }
export interface Member { id: string; name: string; email: string; role: string }
export interface ListDetail { list: ListSummary & { store: { id: string; name: string; sectionOrder: string[]; learn?: boolean; observations?: number } | null }; items: Item[]; members: Member[] }
export interface Toast { id: number; text: string; action?: { label: string; run: () => void } }

interface State {
  ready: boolean;
  instance: Instance | null;
  me: User | null;
  lists: ListSummary[];
  details: Record<string, ListDetail>;
  catalog: Catalog;
  toasts: Toast[];
  online: boolean;
  queue: number;
  presence: Record<string, string[]>;
  /** kurz hervorgehobener Artikel ("steht schon auf der Liste") */
  highlight: { listId: string; itemId: string; at: number } | null;
  /** offene Einladungen zu Listen (in der App annehmen oder ablehnen) */
  invitations: Invitation[];
}

export interface Invitation { id: string; kind: 'list' | 'cookbook' | 'household'; targetId: string; targetName: string; path: string; inviter: string | null; role: string; createdAt: number; expiresAt: number | null }

const cachedDetails = safeJson<Record<string, ListDetail>>('kiepe.details', {});
const cachedLists = safeJson<ListSummary[]>('kiepe.lists', []);

const state: State = {
  ready: false, instance: null, me: null, lists: cachedLists, details: cachedDetails, catalog: builtinCatalog,
  toasts: [], online: isOnline(), queue: queued().length, presence: {}, highlight: null, invitations: [],
};
const subs = new Set<(wide: boolean) => void>();
export function getState() { return state; }

/**
 * Sparsamer Betrieb für die App: Ein Handy rechnet viel langsamer als ein Computer, und dort bleiben alle Reiter
 * gleichzeitig gezeichnet. Deshalb zeichnet nur neu, wer etwas Geändertes anzeigt, und der Zwischenspeicher wird
 * gesammelt geschrieben statt bei jedem Tipp. Im Browser bleibt alles wie gehabt.
 */
let lean = false;
export function leanStore() { lean = true; }
/** Davon hängt fast alles ab (Sprache, Katalog, Rechte): Danach zeichnet jede Komponente neu. */
const WIDE: ReadonlyArray<keyof State> = ['ready', 'instance', 'me', 'catalog'];

const SAVE_AFTER = 500;
const unsaved = new Set<'details' | 'lists'>();
let saveTimer: ReturnType<typeof setTimeout> | undefined;
/** Zwischenspeicher für offline; darf nie die eigentliche Aktion abbrechen (privater Modus in Safari) */
export function saveNow() {
  clearTimeout(saveTimer); saveTimer = undefined;
  for (const k of unsaved) safeSet(`kiepe.${k}`, JSON.stringify(state[k]));
  unsaved.clear();
}
function save(k: 'details' | 'lists') {
  unsaved.add(k);
  if (!lean) saveNow(); else saveTimer ??= setTimeout(saveNow, SAVE_AFTER);
}
const emit = (wide: boolean) => subs.forEach((s) => s(wide));

/** Ohne Felder (`setState({})`): Etwas außerhalb des Stores hat sich geändert, alle zeichnen neu. */
export function setState(p: Partial<State>) {
  Object.assign(state, p);
  if (p.details) save('details');
  if (p.lists) save('lists');
  const keys = Object.keys(p) as Array<keyof State>;
  emit(!lean || !keys.length || keys.some((k) => WIDE.includes(k)));
}
export function subscribe(f: () => void): () => void { subs.add(f); return () => { subs.delete(f); }; }

/** Verdeckte Bereiche (die anderen Reiter der App) holen Änderungen erst nach, wenn man sie wieder sieht. */
export interface Gate { active: () => boolean; onActive: (f: () => void) => () => void }
export const StoreGate = createContext<Gate | null>(null);
const same = (a: unknown, b: unknown) => Object.is(a, b) || (Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => Object.is(x, b[i])));

export function useStore<T>(sel: (s: State) => T): T {
  const gate = useContext(StoreGate);
  const [, force] = useState(0);
  const value = sel(state);
  const shown = useRef({ sel, value });
  shown.current = { sel, value };
  useEffect(() => {
    let missed = false, missedWide = false;
    const changed = () => { try { return !same(shown.current.sel(state), shown.current.value); } catch { return true; } };
    const check = (wide: boolean) => {
      if (gate && !gate.active()) { missed = true; missedWide ||= wide; return; }
      if (wide || changed()) force((n) => n + 1);
    };
    subs.add(check);
    const off = gate?.onActive(() => { if (!missed) return; const wide = missedWide; missed = missedWide = false; check(wide); });
    if (lean) check(false); // zwischen Zeichnen und Anmelden geändert
    return () => { subs.delete(check); off?.(); };
  }, [gate]);
  return value;
}

// ---------- Katalog & Erkennung ----------
let matcher = new Matcher(builtinCatalog.items);
/** Die Suche enthält eigene Artikel eines Kontos und darf nicht für ein anderes weiterverwendet werden. */
let matcherOwn = false;
let learnedNames: Record<string, { name?: string; icon?: string; category?: string }> = {};
export const getMatcher = () => matcher;
export const extraIcons = new Set<string>(iconData.extra);
/** Bild-Icons „Frisch“ (public/i/<key>.webp) mit ihrem Gegenstück im Emoji-Sprite „Klassisch“. */
export const picIcons: Record<string, string> = picData;
export type { AddPos, IconStyle, ListLayout };
const readPref = (k: string): string | null => { try { return localStorage.getItem(k); } catch { return null; } };
const writePref = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* egal */ } };
/** Eingabefeld unten (Handy) oder oben (Desktop), solange nichts gewählt wurde; am Desktop-Fenster wird beim Rendern neu entschieden. */
let addPosChoice: string | null = readPref('kiepe.addPos');
export function addPosFor(width: number): AddPos { return resolveAddPos(addPosChoice, width); }
export function setAddPos(v: AddPos) { addPosChoice = v; writePref('kiepe.addPos', v); setState({}); }
// Einmalig mit Kiepe 2.0: „Frisch“ wurde auf bestehenden Geräten automatisch gespeichert, nicht gewählt. Die Fotos sind
// jetzt die gemeinsame Bildsprache (Liste, Rezepte, Mise en place) – darum einmal auf „Fotos“ umstellen. Wer danach
// wieder „Frisch“ oder „Klassisch“ wählt, behält das.
if (readPref('kiepe.iconStyle.v2') === null) { if (readPref('kiepe.iconStyle') === 'frisch') writePref('kiepe.iconStyle', 'fotos'); writePref('kiepe.iconStyle.v2', '1'); }
export let iconStyle: IconStyle = resolveIconStyle(readPref('kiepe.iconStyle'), false);
// Die erste Entscheidung festhalten: sonst hielte ein neues Gerät nach der Anmeldung (dann liegen Daten vor) plötzlich „Frisch“ für seine Wahl
if (readPref('kiepe.iconStyle') === null) writePref('kiepe.iconStyle', iconStyle);
export function setIconStyle(v: IconStyle) { iconStyle = v; writePref('kiepe.iconStyle', v); setState({}); }
export let listLayout: ListLayout = resolveListLayout(readPref('kiepe.listLayout'));
export function setListLayout(v: ListLayout) { listLayout = v; writePref('kiepe.listLayout', v); setState({}); }
export const allIcons = (): string[] => iconStyle !== 'klassisch' ? [...Object.keys(picData), ...iconData.main, ...iconData.extra] : [...iconData.main, ...iconData.extra];
/** Kontext für die Icon-Regeln (shared/iconrules.ts): Katalog, Namens-Treffer und altes Klassisch-Icon. */
const iconCtx: IconContext = { catalogIcon: (id) => matcher.get(id)?.i, guess: (name) => matcher.guessIcon(name), classic: (i) => picIcons[i] };
/**
 * Welches Icon ein Artikel zeigt: Von Hand gewählte (und eigene Bild-Icons) bleiben, alles andere folgt dem aktuellen Icon-Stil.
 * Alter Bestand ohne Vermerk wird nach dem gespeicherten Icon eingeordnet, Unklares bleibt unverändert (Zurücksetzen fragt nach).
 */
export function itemIcon(it: { name?: string; catalogId: string | null; icon: string | null; iconManual?: number | boolean | null }): string | null {
  return displayIcon({ name: it.name ?? '', catalogId: it.catalogId, icon: it.icon, iconManual: it.iconManual }, iconCtx);
}
export function itemIconKind(it: { name: string; catalogId: string | null; icon: string | null; iconManual?: number | boolean | null }): IconKind { return classifyIcon(it, iconCtx); }
export function catalogItem(id: string | null | undefined): CatalogItem | undefined { return id ? matcher.get(id) : undefined; }
export function itemLabel(it: { catalogId: string | null; name: string }): string {
  const c = catalogItem(it.catalogId);
  return c && getLang() === 'en' && normalize(c.de) === normalize(it.name) ? c.en : it.name;
}
export function categoryName(id: string | null | undefined): string {
  const c = state.catalog.categories.find((x) => x.id === id);
  if (!c) return getLang() === 'en' ? 'Other' : 'Sonstiges';
  return getLang() === 'en' ? c.en : c.de;
}

async function loadCatalog() {
  let catalog = builtinCatalog;
  try {
    const o = await get('/api/catalog/overrides');
    // Nichts angepasst (der Normalfall): Der eingebaute Katalog samt fertiger Suche gilt weiter
    if (o.items?.length || o.categories?.length || state.catalog !== builtinCatalog) { catalog = applyOverrides(builtinCatalog, o); setState({ catalog }); }
  } catch { /* offline: eingebauter Katalog */ }
  const baseItems = catalog.items.filter((i) => !i.hidden);
  if (catalog !== builtinCatalog || baseItems.length !== builtinCatalog.items.length || matcherOwn) matcher = new Matcher(baseItems);
  matcherOwn = false;
  try {
    const l = await get<{ terms: Array<{ term: string; catalog_id: string | null; name: string | null; icon: string | null; category: string | null }>; own?: Array<{ name: string; icon: string | null; category: string | null; n: number }>; usage: Record<string, number> }>('/api/learned');
    const learned: Record<string, string> = {};
    learnedNames = {};
    for (const r of l.terms) {
      if (r.catalog_id) learned[r.term] = r.catalog_id;
      else learnedNames[r.term] = { name: r.name ?? undefined, icon: r.icon ?? undefined, category: r.category ?? undefined };
    }
    // Eigene Artikel (nicht im Katalog) bleiben dauerhaft und werden wieder vorgeschlagen, auch wenn sie gerade nicht auf der Liste stehen
    const known = new Set<string>();
    for (const it of baseItems) { known.add(normalize(it.de)); if (it.en) known.add(normalize(it.en)); }
    const ownItems: CatalogItem[] = [];
    const add = (name: string, icon?: string | null, category?: string | null) => {
      const n = normalize(name);
      if (!n || known.has(n)) return;
      known.add(n);
      ownItems.push({ id: OWN_PREFIX + n, de: name, en: name, c: category || 'other', i: icon || matcher.guessIcon(name), s: [], custom: true });
    };
    for (const r of Object.values(learnedNames)) if (r.name) add(r.name, r.icon, r.category);
    for (const r of l.own ?? []) add(r.name, r.icon, r.category);
    if (ownItems.length) { matcher = new Matcher([...baseItems, ...ownItems]); matcherOwn = true; }
    matcher.setLearned(learned);
    matcher.setUsage(l.usage);
  } catch { /* egal */ }
  if (lean) setState({}); // Namen und Symbole können sich geändert haben
}
/** Eigene Artikel haben eine Pseudo-ID und werden nie als Katalogartikel gespeichert. */
export const OWN_PREFIX = 'own:';
export const realCatalogId = (id: string | null | undefined): string | null => (id && !id.startsWith(OWN_PREFIX) ? id : null);
/** Merkt einen frisch angelegten eigenen Artikel sofort in der Suche (ohne Neustart). */
export function rememberOwn(name: string, icon: string, category: string) {
  const n = normalize(name);
  if (!n || matcher.get(OWN_PREFIX + n)) return;
  const hit = matcher.best(name, 0.99);
  if (hit && normalize(hit.item.de) === n) return;
  const items = [...(matcher as any).byId.values()] as CatalogItem[];
  matcherOwn = true;
  matcher = new Matcher([...items, { id: OWN_PREFIX + n, de: name, en: name, c: category || 'other', i: icon || 'basket', s: [], custom: true }]);
}
export function learnedCustom(term: string) { return learnedNames[normalize(term)]; }

export async function learn(term: string, data: { catalogId?: string | null; name?: string; icon?: string; category?: string }) {
  await post('/api/learned', { term, ...data }).catch(() => undefined);
  const n = normalize(term);
  if (data.catalogId) matcher.setLearned({ ...(matcher as any).learned, [n]: data.catalogId });
  else learnedNames[n] = { name: data.name, icon: data.icon, category: data.category };
}

// ---------- Sitzung ----------
/**
 * `instant` (App): sofort mit dem letzten Stand auf dem Gerät zeichnen und im Hintergrund abgleichen.
 * Ist die Kiepe gerade nicht erreichbar, versucht es die App von selbst weiter.
 */
export async function boot(o: { instant?: boolean } = {}) {
  const known = o.instant ? safeJson<User | null>('kiepe.me', null) : null;
  let done = false;
  let running: Promise<void> | null = null;
  const load = () => (running ??= loadAccount(!!known).then((ok) => { done = ok; }).finally(() => { running = null; }));
  onConnectivity((online) => { setState({ online }); if (online) { void flushQueue().then(refreshAll); resumeLive(); if (known && !done) void load(); } });
  onQueueChange(() => setState({ queue: queued().length }));
  if (known) {
    const instance = safeJson<Instance | null>('kiepe.instance', null);
    if (instance) applyAccent(instance.accent);
    applyUser(known);
    setState({ me: known, instance, ready: true });
  }
  await load();
  setState({ ready: true });
  for (let wait = 5000; known && !done; wait = Math.min(wait * 2, 60_000)) {
    await new Promise((r) => setTimeout(r, wait));
    if (!done && state.me && isVisible()) { await load(); if (done) void refreshAll(); }
  }
}
/** Instanz, Konto, Listen und Katalog vom Server. false = gerade nicht erreichbar. */
async function loadAccount(shown: boolean): Promise<boolean> {
  await refreshInstance();
  try {
    const me = await get<{ user: User; csrf: string }>('/api/me');
    if (shown && !state.me) return true; // inzwischen abgemeldet
    setCsrf(me.csrf);
    applyUser(me.user);
    setState({ me: me.user });
    safeSet('kiepe.me', JSON.stringify(me.user));
    await Promise.all([refreshLists(), loadCatalog()]).catch(() => undefined);
    void flushQueue();
    void refreshInvitations();
    return true;
  } catch (e: any) {
    if (e?.status === 401) { safeRemove('kiepe.me'); setState({ me: null }); return true; }
    // offline: zuletzt bekannten Nutzer verwenden
    const u = safeJson<User | null>('kiepe.me', null);
    if (u) { applyUser(u); setState({ me: u }); }
    await loadCatalog().catch(() => undefined);
    return false;
  }
}

export function applyUser(u: User) {
  setLang(u.lang === 'en' ? 'en' : 'de');
  applyTheme(u.theme);
}

export async function afterLogin(csrf: string) {
  setCsrf(csrf);
  const me = await get<{ user: User; csrf: string }>('/api/me');
  setCsrf(me.csrf);
  applyUser(me.user);
  setState({ me: me.user });
  safeSet('kiepe.me', JSON.stringify(me.user));
  // Die Anmeldung ist geglückt – wenn das Nachladen der Listen hakt, darf das den weiteren Weg
  // (z. B. zurück zur Einladung) nicht blockieren.
  await Promise.all([refreshLists(), loadCatalog()]).catch(() => undefined);
  void refreshInvitations();
}

/** Instanz-Einstellungen neu laden (z. B. nachdem der Admin die Personensuche eingeschaltet hat). */
export async function refreshInstance() {
  try {
    const instance = await get<Instance>('/api/instance');
    setState({ instance });
    applyAccent(instance.accent);
    safeSet('kiepe.instance', JSON.stringify(instance));
  } catch { /* offline */ }
}

// ---------- Einladungen ----------
export async function refreshInvitations() {
  try {
    const r = await get<{ invitations: Invitation[] }>('/api/invitations');
    setState({ invitations: r.invitations });
  } catch { /* offline oder alte Instanz */ }
}

export async function answerInvitation(id: string, accept: boolean): Promise<string | null> {
  const inv = state.invitations.find((i) => i.id === id);
  const r = await post<{ path?: string }>(`/api/invitations/${id}/${accept ? 'accept' : 'decline'}`);
  setState({ invitations: state.invitations.filter((i) => i.id !== id) });
  if (accept) await refreshLists().catch(() => undefined);
  return accept ? r.path ?? inv?.path ?? null : null;
}

export async function logout() {
  await post('/api/auth/logout').catch(() => undefined);
  disconnectLive();
  clearQueue();
  undoStack.clear();
  setState({ me: null, lists: [], details: {}, invitations: [] });
  saveNow();
  safeRemove('kiepe.me');
  safeRemove('kiepe.details');
  safeRemove('kiepe.lists');
  clearApiCache();
}

// ---------- Listen ----------
export async function refreshLists() {
  const r = await get<{ lists: ListSummary[] }>('/api/lists');
  const lists = reuse(state.lists, r.lists);
  if (lists !== state.lists) setState({ lists });
}
// ---------- Abgleich: laufende Änderungen und veraltete Antworten ----------
const inflight = new Map<string, number>();
const pendingAdds = new Map<string, Map<string, number>>();
const lastMutation = new Map<string, number>();
const refreshAgain = new Set<string>();
let refreshSeq = 0;
const latestRefresh = new Map<string, number>();

function pendingKeys(listId: string): Set<string> {
  const keys = new Set(pendingAdds.get(listId)?.keys() ?? []);
  // Anlagen, die noch in der Offline-Warteschlange stehen
  for (const q of queued()) {
    if (q.method === 'POST' && q.path === `/api/lists/${listId}/items`) for (const it of (q.body as any)?.items ?? []) keys.add(itemKey(String(it.name ?? '')));
  }
  return keys;
}
/** Umschließt eine Änderung: währenddessen eintreffende Server-Stände werden verworfen und danach neu geladen. */
async function mutation<T>(listId: string, fn: () => Promise<T>, addKeys: string[] = []): Promise<T> {
  inflight.set(listId, (inflight.get(listId) ?? 0) + 1);
  lastMutation.set(listId, Date.now());
  const adds = pendingAdds.get(listId) ?? new Map<string, number>();
  pendingAdds.set(listId, adds);
  for (const k of addKeys) adds.set(k, (adds.get(k) ?? 0) + 1);
  try {
    return await fn();
  } finally {
    for (const k of addKeys) { const n = (adds.get(k) ?? 1) - 1; if (n > 0) adds.set(k, n); else adds.delete(k); }
    const n = (inflight.get(listId) ?? 1) - 1;
    inflight.set(listId, n);
    lastMutation.set(listId, Date.now());
    if (n === 0 && refreshAgain.delete(listId) && isOnline()) void refreshList(listId);
  }
}

/** ETag der zuletzt geladenen Liste: damit fragt das Nachladen im Hintergrund nur nach Änderungen (304 = nichts Neues). */
const listEtags = new Map<string, { etag: string; at: number }>();
/** Spätestens nach dieser Zeit wird trotz ETag einmal vollständig geladen (Sicherheitsnetz, z. B. für geänderte Mitglieder). */
const FULL_REFRESH_MS = 5 * 60_000;
/** Lädt die Liste neu. Gibt false zurück, wenn sich (laut Server) nichts geändert hat. `poll`: Hintergrund-Abgleich mit If-None-Match. */
export async function refreshList(id: string, opts: { poll?: boolean } = {}): Promise<boolean | undefined> {
  // Während eine eigene Änderung unterwegs ist, würde ein Server-Stand sie optisch zurückdrehen: später laden.
  if ((inflight.get(id) ?? 0) > 0) { refreshAgain.add(id); return undefined; }
  const seq = ++refreshSeq;
  latestRefresh.set(id, seq);
  const started = Date.now();
  try {
    const known = state.details[id] ? listEtags.get(id) : undefined;
    const res = await getIfChanged<ListDetail>(`/api/lists/${id}`, opts.poll && known && started - known.at < FULL_REFRESH_MS ? known.etag : undefined);
    if (!res.changed) return false;
    const d = res.data;
    // veraltete Antwort (eine neuere Anfrage läuft oder eine Änderung kam dazwischen): verwerfen
    if (latestRefresh.get(id) !== seq) return undefined;
    if ((inflight.get(id) ?? 0) > 0 || (lastMutation.get(id) ?? 0) > started) { refreshAgain.add(id); if (!inflight.get(id)) { refreshAgain.delete(id); void refreshList(id); } return undefined; }
    if (res.etag) listEtags.set(id, { etag: res.etag, at: started }); else listEtags.delete(id);
    // Unverändertes behält seine Identität, damit nur wirklich Geändertes neu gezeichnet wird
    const merged = reuseDetail(state.details[id], { ...d, items: mergeItems(d.items, state.details[id]?.items, pendingKeys(id)) });
    const lists = reuse(state.lists, state.lists.map((l) => (l.id === id ? { ...l, ...merged.list, openCount: openCount(merged) } : l)));
    if (merged !== state.details[id] || lists !== state.lists) setState({ details: { ...state.details, [id]: merged }, lists });
    return true;
  } catch (e: any) {
    if (e?.status === 404) { listEtags.delete(id); const { [id]: _x, ...rest } = state.details; setState({ details: rest }); await refreshLists().catch(() => undefined); }
    return undefined;
  }
}
function reuseDetail(old: ListDetail | undefined, next: ListDetail): ListDetail {
  if (!old) return next;
  const items = reuse(old.items, next.items), members = reuse(old.members, next.members);
  const list = JSON.stringify(old.list) === JSON.stringify(next.list) ? old.list : next.list;
  return items === old.items && members === old.members && list === old.list ? old : { ...next, list, items, members };
}
async function refreshAll() {
  await refreshLists().catch(() => undefined);
  for (const id of Object.keys(state.details)) await refreshList(id);
}
export function openCount(d: ListDetail) {
  const today = new Date().toISOString().slice(0, 10);
  return d.items.filter((i) => i.status === 'open' && (!i.dueDate || i.dueDate <= today)).length;
}

/**
 * „Einkauf abschließen“: Erledigte verschwinden sofort, gelöscht wird erst nach der Rückgängig-Frist.
 * Rückgängig innerhalb der Frist holt sie einfach zurück, ohne dass der Server etwas gelöscht hat.
 */
export function clearDoneWithUndo(listId: string, doneText: string, undoLabel: string) {
  const before = state.details[listId];
  if (!before) return;
  mutateDetail(listId, (d) => ({ ...d, items: d.items.filter((i) => i.status !== 'done') }));
  let cancelled = false;
  toast(doneText, { label: undoLabel, run: () => { cancelled = true; mutateDetail(listId, () => before); void refreshList(listId); } });
  setTimeout(() => {
    if (cancelled) return;
    post(`/api/lists/${listId}/bulk`, { action: 'clear_recent' }).then(() => refreshList(listId)).catch((e) => { errorToast(e); void refreshList(listId); });
  }, 6000);
}

function mutateDetail(listId: string, fn: (d: ListDetail) => ListDetail) {
  const d = state.details[listId];
  if (!d) return;
  const next = fn(d);
  setState({ details: { ...state.details, [listId]: next }, lists: state.lists.map((l) => (l.id === listId ? { ...l, openCount: openCount(next) } : l)) });
}

export interface AddInput { name: string; catalogId?: string | null; icon?: string | null; category?: string | null; spec?: string }

export function entryToInput(p: ParsedEntry): AddInput {
  // vom Nutzer als eigener Artikel gelernt? Dann hat das Vorrang vor der Katalogerkennung
  const plain = parseEntry(p.raw).name;
  const custom = learnedCustom(plain) ?? (!p.item ? learnedCustom(p.name) : undefined);
  if (custom && learnedCustom(plain)) {
    return { name: custom.name ?? plain, catalogId: null, icon: custom.icon ?? matcher.guessIcon(plain), category: custom.category ?? 'other', spec: p.spec };
  }
  return {
    name: p.item?.custom && p.item.id.startsWith(OWN_PREFIX) ? p.item.de : custom?.name ?? p.name,
    catalogId: realCatalogId(p.item?.id),
    icon: p.item?.i ?? custom?.icon ?? p.hint?.i ?? matcher.guessIcon(p.name),
    category: p.item?.c ?? custom?.category ?? p.hint?.c ?? 'other',
    spec: p.spec,
  };
}

/**
 * Fügt Artikel hinzu (optimistisch). Artikel, die schon offen auf der Liste stehen und keine neue Angabe
 * mitbringen, werden NICHT erneut gesendet, sondern zurückgegeben, damit die Oberfläche sie hervorhebt.
 */
export async function addItems(listId: string, inputs: AddInput[]): Promise<{ already: Item[] }> {
  const d0 = state.details[listId];
  const already: Item[] = [];
  const send: AddInput[] = [];
  const seen = new Set<string>();
  for (const inp of inputs) {
    const k = itemKey(inp.name);
    if (!k || seen.has(k)) continue; // gleicher Artikel zweimal in einer Eingabe
    seen.add(k);
    const open = d0 ? findOpen(d0.items, inp.name) : undefined;
    if (open && (!inp.spec || inp.spec === open.spec)) { already.push(open); continue; }
    send.push(inp);
  }
  if (already.length) setState({ highlight: { listId, itemId: already[already.length - 1].id, at: Date.now() } });
  if (!send.length) return { already };
  const t0 = Date.now();
  mutateDetail(listId, (d) => {
    const items = [...d.items];
    for (const inp of send) {
      const idx = items.findIndex((i) => itemKey(i.name) === itemKey(inp.name));
      if (idx >= 0) items[idx] = { ...items[idx], status: 'open', spec: inp.spec || items[idx].spec, updatedAt: t0, dueDate: null };
      else items.push({ id: `tmp-${Math.random().toString(36).slice(2)}`, name: inp.name, catalogId: inp.catalogId ?? null, icon: inp.icon ?? null, category: inp.category ?? null, spec: inp.spec ?? '', photoId: null, status: 'open', priceCents: null, stock: null, dueDate: null, recurDays: null, position: 1e9, addedBy: state.me?.id ?? null, doneBy: null, createdAt: t0, updatedAt: t0, doneAt: null });
    }
    return { ...d, items };
  });
  // Idempotenz-Schlüssel: geht die Antwort verloren und die Anfrage wird aus der Warteschlange erneut gesendet,
  // legt der Server trotzdem nichts doppelt an.
  await mutation(listId, () => post(`/api/lists/${listId}/items`, { items: send }, true, { 'idempotency-key': newIdempotencyKey() }), send.map((i) => itemKey(i.name)));
  if (isOnline()) await refreshList(listId);
  return { already };
}

/**
 * Teilt die offenen Artikel als Textliste: System-Teilen (Handy) oder Zwischenablage (Desktop).
 * Nach Bereichen gruppiert, wenn die Liste nach Bereichen sortiert ist (in der Ladenreihenfolge).
 */
export async function shareListText(d: ListDetail): Promise<void> {
  const own = d.list.store?.sectionOrder?.length ? d.list.store.sectionOrder : d.list.sectionOrder;
  const order = [...own, ...state.catalog.categories.map((c) => c.id).filter((c) => !own.includes(c))];
  const text = listToText(d.items, { title: d.list.name, grouped: d.list.sortMode === 'section', order, categoryName, label: (i) => itemLabel(i as Item), locale: getLang() });
  const how = await shareText(d.list.name, text);
  if (how === 'copied') toast(t('list.copied'));
  else if (how === 'failed') toast(t('common.error'));
}

/** "Menge +1" für einen Artikel, der schon auf der Liste steht. */
export async function bumpQuantity(listId: string, item: Item) {
  await updateItem(listId, item.id, { spec: bumpSpec(item.spec) });
}

/**
 * Mengen-Stepper (+/− auf der Kachel): sofort lokal, dann relativ an den Server ("+1" statt "setze auf 3"),
 * damit gleichzeitige Tipps mehrerer Personen beide zählen. Jeder Tipp trägt einen eigenen Idempotenz-Schlüssel,
 * den er auch in der Offline-Warteschlange behält: wiederholt gesendet zählt er trotzdem nur einmal.
 */
export async function stepQuantity(listId: string, item: Item, delta: number) {
  const cur = state.details[listId]?.items.find((i) => i.id === item.id) ?? item;
  const spec = stepSpec(cur.spec, delta);
  if (spec === cur.spec) return;
  recordUndo(listId, { kind: 'quantity', itemId: cur.id, name: cur.name, before: { spec: cur.spec }, after: spec });
  mutateDetail(listId, (d) => ({ ...d, items: d.items.map((i) => (i.id === item.id ? { ...i, spec, updatedAt: Date.now() } : i)) }));
  const id = resolveId(listId, cur);
  if (!id) return;
  await mutation(listId, () => post(`/api/lists/${listId}/items/${id}/quantity`, { delta }, true, { 'idempotency-key': newIdempotencyKey() }));
}

/** Eigene Reihenfolge (Drag & Drop): sofort lokal, dann an den Server; andere Geräte bekommen sie per WebSocket. */
export async function reorderItems(listId: string, ids: string[]) {
  const pos = new Map(ids.map((id, i) => [id, i + 1]));
  const items = state.details[listId]?.items ?? [];
  mutateDetail(listId, (d) => ({ ...d, items: d.items.map((i) => (pos.has(i.id) ? { ...i, position: pos.get(i.id)! } : i)) }));
  const real = ids.map((id) => { const it = items.find((i) => i.id === id); return it ? resolveId(listId, it) : null; }).filter((x): x is string => !!x);
  if (!real.length) return;
  await mutation(listId, () => post(`/api/lists/${listId}/items/reorder`, { ids: real }, true));
}

/** tmp-Artikel sind noch nicht beim Server: die echte ID nach dem nächsten Abgleich suchen. */
function resolveId(listId: string, item: { id: string; name: string }): string | null {
  if (!isTemp(item.id)) return item.id;
  const real = state.details[listId]?.items.find((i) => !isTemp(i.id) && itemKey(i.name) === itemKey(item.name));
  return real?.id ?? null;
}

export async function setStatus(listId: string, item: Item, status: 'open' | 'done', opts: RecordOpts = {}) {
  const cur = state.details[listId]?.items.find((i) => i.id === item.id) ?? item;
  if (opts.record !== false && cur.status !== status) recordUndo(listId, { kind: 'status', item: undoItem(cur), from: cur.status });
  mutateDetail(listId, (d) => ({ ...d, items: d.items.map((i) => (i.id === item.id ? { ...i, status, doneAt: status === 'done' ? Date.now() : null, updatedAt: Date.now() } : i)) }));
  const id = resolveId(listId, item);
  if (!id) return;
  await mutation(listId, () => patch(`/api/lists/${listId}/items/${id}`, { status }, true));
  if (item.recurDays && isOnline()) await refreshList(listId);
}

export async function updateItem(listId: string, itemId: string, changes: Partial<Item>, opts: RecordOpts = {}) {
  const cur = state.details[listId]?.items.find((i) => i.id === itemId);
  if (cur && opts.record !== false) {
    const before = diffBefore(cur as unknown as Record<string, unknown>, changes as Record<string, unknown>);
    if (Object.keys(before).length) recordUndo(listId, { kind: 'edit', itemId, name: cur.name, before });
  }
  mutateDetail(listId, (d) => ({ ...d, items: d.items.map((i) => (i.id === itemId ? { ...i, ...changes } : i)) }));
  const id = cur ? resolveId(listId, cur) : itemId;
  if (!id || isTemp(id)) return;
  await mutation(listId, () => patch(`/api/lists/${listId}/items/${id}`, changes, true));
}

export async function removeItem(listId: string, itemId: string, opts: RecordOpts = {}) {
  const cur = state.details[listId]?.items.find((i) => i.id === itemId);
  if (cur && opts.record !== false) recordUndo(listId, { kind: 'delete', item: undoItem(cur) });
  mutateDetail(listId, (d) => ({ ...d, items: d.items.filter((i) => i.id !== itemId) }));
  const id = cur ? resolveId(listId, cur) : itemId;
  if (!id || isTemp(id)) return;
  await mutation(listId, () => del(`/api/lists/${listId}/items/${id}`, true));
}

// ---------- Rückgängig (mehrstufig, pro Liste und Tab) ----------
interface RecordOpts { /** false: nicht im Rückgängig-Verlauf ablegen (z. B. beim Rückgängigmachen selbst) */ record?: boolean }
export const undoStack = new UndoStack(20, sessionStore());
undoStack.onChange(() => emit(!lean));
const undoItem = (i: Item): UndoItem => ({ id: i.id, name: i.name, catalogId: i.catalogId, icon: i.icon, category: i.category, spec: i.spec, status: i.status, priceCents: i.priceCents, recurDays: i.recurDays, stock: i.stock });
export function recordUndo(listId: string, action: UndoAction): UndoEntry { return undoStack.push(listId, action); }
export const undoCount = (listId: string) => undoStack.size(listId);
export const lastUndo = (listId: string) => undoStack.peek(listId);

/** Aktuellen Artikel zu einem Verlaufseintrag finden (per ID, sonst per Name, falls er inzwischen eine echte ID hat). */
function findForUndo(listId: string, id: string, name: string): Item | undefined {
  const items = state.details[listId]?.items ?? [];
  return items.find((i) => i.id === id) ?? items.find((i) => itemKey(i.name) === itemKey(name));
}

export function undoLabel(e: UndoEntry): string {
  switch (e.kind) {
    case 'status': return t(e.from === 'open' ? 'undo.what.check' : 'undo.what.reopen', { name: e.item.name });
    case 'delete': return t('undo.what.delete', { name: e.item.name });
    case 'edit': return t('undo.what.edit', { name: e.name });
    case 'quantity': return t('undo.what.quantity', { name: e.name });
    case 'bulk': return t('undo.what.bulk', { n: e.ids.length });
  }
}

/** Macht den neuesten (oder einen bestimmten) Schritt rückgängig. Gibt den Eintrag zurück oder undefined, wenn nichts da war. */
export async function undo(listId: string, entryId?: string): Promise<UndoEntry | undefined> {
  const e = undoStack.take(listId, entryId);
  if (!e) return undefined;
  const no = { record: false };
  if (e.kind === 'status') {
    const cur = findForUndo(listId, e.item.id, e.item.name);
    if (!cur) throw new Error(t('undo.gone', { name: e.item.name }));
    await setStatus(listId, cur, e.from, no);
  } else if (e.kind === 'delete') {
    const i = e.item;
    mutateDetail(listId, (d) => (d.items.some((x) => itemKey(x.name) === itemKey(i.name)) ? d : { ...d, items: [...d.items, {
      id: `tmp-${Math.random().toString(36).slice(2)}`, name: i.name, catalogId: i.catalogId, icon: i.icon, category: i.category, spec: i.spec, photoId: null,
      status: 'open', priceCents: i.priceCents ?? null, stock: i.stock ?? null, dueDate: null, recurDays: i.recurDays ?? null, position: 1e9,
      addedBy: state.me?.id ?? null, doneBy: null, createdAt: Date.now(), updatedAt: Date.now(), doneAt: null,
    }] }));
    await mutation(listId, () => post(`/api/lists/${listId}/items`, {
      items: [{ name: i.name, catalogId: i.catalogId, icon: i.icon, category: i.category, spec: i.spec, priceCents: i.priceCents ?? null, recurDays: i.recurDays ?? null, stock: i.stock ?? null }],
    }, true, { 'idempotency-key': newIdempotencyKey() }), [itemKey(i.name)]);
    if (isOnline()) await refreshList(listId);
  } else if (e.kind === 'edit' || e.kind === 'quantity') {
    const cur = findForUndo(listId, e.itemId, e.name);
    if (!cur) throw new Error(t('undo.gone', { name: e.name }));
    await updateItem(listId, cur.id, e.before as Partial<Item>, no);
  } else if (e.kind === 'bulk') {
    mutateDetail(listId, (d) => ({ ...d, items: d.items.map((i) => (e.ids.includes(i.id) ? { ...i, status: 'open', doneAt: null } : i)) }));
    await mutation(listId, () => post(`/api/lists/${listId}/bulk`, { action: 'reopen_ids', ids: e.ids }, true));
    if (isOnline()) await refreshList(listId);
  }
  return e;
}

export async function updateList(listId: string, changes: Record<string, unknown>) {
  const d = await patch<ListDetail>(`/api/lists/${listId}`, changes);
  if (d?.list) {
    setState({ details: { ...state.details, [listId]: d } });
    setState({ lists: state.lists.map((l) => (l.id === listId ? { ...l, ...d.list } : l)) });
  }
}

export async function createList(name: string, kind: ListSummary['kind'] = 'shopping') {
  const d = await post<ListDetail>('/api/lists', { name, kind });
  await refreshLists();
  setState({ details: { ...state.details, [d.list.id]: d } });
  return d.list.id;
}

// ---------- Echtzeit ----------
let ws: WebSocket | null = null;
let wsList = '';
let pollTimer: ReturnType<typeof setTimeout> | undefined;
let retry = 0;
export function connectLive(listId: string) {
  if (wsList === listId && ws && ws.readyState <= 1) return;
  disconnectLive();
  wsList = listId;
  const open = () => {
    if (wsList !== listId) return;
    try {
      ws = openLive(`/api/lists/${listId}/live`);
    } catch { startPolling(listId); return; }
    ws.onopen = () => { retry = 0; stopPolling(); lastPong = Date.now(); };
    ws.onmessage = (ev) => {
      lastPong = Date.now();
      if (ev.data === 'pong') return;
      const msg = JSON.parse(ev.data);
      // eigenes Echo dieses Tabs ignorieren (Kennung pro Tab, nicht pro Konto: andere Geräte desselben Kontos synchronisieren mit)
      if (msg.type === 'changed' && msg.client !== CLIENT_ID) scheduleRefresh(listId);
      if (msg.type === 'presence' || msg.type === 'hello') setState({ presence: { ...state.presence, [listId]: msg.online } });
      if (msg.type === 'notice' && msg.by !== state.me?.id) {
        const key = `notify.${msg.kind}` as any;
        toast(msg.message ? `${msg.name}: ${msg.message}` : `${msg.name} · ${t(key)}`);
      }
    };
    ws.onclose = () => {
      if (wsList !== listId) return;
      startPolling(listId);
      retry = Math.min(retry + 1, 4);
      setTimeout(open, 1000 * 2 ** (retry - 1)); // 1, 2, 4, 8, 8 Sekunden
    };
  };
  open();
}
export function disconnectLive() {
  wsList = '';
  stopPolling();
  if (ws) { ws.onclose = null; ws.close(); ws = null; }
}
/**
 * Rückfall ohne WebSocket: alle 20 s nachsehen, aber nur mit If-None-Match (unverändert = 304, fast keine Datenbankzeilen)
 * und nur bei sichtbarem Tab. Bleibt lange alles ruhig, wird seltener gefragt.
 */
let polling = false;
function startPolling(listId: string) {
  if (polling) return;
  polling = true;
  let quiet = 0;
  const tick = async () => {
    if (!polling) return;
    if (isVisible()) quiet = (await refreshList(listId, { poll: true })) === false ? quiet + 1 : 0;
    if (polling) pollTimer = setTimeout(() => void tick(), getSaverLevel() ? 120_000 : quiet >= 6 ? 60_000 : 20_000);
  };
  pollTimer = setTimeout(() => void tick(), 20_000);
}
function stopPolling() { polling = false; if (pollTimer) { clearTimeout(pollTimer); pollTimer = undefined; } }
// Mehrere Änderungsmeldungen kurz hintereinander (z. B. mehrere abgehakte Artikel) laden die Liste nur einmal.
let refreshTimer: ReturnType<typeof setTimeout> | undefined;
function scheduleRefresh(listId: string) {
  if (refreshTimer) return;
  refreshTimer = setTimeout(() => { refreshTimer = undefined; if (wsList === listId) void refreshList(listId); }, 120);
}
// Herzschlag: Mobile Browser lassen die Verbindung im Hintergrund oft unbemerkt sterben. Kommt auf ein Ping keine Antwort, neu verbinden.
let lastPong = Date.now();
setInterval(() => {
  if (!ws || ws.readyState !== 1) return;
  if (Date.now() - lastPong > 45000) { try { ws.close(); } catch { /* weg */ } return; }
  ws.send('ping');
}, 20000);
// Zurück in die App oder wieder online: sofort nachladen und, falls nötig, neu verbinden.
function resumeLive() {
  if (!wsList || !isVisible()) return;
  const id = wsList;
  void refreshList(id);
  if (!ws || ws.readyState > 1 || Date.now() - lastPong > 45000) { retry = 0; wsList = ''; connectLive(id); }
}
onResume(resumeLive);

// ---------- Hinweise ----------
let toastId = 0;
export function toast(text: string, action?: Toast['action']) {
  const id = ++toastId;
  setState({ toasts: [...state.toasts, { id, text, action }] });
  setTimeout(() => setState({ toasts: state.toasts.filter((x) => x.id !== id) }), action ? 6000 : 3500);
}
export function errorToast(e: unknown) { toast((e as Error)?.message || t('common.error')); }

export { api };
