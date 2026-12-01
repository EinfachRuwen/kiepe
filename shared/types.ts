export interface CatalogCategory { id: string; de: string; en: string; icon: string }
/** Katalogartikel: id, deutscher/englischer Name, Kategorie, Icon, Synonyme */
export interface CatalogItem { id: string; de: string; en: string; c: string; i: string; s: string[]; custom?: boolean; hidden?: boolean }
export interface Catalog { version: number; categories: CatalogCategory[]; items: CatalogItem[] }
export type Lang = 'de' | 'en';
