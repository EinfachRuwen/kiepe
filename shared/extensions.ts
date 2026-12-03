// Erweiterungen: gemeinsame Konstanten für Worker und App (Rechte, Ereignisse, Orte für Links, Link-Vorlagen).
// Ausführliche Beschreibung für Entwicklerinnen und Entwickler: docs/ERWEITERUNGEN.md

/** Rechte, die eine Erweiterung im Manifest anfragen kann. Lesen = GET/HEAD, Schreiben = alles andere. */
export const EXT_PERMISSIONS = ['profile:read', 'recipes:read', 'recipes:write', 'mealplan:read', 'mealplan:write', 'lists:read', 'lists:write'] as const;
export type ExtPermission = (typeof EXT_PERMISSIONS)[number];

export const PERMISSION_TEXT: Record<ExtPermission, { de: string; en: string }> = {
  'profile:read': { de: 'Deinen Namen und deine Spracheinstellung sehen', en: 'See your name and language' },
  'recipes:read': { de: 'Deine Rezepte, Kochbücher und Ordner lesen', en: 'Read your recipes, cookbooks and folders' },
  'recipes:write': { de: 'Rezepte anlegen, ändern und löschen', en: 'Create, change and delete recipes' },
  'mealplan:read': { de: 'Deinen Essensplan lesen', en: 'Read your meal plan' },
  'mealplan:write': { de: 'Mahlzeiten planen, verschieben und entfernen', en: 'Plan, move and remove meals' },
  'lists:read': { de: 'Deine Einkaufslisten lesen', en: 'Read your shopping lists' },
  'lists:write': { de: 'Artikel auf deine Listen setzen, abhaken und löschen', en: 'Add, check off and delete items on your lists' },
};

/** Ereignisse für Webhooks und das Recht, das dafür nötig ist (null = immer erlaubt). */
export const EXT_EVENTS = {
  'mealplan.created': 'mealplan:read',
  'mealplan.updated': 'mealplan:read',
  'mealplan.deleted': 'mealplan:read',
  'recipe.created': 'recipes:read',
  'recipe.updated': 'recipes:read',
  'recipe.deleted': 'recipes:read',
  'list.items_added': 'lists:read',
  'list.item_checked': 'lists:read',
  'list.item_unchecked': 'lists:read',
  'extension.disconnected': null,
  ping: null,
} as const satisfies Record<string, ExtPermission | null>;
export type ExtEvent = keyof typeof EXT_EVENTS;
/** Ereignisse, die eine Erweiterung abonnieren kann (ping und extension.disconnected kommen immer). */
export const SUBSCRIBABLE_EVENTS = (Object.keys(EXT_EVENTS) as ExtEvent[]).filter((e) => e !== 'ping' && e !== 'extension.disconnected');

/** Orte in der App, an denen eine Erweiterung Links zeigen kann, und die Platzhalter, die dort gelten. */
export const LINK_PLACES = {
  recipe: ['kiepe', 'recipe.id', 'recipe.title'],
  mealplan: ['kiepe', 'week', 'from', 'to'],
  settings: ['kiepe'],
} as const;
export type LinkPlace = keyof typeof LINK_PLACES;

export interface ExtLink { place: LinkPlace; label: string; url: string }

export interface ExtManifest {
  kiepe: 1;
  id: string;
  name: string;
  version: string;
  description?: string;
  author?: string;
  homepage?: string;
  icon?: string;
  permissions: ExtPermission[];
  webhook?: { url: string; events: ExtEvent[] };
  connect?: { url: string };
  links?: ExtLink[];
}

/** Platzhalter wie {recipe.id} in einer Link-Vorlage; Werte werden URL-kodiert eingesetzt. */
const VAR_RE = /\{([a-z]+(?:\.[a-z]+)?)\}/g;

export function templateVars(template: string): string[] {
  return [...template.matchAll(VAR_RE)].map((m) => m[1]);
}

export function fillTemplate(template: string, vars: Record<string, string | undefined>): string {
  return template.replace(VAR_RE, (_m, k: string) => encodeURIComponent(vars[k] ?? ''));
}

/** https überall, http nur für localhost (Entwicklung). */
export function allowedLinkUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    if (u.protocol === 'https:') return true;
    return u.protocol === 'http:' && /^(localhost|127\.0\.0\.1|\[::1\])$/.test(u.hostname);
  } catch { return false; }
}

/** Montag (JJJJ-MM-TT) der Woche, in der der Tag liegt. */
export function mondayOf(day: string): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}
