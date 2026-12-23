import { getLang } from '../i18n';

const de = {
  title: 'Meine Artikel',
  intro: 'Auf dem Kassenbon steht „Mineralwasser medium“, du schreibst „Wasser“. Hier legst du fest, was zusammengehört. Bald wieder nötig, Preise und Statistik zeigen dann dein Wort.',
  inbox: 'Zuordnen', inboxHint: 'Mehrmals gekauft, aber noch ohne dein Wort. Tippe an, wie du es aufschreibst.',
  inboxEmpty: 'Alles zugeordnet. Neue Produkte von Kassenbons tauchen hier auf.',
  guesses: 'Auch automatische Zuordnungen prüfen', guessHint: 'Kiepe hat „{s}“ vermutet',
  times: '{n}× gekauft', at: 'bei {s}', last: 'zuletzt {v}',
  ask: 'Wie schreibst du das auf?', askMany: 'Wie schreibst du diese {n} auf?', word: 'Dein Wort', wordPh: 'z. B. Wasser, Aufschnitt, Nutella',
  save: 'Zuordnen', saved: '„{w}“ gelernt', skip: 'Nicht jetzt', select: 'Auswählen', selectDone: 'Fertig', assignSel: '{n} zuordnen …',
  words: 'Deine Wörter', search: 'Suchen', none: 'Noch keine Wörter. Sie entstehen von selbst, wenn du Kassenbons übernimmst und Produkte zuordnest.',
  products: '{n} Produkte', rename: 'Umbenennen', renamePh: 'Neuer Name', renamed: 'Umbenannt', merge: 'Zusammenlegen mit …', mergeInto: 'In welches Wort?',
  merged: 'Zusammengelegt', remove: 'Wort löschen', removeAsk: '„{w}“ löschen? Die Produkte kommen zurück in „Zuordnen“, gekauft bleibt gekauft.',
  removed: 'Gelöscht', unlink: 'Gehört nicht dazu', unlinked: 'Gelöst, steht jetzt in „Zuordnen“', also: 'auch: {a}',
  src_manual: 'von dir', src_list: 'aus der Liste', src_ai: 'vom Assistenten', src_catalog: 'automatisch', cancel: 'Abbrechen',
};
const en: typeof de = {
  title: 'My items',
  intro: 'The receipt says “Mineral water medium”, you write “water”. Decide here what belongs together. Needed again soon, prices and statistics then show your word.',
  inbox: 'To sort', inboxHint: 'Bought several times but without your word yet. Tap and say how you write it.',
  inboxEmpty: 'All sorted. New products from receipts show up here.',
  guesses: 'Also review automatic matches', guessHint: 'Kiepe guessed “{s}”',
  times: 'bought {n}×', at: 'at {s}', last: 'last {v}',
  ask: 'How do you write this?', askMany: 'How do you write these {n}?', word: 'Your word', wordPh: 'e.g. water, cold cuts, Nutella',
  save: 'Assign', saved: 'Learned “{w}”', skip: 'Not now', select: 'Select', selectDone: 'Done', assignSel: 'Assign {n} …',
  words: 'Your words', search: 'Search', none: 'No words yet. They appear by themselves as you add receipts and sort products.',
  products: '{n} products', rename: 'Rename', renamePh: 'New name', renamed: 'Renamed', merge: 'Merge with …', mergeInto: 'Into which word?',
  merged: 'Merged', remove: 'Delete word', removeAsk: 'Delete “{w}”? Its products go back to “To sort”; purchases stay.',
  removed: 'Deleted', unlink: 'Does not belong', unlinked: 'Unlinked, now in “To sort”', also: 'also: {a}',
  src_manual: 'by you', src_list: 'from the list', src_ai: 'by the assistant', src_catalog: 'automatic', cancel: 'Cancel',
};
export type ArticlesKey = keyof typeof de;
export const tx = (k: ArticlesKey, v?: Record<string, string | number>) => { let s: string = (getLang() === 'en' ? en : de)[k]; for (const [a, b] of Object.entries(v ?? {})) s = s.replaceAll(`{${a}}`, String(b)); return s; };
