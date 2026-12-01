import { useEffect, useState } from 'preact/hooks';
import { api, del, flushQueue, get, onQueueChange, patch, post, queued, setCsrf } from './api';
import { builtinCatalog } from '../../shared/catalog';
import { applyOverrides } from '../../shared/overrides';
import { Matcher } from '../../shared/matcher';
import { normalize } from '../../shared/normalize';
import type { Catalog, CatalogItem, Lang } from '../../shared/types';
import { parseEntry, type ParsedEntry } from '../../shared/parser';
import { setLang, t } from './i18n';
import iconData from '../../shared/icons.json';

// ---------- Typen ----------
export interface Instance { name: string; accent: string; welcomeText: string; registrationOpen: boolean; setupRequired: boolean; emailEnabled: boolean; vapidPublicKey: string; version: string }
export interface User { id: string; email: string; name: string; role: 'admin' | 'user'; lang: Lang; theme: 'system' | 'light' | 'dark'; email_verified: number; notify_push: number; notify_digest: number; default_list_id: string | null }
export interface ListSummary { id: string; name: string; kind: 'shopping' | 'pantry' | 'template'; theme: string; icon: string; sortMode: string; sectionOrder: string[]; storeId: string | null; budgetCents: number | null; currency: string; role: 'owner' | 'editor' | 'viewer'; openCount?: number; memberCount?: number; ownerId: string }
export interface Item { id: string; name: string; catalogId: string | null; icon: string | null; category: string | null; spec: string; photoId: string | null; status: 'open' | 'done'; priceCents: number | null; stock: number | null; dueDate: string | null; recurDays: number | null; position: number; addedBy: string | null; doneBy: string | null; createdAt: number; updatedAt: number; doneAt: number | null }
export interface Member { id: string; name: string; email: string; role: string }
export interface ListDetail { list: ListSummary & { store: { id: string; name: string; sectionOrder: string[] } | null }; items: Item[]; members: Member[] }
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
}

const cachedDetails = (() => { try { return JSON.parse(localStorage.getItem('kiepe.details') ?? '{}'); } catch { return {}; } })();
const cachedLists = (() => { try { return JSON.parse(localStorage.getItem('kiepe.lists') ?? '[]'); } catch { return []; } })();

const state: State = {
  ready: false, instance: null, me: null, lists: cachedLists, details: cachedDetails, catalog: builtinCatalog,
  toasts: [], online: navigator.onLine, queue: queued().length, presence: {},
};
const subs = new Set<() => void>();
export function getState() { return state; }
export function setState(p: Partial<State>) {
  Object.assign(state, p);
  if (p.details) localStorage.setItem('kiepe.details', JSON.stringify(state.details));
  if (p.lists) localStorage.setItem('kiepe.lists', JSON.stringify(state.lists));
  subs.forEach((s) => s());
}
export function useStore<T>(sel: (s: State) => T): T {
  const [, force] = useState(0);
  useEffect(() => { const f = () => force((n) => n + 1); subs.add(f); return () => { subs.delete(f); }; }, []);
  return sel(state);
}

// ---------- Katalog & Erkennung ----------
let matcher = new Matcher(builtinCatalog.items);
let learnedNames: Record<string, { name?: string; icon?: string; category?: string }> = {};
export const getMatcher = () => matcher;
export const extraIcons = new Set<string>(iconData.extra);
export const allIcons: string[] = [...iconData.main, ...iconData.extra];
export function catalogItem(id: string | null | undefined): CatalogItem | undefined { return id ? matcher.get(id) : undefined; }
export function itemLabel(it: { catalogId: string | null; name: string }): string {
  const c = catalogItem(it.catalogId);
  return c && state.me?.lang === 'en' && normalize(c.de) === normalize(it.name) ? c.en : it.name;
}
export function categoryName(id: string | null | undefined): string {
  const c = state.catalog.categories.find((x) => x.id === id);
  if (!c) return state.me?.lang === 'en' ? 'Other' : 'Sonstiges';
  return state.me?.lang === 'en' ? c.en : c.de;
}

async function loadCatalog() {
  try {
    const o = await get('/api/catalog/overrides');
    const catalog = applyOverrides(builtinCatalog, o);
    matcher = new Matcher(catalog.items.filter((i) => !i.hidden));
    setState({ catalog });
  } catch { /* offline: eingebauter Katalog */ }
  try {
    const l = await get<{ terms: Array<{ term: string; catalog_id: string | null; name: string | null; icon: string | null; category: string | null }>; usage: Record<string, number> }>('/api/learned');
    const learned: Record<string, string> = {};
    learnedNames = {};
    for (const r of l.terms) {
      if (r.catalog_id) learned[r.term] = r.catalog_id;
      else learnedNames[r.term] = { name: r.name ?? undefined, icon: r.icon ?? undefined, category: r.category ?? undefined };
    }
    matcher.setLearned(learned);
    matcher.setUsage(l.usage);
  } catch { /* egal */ }
}
export function learnedCustom(term: string) { return learnedNames[normalize(term)]; }

