// Texte des Einkaufsmodus (Raum „Laden“). Eigene Tabelle, damit i18n.ts frei bleibt.
import { getLang } from '../i18n';

const de = {
  'shop.close': 'Schließen', 'shop.store': 'Laden wählen', 'shop.noStore': 'Einkaufen', 'shop.open': 'offen',
  'shop.aisle': 'Gang {n}', 'shop.sum': 'Summe', 'shop.done': 'Fertig', 'shop.card': 'Kundenkarte',
  'shop.empty': 'Alles im Korb.', 'shop.emptyHint': 'Nichts mehr offen. Tippe auf „Fertig“, um den Einkauf abzuschließen.',
  'shop.undo': 'Zurück', 'shop.going': 'Haushalt benachrichtigen: „Ich gehe einkaufen“',
  'shop.storeTitle': 'Laden', 'shop.storeNone': 'Kein Laden', 'shop.storeNew': 'Neuer Laden', 'shop.storeNewPh': 'z. B. Rewe Südstadt', 'shop.storeAdd': 'Anlegen',
  'shop.storeHint': 'Die Reihenfolge der Gänge richtet sich nach dem Laden.',
  'shop.finish': '{bought} von {total} gekauft', 'shop.finishSum': '{bought} von {total} gekauft · {sum}',
  'shop.rest': 'Nicht gekauft', 'shop.keep': 'Auf der Liste lassen', 'shop.remove': 'Entfernen', 'shop.complete': 'Abschließen', 'shop.back': 'Weiter einkaufen',
  'shop.allBought': 'Alles gekauft.', 'shop.finished': 'Einkauf abgeschlossen',
  'shop.cardNone': 'Keine Kundenkarte gespeichert.', 'shop.cardOther': 'Andere Karten',
  'shop.q.of': 'Frage {n} von {total}', 'shop.q.skip': 'Überspringen', 'shop.q.why': 'Einmal pro Laden. Kiepe sortiert die Gänge danach.',
  'shop.q.bakery': 'Wo ist der Bäcker?', 'shop.q.bakery.entrance': 'Am Eingang', 'shop.q.bakery.checkout': 'Bei den Kassen', 'shop.q.bakery.none': 'Es gibt keinen',
  'shop.q.drinks': 'Kommen Getränke zuerst oder zuletzt?', 'shop.q.drinks.first': 'Zuerst', 'shop.q.drinks.last': 'Zuletzt',
  'shop.q.frozen': 'Liegt die Tiefkühlung in der Mitte oder am Ende?', 'shop.q.frozen.middle': 'In der Mitte', 'shop.q.frozen.end': 'Am Ende',
  'shop.receipt': 'Kassenbon fotografieren', 'shop.go': 'Einkaufen', 'swipe.check': 'Abhaken', 'swipe.details': 'Details',
} as const;
type K = keyof typeof de;
const en: Record<K, string> = {
  'shop.close': 'Close', 'shop.store': 'Choose store', 'shop.noStore': 'Shopping', 'shop.open': 'open',
  'shop.aisle': 'Aisle {n}', 'shop.sum': 'Total', 'shop.done': 'Done', 'shop.card': 'Loyalty card',
  'shop.empty': 'Everything is in the basket.', 'shop.emptyHint': 'Nothing left. Tap “Done” to finish the trip.',
  'shop.undo': 'Back', 'shop.going': 'Notify household: “I’m going shopping”',
  'shop.storeTitle': 'Store', 'shop.storeNone': 'No store', 'shop.storeNew': 'New store', 'shop.storeNewPh': 'e.g. Rewe Southside', 'shop.storeAdd': 'Add',
  'shop.storeHint': 'The order of the aisles follows the store.',
  'shop.finish': '{bought} of {total} bought', 'shop.finishSum': '{bought} of {total} bought · {sum}',
  'shop.rest': 'Not bought', 'shop.keep': 'Keep on the list', 'shop.remove': 'Remove', 'shop.complete': 'Finish trip', 'shop.back': 'Keep shopping',
  'shop.allBought': 'Everything bought.', 'shop.finished': 'Trip finished',
  'shop.cardNone': 'No loyalty card saved.', 'shop.cardOther': 'Other cards',
  'shop.q.of': 'Question {n} of {total}', 'shop.q.skip': 'Skip', 'shop.q.why': 'Once per store. Kiepe orders the aisles accordingly.',
  'shop.q.bakery': 'Where is the bakery?', 'shop.q.bakery.entrance': 'At the entrance', 'shop.q.bakery.checkout': 'At the checkouts', 'shop.q.bakery.none': 'There is none',
  'shop.q.drinks': 'Are drinks first or last?', 'shop.q.drinks.first': 'First', 'shop.q.drinks.last': 'Last',
  'shop.q.frozen': 'Is the frozen section in the middle or at the end?', 'shop.q.frozen.middle': 'In the middle', 'shop.q.frozen.end': 'At the end',
  'shop.receipt': 'Photograph receipt', 'shop.go': 'Shop', 'swipe.check': 'Check off', 'swipe.details': 'Details',
};

export function st(key: K, vars?: Record<string, string | number>): string {
  let s: string = (getLang() === 'en' ? en : de)[key];
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, String(v));
  return s;
}
