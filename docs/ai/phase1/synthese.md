# Phase 1, Lead-Synthese: Bestand, Widersprüche, Zielarchitektur, Plan

Grundlage: die 7 Berichte und 7 Reviews in diesem Ordner, dazu eigene Nachprüfung durch den Lead (13.12.2026).
Kennzeichnung: [Fakt, Lead geprüft] = vom Lead selbst nachgemessen oder im Code gelesen; [aus Bericht] = von einem
Agenten belegt, nicht erneut geprüft; [Hypothese]; [Entscheidung] = Festlegung des Leads, änderbar.

## 1. Lead-Prüfung der tragenden Befunde

| Befund | Ergebnis |
|---|---|
| Tests | [Fakt, Lead geprüft] 17 von 18 Testdateien grün. `scripts/duel-server.test.mjs:87` scheitert nur, weil `assets/cards-small/` gitignored ist und im frischen Checkout fehlt (Bild-Endpunkt liefert JSON statt JPEG). Kein Codefehler; lokal mit Bildern grün [Hypothese]. |
| Seed-Kollision | [Fakt, Lead geprüft] `seededRandom` (js/duel-core.js:60) faltet die 4 Seed-Wörter per XOR. 100 Seeds aus `bot-eval.mjs:42` (`[s,s+1,s+2,s+3]`, s=1000+7i) ergeben **7** verschiedene Mischungen. |
| Wer ist betroffen | [Fakt, Lead geprüft] Nur `bot-eval.mjs` und alles, was dessen `play` nutzt (`bot-audit.mjs`, `guess-eval.mjs`, `data/bot-baseline.json`). `audit-referee.mjs:75` und `audit-leak.mjs:83` nutzen `[x,1,2,3]`; da 1^2^3 = 0, bleiben ihre Seeds verschieden. Neu gegenüber den Berichten. |
| Probewelten-Seeds | [Fakt, Lead geprüft] `lookahead.js:116` und `probe.js:93` bilden `seed[0] ^ (turn*16+w)`; nach dem Mess-Fix sind diese je Partie verschieden. Kein eigener Fix nötig. |
| Leck-Rückfall | [Fakt, Lead geprüft] `lookahead.js:63` setzt bei leerem Restpool `?? c.code`, also den echten Code einer verdeckten Gegnerkarte. Gemessen 0 Treffer in 916 Fällen [aus Bericht A6], trotzdem ein Verstoß gegen Prinzip B und zu schließen. |

## 2. Widersprüche und Auflösung

1. **Seed-Fix in der Engine oder im Mess-Skript?** A5/A6/A7 wollten `seededRandom` umbauen, A7 warnte vor kaputten
   `duelLines`-Replays. [Entscheidung] Mess-Skript ändern (`bot-eval.mjs:42`: `[s, 1, 2, 3]`), Engine unverändert.
   Folge: `data/bot-baseline.json` und guess-eval-Zahlen neu messen; alte Zahlen gelten als 7-Cluster-Stichprobe.
2. **Softmax = Spielstil?** A3 ja, A4/A1 nein. [Entscheidung] Spielstil = Gewichte und Kandidatenregeln;
   Softmax-Temperatur = Kompetenzrauschen; typische Fehler = gezielte Fehlerinjektion je Entscheidungsart
   (`trace.injected`). Temperatur je Bewertungspfad getrennt skalieren (A1: Heuristik-Skala 1000, Advisor-Skala ~1).
3. **Profile eindimensional?** A1: Stil hängt am Deck. [Entscheidung] Zweiachsig: Können (Fehlerraten,
   Temperatur, Welten) × Deckplan (aus Strategiedaten). Ein Kontrollprofil darf einen OTK-Plan nicht sabotieren.
4. **Kandidatenfilter.** A3 will „Heuristik filtert Top-K“, A4 zeigt: `mainCandidates` (decide.js:68-89) bietet nie
   Monster-Setzen, keine Tribute, kein bewusstes Zurückhalten. [Entscheidung] Kandidaten kommen aus der Engine
   (`candidates()` probe.js:36, alle legalen Aktionen); die Heuristik ordnet nur vor und begrenzt bei Zeitnot.
5. **Strategie-Schema mit Ausdrucks-Strings** (A1) vs. „kein Interpreter“ (A7). [Entscheidung] Festes Vokabular
   benannter Bedingungen als JS-Funktionen (Muster `SPELL_WHEN`), JSON nennt nur deren Namen.
6. **Rückfall auf Legacy-Bot** (A4): stillschweigendes Überstimmen eines Profils ist ein Fehler. [Entscheidung]
   Rückfall wird im `trace` protokolliert und je Profil gezählt; Audit meldet Rückfallquote.
7. **A2-Tests 9 (Blizzard) und 10 (Goyo/Fishborg)**: ohne Sollwert. Fishborg ist laut Skript nur WATER-Material
   [aus Bericht A2], also wohl Kartenregel, kein Engine-Fehler. Erst Sollwert klären, dann testen.

## 3. Zielarchitektur

```
 Engine (ocgcore-wasm, duel-core.js)        unverändert, einzige Quelle für Legalität und Regeln
        │  Bot-Frage m, Spiel g
        ▼
 policyHook(opts, policy)                   js/policy/index.js   baut input, ruft decide, Rückfall undefined
        │
        ├─ observe(g)  ──► Observation      js/policy/observe.js  einzige Sicht: sanitize (probe.js:24) + LP/Phase/Kette
        ├─ memory(g.events) ► DuelMemory    (Schnitt 5) nur öffentliche Ereignisse
        ├─ legal(m)    ──► LegalAction[]    aus der Engine-Frage, alle Fragetypen
        └─ seed        ──► Hash(seed, turn, n)  eigener Strom, getrennt vom Mischen
        ▼
 decide(input) -> { response, trace }       Policy = Daten: profile, weights, version
        │  Bewertung je Kandidat: board, resources, damage, futureValue  (Advisor-Dimensionen + LP)
        │  Unsicherheit: Streuung über Welten verdeckter Karten (spread)
        │  Risiko: Anteil Welten mit schlechtem Ausgang (z. B. Lethal gegen mich, Board leer)
        │  Profil: Gewichte, Risikoaversion, Temperatur, Fehlerinjektion, Welten-Budget
        ▼
 trace -> g.policyLog -> Brücke/Audit       { moduleVersion, seed, legalCount, scored[{id,features,score,p}], chosen, fallback, injected, timeMs }
```

