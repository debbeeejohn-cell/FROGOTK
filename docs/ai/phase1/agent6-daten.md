# Agent 6 (Data Scientist), Phase 1: Schätzung verdeckter Karten, Kalibrierung, Self-Play-Statistik

Auftragszitat: „Starte mit Phase 1. Lass alle Agents ihre Bereiche unabhängig untersuchen.“ Kein Repo-Datei geändert.

## 1. Untersuchte Dateien und Quellen
CLAUDE.md, js/guess.js (30 Zeilen), js/guess.test.mjs, data/set-tendencies.json (16 Z.), scripts/guess-eval.mjs, scripts/bot-eval.mjs,
js/lookahead.js, js/advisor/probe.js, js/calc.js (chance), js/opponent-lists.test.mjs, data/opponent-lists.json, scripts/duel-server.mjs,
js/duel-core.js (Events), scripts/bot-audit.mjs (wilson/signTest), data/audit-thresholds.json, scripts/selfplay.mjs.
Messung: `node --no-warnings scripts/guess-eval.mjs 40` (schreibt nach Code-Prüfung keine Dateien; 26 s).

## 2. Festgestellte Fakten

### 2.1 Wie guess.js rechnet
- [Fakt] js/guess.js:8-14 `unseenPool(section, seen)`: Restpool = Decklist-Abschnitt (Name -> Anzahl) minus je eine Kopie pro offen gesehener Karte (Namen mit Wiederholung). Kein Abzug unter 0.
- [Fakt] guess.js:21-26 `faceDownOdds(pool, weights, only)`: p(Karte) = n_Restpool * Tendenz(Karte, Default 1), gefiltert durch `only(card)`, normiert auf 1, absteigend sortiert. Das ist ein Prior-mal-Likelihood-Modell mit Likelihood = Setz-Tendenz; genau ein Merkmal (Zone), keine Zeit-/Ereignisinformation.
- [Fakt] guess.js:28-31 `inHandChance(pool, hand, card)`: hypergeometrisch über js/calc.js:25 `chance(pool.total, hand, [{copies, min:1}])` (exakt, BigInt, calc.js:16 teilt erst am Ende). Test: guess.test.mjs:14-15 (Swap Frog, 5 Karten = 1 - C(37,5)/C(40,5)).
- [Fakt] js/guess.js wird nur von lookahead.js:10, advisor/resources.js, advisor/probe.js (indirekt über snapshot) und scripts/guess-eval.mjs genutzt. `faceDownOdds` und `inHandChance` werden im Bot NICHT aufgerufen (Grep), nur in Test und Eval. Der Bot nutzt ausschließlich `unseenPool`.
- [Fakt] Die tatsächliche Bot-Schätzung läuft nicht über faceDownOdds, sondern über Sampling in js/lookahead.js:19-30 `draw()` (gewichtetes Ziehen ohne Zurücklegen aus dem Restpool) und `snapshot` (lookahead.js:38-71): verdeckte Monster mit Gewicht `weights[code]` und nur Monster (Z. 55), verdeckte Backrow nur Nicht-Monster (Z. 56), Hand und Deck des Gegners aus dem Rest (Z. 58-59). Anzahlen (Handgröße, Deckgröße, Zahl verdeckter Karten) sind öffentlich.
- [Fakt] Probewelten: 4 Welten (lookahead.js:12, probe.js:87 Default), Seeds `opts.seed[0] ^ (turn*16+w)` (lookahead.js:116, probe.js:93), also deterministisch; alle Kandidaten einer Welt teilen dieselbe Welt (gemeinsame Zufallszahlen, gute Varianzreduktion zwischen Kandidaten).

