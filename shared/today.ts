/**
 * Die Notiz auf „Heute“: zwei bis drei Sätze aus vorhandenen Daten, ohne KI (docs/konzept/KONZEPT.md §4).
 * Ergebnis sind Textstücke, einige davon Links (Liste öffnen, Artikel hinzufügen, Rezept öffnen),
 * damit die Oberfläche sie antippbar setzen kann. Immer grammatisch: Einzahl/Mehrzahl, Aufzählungen, relative Tage.
 */
export type Lang = 'de' | 'en';
export type Piece = { text: string; link?: { kind: 'list' | 'add' | 'recipe' | 'plan' | 'shop'; id?: string; value?: string } };

export interface TodayInput {
  /** heute als YYYY-MM-DD (Ortszeit) */
  today: string;
  lang?: Lang;
  /** Standardliste */
  list?: { id: string; name: string; open: number; done?: number } | null;
  /** jemand anderes hat „Ich gehe einkaufen“ gesendet und noch nicht „erledigt“ */
  shopper?: { name: string } | null;
  /** man selbst ist im Einkaufsmodus */
  selfShopping?: { inBasket: number; total: number } | null;
  /** Nachkauf-Vorschläge (Namen), wichtigste zuerst */
  repurchase?: string[];
  /** nächste geplante Mahlzeiten nach heute (sortiert) */
  upcoming?: Array<{ day: string; title: string; recipeId?: string | null }>;
  /** Vorbereitung, die heute erledigt werden muss (für ein Gericht von morgen) */
  prep?: { day: string; title: string; step: string; recipeId?: string | null } | null;
}

const WEEKDAYS: Record<Lang, string[]> = {
  de: ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'],
  en: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
};
const MONTHS: Record<Lang, string[]> = {
  de: ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'],
  en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
};

const dayNum = (d: string) => Math.round(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) / 864e5);

/** „heute“, „morgen“, „Donnerstag“ (innerhalb von 6 Tagen), sonst „am 12. Dezember“. */
export function relativeDay(day: string, today: string, lang: Lang = 'de'): string {
  const diff = dayNum(day) - dayNum(today);
  if (diff === 0) return lang === 'de' ? 'heute' : 'today';
  if (diff === 1) return lang === 'de' ? 'morgen' : 'tomorrow';
  const d = new Date(Date.UTC(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10)));
  if (diff > 1 && diff < 7) return (lang === 'de' ? '' : 'on ') + WEEKDAYS[lang][d.getUTCDay()];
  return lang === 'de' ? `am ${d.getUTCDate()}. ${MONTHS.de[d.getUTCMonth()]}` : `on ${MONTHS.en[d.getUTCMonth()]} ${d.getUTCDate()}`;
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Aufzählung mit „und“ / „and“ als Textstücke, jedes Element als Link. */
function enumerate(items: Piece[], lang: Lang): Piece[] {
  const and = lang === 'de' ? ' und ' : ' and ';
  const out: Piece[] = [];
  items.forEach((it, i) => {
    if (i > 0) out.push({ text: i === items.length - 1 ? and : ', ' });
    out.push(it);
  });
  return out;
}

/** „Weiche die Linsen am Vorabend ein“ → „die Linsen einweichen“ ist zu frei; wir übernehmen den Schritt und kürzen ihn sauber. */
function prepPhrase(step: string): string {
  const s = step.trim().replace(/\s+/g, ' ').replace(/[.!]+$/, '');
  const first = s.split(/(?<=[.;])\s/)[0].replace(/[.;]$/, '');
  return first.length > 90 ? first.slice(0, 88).replace(/\s+\S*$/, '') + ' …' : first;
}

interface Fact { prio: number; pieces: Piece[] }

export function buildToday(input: TodayInput): Piece[][] {
  const lang: Lang = input.lang ?? 'de';
  const de = lang === 'de';
  const facts: Fact[] = [];

  if (input.selfShopping) {
    const { inBasket, total } = input.selfShopping;
    facts.push({ prio: 1, pieces: [{ text: de ? 'Du bist im Laden, ' : "You're at the store, " }, { text: de ? `${inBasket} von ${total} im Korb` : `${inBasket} of ${total} in the basket`, link: { kind: 'shop', id: input.list?.id } }, { text: '.' }] });
  } else if (input.shopper) {
    facts.push({ prio: 1, pieces: [{ text: de ? `${input.shopper.name} ist gerade im Laden.` : `${input.shopper.name} is at the store right now.` }] });
  }

  if (input.prep) {
    const when = relativeDay(input.prep.day, input.today, lang);
    facts.push({ prio: 2, pieces: [{ text: de ? `Für ${when}: ` : `For ${when.replace(/^on /, '')}: ` }, { text: input.prep.title, link: { kind: 'recipe', id: input.prep.recipeId ?? undefined } }, { text: de ? ` braucht Vorlauf, ${prepPhrase(input.prep.step)}.` : ` needs prep, ${prepPhrase(input.prep.step)}.` }] });
  }

  if (input.list) {
    const n = input.list.open;
    const listLink: Piece = { text: input.list.name, link: { kind: 'list', id: input.list.id } };
    if (n === 0) facts.push({ prio: 3, pieces: de ? [{ text: 'Auf der Liste „' }, listLink, { text: '“ fehlt gerade nichts.' }] : [{ text: 'Nothing is missing on “' }, listLink, { text: '”.' }] });
    else facts.push({ prio: 3, pieces: de ? [{ text: 'Auf der Liste „' }, listLink, { text: n === 1 ? '“ steht 1 Artikel.' : `“ stehen ${n} Artikel.` }] : [{ text: 'There ' + (n === 1 ? 'is 1 item' : `are ${n} items`) + ' on “' }, listLink, { text: '”.' }] });
  }

  const rep = (input.repurchase ?? []).filter(Boolean).slice(0, 3);
  if (rep.length) {
    const items = enumerate(rep.map((name) => ({ text: name, link: { kind: 'add' as const, value: name } })), lang);
    facts.push({ prio: 4, pieces: [...items, { text: de ? (rep.length === 1 ? ' ist bald wieder nötig.' : ' sind bald wieder nötig.') : (rep.length === 1 ? ' will be needed soon.' : ' will be needed soon.') }] });
  }

  const next = (input.upcoming ?? []).find((m) => dayNum(m.day) > dayNum(input.today) && m.title);
  if (next && !(input.prep && input.prep.day === next.day && input.prep.title === next.title)) {
    const when = relativeDay(next.day, input.today, lang);
    const recipe: Piece = { text: next.title, link: next.recipeId ? { kind: 'recipe', id: next.recipeId } : { kind: 'plan' } };
    facts.push({ prio: 5, pieces: de ? [{ text: `${cap(when)} gibt es ` }, recipe, { text: '.' }] : [{ text: `${cap(when.replace(/^on /, ''))} it's ` }, recipe, { text: '.' }] });
  }

  if (!facts.length) {
    return [[{ text: de ? 'Für diese Woche ist noch nichts geplant. ' : 'Nothing is planned for this week yet. ' }, { text: de ? 'Woche planen' : 'Plan the week', link: { kind: 'plan' } }]];
  }
  return facts.sort((a, b) => a.prio - b.prio).slice(0, 3).map((f) => f.pieces);
}

/** Als reiner Text (für Tests, Vorlesen, Benachrichtigungen). */
export const todayText = (s: Piece[][]) => s.map((p) => p.map((x) => x.text).join('')).join(' ');
