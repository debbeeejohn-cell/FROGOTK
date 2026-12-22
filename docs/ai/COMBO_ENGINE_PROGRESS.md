# Combo Engine: Fortschritt

Stand: 22.12.2026 (gemergt mit PR #14, Probewelt-Fehler behoben in PR #17). Auftrag: „Advanced Combo Engine & Strategic Bot AI (Edison)“. Dieses Dokument wird
nach jeder Phase aktualisiert. Alle Zahlen sind gemessen; der Befehl steht jeweils dabei. Was fehlt, steht als „offen“ da.

## 1. Kurzfassung

- Neue Bot-Variante `js/combo/` neben dem bisherigen Bot (`js/decide.js`, unverändert) und dem Advisor (`js/advisor/`, unverändert).
  Schalter: `opts.botHook = comboHook(opts, { profiles, patterns, profile })`, in der Brücke `POST /new { combo: true | "<Profil>" }`.
- Kern: Probewelten, die den laufenden Zug nachspielen (Merker der Engine wie „Normalbeschwörung verbraucht“ stimmen), darauf eine
  budgetierte Mehrschritt-Suche über ganze Aktionen, Gewinnprüfung, Ziele, Muster, Unterbrechungsanalyse, Softmax-Auswahl.
- Der leere Plan heißt „weiter wie der bisherige Bot“: Die Engine weicht nur ab, wenn ein Plan in denselben Probewelten besser abschneidet.
- **Stärke (22.12., nach dem Probewelt-Fix, 300 gepaarte Partien auf unbenutzten Test-Seeds 9510–9559, Profil fortgeschritten):**
  142 Siege gegenüber 116 des bisherigen Bots, nur einer gewinnt 40 zu 14, Vorzeichentest p = 0,0005. Der Gewinn kommt fast ganz
  aus Gigavise (39 zu 19) und Frog OTK (10 zu 3); Blackwing ist gleich (93 zu 94). Die früheren kleinen Läufe (Abschnitt 7) waren
  ohne Fix und mit 60 Partien zu klein für einen Beleg.

## 2. Phase 0: Audit und Ausgangslage

**Tests vor jeder Änderung** (`main` 1981733, alle `*.test.mjs`): 23 von 25 bestanden.
- `scripts/arena/watch.test.mjs` brauchte Commit d84437b (flacher Klon). Nach `git fetch --depth=1000` besteht er.
- `scripts/duel-server.test.mjs` scheitert an `/image` (erwartet `image/jpeg`): `assets/cards-small/` ist gitignored und fehlt in
  dieser Umgebung. Umgebungsproblem, kein Codefehler (lokal: `node scripts/fetch-images.mjs`).

**Laufzeit** (`node --no-warnings scripts/perf-probe.mjs`, n = 60, Millisekunden):

| Schritt | Median | p95 | p99 |
|---|---|---|---|
| createDuel | 0,22 | 0,36 | 2,35 |
| Lua-Vorspann (utility.lua usw.) | 15,02 | 16,29 | 27,78 |
| Karten anlegen | 4,73 | 5,58 | 9,40 |
| newGame bis zur ersten Frage | 20,63 | 23,27 | 28,73 |
| g.view() | 0,03 | | |
| snapshot() | 0,20 | 1,03 | 2,92 |
| eine Probewelt (branch) | 22,09 | 26,46 | 27,98 |

RSS eines Prozesses etwa 94 MB, Heap etwa 15 MB. Die Angaben „22 ms je Welt“ und „15,7 ms Lua“ sind damit bestätigt (Lua 15,0 ms
gemessen). Versuch: proc_skill, rush, maximum, pendulum, link, xyz und debug_utility im Vorspann weglassen spart nur etwa 2,5 ms
(15,06 → 12,50 ms Median). Nicht übernommen: kleiner Gewinn, Risiko für Skripte, die diese Hilfen doch nutzen.

**Behauptung „47 Siege gegenüber 39 Niederlagen aus 120 Partien bei p = 0,008“** (`docs/AUDIT_REPORT.md`):
- Herkunft: alter Bot 39/120 Siege, Advisor 47/120 Siege, diskordante Paare 8 : 0, exakter zweiseitiger Vorzeichentest
  (2 · 0,5⁸ = 0,0078). Es sind Siege beider Varianten, nicht Siege gegen Niederlagen.
- Aufbau: 3 Deckpaare × 40 Seeds `[3000 + 11 i, 1, 2, 3]`, 120 verschiedene Startstapel, kein Sitztausch. Nicht beendete Partien
  zählen als Nicht-Sieg.
- Nachgerechnet auf dem heutigen `main` mit `refereeGames(env, 40, PAIRS)` (191 s): alt 47, Advisor 47, diskordant 10 : 10, p = 1,0.
- **Die Aussage ist heute nicht reproduzierbar.** Der Bericht (Commit 661d333) ist älter als spätere Verbesserungen des alten Bots
  (z. B. Tributbeschwörungen 1c3ce90, Allure).

**Überschneidungen mit offenen Arbeiten** (nichts doppelt gebaut, keine Dateikonflikte, weil alles unter `js/combo/` liegt):
PR #8 `claude/live-eval` (Advisor „live“ mit Nachspielen, Lethal-Suche), PR #7 `claude/frog-otk-plan` (`js/combo-search.js`,
`js/frog-plan.js`), Branch `claude/gigavise-combos` (`data/combos/gigavise.json`, Edison-Skripte für Armory Arm und Brionac). Deren
Combo-Daten sind nicht kopiert. Zusammenführen: offen (Abschnitt 9).

