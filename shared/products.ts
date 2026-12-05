// Artikel, Produkte, Bon-Zeilen (Konzept: docs/konzept/ARTIKEL-UND-PRODUKTE.md). Reine Funktionen, keine Datenbank.
//  - Bon-Zeile: was auf dem Bon steht (Beweis). Hat eine Art: Produkt, Rabatt, Pfand, Pfandrückgabe, Tüte, Sonstiges.
//  - Produkt: was im Regal steht. Erkannt über (Händler, Bon-Text): derselbe Text im selben Laden ist dasselbe Produkt.
//  - Artikel: das eigene Wort („Wasser“, „Aufschnitt“). Viele Produkte gehören zu einem Artikel.
import { normalize } from './normalize';
import type { Matcher, MatchResult } from './matcher';

export type LineKind = 'product' | 'discount' | 'deposit' | 'deposit_return' | 'bag' | 'other';
/** Woher eine Zuordnung Produkt → Artikel stammt. Höhere Stufe gewinnt; eine bestätigte wird nie automatisch überschrieben. */
export type ArticleSource = 'catalog' | 'ai' | 'list' | 'manual';
export const SOURCE_RANK: Record<ArticleSource, number> = { catalog: 1, ai: 2, list: 3, manual: 4 };
/** Darf eine neue Zuordnung aus `next` die bestehende aus `prev` ersetzen? */
export function mayReassign(prev: string | null | undefined, next: ArticleSource): boolean {
  if (!prev || next === 'manual') return true;
  if (prev === 'manual') return false;
  return SOURCE_RANK[next] >= (SOURCE_RANK[prev as ArticleSource] ?? 0);
}

// ---------- Bon-Zeilen einordnen ----------

const DEPOSIT_RETURN = /pfand\s*r(ue|u)ck|pfandbon|leergut|r(ue|u)cknahme|pfandgutschrift/;
const DEPOSIT = /^(pfand|einwegpfand|mehrwegpfand|pfandartikel|flaschenpfand|dosenpfand|kastenpfand)\b/;
const BAG = /(trage|papier|plastik|einkaufs|permanent|baumwoll|stoff|mehrweg|obst|gemuese|knotenbeutel|frische)\s?(trage)?(tasche|tuete|tueten|beutel)\b|^(tuete|tasche|beutel|tragetasche)$/;
const OTHER = /^(summe|zwischensumme|gesamt|gesamtbetrag|total|endbetrag|zu zahlen|mwst|ust|rundung|rueckgeld|wechselgeld|gegeben|kartenzahlung|bar|ec karte|girocard)\b/;
const DISCOUNT_WORDS = /rabatt|preisvorteil|nachlass|coupon|sie sparen|ersparnis|preisreduzierung|aktionspreis|lidl plus|kaufland card|payback|treuebonus|gutschrift/;
/** Rabatte, die sich auf den ganzen Bon beziehen, nicht auf die Zeile darüber. */
const GLOBAL_DISCOUNT = /differenz|bon ?betrag|gesamt|einkauf|warenkorb|summe/;

/** Art einer Bon-Zeile aus Text und Betrag (Cent, Rabatte negativ). */
export function classifyLine(text: string, priceCents: number): LineKind {
  const n = normalize(text);
  if (!n) return 'other';
  if (OTHER.test(n)) return 'other';
  if (DEPOSIT_RETURN.test(n) || (priceCents < 0 && /\bpfand\b/.test(n))) return 'deposit_return';
  if (DEPOSIT.test(n)) return 'deposit';
  if (priceCents < 0) return 'discount';
  if (priceCents === 0 && DISCOUNT_WORDS.test(n)) return 'discount';
  if (BAG.test(n) || /tragetas|tragetuet|knotenbeutel|papiertuet/.test(n.replace(/ /g, ''))) return 'bag';
  return 'product';
}

export interface KindLine { text: string; priceCents: number; quantity?: number | null }
export interface NettedLine<T extends KindLine = KindLine> { line: T; kind: LineKind; netCents: number; discountCents: number }