### 2.2 Annahmen und Fairness
- [Fakt] Der Bot kennt die komplette Decklist des Gegners inkl. Extra Deck: duel-server.mjs:195 `me: deckCodes(deck)` wird als `opts.me` an den Bot gegeben; probe.js:88 `sanitize(..., { foeMain: opts.me.main, foeExtra: opts.me.extra })`, lookahead.js:54/117 `meMain: opts.me.main`.
- [Hypothese] Fair im Sinne „nur öffentliche Information“ ist das nur, wenn Decklisten als bekannt gelten (Edison: Metadeck-Erkennung nach Game 1, Side-Deck-Wissen). Für einen Turniergegner unrealistisch genau (60 exakte Karten inkl. Extra). Die Kenntnis der exakten 40 Karten ist die stärkste Annahme im System; ein Decktyp-Prior (Abschnitt 4.5) wäre ehrlicher.
- [Fakt] data/opponent-lists.json enthält nur 2 Listen (frogMonarch, lightsworn); opponent-lists.test.mjs prüft nur Kartennamen und Summen (40/15/13 bzw. 40/14/15). Im Code wird die Datei nirgends geladen (Grep), nur im Test. [Offen] Ob sie als künftige Gegner-Prior gedacht ist.
- [Fakt] Verdeckte Information: probe.js:24-33 `sanitize` ersetzt Gegnerhand, verdeckte Gegnerkarten und Extra durch Platzhalter (Dummy `foeMain[0]`, attack 0). Dieser Pfad (Advisor, chain.js:118) ist sauber. Der ältere Lookahead-Pfad ruft snapshot mit rohem `g.view()` (lookahead.js:114), also NICHT sanitized.
- [Fakt, Leck-Verdacht] lookahead.js:63: `hidden && down(c) ? hidden[zone].pop() ?? c.code : c.code`. Wenn der gezogene Stapel leer ist (z. B. in `bag` kein Monster mehr, weil Gewicht 0 für Nicht-Monster, Z. 55), fällt die Probewelt auf `c.code` zurück, also auf den ECHTEN Code der verdeckten Gegnerkarte (im Lookahead-Pfad ungefiltert; im Advisor-Pfad nur der Dummy). Ebenso lookahead.js:68 `v.extra.forEach(... c.code)`: im Lookahead-Pfad wird das echte Extra Deck des Gegners verwendet (Inhalt verdeckt, nur Anzahl öffentlich). Wie oft das auftritt: [Offen]; `scripts/audit-leak.mjs` testet laut CLAUDE.md genau diese Frage (nicht ausgeführt, nicht mein Auftrag).
- [Hypothese] Seed-Kopplung: Sampling-Seed leitet sich aus dem Spiel-Seed ab (`opts.seed`), derselbe Seed mischt die echten Decks (duel-core.js, `seededRandom(opts.seed)`). Der Strom ist verschieden (XOR mit turn*16+w), ein echtes Leck sehe ich nicht, aber die Zufallsströme sind nicht unabhängig modelliert. Prüfbar durch Permutationstest.

### 2.3 Setz-Tendenzen
- [Fakt] data/set-tendencies.json: 11 Gewichte, `source`: „Einschätzung des Nutzers“, keine Daten. Blackwing Shura/Bora 0.2, 8 Lightsworn-Monster 0.2, Ryko 3. Das ist eine Expertenschätzung, nicht gemessen. Git: einziger Commit d9f0bac.
- [Fakt] Nur Monster tragen Gewichte; guess-eval wendet aber den Filter `!isMonster` an (guess-eval.mjs:23-24), also sind „mit Zone“ und „Zone + Tendenz“ in jeder Zeile identisch. Die Tendenz wird in der Messung nie geprüft. Der Kommentar guess-eval.mjs:6 nennt das selbst.

### 2.4 Messergebnis guess-eval (40 Partien je Paarung, Bot-Seite = Gegner)
| Gegner (Bot) | n gesetzte Karten | gleichverteilt (Ø p wahr / Top-1) | mit Zone | Zone + Tendenz |
|---|---|---|---|---|
| Frog OTK | 10 | 9,1 % / 0,0 % | 16,8 % / 10,0 % | identisch |
| Blackwing | 66 | 5,9 % / 0,0 % | 10,7 % / 31,8 % | identisch |
| Gigavise | 83 | 4,2 % / 0,0 % | 5,1 % / 0,0 % | identisch |
- [Fakt] Zonenfilter ist ein klarer Gewinn (verdoppelt Ø p bei Frog/Blackwing). Gigavise: kaum Gewinn, Top-1 0 %.
- [Fakt] Ø p wahr ist keine strikt eigentliche Bewertungsregel (linear); Top-1 bei n=10 hat ein Intervall von grob ±30 Prozentpunkten. Mit Default 100 Partien liefen es mehr Fälle, nicht mehr gemessen (Zeit).