## 3. Aufbau

| Datei | Aufgabe | Genutzt von |
|---|---|---|
| `js/combo/rng.js` | getrennte Zufallsströme (`stream(zweck, …)`), stabile Softmax mit `floor` und `forced` | index.js |
| `js/combo/world.js` | TurnTrace (Anker + Antworten als Identitäten), `anchorStart`, `playWorld` (Nachspielen, Plan, Rest nach bisherigem Bot), `visible` (sichtbare Welt), Fingerabdruck | search, lethal, interruptions, index |
| `js/combo/evaluate.js` | Merkmale in Karten-Einheiten (resources, board, damage, combo, graveyard, risk, disruption, flexibility); Sieg/Niederlage ±100 außerhalb der Gewichte | search, interruptions |
| `js/combo/patterns.js` + `data/combos/patterns.json` | 10 Muster aus Kartentexten (z. B. Dark Armed Dragon braucht genau 3 FINSTERNIS im Friedhof), Bereitschaft, Vergleich vorher/nachher | evaluate (combo), index |
| `js/combo/goals.js` | 13 Ziele mit Aktivierung, Priorität, Fortschritt, Ressourcen, Risiken, Abbruch, Alternativen; Lethal-Vorfilter | index (Multiplikatoren) |
| `js/combo/search.js` | Beam Search mit Kategorie-Reserve, Duplikate per Fingerabdruck, Knotenbudget, Varianten der ersten Folgewahl, mehr Welten für knappe Spitzen | index |
| `js/combo/lethal.js` | Gewinnklassen CERTAIN / VS_VISIBLE / LIKELY / RISKY / UNEXPLORED / NOT_FOUND, Wilson-Untergrenze | index (erzwingt die Wahl ab LIKELY) |
| `js/combo/interruptions.js` | Choke Points je Gegnerkarte in der sichtbaren Welt, Recovery-Wert, Haltewahrscheinlichkeit, Nachher-Wert | index (Flag `interruptions`) |
| `js/combo/index.js` | Bot-Haken: Welten, Ziele, Suche, Gewinnprüfung, Unterbrechungen, Wahl, Plan-Cache mit Neu-Planen, Protokoll `g.comboLog`, Erklärung | duel-server, Skripte, Tests |
| `data/combo-profiles.json` | Budgets selfplay/normal/hard/tournament/offline/research, Gewichte, 8 Profile mit beschriebenen „Fehlern“ | index |
| `scripts/combo-analyzer.mjs` | feste Stellung analysieren: beste gefundene Kombinationen, Schaden, Gewinnlinien, Choke Points, `--min` kleinste Hand + Startchance | CLI |
| `scripts/combo-benchmark.mjs` | gepaarte Benchmarks, Sitztausch, dev/test-Seeds, Zeiten, Speicher, `--compare` mit Vorzeichentest | CLI |
| `scripts/combo-cases.mjs` | Abweichungen vom bisherigen Bot finden, Ablation je Modul, Folgen im echten Duell | CLI, combo.test |
| `scripts/combo-calibration.mjs` | Brier/Log-Loss des Gegnermodells | CLI |
| `scripts/perf-probe.mjs` | Laufzeit der Engine-Bausteine | CLI |

