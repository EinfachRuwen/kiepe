/**
 * Vorlagen für die Reihenfolge der Bereiche in typischen Läden. Startpunkt beim Anlegen eines Geschäfts:
 * Kiepe erkennt die Kette am Namen („Rewe Südstadt“ → Vollsortimenter) und lernt danach beim Abhaken
 * die echte Reihenfolge des eigenen Ladens dazu (siehe store_category_pairs).
 *
 * Grundmuster (Handelsliteratur, Verbraucherzentrale, Kaufland-Unternehmensinfo): Obst und Gemüse am Eingang,
 * Frische an der Wand, Trockensortiment in der Mitte, Tiefkühl und Getränke gegen Ende, Kasse zuletzt.
 * Kettenspezifisch: Lidl mit Backstation direkt am Eingang, Aldi/Penny/Netto mit Brot nach Obst und Gemüse,
 * Vollsortimenter mit Frischetheke nach dem Gemüse, Drogeriemärkte ohne Frische.
 */
export interface StoreTemplate {
  id: string;
  de: string;
  en: string;
  /** Kurz, woran man den Ladentyp erkennt */
  hint: string;
  /** Namen, an denen die Kette erkannt wird (Kleinbuchstaben, Wortanfang) */
  match: string[];
  /** Bereiche in Laufrichtung; nicht genannte folgen in der Standardreihenfolge */
  order: string[];
}

const NONFOOD_TAIL = ['kitchen_home', 'office', 'party', 'electronics', 'clothing', 'sport_travel', 'garden', 'diy', 'car_bike'];

export const STORE_TEMPLATES: StoreTemplate[] = [
  {
    id: 'discounter', de: 'Discounter', en: 'Discount supermarket', hint: 'Aldi, Penny, Netto, Norma',
    match: ['aldi', 'penny', 'netto', 'norma', 'diska', 'nah und gut'],
    order: ['fruit_veg', 'bread', 'dairy', 'meat_fish', 'breakfast', 'staples', 'baking_spices', 'sweets', 'household', 'drugstore', 'baby', 'pets', ...NONFOOD_TAIL, 'frozen', 'beverages', 'alcohol'],
  },
  {
    id: 'lidl', de: 'Lidl', en: 'Lidl', hint: 'Backstation direkt am Eingang',
    match: ['lidl'],
    order: ['bread', 'fruit_veg', 'dairy', 'meat_fish', 'breakfast', 'staples', 'baking_spices', 'sweets', 'frozen', ...NONFOOD_TAIL, 'household', 'drugstore', 'baby', 'pets', 'beverages', 'alcohol'],
  },
  {
    id: 'supermarket', de: 'Supermarkt', en: 'Supermarket', hint: 'Rewe, Edeka, Tegut, Globus, Marktkauf',
    match: ['rewe', 'edeka', 'e center', 'e-center', 'marktkauf', 'tegut', 'globus', 'famila', 'combi', 'hit', 'bünting', 'migros', 'coop', 'spar', 'billa', 'merkur', 'interspar', 'kaiser', 'nahkauf', 'konsum', 'cap markt'],
    order: ['fruit_veg', 'bread', 'meat_fish', 'dairy', 'breakfast', 'staples', 'baking_spices', 'sweets', 'frozen', 'drugstore', 'pharmacy', 'baby', 'household', 'pets', 'beverages', 'alcohol', ...NONFOOD_TAIL],
  },
  {
    id: 'hypermarket', de: 'SB-Warenhaus', en: 'Hypermarket', hint: 'Kaufland, real: mit großer Non-Food-Abteilung',
    match: ['kaufland', 'real', 'v-markt', 'v markt', 'toom markt'],
    order: ['fruit_veg', 'bread', 'meat_fish', 'dairy', 'frozen', 'breakfast', 'staples', 'baking_spices', 'sweets', 'drugstore', 'pharmacy', 'baby', 'household', 'pets', ...NONFOOD_TAIL, 'beverages', 'alcohol'],
  },
  {
    id: 'organic', de: 'Bio-Markt', en: 'Organic store', hint: 'Alnatura, denns, Basic, Bio Company',
    match: ['alnatura', 'denns', "denn's", 'basic', 'bio company', 'biomarkt', 'bio-markt', 'vollcorner', 'ebl'],
    order: ['fruit_veg', 'bread', 'dairy', 'meat_fish', 'breakfast', 'staples', 'baking_spices', 'sweets', 'frozen', 'drugstore', 'household', 'baby', 'beverages', 'alcohol', ...NONFOOD_TAIL],
  },
  {
    id: 'drugstore', de: 'Drogeriemarkt', en: 'Drugstore', hint: 'dm, Rossmann, Müller, Budni',
    match: ['dm', 'rossmann', 'müller', 'mueller', 'budni', 'bipa'],
    order: ['drugstore', 'pharmacy', 'baby', 'household', 'breakfast', 'sweets', 'beverages', 'pets', 'office', 'party', 'kitchen_home', 'garden'],
  },
  {
    id: 'beverages', de: 'Getränkemarkt', en: 'Beverage store', hint: 'Getränke, Bier und Wein',
    match: ['getränke', 'getraenke', 'trinkgut', 'fristo', 'hol ab', 'logo', 'orterer', 'rewe getränke'],
    order: ['beverages', 'alcohol', 'sweets', 'party'],
  },
  {
    id: 'diy', de: 'Baumarkt', en: 'Hardware store', hint: 'Obi, Hornbach, Bauhaus, Toom',
    match: ['obi', 'hornbach', 'bauhaus', 'toom', 'hagebau', 'globus baumarkt', 'bauking'],
    order: ['diy', 'garden', 'household', 'kitchen_home', 'electronics', 'car_bike', 'pets'],
  },
];

const norm = (s: string) => s.toLowerCase().normalize('NFC').replace(/\s+/g, ' ').trim();

/** Vorlage anhand des Geschäftsnamens („REWE City Südstadt“ → Supermarkt). */
export function templateForName(name: string): StoreTemplate | null {
  const n = ` ${norm(name)} `;
  let best: { t: StoreTemplate; len: number; at: number } | null = null;
  for (const t of STORE_TEMPLATES) {
    for (const m of t.match) {
      // ganzes Wort („aldi süd“, „rewe-markt“). Der Treffer weiter vorn gewinnt (Kette steht meist zuerst: „Edeka Müller“),
      // bei gleicher Stelle der längere („rewe getränke“ vor „rewe“)
      const i = n.indexOf(` ${m}`);
      if (i < 0 || !/[\s\-.,]/.test(n[i + m.length + 1] ?? ' ')) continue;
      if (!best || i < best.at || (i === best.at && m.length > best.len)) best = { t, len: m.length, at: i };
    }
  }
  return best?.t ?? null;
}

/** Vollständige Reihenfolge: Vorlage zuerst, dann alle übrigen Bereiche in Standardreihenfolge. */
export function templateOrder(t: StoreTemplate, allCategoryIds: string[]): string[] {
  return [...new Set([...t.order.filter((c) => allCategoryIds.includes(c)), ...allCategoryIds])];
}
