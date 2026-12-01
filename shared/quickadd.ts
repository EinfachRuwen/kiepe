import { normalize } from './normalize';

/**
 * Schnell hinzufügen für Siri, Kurzbefehle und Links wie /add?list=Einkauf&item=Milch.
 * Die Liste darf per ID oder per Name angegeben werden (Groß/klein, Umlaute egal); ohne Angabe gilt die Standardliste.
 */
export interface ListRef { id: string; name: string; kind: string; role?: string }

export function resolveListRef<T extends ListRef>(lists: T[], ref: string | null | undefined, defaultId?: string | null): T | null {
  const writable = lists.filter((l) => l.role !== 'viewer');
  const r = (ref ?? '').trim();
  if (!r) return writable.find((l) => l.id === defaultId) ?? writable.find((l) => l.kind === 'shopping') ?? writable[0] ?? null;
  const byId = writable.find((l) => l.id === r);
  if (byId) return byId;
  const n = normalize(r) || r.toLowerCase();
  const key = (l: T) => normalize(l.name) || l.name.toLowerCase();
  return writable.find((l) => key(l) === n) ?? writable.find((l) => key(l).startsWith(n)) ?? null;
}

/** Freitext und einzelne Einträge zusammen, z. B. text="2 kg Äpfel, Milch und Brot" oder item=Milch&item=Brot. */
export function collectEntries(input: { text?: unknown; items?: unknown; item?: unknown }): string {
  const parts: string[] = [];
  for (const v of [input.items, input.item]) {
    if (Array.isArray(v)) parts.push(...v.map(String));
    else if (typeof v === 'string') parts.push(v);
  }
  if (typeof input.text === 'string') parts.push(input.text);
  return parts.map((p) => p.trim()).filter(Boolean).join('\n').slice(0, 4000);
}

const joinNames = (names: string[], lang: string) => {
  const and = lang === 'en' ? 'and' : 'und';
  return names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} ${and} ${names[names.length - 1]}`;
};

/** Satz für Siri ("Milch und Brot stehen jetzt auf „Einkauf“."). */
export function quickAddMessage(names: string[], listName: string, lang: string): string {
  const en = lang === 'en';
  if (!names.length) return en ? `Everything was already on “${listName}”.` : `Alles stand schon auf „${listName}“.`;
  const what = names.length > 5 ? (en ? `${names.length} items` : `${names.length} Artikel`) : joinNames(names, lang);
  if (en) return `Added ${what} to “${listName}”.`;
  return `${what} ${names.length === 1 ? 'steht' : 'stehen'} jetzt auf „${listName}“.`;
}