### 2.5 Events (für Bayes-Updates)
- [Fakt] duel-core.js:154-155 jedes Engine-Message-Ereignis -> `g.events` über die Tabelle `EVENT` (duel-core.js:172-186): turn (173), phase (174), draw nur Anzahl (175), summon normal/special/flip mit Name und ATK/DEF (176), set (177: Name `null` für Bot-Karten), chain (178: Name + Kettenglied + Zone, also aktivierte Karte offen), negate (179), move (180: Name nur wenn `known`, Z. 167-169: Friedhof/verbannt/offen auf Feld oder meine eigenen Karten), attack (181), damage/pay/heal (182), win (183).
- [Fakt] Kettenfenster: duel-core.js:189-192 `wantsChain` stoppt nur bei Ereignissen (Beschwörung, Angriff, Kette, Set), in der Bot-End-Phase usw. Ob der Gegner ein Fenster hatte und passte, ist kein Event.
- [Fakt] g.log/g.events sind auf 120 Zeilen (log) begrenzt (duel-core.js:148); g.events hat keine Obergrenze im gezeigten Code, wird aber vom Frame-Mechanismus (Z. 210) referenziert.

### 2.6 Statistik der Audits
- [Fakt] bot-audit.mjs:23-29 Wilson 95 % (korrekt); :31-39 `signTest` zweiseitig exakt über Fließkomma-`choose` und `2 ** n`: ab n>1023 Überlauf (praktisch irrelevant).
- [Fakt] bot-audit.mjs:121-125 und :147: gepaart über Index `o[i]`/`a[i]` (gleiche Seeds, gleiche Reihenfolge nötig). Unentschieden/offene Partien (`winner === null`) zählen als „nicht Bot-Sieg“ (Z. 119/146): Messartefakt-Spiele (Zufallsspieler beendet Zug nie, bot-eval.mjs PASS-Filter) verzerren also das Paar.
- [Fakt] audit-thresholds.json: quick 10 Partien, full 50 je Paarung; PAIRS nur 3 (bot-eval.mjs:7). Keine Mehrfachtest-Korrektur über 3 Paarungen. Gegner ist ein ZUFALLSspieler (bot-eval.mjs:20-33), also misst Stärke „besser als Zufall-Gegner“, nicht Spielstärke.
- [Fakt] selfplay.mjs nutzt `Math.random` (Z. 26, 28, 30), nicht seedbar für meine Antworten; bot-eval.mjs nutzt mulberry32 (reproduzierbar).

## 3. Probleme
1. Keine Kalibrierung: Es gibt keine Brier-Score-, Log-Loss- oder Kalibrierungskurven-Messung. guess-eval prüft nur Ø p(wahr) und Top-1.
2. Tendenz-Gewichte ungemessen und im Eval wirkungslos (Abschnitt 2.3). Nur Monster, nur Nutzerschätzung.
3. faceDownOdds/inHandChance sind im Bot toter Code (nur Test/Eval). Messung und Bot-Verhalten (Sampling in lookahead.js) sind zwei verschiedene Implementierungen; was gemessen wird, ist nicht, was der Bot tut (Sampling ohne Zonenfilter bei Hand/Deck, Sequenzielles Ziehen ist größenverzerrt, nicht der exakte Posterior).
4. Mögliche Lecks im alten Lookahead-Pfad (lookahead.js:63, 68), Fallback auf echten Code.
5. Decklist-Kenntnis des Gegners exakt (Abschnitt 2.2).
6. Stichprobe: quick-Audit 10 Partien/Paarung kann nur riesige Effekte erkennen; Messartefakte (null-Winner) im Paar.
7. Eval-Selektion: gemessen werden nur Karten, die der aktive Bot (nach Faustregeln) setzt, also Selektionsverzerrung (Fallen-lastig); gesetzte Monster fehlen.
8. Keine Zeit-/Ereignis-Updates: Der Restpool wird nur über gesehene Karten geschrumpft; Verhalten des Gegners geht nicht ein.