Ablauf einer Entscheidung (jede freie Hauptphasen-Frage des Bots in Hauptphase 1 und 2):
1. Beobachtung bereinigen (`sanitize`: verdeckte Gegnerkarten unkenntlich). Ab hier nur Beobachtung.
2. Probewelten: Stellung am Anker des Zuges, verdeckte Gegnerkarten aus dem Restpool der Gegner-Decklist (`snapshot`), eigene seit
   dem Anker gezogene Karten oben aufs Deck, dann alle eigenen Antworten des Zuges nachspielen. Welten, die vom echten Verlauf
   abweichen, werden verworfen (Ablehnungsstichprobe). Zu wenige gültige: Modus „now“ (Stellung jetzt, Merker des Zuges fehlen).
3. Muster, Lethal-Vorfilter, Ziele → Multiplikatoren der Bewertung.
4. Suche über Pläne (Folgen ganzer Aktionen). Nach dem Plan spielt der bisherige Bot den Zug zu Ende, auch Kampf und Hauptphase 2.
   Alle Pläne laufen in denselben Welten (gemeinsame Zufallszahlen). Ein Plan reagiert nur auf Beobachtbares (fehlt eine Aktion,
   wird sie übersprungen): kein Strategy Fusion.
5. Gewinnprüfung der Pläne mit Siegen: mehr Welten, sichtbare Welt. LIKELY oder besser erzwingt die Wahl.
6. Optional Unterbrechungen: erwarteter Verlust × Haltewahrscheinlichkeit, abgezogen mit Gewicht `recovery`.
7. Softmax über den besten Plan je erster Aktion (Profil: Temperatur, floor).
8. Plan merken. An jeder weiteren Frage gilt er, solange der Fingerabdruck des echten Duells dem von Welt 0 an derselben Stelle
   gleicht; sonst (Gegner hat geantwortet, neue Karte gezogen, Aktion fehlt) neu planen.

Wissen des Bots: eigene Karten, öffentliches Feld, LP, Friedhöfe, die Decklist des Gegners (wie bei Lookahead und Advisor). Nicht:
Gegnerhand, verdeckte Gegnerkarten, Deckreihenfolge.

## 4. Anforderungen: erledigt, teilweise, offen

| Anforderung | Stand | Beleg |
|---|---|---|
| Reproduzierbarkeit, getrennte Seeds, stabile Softmax | erledigt | combo.test 1 und 6 |
| Probewelten mitten im Zug (Merker korrekt) | erledigt, 12/12 | world.test 1 |
| Ziele (13) mit allen Feldern | erledigt; wirken über Multiplikatoren | combo.test 3; Ablation: 1 von 44 Abweichungen |
| Muster und Rückwärtsvergleich | erledigt (10 Muster); Rückwärtssuche vom Ziel aus: offen | combo.test 4 und 8 |
| Mehrschritt-Suche, Budgets, Duplikate, anytime | erledigt | combo.test 6, Benchmark |
| Lethal-Vorfilter und Gewinnklassen | erledigt | combo.test 2 und 9 |
| Unterbrechungen, Choke Points, Recovery | erledigt (Flag, Standard aus: teuer) | Analyzer-Ausgabe |
| Neu-Planen bei Abweichung | erledigt (Fingerabdruck je Schritt) | combo.test 9 (Cache), Protokoll |
| Gegnermodell, Kalibrierung | erledigt und gemessen (Abschnitt 7) | combo-calibration |
| Gedächtnis über Züge (negative Beobachtungen früherer Züge) | offen; innerhalb eines Zuges über verworfene Welten | |
| Combo-Analyzer (CLI) | erledigt | `scripts/combo-analyzer.mjs` |
| Profile mit plausiblen Fehlern | erledigt als Gewichte/Budget/Temperatur; nicht an Menschen geprüft | `data/combo-profiles.json` |
| Protokoll, Erklärung aus Daten | erledigt (`g.comboLog`, `state.combo`) | combo.test 6 |
| Feature-Flags und Ablation | erledigt | Benchmark, combo-cases |
| Benchmarks gepaart, Sitztausch, dev/test | erledigt | Abschnitt 7 |
| Brionac gegen Torrential Tribute | erledigt, 3 Regel-Szenarien | `data/scenarios/brionac-torrential.json` |
| Keine verdeckten Informationen | erledigt, mit Gegenprobe | combo.test 7 |
| Kettenantworten und Kampf durch die Combo Engine | offen (bisheriger Bot entscheidet) | |
| Stärkegewinn gegenüber dem bisherigen Bot | **nicht belegt** | Abschnitt 7 |

