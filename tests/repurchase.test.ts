import { describe, expect, it } from 'vitest';
import { analyze, analyzeItem, type Purchase } from '../shared/repurchase';
const DAY = 86400000;
const T0 = Date.UTC(2026, 0, 5, 10); // Montag
const at = (d: number) => T0 + d * DAY;
const hist = (key: string, days: number[]): Purchase[] => days.map((d) => ({ key, name: key, at: at(d) }));
const every = (n: number, from: number, count: number) => Array.from({ length: count }, (_, i) => from + i * n);
// Hintergrund: viel Kaufaktivität, damit das Konto "alt genug" ist
const bg = (days: number) => hist('bg', every(3, 0, Math.floor(days / 3)));

describe('Nachkauf', () => {
  it('lernt zuerst: in den ersten Wochen keine Vorschläge', () => {
    const r = analyze([...hist('milch', every(5, 0, 4)), ...bg(17)], at(17));
    expect(r.learning).toBe(true);
    expect(r.suggestions).toHaveLength(0);
  });
  it('regelmäßig alle 15 Tage: fällig zum richtigen Zeitpunkt, nicht zu früh', () => {
    const p = [...hist('kaffee', every(15, 0, 5)), ...bg(75)]; // Käufe an Tag 0,15,30,45,60
    expect(analyze(p, at(66)).suggestions.find((s) => s.key === 'kaffee')).toBeUndefined(); // Tag 6 nach Kauf
    const s = analyze(p, at(75)).suggestions.find((x) => x.key === 'kaffee');
    expect(s).toBeDefined();
    expect(s!.intervalDays).toBe(15);
    expect(s!.confidence).toBeGreaterThan(0.6);
  });
  it('Wochentags-Muster: jeden Samstag, auch mit Ausreißern 7/14/7', () => {
    const days = [5, 12, 26, 33, 40, 54]; // Samstage mit Auslassungen
    const s = analyzeItem('brot', 'brot', days.map(at), at(61));
    expect(s?.pattern).toBe('weekly');
    expect(s!.confidence).toBeGreaterThan(0.5);
  });
  it('abwechselnd kurz/lang (7 und 21 Tage) wird erkannt, nicht der Durchschnitt 14', () => {
    const days = [0, 7, 28, 35, 56, 63, 84]; // 7,21,7,21,7,21
    const early = analyzeItem('x', 'x', days.map(at), at(84 + 4)); // 4 Tage nach Kauf, nächster Abstand ist 7 -> noch nicht
    expect(early).toBeNull();
    const s = analyzeItem('x', 'x', days.map(at), at(84 + 7)); // nach einem 21er kommt ein 7er
    const s7 = analyzeItem('x', 'x', days.map(at), at(84 + 7));
    expect(s7?.pattern).toBe('alternating');
    expect(s7?.intervalDays).toBe(7);
  });
  it('unregelmäßige Käufe bekommen keinen Vorschlag', () => {
    const p = [...hist('sekt', [0, 3, 40, 44, 90, 93, 150]), ...bg(160)];
    expect(analyze(p, at(160)).suggestions.find((s) => s.key === 'sekt')).toBeUndefined();
  });
  it('aufgegebene Artikel (lange nicht mehr gekauft) verschwinden', () => {
    const p = [...hist('hafer', every(10, 0, 4)), ...bg(200)]; // zuletzt Tag 30, jetzt Tag 200
    expect(analyze(p, at(200)).suggestions.find((s) => s.key === 'hafer')).toBeUndefined();
  });
  it('zu wenige Käufe (2) reichen nicht', () => {
    const p = [...hist('lachs', [0, 14]), ...bg(60)];
    expect(analyze(p, at(30)).suggestions.find((s) => s.key === 'lachs')).toBeUndefined();
  });
  it('mehrere Käufe am selben Tag zählen einmal', () => {
    const p = [...hist('eier', [0, 0, 10, 10, 20, 20, 30]), ...bg(60)];
    const s = analyzeItem('eier', 'eier', p.filter((x) => x.key === 'eier').map((x) => x.at), at(40));
    expect(s?.purchases).toBe(4);
  });
  it('begrenzt die Anzahl und sortiert nach Vertrauen', () => {
    const p: Purchase[] = [...bg(90)];
    for (let k = 0; k < 20; k++) p.push(...hist('a' + k, every(10 + k % 3, 0, 6)));
    const r = analyze(p, at(80), { maxSuggestions: 5 });
    expect(r.suggestions.length).toBeLessThanOrEqual(5);
    for (let i = 1; i < r.suggestions.length; i++) expect(r.suggestions[i - 1].confidence).toBeGreaterThanOrEqual(r.suggestions[i].confidence);
  });

  it('Weibull: enger Rhythmus wird früher fällig als ein loser mit gleichem Mittel', () => {
    const tight = every(7, 0, 8).map(at); // exakt wöchentlich
    const loose = [0, 3, 14, 17, 28, 35, 49, 56].map(at); // Mittel 8, stark streuend
    expect(analyzeItem('t', 't', tight, at(49 + 6))).not.toBeNull();
    expect(analyzeItem('l', 'l', loose, at(56 + 2))).toBeNull();
  });
  it('Bayes: wenige Käufe täuschen keinen sicheren Rhythmus vor', () => {
    const few = analyzeItem('f', 'f', [0, 10, 20].map(at), at(29));
    const many = analyzeItem('m', 'm', every(10, 0, 9).map(at), at(89));
    expect(many).not.toBeNull();
    if (few) expect(few.confidence).toBeLessThanOrEqual(many!.confidence);
  });
  it('TSB-Gate: erloschener Bedarf wird nicht mehr vorgeschlagen, auch bei seltenem Rhythmus', () => {
    const t = every(30, 0, 6).map(at); // monatlich, zuletzt Tag 150
    expect(analyzeItem('m', 'm', t, at(150 + 28))).not.toBeNull(); // monatlich bleibt vorschlagbar
    expect(analyzeItem('m', 'm', t, at(150 + 200))).toBeNull(); // lange weg: erloschen
  });
  it('Erklärtext nennt Rhythmus und Wahrscheinlichkeit', () => {
    const s = analyzeItem('k', 'k', every(15, 0, 5).map(at), at(60 + 15));
    expect(s?.reason).toMatch(/etwa alle 15 Tage/);
    expect(s?.reason).toMatch(/zuletzt vor \d+ Tagen/);
    expect(s?.dueProbability).toBeGreaterThan(0);
  });
  it('Muster-Labels bleiben: Wochentag und abwechselnd', () => {
    expect(analyzeItem('b', 'b', [5, 12, 26, 33, 40, 54].map(at), at(61))?.reason).toMatch(/Wochentag/);
    expect(analyzeItem('x', 'x', [0, 7, 28, 35, 56, 63, 84].map(at), at(91))?.reason).toMatch(/kurz/);
  });
});