## 4. Verbesserungsvorschläge
1. Kalibrierungsmessung ergänzen (Abschnitt 7, Test A): pro gesetzter Karte den ganzen Vektor loggen, Brier = Σ_c (p_c − 1[c=wahr])², Log-Loss = −ln(max(p_wahr, ε)) mit ε=1e-3, Reliability-Diagramm in 10 Bins über alle (Karte, p)-Paare, zusätzlich Ø p wahr vs. Zufallsbaseline 1/|Kandidaten|. Skill-Score = 1 − Brier/Brier_gleichverteilt.
2. Tendenzen messen statt schätzen: Setz-Häufigkeit je Karte aus Engine-Self-Play zählen (wie oft wird Karte X, die gezogen wurde, verdeckt gesetzt?) und Laplace-geglättet als `weights` ablegen. Eval um verdeckte Monster erweitern (mz-Zone), sonst bleibt die Tendenz unprüfbar.
3. Ein Modell: lookahead.js-Sampling und guess.js-Wahrscheinlichkeiten auf dieselbe Funktion stützen (z. B. snapshot ruft faceDownOdds-Gewichte), damit Messung = Verhalten.
4. Bayes-Update über Ereignisse (4.4), Likelihood-Tabellen aus Self-Play.
5. Decktyp-Prior (4.5) statt exakter Liste, mit Lernen aus gesehenen Karten.
6. Fallback in lookahead.js:63/68 durch Dummy ersetzen oder werfen (Entscheidung beim Owner dieses Bereichs; ich ändere nichts).
7. Statistik: McNemar/exakter Vorzeichentest auf Siegen+0,5·Remis, Remis nicht als Niederlage; Bonferroni/Holm über 3 Paarungen; Konfidenzintervall für die Differenz (gepaart), nicht nur Wilson je Variante.

### 4.4 Bayes-Updates aus Ereignissen
Allgemeine Form: P(Hypothese | Beobachtung) ∝ P(Beobachtung | Hypothese) · P(Hypothese). Likelihoods müssen aus Self-Play-Zählung stammen (Engine-Gegner nach Faustregeln spielen), nicht geraten.
- „Setzt und aktiviert nicht“: g.events `set` (duel-core.js:177) mit down=true in Backrow. Update: Normal Spells sind unwahrscheinlich (sie würden aktiviert), Fallen/Quick-Play wahrscheinlicher. Likelihood P(gesetzt | Karte): Normal Spell ≈ 0,05, Trap ≈ 0,95 (Hypothese, zu messen). Das verallgemeinert den Zonenfilter (guess.js:21) von hart 0/1 auf weich.
- „Heavy Storm nicht gespielt, obwohl sinnvoll“: [Hypothese] Information ist schwach, weil „sinnvoll“ das Bot-/Spielerverhalten voraussetzt, das nicht bekannt ist; nur gegen den Faustregel-Bot (bekannte Policy) eine saubere Likelihood. Technisch fehlt ein Ereignis „Spieler hatte Gelegenheit“: g.events zeigt nur Aktionen (duel-core.js:172-186), die Idle-Auswahl ist verdeckt. Für den Bot-als-Beobachter wäre der Zeitpunkt (Turn+Phase-Events 173/174) vorhanden, die legalen Optionen des Gegners nicht. Die Wirkung ist klein: nur P(Karte nicht in Hand) steigt ein wenig.
- Passen im Kettenfenster: kein Event (Abschnitt 2.5). Neuer Marker `window` (Gegner hatte Option, kein CHAINING folgte) wäre nötig. Aussagekraft hoch bei Fallen (offene Falle + günstiger Zeitpunkt + Nichtaktivierung).
- Zeitpunkt: gesetzte Falle seit k Zügen nicht benutzt, wenn Auslöser eindeutig war (z. B. Angriff eines großen Monsters ohne Antwort), senkt P(Falle=Angriffsreaktion: Mirror Force, Bottomless).
- Decktyp-Erkennung: jede `summon`/`chain`/`move`-Karte mit Namen (176/178/180) ist eine Beobachtung; Posterior über Decktypen (4.5).
- Datenpflege: Likelihood-Tabellen als `data/*.json` neben set-tendencies.json, Zähler aus Self-Play.