## 5. Entscheidungen

- **Keine eigene Regel-Engine.** Was ein Plan tun kann, bietet nur die Engine an.
- **Identitäten statt Indizes** beim Nachspielen (Karte, Zone, Platz, Effekt): die Reihenfolge der Angebote schwankt je Welt.
- **Leerer Plan = bisheriger Bot.** Zuerst war der leere Plan „Phase wechseln“; damit wurden einzelne Aktionen ohne Fortsetzung
  bewertet und Zieh-Zauber (Allure, Brain Control) systematisch unterschätzt. Jetzt ist jede Abweichung ein Vergleich mit dem
  bisherigen Bot in denselben Welten.
- **Vorwissen statt Nachher-Wert** für die Haltewahrscheinlichkeit von Unterbrechungen (Messung in Abschnitt 7).
- **Budget über Plan-Zahl, nicht Zeit**, in Benchmarks und in der Brücke: sonst entscheidet Rückgängig (neu abspielen) anders.
- **Unterbrechungsanalyse standardmäßig aus**: je Kandidat und Karte mehrere Welten; im Analyzer an.

## 6. Gefundene Fehler

1. `scripts/duel-server.mjs`: Ein abgelehnter `POST /new` (z. B. zwei Bot-Varianten zugleich) schloss vorher das laufende Duell und
   ließ es geschlossen stehen; der nächste `/new` endete mit 500 (doppeltes `close`). Behoben: alle Prüfungen vor dem Schließen.
   Test in `scripts/duel-server.test.mjs`.
2. `js/lookahead.js` `snapshot()`: Hat der Gegner keine Handkarte, bekommt er in der Probewelt durch die Ziehung in Zug 1 eine Karte
   zu viel. Für die Combo Engine: Nachspielen scheitert an der Ankerprüfung, Rückfall auf Modus „now“. Betrifft auch Lookahead und
   Advisor. **Behoben in PR #17:** In Zug 1 der Probewelt zieht niemand (`start.noFirstDraw`), der Bot zieht nur, wenn eine seiner
   Handkarten bereitliegt (`start.botDraws`). Test in `js/duel-core.test.mjs`. Anteil „now“ (dev-Seeds, fortgeschritten): vorher 129
   von 569 Suchen (23 %), nachher 56 von 528 (11 %).
3. Eigener Fehler, gefunden in der Prüfung (Abschnitt 10): Eine festgelegte Wahl eines Plans konnte in einer späteren, fremden
   Kartenwahl verbraucht werden. Behoben: gilt nur im eigenen Zug des Plans.
4. Die 47/39-Aussage (Abschnitt 2) ist veraltet.

## 7. Messungen

Alle Partien: Gegner = bisheriger Bot, gleiche Seeds für jede Variante, beide Sitze, Deckpaare aus `scripts/bot-eval.mjs`
(blackwing gegen frogOtk, frogOtk gegen blackwing, jinzoOtk gegen gigavise). Befehle:
`node --no-warnings scripts/combo-benchmark.mjs <variante> 10 dev [profil]`, Vergleich mit `--compare a.jsonl b.jsonl`.

**Entwicklungs-Seeds 9000–9009, 60 Partien je Variante, Profil selfplay:**

| Variante | Siege | Wilson 95 % | nur diese / nur bisheriger Bot | Vorzeichentest p |
|---|---|---|---|---|
| bisheriger Bot | 26/60 | 0,32–0,56 | | |
| Advisor | 24/60 | 0,29–0,53 | 3 / 5 | 0,73 |
| Combo (alle Module) | 25/58 | 0,31–0,56 | 6 / 6 | 1,0 |
| Combo ohne Muster | 24/60 | 0,29–0,53 | 5 / 7 | 0,77 |
| Combo ohne Mehrschritt-Suche | 25/60 | 0,30–0,54 | 6 / 7 | 1,0 |

| Combo, Profil fortgeschritten (Budget normal) | 30/60 | 0,38–0,62 | 10 / 6 | 0,45 |

**Test-Seeds 9500–9509** (nie zum Einstellen benutzt), 60 Partien, Profil selfplay: Combo 31/60 (Wilson 0,39–0,64), bisheriger
Bot 28/60 (0,35–0,59), diskordant 8 : 5, p = 0,58.