export async function learn(term: string, data: { catalogId?: string | null; name?: string; icon?: string; category?: string }) {
  await post('/api/learned', { term, ...data }).catch(() => undefined);
  const n = normalize(term);
  if (data.catalogId) matcher.setLearned({ ...(matcher as any).learned, [n]: data.catalogId });
  else learnedNames[n] = { name: data.name, icon: data.icon, category: data.category };
}

// ---------- Sitzung ----------
export async function boot() {
  window.addEventListener('online', () => { setState({ online: true }); void flushQueue().then(refreshAll); });
  window.addEventListener('offline', () => setState({ online: false }));
  onQueueChange(() => setState({ queue: queued().length }));
  try {
    const instance = await get<Instance>('/api/instance');
    setState({ instance });
    document.documentElement.style.setProperty('--accent', instance.accent);
  } catch { /* offline */ }
  try {
    const me = await get<{ user: User; csrf: string }>('/api/me');
    setCsrf(me.csrf);
    applyUser(me.user);
    setState({ me: me.user });
    localStorage.setItem('kiepe.me', JSON.stringify(me.user));
    await Promise.all([refreshLists(), loadCatalog()]);
    void flushQueue();
  } catch (e: any) {
    if (e?.status === 401) { localStorage.removeItem('kiepe.me'); setState({ me: null }); }
    else {
      // offline: zuletzt bekannten Nutzer verwenden
      const cached = localStorage.getItem('kiepe.me');
      if (cached) { const u = JSON.parse(cached); applyUser(u); setState({ me: u }); }
    }
  }
  setState({ ready: true });
}

export function applyUser(u: User) {
  setLang(u.lang === 'en' ? 'en' : 'de');
  const root = document.documentElement;
  root.dataset.theme = u.theme;
}

export async function afterLogin(csrf: string) {
  setCsrf(csrf);
  const me = await get<{ user: User; csrf: string }>('/api/me');
  setCsrf(me.csrf);
  applyUser(me.user);
  setState({ me: me.user });
  localStorage.setItem('kiepe.me', JSON.stringify(me.user));
  await Promise.all([refreshLists(), loadCatalog()]);
}

export async function logout() {
  await post('/api/auth/logout').catch(() => undefined);
  localStorage.removeItem('kiepe.me');
  localStorage.removeItem('kiepe.details');
  localStorage.removeItem('kiepe.lists');
  setState({ me: null, lists: [], details: {} });
}

// ---------- Listen ----------
export async function refreshLists() {
  const r = await get<{ lists: ListSummary[] }>('/api/lists');
  setState({ lists: r.lists });
}
export async function refreshList(id: string) {
  try {
    const d = await get<ListDetail>(`/api/lists/${id}`);
    setState({ details: { ...state.details, [id]: d } });
    setState({ lists: state.lists.map((l) => (l.id === id ? { ...l, ...d.list, openCount: openCount(d) } : l)) });
  } catch (e: any) {
    if (e?.status === 404) { const { [id]: _x, ...rest } = state.details; setState({ details: rest }); await refreshLists().catch(() => undefined); }
  }
}
async function refreshAll() {
  await refreshLists().catch(() => undefined);
  for (const id of Object.keys(state.details)) await refreshList(id);
}
export function openCount(d: ListDetail) {
  const today = new Date().toISOString().slice(0, 10);
  return d.items.filter((i) => i.status === 'open' && (!i.dueDate || i.dueDate <= today)).length;
}

function mutateDetail(listId: string, fn: (d: ListDetail) => ListDetail) {
  const d = state.details[listId];
  if (!d) return;
  const next = fn(d);
  setState({ details: { ...state.details, [listId]: next } });
  setState({ lists: state.lists.map((l) => (l.id === listId ? { ...l, openCount: openCount(next) } : l)) });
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
    name: custom?.name ?? p.name,
    catalogId: p.item?.id ?? null,
    icon: p.item?.i ?? custom?.icon ?? p.hint?.i ?? matcher.guessIcon(p.name),
    category: p.item?.c ?? custom?.category ?? p.hint?.c ?? 'other',
    spec: p.spec,
  };
}

