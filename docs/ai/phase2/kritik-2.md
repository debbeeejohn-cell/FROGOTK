# Kritik 2: plan-uebung.md

## Fehler (nach Schwere)

1. [Fakt] **„Neu gegen alt“ hat keinen Mechanismus.** duel-core.js:5 importiert `botPlay` fest aus ./decide.js, watch.mjs:9 ebenso. Nach einer Änderung an decide.js spielen beide Seiten die neue Version. Es braucht einen eingefrorenen Stand (z. B. `git worktree` mit Tag, altes decide.js als `botHook` bzw. als Spiegel-Spieler). Das fehlt im Plan.
2. [Fakt] **Ein Leck wird belohnt.** Die Sichtgrenze kommt erst in Schritt 6, der Kreislauf läuft schon ab Schritt 5. Im Spiel Bot gegen Bot liefert `g.view()` beiden Seiten alles (duel-core.js:247-255). Die Regel „beide sehen gleich viel“ stimmt nur, solange keiner hinschaut. Eine neue Regel, die verdeckte Karten liest, gewinnt den Vorzeichentest. Heute liest decide.js nichts Verdecktes (FACEDOWN_GUESS, decide.js:6/114/160). Schritt 6 gehört deshalb vor Schritt 5.
3. [Fakt] **200 Paare sind nur ein grobes Sieb.** Gemessen habe ich aktiv gegen lookahead: frogOtk-Spiegel 26 von 60 Paaren diskordant (0,43), blackwing–frogOtk 5 von 40 (0,125). Mit pairedPlan ergibt das bei 200 Paaren eine Erkennungsschwelle von ca. 13 Pp im Spiegel. Für 5 Pp im Spiegel braucht es ca. 1350 Paare, nicht 940. Was als „Signal“ gilt, ist nicht festgelegt. Werden die 200 Paare in die 940 eingerechnet, ist das optionales Stoppen und das α steigt. Für den großen Lauf also frische Seeds nehmen.
4. [Fakt] **Seat-Swap ist nicht definiert.** watch() setzt nie `second` (watch.mjs:54, duel-core.js:105-107), A zieht also immer zuerst. Ein Paar sollte sein: gleicher Seed, gleiche Decks auf gleichen Plätzen, nur die Policy wechselt. Andernfalls wechselt mit dem Platz auch die Mischung des Decks.
5. [Hypothese] **Das Annahmekriterium bestraft richtige, aber seltene Fixes.** Tributbeschwörung und Kettenreihenfolge kommen selten vor, ihr Effekt liegt eher unter 5 Pp. Dann ist p < 0,05 kaum erreichbar. Besser: Fixes, die ein Szenario belegt, mit Nichtunterlegenheit annehmen (Intervall-Untergrenze > −3 Pp). Heuristiken müssen besser sein. Ein Vorzeichentest über alle Matchups statt einer je Matchup (sonst Mehrfachtests).

## Riskante Entscheidungen
- [Fakt] Ungleiche Decks sättigen auch Bot gegen Bot: frogOtk–blackwing 6/94, gigavise–jinzoOtk 3/97 (je 100 Seeds). Für Messungen Spiegel-Matchups nehmen, gemischte nur für die Abdeckung.
- [Fakt] Variante „A frei wählbar“ ist mehr als ein Schalter. Advisor und lookahead brauchen `opts.me` als Gegnerdeck (probe.js:88, chain.js:118). Für A ist das vertauscht.
- [Fakt] bot-eval/advisor-eval ersetzen berührt bot-audit.mjs, bot-audit.test.mjs, guess-eval.mjs, ADVISOR.md, CLAUDE.md.

## Bessere Alternative / überflüssig
- [Fakt] „Messläufe auf Haiku“: Ein Messlauf ist ein Hintergrund-Befehl und braucht keinen Agent. Gemessen: aktiv 74–89 ms je Partie, also 400 Partien in ca. 35 s. lookahead braucht 1,9 s je Partie, also bei 940 Paaren ca. 1 h je Matchup auf einem Kern.
- [Hypothese] Schritt 2 (Goldfälle zu SEGOC, Priority, Missing Timing) prüft die Engine und macht den Bot nicht besser. Gehört hinter Schritt 5a.
- Fehlender Schritt: ein Leck-Test über alle Bot-Pfade. Gegenprobe: ein Bot mit Gegnerhand muss im Test auffallen.

## Was gut war
- [Fakt] Die Zeilenangaben stimmen (duel-core.js:229/339, decide.js:8-9/99).
- [Fakt] Kein Online-Judge. Die Engine bietet nur Legales an.
- [Fakt] Die Arena läuft im Prozess, ist deterministisch (watch.test) und schnell.

**Empfehlung:** ändern. Zuerst Baseline-Mechanismus und Sichtgrenze, dann den Kreislauf mit Spiegel-Matchups und fest definierten Paaren.