Profil fortgeschritten: Suchzeit Median 1,47 s, p95 2,21 s, p99 2,81 s, Maximum 3,35 s (557 Suchen); keine Engine-Fehler. Die
ersten 24 dieser 60 Partien liefen mit einem Stand vor zwei kleinen Korrekturen (Vorwissen statt Nachher-Wert bei Unterbrechungen,
die standardmäßig aus sind; festgelegte Wahl nur im eigenen Zug).

Lesart: Kein Unterschied ist statistisch belegt. Die Richtung ist bei größerem Budget und auf den Test-Seeds leicht positiv (10 : 6,
8 : 5), aber jeweils im Bereich des Zufalls. Für einen Beleg bräuchte es mehrere hundert gepaarte Partien.

**Einzelne Entscheidungen** (`node --no-warnings scripts/combo-cases.mjs 8 selfplay <paar>`, Seeds 7000–7007, drei Deckpaare):
44 Entscheidungen weichen in der ersten Aktion vom bisherigen Bot ab. Dieselbe Partie, nur dieser eine Zug von der Combo Engine
gespielt: LP-Differenz nach dem Zug besser in 9, schlechter in 6, gleich in 29 Fällen; Sieger gekippt: 1 zugunsten, 2 zuungunsten.
Ablation in denselben 44 Fällen: ohne Muster andere Wahl in 9, ohne Mehrschritt-Suche in 3, ohne Ziele in 1, ohne Lethal in 0.

**Fall A** (Test `js/combo/combo.test.mjs` Abschnitt 8): Frog OTK als Bot gegen Blackwing, Seed 7002, Zug 4.
1. Bisherige Entscheidung: Normalbeschwörung Gorz the Emissary of Darkness.
2. Problem: Die einzige Normalbeschwörung geht an ein Monster, dessen Effekt so nicht genutzt wird; Swap Frog bleibt liegen.
3. Neue Entscheidung: Aktivieren Swap Frog (Spezialbeschwörung durch Abwerfen eines WASSER-Monsters).
4. Ursache: Muster-Modul (`swap-frog-wasser-abwerfen`); ohne Muster wählt die Engine „Normalbeschwörung Swap Frog“.
5. Ergebnis im echten Duell (gleicher Seed): LP-Differenz nach Zug 4 +4000 statt +1200; die Partie dauert 21 statt 15 Züge (verloren
   wird sie in beiden Fällen).
6. Nebenwirkung: keine weitere Abweichung in diesem Zug.
7. Rechenaufwand: eine Suche mit 6 Plänen in 2 Welten, etwa 0,5 s.

**Großer Vergleich nach dem Fix (22.12.2026)**, Test-Seeds 9510–9559, je Seed 3 Deckpaare und beide Sitze = 300 Partien, Gegner
immer der bisherige Bot, Profil fortgeschritten. Befehle: `scripts/combo-benchmark.mjs combo <bis> test fortgeschritten <ab>` bzw.
`legacy …` (das zweite Argument ist der Seed, bei dem aufgehört wird, nicht die Anzahl), dann `--compare`.

| Bot-Deck | Combo Engine | bisheriger Bot | nur Combo gewinnt | nur bisheriger gewinnt |
|---|---|---|---|---|
| Frog OTK | 10/100 | 3/100 | 8 | 1 |
| Blackwing | 93/100 | 94/100 | 4 | 5 |
| Gigavise | 39/100 | 19/100 | 28 | 8 |
| **gesamt** | **142/300** (Wilson 41,8–53,0 %) | **116/300** (33,3–44,3 %) | **40** | **14** |

Vorzeichentest über die 54 ungleichen Partien: p = 0,0005. 3020 Suchen, 0 Engine-Fehler, 481 im Modus „now“ (16 %). Suchzeit
Median 2,1 s, p95 3,1 s, max 4,6 s (vier Läufe parallel auf 4 Kernen, also langsamer als allein). Offen: Wie viel davon der Fix
beiträgt, ist nicht getrennt gemessen (die Test-Seeds 9500–9509 vor dem Fix: 31 zu 28 von 60).

Für Ziele, Lethal und Unterbrechungen gibt es noch keinen Fall, in dem das Modul allein die Wahl im echten Duell verbessert. Lethal
erzwang in den Läufen keine andere erste Aktion, weil der bisherige Bot in denselben Stellungen ebenfalls gewann (combo.test 9 zeigt
die Erkennung und das Erzwingen selbst).