export async function addItems(listId: string, inputs: AddInput[]) {
  if (!inputs.length) return;
  const t0 = Date.now();
  mutateDetail(listId, (d) => {
    const items = [...d.items];
    for (const inp of inputs) {
      const ex = items.find((i) => normalize(i.name) === normalize(inp.name));
      if (ex) Object.assign(ex, { status: 'open', spec: inp.spec ?? ex.spec, updatedAt: t0, dueDate: null });
      else items.push({ id: `tmp-${Math.random().toString(36).slice(2)}`, name: inp.name, catalogId: inp.catalogId ?? null, icon: inp.icon ?? null, category: inp.category ?? null, spec: inp.spec ?? '', photoId: null, status: 'open', priceCents: null, stock: null, dueDate: null, recurDays: null, position: 1e9, addedBy: state.me?.id ?? null, doneBy: null, createdAt: t0, updatedAt: t0, doneAt: null });
    }
    return { ...d, items };
  });
  await post(`/api/lists/${listId}/items`, { items: inputs }, true);
  if (navigator.onLine) await refreshList(listId);
}

export async function setStatus(listId: string, item: Item, status: 'open' | 'done') {
  mutateDetail(listId, (d) => ({ ...d, items: d.items.map((i) => (i.id === item.id ? { ...i, status, doneAt: status === 'done' ? Date.now() : null, updatedAt: Date.now() } : i)) }));
  if (item.id.startsWith('tmp-')) return;
  await patch(`/api/lists/${listId}/items/${item.id}`, { status }, true);
  if (item.recurDays && navigator.onLine) await refreshList(listId);
}

export async function updateItem(listId: string, itemId: string, changes: Partial<Item>) {
  mutateDetail(listId, (d) => ({ ...d, items: d.items.map((i) => (i.id === itemId ? { ...i, ...changes } : i)) }));
  if (itemId.startsWith('tmp-')) return;
  await patch(`/api/lists/${listId}/items/${itemId}`, changes, true);
}

export async function removeItem(listId: string, itemId: string) {
  mutateDetail(listId, (d) => ({ ...d, items: d.items.filter((i) => i.id !== itemId) }));
  if (itemId.startsWith('tmp-')) return;
  await del(`/api/lists/${listId}/items/${itemId}`, true);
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
let pollTimer: number | undefined;
let retry = 0;
export function connectLive(listId: string) {
  if (wsList === listId && ws && ws.readyState <= 1) return;
  disconnectLive();
  wsList = listId;
  const open = () => {
    if (wsList !== listId) return;
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    try {
      ws = new WebSocket(`${proto}://${location.host}/api/lists/${listId}/live`);
    } catch { startPolling(listId); return; }
    ws.onopen = () => { retry = 0; stopPolling(); };
    ws.onmessage = (ev) => {
      if (ev.data === 'pong') return;
      const msg = JSON.parse(ev.data);
      if (msg.type === 'changed' && msg.by !== state.me?.id) void refreshList(listId);
      if (msg.type === 'presence' || msg.type === 'hello') setState({ presence: { ...state.presence, [listId]: msg.online } });
      if (msg.type === 'notice' && msg.by !== state.me?.id) {
        const key = `notify.${msg.kind}` as any;
        toast(msg.message ? `${msg.name}: ${msg.message}` : `${msg.name} · ${t(key)}`);
      }
    };
    ws.onclose = () => {
      if (wsList !== listId) return;
      startPolling(listId);
      retry = Math.min(retry + 1, 6);
      setTimeout(open, 1000 * 2 ** retry);
    };
  };
  open();
}
export function disconnectLive() {
  wsList = '';
  stopPolling();
  if (ws) { ws.onclose = null; ws.close(); ws = null; }
}
function startPolling(listId: string) {
  if (pollTimer) return;
  pollTimer = window.setInterval(() => { if (document.visibilityState === 'visible') void refreshList(listId); }, 20000);
}
function stopPolling() { if (pollTimer) { clearInterval(pollTimer); pollTimer = undefined; } }
setInterval(() => { if (ws?.readyState === 1) ws.send('ping'); }, 30000);

// ---------- Hinweise ----------
let toastId = 0;
export function toast(text: string, action?: Toast['action']) {
  const id = ++toastId;
  setState({ toasts: [...state.toasts, { id, text, action }] });
  setTimeout(() => setState({ toasts: state.toasts.filter((x) => x.id !== id) }), action ? 6000 : 3500);
}
export function errorToast(e: unknown) { toast((e as Error)?.message || t('common.error')); }

export { api };