/**
 * Zeilen einordnen und Rabatte mit der Produktzeile darüber verrechnen („Lidl Plus Rabatt -0,50“ gehört zum Artikel davor).
 * Rabatte auf den ganzen Bon und Rabatte ohne Produkt davor bleiben für sich (zählen nur als Ersparnis).
 */
export function netLines<T extends KindLine>(lines: T[]): Array<NettedLine<T>> {
  const out: Array<NettedLine<T>> = lines.map((line) => ({ line, kind: classifyLine(line.text, line.priceCents), netCents: line.priceCents, discountCents: 0 }));
  let lastProduct = -1;
  out.forEach((x, i) => {
    if (x.kind === 'product') { lastProduct = i; return; }
    if (x.kind !== 'discount' || lastProduct < 0 || GLOBAL_DISCOUNT.test(normalize(x.line.text))) return;
    const p = out[lastProduct];
    const take = Math.min(-x.line.priceCents, p.netCents); // nie unter 0
    if (take <= 0) return;
    p.netCents -= take;
    p.discountCents += take;
  });
  return out;
}

/** Ersparnis (Rabatte) und Pfand (bezahlt minus zurück) eines Bons, in Cent. */
export function bonExtras(lines: KindLine[]): { savedCents: number; depositCents: number; depositReturnCents: number } {
  let savedCents = 0, depositCents = 0, depositReturnCents = 0;
  for (const l of lines) {
    const k = classifyLine(l.text, l.priceCents);
    if (k === 'discount') savedCents += Math.abs(l.priceCents);
    else if (k === 'deposit') depositCents += Math.max(0, l.priceCents);
    else if (k === 'deposit_return') depositReturnCents += Math.abs(l.priceCents);
  }
  return { savedCents, depositCents, depositReturnCents };
}

// ---------- Bon-Kürzel ----------

/** Abkürzungen auf Bons (normalisiert, ohne Umlaute) -> ausgeschriebene Form. '' = weglassen. */
const ABBR: Record<string, string> = {
  gemues: 'gemuese', gem: 'gemuese', kart: 'kartoffeln', kartoff: 'kartoffeln', vollm: 'vollmilch', jog: 'joghurt', joghurt: 'joghurt',
  frischk: 'frischkaese', mozz: 'mozzarella', zwieb: 'zwiebeln', gurk: 'gurke', toma: 'tomaten', tomat: 'tomaten', bana: 'bananen',
  broetch: 'broetchen', schoko: 'schokolade', erdb: 'erdbeeren', paprik: 'paprika', hack: 'hackfleisch', hae: 'haehnchen', haehn: 'haehnchen',
  // Füllwörter, Packungsangaben und Qualitätsstufen
  h: '', tk: '', bio: '', stk: '', st: '', pck: '', pk: '', pkg: '', btl: '', fl: '', ds: '', eur: '', kl: '', gr: '', cl: '', mw: '', ew: '',
  vegan: '', natur: '', classic: '', ja: '', gut: '', favorital: '', milbona: '', rewe: '', edeka: '', kaufland: '', lidl: '', aldi: '',
};

/** Bon-Zeile zu einem Suchbegriff: „H-MILCH 1,5% 1L“ -> „milch“, „GEMUES.ZWIEBELN 500G“ -> „gemuese zwiebeln“. */
export function receiptQuery(raw: string): string {
  const s = raw
    .toLowerCase()
    .replace(/\d+(?:[.,]\d+)?\s*%/g, ' ') // Fettstufen
    .replace(/\b\d+(?:[.,]\d+)?\s*(?:x|kg|g|gr|ml|cl|l|ltr|stk|st|er|pk|pck)\b/g, ' ') // Mengen
    .replace(/\b\d+\s*x\b/g, ' ')
    .replace(/\b[a-z]?\d+[a-z]?\b/g, ' '); // Restzahlen, Artikelnummern
  const words = normalize(s).split(' ').filter(Boolean).map((w) => (w in ABBR ? ABBR[w] : w)).filter((w) => w.length > 1);
  return words.join(' ').trim();
}

// ---------- Strenge Katalog-Zuordnung ----------

