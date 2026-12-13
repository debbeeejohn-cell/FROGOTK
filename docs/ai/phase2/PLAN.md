# Phase 2: Übungsumgebung und Bot-Verbesserung

Stand 13.12.2026. Grundlage: Judge-Debatte (`judge-regeln.md`, `judge-strategie.md`, `judge-test.md`) und zwei Kritiken
(`kritik-1.md`, `kritik-2.md`), alle in diesem Ordner.

## Entscheidung: kein Laufzeit-Judge

- [Fakt] Die Engine bietet nur legale Optionen an (`js/duel-core.js:229`). In Probeläufen setzt sie Missing Timing, Revival-Sperre,
  SEGOC und Priority selbst durch (`judge-regeln.md`). Ein JS-Judge wäre eine zweite, fehleranfällige Regelengine.
- Stattdessen drei Prüfwerkzeuge:
  1. Goldfälle `data/scenarios/regeln.json`: Engine-Treue zu Edison. Abweichungen (Brionac, Goyo) als `erwartet: offen`.
  2. `scripts/audit-rules.mjs` (geplant): je Deckkarte Skript vorhanden, Edison-Text geprüft, Trigger-DELAY. Duellstart mit Fehler,
     wenn eine Deckkarte kein Skript hat.
  3. Schiedsrichter für Spielqualität `scripts/audit-referee.mjs`, offline über `scripts/arena/trace.mjs`.
- „Optimale Chain Resolution“ ist Strategie, kein Regelthema. Sie gehört in den Bot.

## Der Kreislauf für jede Bot-Änderung

1. Szenarien (< 1 s): kein Regel-Szenario kippt. `offen` → `ja` zeigt Fortschritt.
2. Schnelle Arena: neu gegen eingefroren alt, 200 Paare (~35 s mit dem aktiven Bot), nur Spiegel-Matchups.
   Ungleiche Decks sättigen auch Bot gegen Bot (frogOtk–blackwing 6:94, gigavise–jinzoOtk 3:97 je 100 Seeds).
3. Große Arena: frische Seeds (nicht die 200 der schnellen Messung), ~1350 Paare für 5 Pp im Spiegel. Ein Hintergrundbefehl, kein Agent.
4. Annahme:
   - Fix mit Szenario-Beleg (z. B. Tributbeschwörung): Nichtunterlegenheit, Untergrenze des Intervalls über −3 Pp.
   - Reine Heuristik: messbar besser, ein gemeinsamer Test über alle Matchups.
   - Sonst verwerfen.
5. Referee-Befunde je 100 Partien mitschreiben: harte Fehler pro Partie sollen sinken.

Ein Paar: gleicher Seed, gleiche Decks auf gleichen Plätzen, nur der Bot wechselt die Seite.

## Schritte

0. **Alt einfrieren.** `git worktree` auf einen Tag `bot-v<N>`, die Arena lädt `decide.js` (und Advisor/Lookahead) von dort.
   Heute laden beide Seiten dieselbe `js/decide.js`, „neu gegen alt“ ist also nicht messbar.
1. **Sichtgrenze vor jeder Verbesserung.** `g.view()` ist ungefiltert (`js/duel-core.js:247`). Eine neue Regel, die verdeckte Karten
   liest, würde den Test gewinnen. `js/policy/observe.js` plus Leck-Test über alle Bot-Pfade (heute prüft `audit-leak.mjs` nur die erste
   Hauptphasen-Entscheidung).
2. **`scripts/arena/run.mjs`.** Bot gegen Bot im Prozess (über `watch()`), Seite A frei wählbar (Advisor/Lookahead brauchen dann
   vertauschte Decks, `js/advisor/probe.js:88`, `chain.js:118`), Seat-Swap über `second`, worker_threads, Ausgabe über `stats.mjs`.
   Ersetzt `bot-eval.mjs` und `advisor-eval.mjs`; betroffen sind `bot-audit.mjs`, `bot-audit.test.mjs`, `guess-eval.mjs`,
   `docs/ADVISOR.md`, `CLAUDE.md`. `bot-audit.mjs` nutzt danach `stats.mjs` statt eigener Statistik.
3. **Bot-Verbesserungen**, jede durch den Kreislauf, Tag nach jeder Annahme:
   a. Tributbeschwörung (`js/decide.js:99`). Szenario `strat-tribut-fuer-letal` wartet schon.
   b. Kettenreihenfolge selbst wählen (heute `order: null`, `js/duel-core.js:339`).
   c. Fallen-Respekt: gesetzte Karten und Gorz als Risiko (heute nur `MAX_BACKROW`, `js/decide.js:8-9`).
   d. Antworten auf Ketten mit Länge > 1 (`js/advisor/chain.js` nur Länge 1).
   Vor jedem Punkt ein Strategie-Szenario in `data/scenarios/strategie.json`, das heute `offen` ist.
4. **Regel-Goldfälle und `audit-rules.mjs`** (prüft die Engine, nicht den Bot, darum nach 3a).
5. **Zurückziehen:** gigavise-Aussage in `docs/AUDIT_REPORT.md` (beruht auf der Seed-Kollision).

## Arbeitsweise

- Höchstens 3 Agents parallel, nie zwei an derselben Datei. Lesen auf Sonnet. Messläufe als Hintergrundbefehl.
- Kritiker (`.claude/agents/edison-kritiker.md`) vor jedem Schwarm und vor jedem Commit eines Schritts.
- Jede Zahl mit Befehl belegen, sonst [Hypothese].

## Zusehen

`node --no-warnings scripts/arena/watch.mjs frogOtk blackwing 7 advisor 400` zeigt eine Partie Bot gegen Bot als ASCII-Brett.
