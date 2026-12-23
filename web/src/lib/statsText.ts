import { getLang } from '../i18n';

const de = {
  title: 'Statistik', d30: '30 Tage', d90: '3 Monate', d365: '12 Monate',
  spend: 'Ausgaben', month: 'Dieser Monat', vsPrev: '{p} zum Vormonat bis heute', prevNone: 'Vormonat bis heute ohne Preise', trips: 'Einkäufe', perTrip: 'Ø {v} pro Einkauf',
  items: 'Gekaufte Artikel', distinct: '{n} verschiedene', priced: 'Preise bei {p} der Käufe bekannt', noPrices: 'Noch keine Preise. Kassenbons übernehmen oder Preise an Artikeln eintragen.',
  months: 'Ausgaben pro Monat', monthsN: 'Gekaufte Artikel pro Monat', soon: 'Bald wieder fällig', top: 'Am häufigsten gekauft', times: '{n}×',
  cats: 'Nach Bereich', stores: 'Läden', storeTrips: '{n} Einkäufe', cheaper: 'Wo ist es günstiger?', cheaperAt: 'bei {s}', save: '{v} günstiger',
  trends: 'Preisentwicklung', since: 'zuletzt {v}', receipts: 'Einkäufe mit Kassenbon', lines: '{n} Positionen', undo: 'Einkauf löschen',
  undoAsk: 'Diesen Einkauf aus Statistik und Preisen löschen? Abgehakte Artikel bleiben abgehakt.', undone: 'Einkauf gelöscht', budgets: 'Budgets in diesem Monat',
  weekdays: 'Einkaufstage', emptyT: 'Noch nichts zu zählen', empty: 'Die Statistik füllt sich, sobald ihr Artikel abhakt oder Kassenbons übernehmt (in der Liste „Kassenbon fotografieren“ oder per KI-Assistent).',
  wd: 'Mo,Di,Mi,Do,Fr,Sa,So', allBons: 'Alle Bons →', other: 'Sonstiges', unknownStore: 'ohne Laden',
  saved: 'Gespart', savedHint: 'Rabatte und Aktionen auf Kassenbons', deposit: 'Pfandkonto', depositHint: '{p} bezahlt, {b} zurück',
  sort: '{n} Produkte vom Bon ohne dein Wort', sortGo: 'Zuordnen →',
};
const en: typeof de = {
  title: 'Statistics', d30: '30 days', d90: '3 months', d365: '12 months',
  spend: 'Spending', month: 'This month', vsPrev: '{p} vs same days last month', prevNone: 'no prices same days last month', trips: 'Shopping trips', perTrip: 'avg {v} per trip',
  items: 'Items bought', distinct: '{n} different', priced: 'prices known for {p} of purchases', noPrices: 'No prices yet. Add receipts or enter prices on items.',
  months: 'Spending per month', monthsN: 'Items bought per month', soon: 'Needed again soon', top: 'Bought most often', times: '{n}×',
  cats: 'By section', stores: 'Stores', storeTrips: '{n} trips', cheaper: 'Where is it cheaper?', cheaperAt: 'at {s}', save: '{v} cheaper',
  trends: 'Price changes', since: 'last {v}', receipts: 'Trips with receipt', lines: '{n} lines', undo: 'Delete trip',
  undoAsk: 'Remove this trip from statistics and prices? Checked items stay checked.', undone: 'Trip deleted', budgets: 'Budgets this month',
  weekdays: 'Shopping days', emptyT: 'Nothing to count yet', empty: 'Statistics fill up as you check off items or add receipts (“Photograph receipt” in a list, or via an AI assistant).',
  wd: 'Mon,Tue,Wed,Thu,Fri,Sat,Sun', allBons: 'All receipts →', other: 'Other', unknownStore: 'no store',
  saved: 'Saved', savedHint: 'Discounts and offers on receipts', deposit: 'Deposit account', depositHint: '{p} paid, {b} returned',
  sort: '{n} products from receipts without your word', sortGo: 'Sort →',
};
export type StatsKey = keyof typeof de;
export const st = (k: StatsKey, v?: Record<string, string | number>) => { let s: string = (getLang() === 'en' ? en : de)[k]; for (const [a, b] of Object.entries(v ?? {})) s = s.replaceAll(`{${a}}`, String(b)); return s; };
