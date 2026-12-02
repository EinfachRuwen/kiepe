# Backtest: Nachkauf-Modelle im Vergleich

Datum: 2026-12-02. Simulation: 300 Haushalte je Szenario, 400 Tage, Auswertung ab Tag 240 (Lernphase davor), deterministischer Seed.

Kennzahlen pro Artikel: **Vorschläge/Woche** = wie oft der Artikel auf der Vorschlagsliste steht; **Trefferquote** = Anteil der Vorschlagstage, denen innerhalb von 3 Tagen ein Kauf folgt; **Fehlschläge/Woche** = Vorschlagstage ohne Kauf danach; **Erinnerungsquote** = Anteil der echten Käufe, in deren 3 Tagen davor vorgeschlagen wurde.

| Szenario | Modell | Vorschläge/Wo | Trefferquote | Fehlschläge/Wo | Erinnerungsquote |
|---|---|---|---|---|---|
| wöchentlich eng (k=8, Ø 7,1 Tage) | Median (bisher) | 1.13 | 99.4 % | 0.01 | 35.4 % |
| wöchentlich eng (k=8, Ø 7,1 Tage) | Weibull + Bayes + TSB-Gate (neu) | 3.38 | 93.9 % | 0.2 | 94.4 % |
| wöchentlich eng (k=8, Ø 7,1 Tage) | TSB (α=0.05) | 0.89 | 99.8 % | 0 | 25.6 % |
| 14-tägig (k=6, Ø 13 Tage) | Median (bisher) | 1.36 | 83.0 % | 0.23 | 60.1 % |
| 14-tägig (k=6, Ø 13 Tage) | Weibull + Bayes + TSB-Gate (neu) | 2.24 | 73.4 % | 0.6 | 83.7 % |
| 14-tägig (k=6, Ø 13 Tage) | TSB (α=0.05) | 1 | 90.6 % | 0.09 | 50.3 % |
| monatlich (k=5, Ø 28,5 Tage) | Median (bisher) | 1.42 | 43.1 % | 0.81 | 65.1 % |
| monatlich (k=5, Ø 28,5 Tage) | Weibull + Bayes + TSB-Gate (neu) | 1.26 | 44.4 % | 0.7 | 61.7 % |
| monatlich (k=5, Ø 28,5 Tage) | TSB (α=0.05) | 0 | 45.5 % | 0 | 0.1 % |
| unregelmäßig (Exponent., Ø 20 Tage) | Median (bisher) | 0.88 | 16.7 % | 0.73 | 13.6 % |
| unregelmäßig (Exponent., Ø 20 Tage) | Weibull + Bayes + TSB-Gate (neu) | 0.45 | 18.2 % | 0.37 | 7.7 % |
| unregelmäßig (Exponent., Ø 20 Tage) | TSB (α=0.05) | 0.87 | 19.2 % | 0.7 | 16.5 % |
| stoßweise (kurz/lang gemischt) | Median (bisher) | 1.62 | 19.2 % | 1.31 | 24.1 % |
| stoßweise (kurz/lang gemischt) | Weibull + Bayes + TSB-Gate (neu) | 0.35 | 25.0 % | 0.26 | 6.9 % |
| stoßweise (kurz/lang gemischt) | TSB (α=0.05) | 1 | 3.3 % | 0.96 | 4.0 % |
| abgewandert (wöchentlich, stoppt Tag 240) | Median (bisher) | 0.75 | 0.0 % | 0.75 | 0.0 % |
| abgewandert (wöchentlich, stoppt Tag 240) | Weibull + Bayes + TSB-Gate (neu) | 0.22 | 0.0 % | 0.22 | 0.0 % |
| abgewandert (wöchentlich, stoppt Tag 240) | TSB (α=0.05) | 1.15 | 0.0 % | 1.15 | 0.0 % |
| gelegentlich (Exponent., Ø 45 Tage) | Median (bisher) | 0.55 | 9.1 % | 0.5 | 9.2 % |
| gelegentlich (Exponent., Ø 45 Tage) | Weibull + Bayes + TSB-Gate (neu) | 0.16 | 10.2 % | 0.15 | 3.2 % |
| gelegentlich (Exponent., Ø 45 Tage) | TSB (α=0.05) | 0.07 | 6.9 % | 0.07 | 1.4 % |

## Gesamt über alle Szenarien

| Modell | Vorschläge/Wo | Trefferquote | Fehlschläge/Wo | Erinnerungsquote |
|---|---|---|---|---|
| Median (bisher) | 7.7 | 43.7 % | 4.34 | 37.4 % |
| Weibull + Bayes + TSB-Gate (neu) | 8.06 | 69.0 % | 2.5 | 60.9 % |
| TSB (α=0.05) | 4.99 | 40.2 % | 2.98 | 22.8 % |

Szenarien: wöchentlich eng (k=8, Ø 7,1 Tage); 14-tägig (k=6, Ø 13 Tage); monatlich (k=5, Ø 28,5 Tage); unregelmäßig (Exponent., Ø 20 Tage); stoßweise (kurz/lang gemischt); abgewandert (wöchentlich, stoppt Tag 240); gelegentlich (Exponent., Ø 45 Tage).

## Fazit

- **Gesamt:** Trefferquote 69 % statt 44 %, Fehlschläge 2,5 statt 4,3 pro Woche, Erinnerungsquote 61 % statt 37 %, bei etwa gleich vielen Vorschlägen (8,1 statt 7,7). Gemessen wird der Produktionscode aus `shared/repurchase.ts`, nicht ein Prototyp.
- **Größte Gewinne:** enge Rhythmen (wöchentlich: Erinnerung 94 % statt 35 %, weil der Vorschlag früh genug vor dem Einkaufstag kommt; 14-tägig: 84 % statt 60 %) und Abwanderung (0,2 statt 0,75 Fehlschläge pro Woche).
- **Unregelmäßige und seltene Artikel:** deutlich weniger Fehlschläge (0,4 statt 0,7 bzw. 0,15 statt 0,5 pro Woche), weil Weibull bei schwachem Rhythmus kaum Sicherheit vortäuscht.
- **Kosten:** Bei sehr eng wöchentlichen Artikeln sinkt die Trefferquote von 99 % auf 94 %, weil früher erinnert wird (Fehlschläge 0,2 pro Woche). Monatliche Artikel bleiben auf Median-Niveau (Erinnerung 62 % statt 65 %).
- **TSB allein** taugt nicht für das Timing (Trefferquote 40 %, Erinnerung 23 %), als Gate gegen Abwanderung relativ zum eigenen Rhythmus aber schon. Ein fester Schwellwert würde monatliche Artikel fälschlich ausblenden (im Backtest sichtbar geworden, deshalb relativ).

**Umgesetzt:** Weibull-Überlebenszeit als Kern, Bayes-Glättung bei wenigen Käufen, TSB-Gate gegen Abwanderung, Muster-Labels (Wochentag, abwechselnd, regelmäßig) als Erklärtexte. Abwechselnde Kauf-Rhythmen (kurz/lang) behalten die bisherige Fälligkeitsregel, weil eine einzelne Weibull-Verteilung sie nicht abbildet.

**Reproduzieren:** `npx esbuild scripts/backtest.ts --bundle --platform=node --format=cjs --outfile=/tmp/backtest.cjs && node /tmp/backtest.cjs`