/** Wörter, die nur beschreiben (Farbe, Haltung, Zustand) und einen Artikel nicht ändern: „Paprika rot“ ist Paprika. */
const DESCRIPTORS = new Set(
  ('rot rote roter gelb gelbe gruen gruene weiss weisse schwarz blau lose los kg stueck schale netz beutel packung dose glas flasche '
  + 'freilandhaltung freilandh freiland bodenhaltung bodenh bodenhalt freilandhalt freilandhaltg groesse mini gross klein frisch frische frischer '
  + 'regional deutsch deutsche spanien italien holland marokko bioland demeter naturland still medium spritzig classic klassik original '
  + 'gerieben scheiben geschnitten am stueck fein grob natur ungesuesst gesuesst laktosefrei leicht light zero suess sauer').split(' '),
);
const STRICT: MatchResult['reason'][] = ['exact', 'synonym', 'stem'];

/**
 * Katalogartikel nur, wenn der ganze Name (ohne Mengen, Marken, beschreibende Wörter) einer ist.
 * Kein Treffer über einzelne Wörter: „Stapelchips Paprika“ ist keine Paprika, „Erdbeer-Konfitüre“ keine Erdbeere.
 */
export function strictCatalog(matcher: Matcher, text: string): MatchResult | null {
  const q = receiptQuery(text) || normalize(text);
  if (!q) return null;
  const tryQuery = (s: string): MatchResult | null => {
    const r = matcher.search(s, 1)[0];
    if (!r) return null;
    if (STRICT.includes(r.reason) && r.score >= 0.88) return r;
    // ein einzelnes zusammengesetztes Wort: „Sandwichtoast“ ist Toast, „Riffelchips“ sind Chips
    if (!s.includes(' ') && r.reason === 'compound' && r.score >= 0.6) return r;
    return null;
  };
  const direct = tryQuery(q);
  if (direct) return direct;
  const core = q.split(' ').filter((w) => !DESCRIPTORS.has(w));
  if (core.length === 1 && core[0] !== q) return tryQuery(core[0]);
  return null;
}

// ---------- Schlüssel ----------

/** Schlüssel des Ladens für Bon-Texte: Händlername (Filialen derselben Kette drucken dieselben Texte). */
export const storeKey = (merchant: string | null | undefined): string => normalize(merchant ?? '').replace(/ /g, '') || '-';

/** Schlüssel eines Bon-Texts bzw. Produktnamens: ohne Leerzeichen und Bindestriche („Vollkorn-Sandwichtoast“ = „Vollkorn Sandwich Toast“). */
export const textKey = (text: string): string => normalize(text).replace(/ /g, '');

/**
 * Gleich bis auf Abkürzungen? „Eier 10er Freilandh.“ und „Eier 10er Freilandhaltung“: gleich viele Wörter, jedes Wort gleich
 * oder Anfang des anderen (mindestens 4 Buchstaben), mindestens ein Wort ganz gleich.
 */
export function sameAbbreviated(a: string, b: string): boolean {
  const x = normalize(a).split(' '), y = normalize(b).split(' ');
  if (x.length !== y.length || x.length < 2) return false;
  let equal = 0;
  for (let i = 0; i < x.length; i++) {
    if (x[i] === y[i]) { equal++; continue; }
    const [s, l] = x[i].length < y[i].length ? [x[i], y[i]] : [y[i], x[i]];
    if (s.length < 4 || !l.startsWith(s)) return false;
  }
  return equal >= 1;
}

/** Eigenes Wort für einen Artikel aus einem Listennamen: ohne Notizen in Klammern und ohne Mengenangaben. */
export function articleName(name: string): string {
  return name.replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
}
export const articleKey = (name: string): string => normalize(articleName(name)) || name.trim().toLowerCase();

/** Stabile ID aus einem Text (FNV-1a, 2 × 32 Bit): dieselbe Eingabe ergibt dieselbe ID, auch in zwei Isolates gleichzeitig. */
export function stableId(prefix: string, ...parts: string[]): string {
  const s = parts.join('\u0001');
  let h1 = 0x811c9dc5, h2 = 0x01000193 ^ s.length;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ c, 0x5bd1e995) >>> 0;
    h2 ^= h2 >>> 13;
  }
  return `${prefix}_${h1.toString(36).padStart(7, '0')}${h2.toString(36).padStart(7, '0')}`;
}