### 4.5 Gegner-Decktyp-Inferenz
Modell: Diskrete Hypothesen D ∈ {frogOtk, gigavise, gigaviseDamien, jinzoOtk, jinzoOtkCyberdueler, blackwing, blackwingLotario} (data/decks.json, 7 Decks; opponent-lists.json hat weitere 2, Frog Monarch/Lightsworn, aber ohne Meta-Anteile) plus ein „Sonstiges“-Eimer.
- Prior: Meta-Anteil. [Fakt] Weder decks.json noch opponent-lists.json enthalten Meta-Anteile (Grep nach meta/share/tier ohne Treffer). Startwert: gleichverteilt oder Nutzerangabe; [Offen] Quelle für 2010er-Edison-Anteile (öffentlich dokumentierte Turnierergebnisse wären nachprüfbar).
- Likelihood: eine offen gesehene Karte x hat P(x|D) = n_{x,D}/40 (multinomial über Kopien; bei gesehenen k Karten Produkt, Zählen ohne Zurücklegen: hypergeometrisch). Mehrdeutigkeit: Karten, die in mehreren Decks vorkommen (Staples wie Mystical Space Typhoon), tragen wenig bei.
- Posterior: P(D|gesehen) ∝ Prior(D) · Π P(Karte_i | D). Normalisieren, nach jedem öffentlichen Ereignis aktualisieren (Namen aus summon/chain/move/Friedhof).
- Daraus gemischte Schätzung: P(Karte c in Hand) = Σ_D P(D|…) · inHandChance(pool_D, hand, c). Für verdeckte Karten ebenso mit faceDownOdds je D (Mixture).
- Wiederverwendung von js/calc.js `chance(deckSize, draws, groups)` (calc.js:25) für „Gegner hat ein Out“: Outs zu EINER Gruppe zusammenfassen, `groups=[{copies: Σ Outs im Restpool, min:1}]` (disjunkte Gruppen, jede mit min≥1 würde UND bedeuten, calc.js:15-18), `deckSize = pool.total` (guess.js:13), `draws = Handgröße` (öffentlich) bzw. Handgröße + Anzahl Züge bis zur Fallenwirkung. Für „mindestens zwei Outs“ min:2. Für „beide Karten A UND B“ zwei Gruppen. Exakt und schnell, keine Monte-Carlo-Varianz.
- Grenzen: [Hypothese] Hand ist keine Zufallsstichprobe aus dem Restpool (Gegner behält Karten, Suchen/Zieheffekte). Ehrlicher als Tabelle: Kalibrierung per Test A prüfen.

### 4.6 Statistische Auswertung von Self-Play
- Gepaart: Seeds teilen Startmischung (duel-core.js seeded shuffle) und Startkarten, danach Divergenz, wenn die Varianten verschieden handeln. Das ist Common Random Numbers: reduziert Varianz solange Siege mit der Starthand korrelieren (bei OTK-Decks plausibel stark). Auswertung McNemar bzw. exakter Vorzeichentest auf diskordanten Paaren (bot-audit.mjs:31), bei Remis 0,5.
- Varianzreduktion: (1) gleiche Seeds für beide Varianten und Seitenwechsel (jede Starthand von beiden Seiten gespielt, fest in PAIRS bereits: blackwing/frogOtk beide Richtungen, aber nicht „gleiche Starthand beide Seiten“), (2) Kontrollvariable: Ergebnis auf „gute Starthand“ (Ausgang einer Zufallsstrategie) regressieren, (3) mehr Partien statt mehr Welten: 4 Welten sind ein Rauschen der Entscheidung, nicht des Ergebnisses.
- Stichprobengrößen (80 % Power, α=0,05 zweiseitig, z=2,8): unabhängige Anteile n je Arm ≈ 15,7·p(1−p)/Δ² (p=0,5: Δ=0,10: ≈ 392; Δ=0,05: ≈ 1570). Gepaart (McNemar) n ≈ 7,84·d/Δ² mit Diskordanzanteil d: d=0,4, Δ=0,10: ≈ 314; Δ=0,05: ≈ 1250. Pairing hilft nur, wenn d < 2p(1−p)=0,5. Gegen das Bot-Audit: quick=10, full=50 Partien erkennen nur Δ ≳ 0,35 bis 0,5; „nicht unterscheidbar“ ist dort fast immer die richtige Anzeige, bedeutet aber nicht „gleich stark“. Das Skript meldet nur „klar schlechter“ als Fehler (bot-audit.mjs:122), dadurch faktisch ein Alarm mit sehr geringer Power.
- Mehrfachtests (3 Paarungen): Holm-Korrektur, oder gemeinsamer Test über die 3·n Paare (stratifiziert, Mantel-Haenszel).
- Gegner ist ein Zufallsspieler: Ergebnis eher „Bot gewinnt gegen Rauschen“; für Aussagekraft Gegner mit Bot-Politik (Arena existiert: refereeChecks, bot-audit.mjs:136-150) bevorzugen.
- Zwischenmaß: Siegmarge als stetige Größe (LP-Differenz, Zahl Züge bis Sieg) erhöht Power gegenüber binär; paired t-Test/Wilcoxon.

