// Texte für Einstieg, Hinweise und leere Zustände (eigene Tabelle, damit i18n.ts frei bleibt).
import { getLang } from '../i18n';

const de = {
  'ob.of': '{n} von 3', 'ob.skip': 'Überspringen', 'ob.next': 'Weiter',
  'ob.name.h': 'Wie heißt du?', 'ob.name.sub': 'So sehen dich andere in Listen und Rezepten.', 'ob.name.label': 'Name',
  'ob.house.h': 'Mit wem kaufst du ein?', 'ob.house.alone': 'Allein', 'ob.house.with': 'Mit anderen', 'ob.house.later': 'Später',
  'ob.house.aloneSub': 'Nur für dich.', 'ob.house.withSub': 'Liste, Rezepte und Plan gemeinsam.', 'ob.house.laterSub': 'Du kannst es jederzeit einrichten.',
  'ob.house.name': 'Haushalt von {n}', 'ob.house.link': 'Schick den Link oder zeig den Code. Wer ihn öffnet, gehört dazu.', 'ob.house.copy': 'Link kopieren', 'ob.house.copied': 'Link kopiert', 'ob.house.linkLabel': 'Einladungslink',
  'ob.list.h': 'Deine erste Liste', 'ob.list.sub': 'Tippe auf einen Artikel. Er wird durchgestrichen. Nochmal tippen holt ihn zurück.',
  'ob.list.done': 'Zu Heute', 'ob.list.without': 'Ohne Beispiele starten',
  'hint.close': 'Hinweis schließen',
  'hint.list': 'Lang drücken für Details.', 'hint.shop': 'Tippen streicht durch, nochmal tippen nimmt es zurück.', 'hint.today': 'Hier kannst du auch Links und Fragen eingeben.',
  'empty.list.h': 'Nichts auf der Liste.', 'empty.list.b': 'Schreib einfach, was fehlt. Alle in der Liste sehen es sofort.', 'empty.list.act': 'Artikel hinzufügen',
  'empty.basket.h': 'Alles erledigt.', 'empty.basket.b': 'Alles liegt im Korb.', 'empty.basket.act': 'Einkauf abschließen', 'empty.basket.done': 'Einkauf abgeschlossen',
  'empty.recipes.h': 'Noch keine Rezepte.', 'empty.recipes.b': 'Füge einen Link von Instagram, TikTok oder einer Webseite ein.', 'empty.recipes.ph': 'https://…', 'empty.recipes.act': 'Importieren', 'empty.recipes.more': 'Oder schreib eins selbst',
  'empty.plan.h': 'Noch nichts geplant.', 'empty.plan.b': 'Wähle ein Gericht für heute Abend.', 'empty.plan.act': 'Essen planen',
  'empty.today.h': 'Hier erscheint dein Abendessen.', 'empty.today.b': 'Füge einen Link von Instagram, TikTok oder einer Webseite ein.',
  'aisle.rename': 'Gang bearbeiten', 'aisle.name': 'Name', 'aisle.up': 'Nach oben', 'aisle.down': 'Nach unten', 'aisle.save': 'Speichern', 'aisle.reset': 'Standardname', 'aisle.noStore': 'Wähle oben einen Laden, dann lässt sich die Reihenfolge ändern.', 'aisle.local': 'Der Name gilt auf diesem Gerät.',
} as const;
type K = keyof typeof de;
const en: Record<K, string> = {
  'ob.of': '{n} of 3', 'ob.skip': 'Skip', 'ob.next': 'Next',
  'ob.name.h': 'What is your name?', 'ob.name.sub': 'This is how others see you in lists and recipes.', 'ob.name.label': 'Name',
  'ob.house.h': 'Who do you shop with?', 'ob.house.alone': 'Just me', 'ob.house.with': 'With others', 'ob.house.later': 'Later',
  'ob.house.aloneSub': 'Only for you.', 'ob.house.withSub': 'Lists, recipes and plan shared.', 'ob.house.laterSub': 'You can set it up any time.',
  'ob.house.name': '{n}’s household', 'ob.house.link': 'Send the link or show the code. Whoever opens it joins.', 'ob.house.copy': 'Copy link', 'ob.house.copied': 'Link copied', 'ob.house.linkLabel': 'Invite link',
  'ob.list.h': 'Your first list', 'ob.list.sub': 'Tap an item. It gets struck through. Tap again to bring it back.',
  'ob.list.done': 'Go to Today', 'ob.list.without': 'Start without examples',
  'hint.close': 'Close hint',
  'hint.list': 'Press and hold for details.', 'hint.shop': 'Tap to strike through, tap again to undo.', 'hint.today': 'You can also enter links and questions here.',
  'empty.list.h': 'Nothing on the list.', 'empty.list.b': 'Just type what is missing. Everyone on the list sees it right away.', 'empty.list.act': 'Add an item',
  'empty.basket.h': 'All done.', 'empty.basket.b': 'Everything is in the basket.', 'empty.basket.act': 'Finish trip', 'empty.basket.done': 'Trip finished',
  'empty.recipes.h': 'No recipes yet.', 'empty.recipes.b': 'Paste a link from Instagram, TikTok or a website.', 'empty.recipes.ph': 'https://…', 'empty.recipes.act': 'Import', 'empty.recipes.more': 'Or write one yourself',
  'empty.plan.h': 'Nothing planned yet.', 'empty.plan.b': 'Pick a dish for tonight.', 'empty.plan.act': 'Plan a meal',
  'empty.today.h': 'Your dinner shows up here.', 'empty.today.b': 'Paste a link from Instagram, TikTok or a website.',
  'aisle.rename': 'Edit aisle', 'aisle.name': 'Name', 'aisle.up': 'Move up', 'aisle.down': 'Move down', 'aisle.save': 'Save', 'aisle.reset': 'Default name', 'aisle.noStore': 'Pick a store above to change the order.', 'aisle.local': 'The name applies on this device.',
};

export function ix(key: K, vars?: Record<string, string | number>): string {
  let s: string = (getLang() === 'en' ? en : de)[key];
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, String(v));
  return s;
}
