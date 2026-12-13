# Review von Agent 6 (Daten, Wahrscheinlichkeit, Statistik) durch Agent 5

Geprüft: `scratchpad/phase1/agent6-daten.md`. Repo nicht geändert.

## Bestätigt

- Stichprobenformeln stimmen rechnerisch überein. Mit meiner Formel (`scratchpad/phase1/power.mjs`, Form (z_a+z_b)²·(p₁q₁+p₂q₂)/Δ²) ergibt Δ=0,10 bei p=0,5 unabhängig etwa 385. Agent 6 gibt 392 an (vereinfacht mit 2p(1−p)). Die Abweichung ist die Varianzannahme, kein Widerspruch.
- Gepaart: Agent 6 `7,84·d/Δ²` mit d=0,4 ergibt 314. Meine exakte Näherung ergibt bei q=0,4 etwa 312. Bei Δ=0,05 und d=0,3 ergeben beide etwa 940. Meine Tabelle war bei Δ=0,05, seine bei Δ=0,10. Die Zahlen widersprechen sich nicht.
- Der Mechanismus der Lookahead-Leck-Verdachtsstelle ist belegt: `js/lookahead.js:63` lautet `hidden && down(c) ? hidden[zone].pop() ?? c.code : c.code`. Fällt der Stapel leer aus, wird der echte Code verwendet.
- `scripts/guess-eval.mjs` berechnet pro Ereignis den ganzen Wahrscheinlichkeitsvektor (`VARIANTS`, `list = odds(pool)`). Ein Brier-Score und eine Kalibrierung lassen sich daher ohne Engine-Änderung ergänzen.
- Die Aussage, der Bot nutze `faceDownOdds` nicht (nur `unseenPool`), passt zu `js/guess.js` und den Aufrufstellen.

## Widerspruch oder Fehler (mit Beleg)

1. **Seed-Kollision fehlt.** Agent 6 nennt die Seeds nur als Frage der Unabhängigkeit der Zufallsströme (Abschnitt 2.2, Hypothese) und in 4.6 als „Common Random Numbers“, ohne die Kollision. Belegt: `js/duel-core.js:60` XOR, `scripts/bot-eval.mjs:42`. 100 Partien ergeben nur 7 verschiedene Anfangsstapel (`scratchpad/phase1/seedcheck.mjs`). Die Behauptung „gute Varianzreduktion“ und die Pilot-Schätzung von d (Test F) setzen unabhängige Paare voraus, die so nicht vorliegen.
2. **Zeilenangaben falsch:** `selfplay.mjs` Math.random steht in Zeile 28, 29, 33 und 66, nicht 26/28/30 (Agent 6, Abschnitt 2.6). `bot-eval.mjs` Zufallsspieler ist Zeile 26-37, nicht 20-33.
3. **Stichprobe Audit falsch angegeben:** Agent 6 schreibt „quick=10, full=50 erkennen nur Δ ≳ 0,35 bis 0,5“. Rechnung unabhängig, p=0,5, z=2,8: n=10 ergibt Δ≈0,63, n=50 ergibt Δ≈0,40. Gepaart wäre es kleiner, aber mit Seed-Kollision gilt das nicht. Der Bereich „0,35 bis 0,5“ ist für quick zu klein.
4. **Pilot-Vorschlag unvollständig:** Test F nennt „100 Seeds je Paarung“. Ohne feste Seeds mit verschiedenen Anfangsstapeln liefert der Pilot nur 7 unabhängige Einheiten.

## Fehlt

- Keine Prüfung, ob die XOR-Kollision auch im Lookahead-Pfad gilt: `lookahead.js:116` und `probe.js:93` nutzen `opts.seed[0] ^ (turn*16+w)`. Nicht geprüft, daher [Offen].
- Kalibrierungsaufwand nicht quantifiziert: 300 Fälle sind bei Frog OTK nur mit etwa 1200 Partien erreichbar (guess-eval: 10 Fälle je 40 Partien, `scratchpad/phase1`-Lauf von Agent 6). Das sind mehrere Minuten je Paarung, machbar, aber nicht genannt.
- Kein Hinweis, dass der Bot die Setz-Wahrscheinlichkeit gar nicht nutzt. Agent 6 nennt es, aber die Kalibrierungsmessung misst eine Funktion ohne Bot-Wirkung. Das sollte als Vorbehalt stehen.

## Auswirkung auf den Plan

- Keine Stichprobenrechnung ändern, die Formeln sind konsistent. Die Anzahl unabhängiger Anfangsstapel ist die eigentliche Obergrenze. Vor jeder Messung mit Vorzeichentest oder Pilot muss die Seed-Ableitung geändert oder die Zahl distinkter Seeds gezählt werden.
- Der Brier- und Kalibrierungsvorschlag ist mit `guess-eval.mjs` umsetzbar (ca. 20 Zeilen, keine Engine-Änderung). Priorität nach Nutzen für den Bot: niedrig, solange der Bot `faceDownOdds` nicht nutzt.
- Statistik-Vorschläge (McNemar, Holm, Remis als 0,5) sind gut und umsetzbar in `bot-audit.mjs` und Zeile 31-39 bzw. 115-124.