## 5. Technische Abhängigkeiten
- Engine WASM (vendor/ocgcore) für alle Messungen; guess-eval braucht duel-server.mjs (Port 0, lokal), cards.json, set-tendencies.json, bot-eval.mjs (PAIRS, play).
- guess.js hängt nur von calc.js ab (reine Daten, testbar ohne Engine).
- Kalibrierung braucht Zugriff auf den Wahrheitswert (Engine `peek()` in guess-eval.mjs:34) nur für die Messung, nicht für den Bot.
- Decktyp-Inferenz braucht Decklists aller Kandidatendecks in einheitlichem Format (decks.json-Abschnitte {card,count}); für Frog Monarch/Lightsworn existieren sie nur in opponent-lists.json.

## 6. Unsicherheiten
- [Offen] Ob die Lecks in lookahead.js:63/68 im Betrieb auftreten (Häufigkeit); audit-leak.mjs nicht ausgeführt.
- [Offen] Wie viele gesetzte Monster die Engine-Bots tatsächlich setzen; Tendenzen unbelegt.
- [Offen] Meta-Anteile Edison, Quelle.
- [Hypothese] Likelihood-Werte in 4.4 sind Platzhalter bis zur Messung.
- Messung nur 40 statt 100 Partien (Frog OTK nur 10 Fälle): Top-1 stark unsicher.
- Diskordanzrate d für die Stichprobenrechnung unbekannt; muss aus einem Pilotlauf kommen.

## 7. Konkrete Tests
A. Kalibrierung (neues Skript, z. B. scripts/guess-calib.mjs, Aufbau wie guess-eval.mjs:30-52): je gesetzter Karte alle Kandidaten mit p loggen; Ausgabe Brier, Log-Loss, Skill-Score vs. gleichverteilt, 10-Bin-Reliability (Ø p vs. Trefferquote), Mindestzahl Fälle 300 (3 Paarungen · 100 Partien · beide Richtungen); Akzeptanz: Skill > 0, Reliability-Abweichung < 0,05 in Bins mit n ≥ 30.
B. Tendenz-Messung: Self-Play, Zähler (gesetzt/gezogen) je Karte, Laplace; Vergleich mit set-tendencies.json (Abweichung > Faktor 2 markieren); Eval auf verdeckte Monster erweitern, sonst bleibt „Zone + Tendenz“ == „mit Zone“.
C. Leck-Regression: Test, dass `snapshot` bei leerem `hidden`-Stapel nie `c.code` einer verdeckten Gegnerkarte setzt (Fall: Backrow-Pool hat nur Monster); Gegenprobe wie audit-leak.
D. Decktyp-Posterior: Unit-Test mit zwei Decks, bekanntem Prior, drei gesehenen Karten; Posterior von Hand nachgerechnet, Summe = 1; und Simulationsprüfung: Decktyp nach k=3/5/8 gesehenen Karten, Trefferquote vs. k.
E. Out-Wahrscheinlichkeit: Test `chance(pool.total, hand, [{copies: Σ outs, min:1}])` gegen Brute-Force-Sampling (Mixture über Decktypen) mit 1e5 Ziehungen; Toleranz 0,01.
F. Self-Play-Statistik: Pilotlauf 100 Seeds je Paarung zur Schätzung von d; danach n nach Formel 4.6; Holm über 3 Paarungen; Remis als 0,5; Test von signTest gegen scipy-binom-Referenz (n=1500 Randfall).
G. Seed-Unabhängigkeit: Permutationstest, Probewelten mit derselben bag-Draws unter verschiedenem Spiel-Seed; kein Zusammenhang zwischen `draw()`-Ergebnis und echter Verdeckung über 1000 Spiele (Ho: Treffer = Zufall).
