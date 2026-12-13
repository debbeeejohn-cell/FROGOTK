# Review von Agent 5 (Tests und Benchmarks) durch Agent 6

## Bestätigt
- Seed-Kollision [Fakt]: js/duel-core.js:60 verknüpft die 4 Seed-Teile per XOR; bot-eval.mjs:42 baut [s,s+1,s+2,s+3]. Ich habe nachgerechnet: s^(s+1)^(s+2)^(s+3) für s=1000+7i ergibt bei 100 Partien 7, bei 40 Partien 6 verschiedene Werte. Agent 5 stimmt (100 -> 7).
- Unvollendete Partien zählen als Niederlage (bot-eval.mjs:64, bot-audit.mjs:118): deckt sich mit meinem Befund (Remis/offen als "kein Sieg").
- Power-Rechnung (gepaart ca. 312 bis 940 Paare für 5 Punkte) deckt sich mit meiner Formel n = 7,84·d/Δ² (d=0,1: 314 für Δ=0,05... passend zur Größenordnung).

## Widerspruch oder Fehler
- Keiner im Kern. Zwei Präzisierungen:
  - Die Kollision betrifft nur das Mischen (Startstapel). Die Partien unterscheiden sich danach durch meine Zufallszüge (mulberry32(seed)), also sind es keine Duplikate. Agent 5 sagt das in 6 selbst als Hypothese; ich bestätige: Abhängigkeit ja, "7 Partien" nein.
  - Auch die Probewelten im Lookahead/Advisor leiten ihren Seed per `opts.seed[0] ^ (turn*16+w)` ab (lookahead.js:116, probe.js:93), laufen dann aber durch dasselbe XOR in seededRandom. Die Welten kollidieren also mit denselben 7 Werten. Agent 5 erwähnt das nicht.

## (a) Folgen für meine guess-eval-Zahlen
- guess-eval nutzt dieselben Seeds `1000 + i*7` (guess-eval.mjs:34 via play). 40 Partien je Paarung = 6 verschiedene Startstapel. Die 10/66/83 gesetzten Karten sind daher nicht unabhängig (Cluster), die Top-1-Raten sind unsicherer als die Fallzahl vermuten lässt. Ø p(wahr) bleibt als Punktschätzung brauchbar, ein Konfidenzintervall wäre zu eng. Meine Aussage "Zonenfilter verdoppelt Ø p" gilt qualitativ (Effekt groß), nicht quantitativ belastbar.

## (c) Leck-Messung lookahead.js:63 [Fakt, gemessen]
Skript: scratchpad/phase1/mirror2 (Kopie von js/ und scripts/, Zähler eingebaut, Repo unverändert), 30 Partien (je Paarung 10, Variante lookahead, Seeds 1000+7i):
- 856 snapshot-Aufrufe, 916 verdeckte Gegnerkarten eingesetzt, **0 Rückfälle auf c.code** (frogOtk/blackwing 0 von 540, blackwing/frogOtk 0 von 100, gigavise/jinzoOtk 0 von 276).
- Grund [Hypothese]: der Restpool enthält fast immer passende Monster/Backrow-Karten. Der Fallback tritt erst auf, wenn die Liste für die Zone leer ist (selten, z. B. spät im Spiel bei kleinem Restpool).
- Separat [Fakt aus Code]: Extra Deck des Gegners (lookahead.js:68) wird im Lookahead-Pfad IMMER mit den echten Codes übernommen (jeder Aufruf), im Advisor-Pfad durch sanitize durch die Decklist-Extra ersetzt. Bei bekannter Decklist ist das inhaltlich dieselbe Menge, nur die Reihenfolge/Auswahl wäre echt.

## Fehlt (Daten/Kalibrierung)
- Kennzahlen-Tabelle hat keine: Brier/Log-Loss der Kartenschätzung, Kalibrierungskurve, Gewinn-Erwartungs-Kalibrierung (sagt der Bot-Wert "60 %" und gewinnt er 60 %?), Treffer der Decktyp-Erkennung, Remis/offen getrennt, Intervall auf Cluster-Ebene (Seed), Diskordanzrate d für Pairing.
- Kein Hinweis, dass bot-baseline.json (100 Partien) nur ca. 7 Stapel enthält.

## Auswirkung auf den Plan
1. Seed-Ableitung zuerst reparieren (Mischfunktion statt XOR, Test); danach bot-baseline.json und guess-eval neu messen.
2. Leck-Test C (Regression) nur noch als niedrige Priorität, Extra-Deck-Weg zuerst klären.
3. Auswertung: Cluster-Bootstrap oder erst nach Seed-Fix gepaart testen; Remis separat.
