import type { Env } from './env';
import { builtinCatalog } from '../shared/catalog';
import { Matcher } from '../shared/matcher';
import type { Catalog, CatalogItem } from '../shared/types';
import { applyOverrides, type OverrideRow, type CategoryOverrideRow } from '../shared/overrides';
export type { OverrideRow, CategoryOverrideRow };
import { getSetting, invalidateSettings } from './db';

interface Loaded { version: string; catalog: Catalog; byId: Map<string, CatalogItem>; matcher: Matcher }
let cache: Loaded | null = null;

export async function catalogOverrides(env: Env) {
  const [items, cats] = await Promise.all([
    env.DB.prepare('SELECT * FROM catalog_overrides').all<OverrideRow>(),
    env.DB.prepare('SELECT * FROM category_overrides').all<CategoryOverrideRow>(),
  ]);
  return { items: items.results, categories: cats.results };
}

export async function loadCatalog(env: Env): Promise<Loaded> {
  const version = (await getSetting(env, 'catalog_version')) ?? '0';
  if (cache && cache.version === version) return cache;
  const catalog = applyOverrides(builtinCatalog, await catalogOverrides(env));
  const visible = catalog.items.filter((i) => !i.hidden);
  cache = { version, catalog, byId: new Map(visible.map((i) => [i.id, i])), matcher: new Matcher(visible) };
  return cache;
}

export async function bumpCatalogVersion(env: Env) {
  await env.DB.prepare("INSERT INTO settings (key, value) VALUES ('catalog_version', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").bind(String(Date.now())).run();
  invalidateSettings(env);
}