**Laufzeit der Combo Engine:** eine Suche im Profil selfplay etwa 0,45 s, im Profil fortgeschritten etwa 1,4–1,8 s (Protokoll `ms`).
RSS eines Benchmark-Prozesses steigt über 60 Partien auf etwa 320 MB (bisheriger Bot: etwa 105 MB). Ursache nicht untersucht.

**Kalibrierung des Gegnermodells** (`node --no-warnings scripts/combo-calibration.mjs 10`, 929 Schätzungen, 130 positive):

| Schätzung | Brier | Log-Loss |
|---|---|---|
| Basisrate (aus derselben Stichprobe, also geschönt) | 0,1204 | 0,4049 |
| Vorwissen (Decklist, offen gesehene Karten) | **0,1059** | **0,3434** |
| Nachher-Wert (Vorwissen + gültige Probewelten, Glättung 2) | 0,1109 | 0,3634 |

Der Nachher-Wert ist mit 2–6 Welten zu verrauscht. Entscheidung: Vorwissen nutzen, Nachher-Wert nur protokollieren.

## 8. Tests

- `node --no-warnings js/combo/world.test.mjs`: Nachspielen gegen die echte Engine (12/12), Identitäten, sichtbare Welt, Makros.
- `node --no-warnings js/combo/combo.test.mjs` (etwa 15 s): Softmax, Vorfilter, Ziele, Muster, Statistik, ganze Partien legal und
  reproduzierbar, Leck-Test (Gegenprobe: ein absichtlich eingebautes Leck lässt ihn scheitern, geprüft), Gewinnprüfung mit Erzwingen
  und Plan-Cache, Fall A.
- `node --no-warnings scripts/arena/scenarios.test.mjs`: drei neue Regel-Szenarien Brionac/Torrential (Engine-Verhalten, kein
  Edison-Ruling): Brionac schickt die gesetzte Torrential zurück, bevor beschworen wird; die Synchrobeschwörung von Brionac selbst
  löst Torrential aus; wer zuerst beschwört, verliert Brionac. Der Szenario-Läufer kann dafür `special:Karte` und den Ort `extra`.
- `scripts/duel-server.test.mjs`: Combo-Schalter, Ausschluss mit advisor, unbekanntes Profil.
- Alle 27 Testdateien auf dem Branch: 26 bestanden; `duel-server.test.mjs` scheitert nur an `/image` (Abschnitt 2).

## 9. Nächste Schritte

1. Gewichte messen statt setzen: `data/combo-profiles.json` mit den dev-Seeds abstimmen, nur mit den test-Seeds bestätigen.
2. Erledigt: `snapshot()`-Fehler (PR #17). Rest-Anteil „now“ (16 %) untersuchen: Welten, die beim Nachspielen abweichen.
3. Mit PR #8 und Branch `claude/gigavise-combos` zusammenführen; deren Gigavise-Combos als Muster übernehmen.
4. Kettenantworten durch die Combo Engine (heute bisheriger Bot).
5. Rückwärtssuche vom Ziel aus und Gedächtnis über Züge.
6. Tests für `chokePoints` und `posterior` (heute nur über Analyzer und Kalibrierung abgedeckt).

## 10. Prüfrunden

- Selbstprüfung je Phase nach fünf Blickwinkeln (Strategie, Regeln, Information, Laufzeit, Tests). Daraus geändert: leerer Plan =
  bisheriger Bot (Strategie), Prüfung vor dem Schließen in der Brücke (Tests), Vorwissen statt Nachher-Wert (Kalibrierung), Leck-Test
  mit Gegenprobe (Information).
- Unabhängige Prüfung durch einen zweiten Agenten (Code-Review, gleiche fünf Blickwinkel), Ergebnis: nichts Kritisches. Umgesetzt:
  festgelegte Wahl nur im eigenen Zug (Fehler 3), Tests für Gewinnprüfung/Erzwingen und Plan-Cache (combo.test 9). Offen gelassen:
  doppelte Probewelt-Läufe beim Prüfen der Welten (begrenzt durch das Budget), Tests für `chokePoints`/`posterior` (Abschnitt 9).
  Bestätigt: kein Weg an der Engine vorbei, kein Leck verdeckter Gegnerkarten gefunden.
