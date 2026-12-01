import data from './catalog.json';
import type { Catalog } from './types';

export const builtinCatalog = data as unknown as Catalog;
export const categoryById = new Map(builtinCatalog.categories.map((c) => [c.id, c]));