Fünf Merkmale: Board = `power` (dimensions.js:44), Resources = `rawAdvantage` (resources.js:40),
Future Value = `potential`, **Damage fehlt** (LP nicht im Advisor), Risk wird neu von Informationsunsicherheit
getrennt [Entscheidung, Definition oben; vorher zählte `risk` in decide.js:159 nur verdeckte Backrow].

Suchverfahren [Entscheidung auf Basis der Kostenmessung A3: 22-34 ms je Probewelt, kein Fork]:
Hybrid (Engine-Kandidaten, Messung in Probewelten) als Basis; Beam über die eigenen Aktionen eines Zuges als nächste
Stufe, wenn Worker-Parallelität steht; 1-Zug-Expectimax nur gezielt; MCTS nicht, bis ein Messlauf das Gegenteil zeigt.
Spielstärke der Verfahren ist **noch nicht** verglichen: das geht erst nach Schnitt 0.

## 4. Prioritäten

1. Messbarkeit (ohne sie ist jede „Verbesserung“ Rauschen): Seed-Fix, Remis getrennt, gepaarter Test.
2. Sichtgrenze strukturell statt per Stichprobe: Leck-Rückfall schließen, `observe` als einzige Eingabe.
3. Schaden/LP als Dimension: ohne sie sind Lethal und Race reine Faustregeln (Audit-Hartfehler „Lethal ungenutzt“).
4. Fehlende Aktionen: Monster setzen, Tribut, Zurückhalten, Kampf und Zielwahl unter der Policy.
5. Gegnermodell aus öffentlichen Ereignissen, dann Profile, dann Beam.

## 5. Implementierungsplan (kleine Schnitte, Legacy-Bot bleibt Vergleich)

Jeder Schnitt: Test zuerst, `bot-audit.mjs --quick` grün, Vergleich gepaart gegen Tag `bot-baseline`.

| Schnitt | Inhalt | Dateien | Messung | Regressionsrisiko |
|---|---|---|---|---|
| 0 | Mess-Seeds `[s,1,2,3]`; Remis/offen getrennt zählen; Baseline neu | scripts/bot-eval.mjs:42, bot-audit.mjs, data/bot-baseline.json | Zähltest: 100 Seeds = 100 Mischungen | Alte Baseline-Zahlen nicht mehr vergleichbar (gewollt) |
| 1 | Leck schließen: `?? c.code` durch Platzhalter aus `sanitize`; Extra Deck im Lookahead aus Decklist; audit-leak um `lookahead` erweitern | js/lookahead.js:63,68, scripts/audit-leak.mjs | Konstruierte Stellung „mehr verdeckte Monster als Pool“ | Lookahead-Stärke minimal anders |
| 2 | Policy-Grundgerüst: `observe`, `policyHook`, `decide` mit `trace`, Entscheidungs-Seed per Hash; erste Policy = Legacy-Regeln durchgereicht (muss identisch spielen) | js/policy/{observe,index}.js, policy.test.mjs, duel-server.mjs (Schalter `policy`) | Gleiche `g.log` wie Legacy bei 20 Seeds; Leck-Gegenprobe fällt durch | keins, Schalter Standard aus |
| 3 | `damage` in `combine`, `spread` als Abzug, Risiko-Definition | js/advisor/dimensions.js, resources.js | Referee „Lethal ungenutzt“ → 0; gepaart gegen Baseline | Gewichte neu kalibrieren |
| 4 | Kandidaten aus Engine für alle Fragetypen (Battle, Ziel, Tribut, Position), Monster-Setzen | js/policy/, probe.js (`candidates`) | Rückfallquote je Fragetyp sinkt; Stärke gepaart | Laufzeit je Entscheidung |
| 5 | DuelMemory + Bayes-Update der Verdeckt-Schätzung (gepasst bei 2+ Backrow usw.); Brier-Score in guess-eval | js/policy/memory.js, js/guess.js, scripts/guess-eval.mjs | Brier/Kalibrierung vor/nach | keins für Legacy |
| 6 | Profile zweiachsig (Können × Deckplan), Fehlerinjektion, getrennter RNG | data/profiles.json, js/policy/ | Profilunterschiede messbar (Angriffsrate, Setzrate, Winrate-Abstand) | keins für Standardprofil |
| 7 | Beam über Zugaktionen mit Worker-Threads | js/policy/beam.js | gegen Schnitt 6, gleiche Seeds, Zeitbudget | Laufzeit |

Stichprobe: gepaart braucht etwa 300 bis 940 Partienpaare für 5 bis 10 Punkte Unterschied [aus Bericht A5/A6];
`--quick` (10 Partien) erkennt nur sehr große Effekte.

## 6. Offen, braucht den Nutzer

- Zeitbudget je Bot-Entscheidung im Duell (bestimmt Welten und Beam-Tiefe).
- Ob Strategiewissen des Nutzers (Edison-Bot-Projekt, `lehre/wissen.md` W1-W21) hier als `data/strategy/` einfließen soll.
- Sollwerte für Blizzard-Revive und Goyo/Fishborg (Edison-Ruling).
