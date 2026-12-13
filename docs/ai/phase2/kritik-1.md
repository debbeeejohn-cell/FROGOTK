# Kritik 1: Phase 1, Schritt 1, Schwarm-Plan

## Fehler (nach Schwere)

1. [Fakt] **Die einzige „signifikante“ Aussage beruht auf ca. 6 Startdecks.** Für s = 1000+7i ist s^(s+1)^(s+2)^(s+3) bei 100 Seeds auf 7 Werte verteilt, 50-mal 0 (nachgerechnet). AUDIT_REPORT.md:66 meldet „gigavise: Advisor klar besser, p=0.000“ (26 vs 3, 50 Partien). Der Vorzeichentest nimmt unabhängige Paare an, die es nicht gibt. Die Aussage ist zurückzuziehen, bis neu gemessen ist.
2. [Fakt] **(a) ist falsch formuliert.** Die Kollision macht die Intervalle und p-Werte zu eng (zu sicher). Die Punktschätzung wird dadurch nicht „zu optimistisch“, die Verzerrung kann in beide Richtungen gehen. Engine-Seed (duel-core.js:115, alle 4 Wörter) und rng(seed) des Zufallsspielers unterscheiden sich weiter. Gleich ist nur das Mischen.
3. [Fakt] **Die Vergleichsbasis ist nicht reproduzierbar.** data/bot-baseline.json sagt `git checkout bot-baseline && bot-eval.mjs 100`. Der Tag enthält den alten Seed-Code. Nach Schritt 1 braucht es den alten Bot mit den neuen Seeds, und dafür gibt es keinen Befehl.
4. [Fakt] **Der Gegner sättigt die Messung.** blackwing gewinnt 100/100 und 50/50, gigavise kommt auf 6 bis 10 %. In 2 von 3 Paaren kann gegen den Zufallsspieler kein Unterschied sichtbar werden. Das ist die größte Grenze und steht nirgends im Plan.
5. [Fakt] **Die Stichprobe ist unterschätzt.** stats.mjs `pairedPlan`: 7,84·d/Δ². Mit d=0,58 (gigavise) und Δ=0,05 ergibt das 1819 Paare je Matchup, mit d=0,3 sind es 941. „Mehrere hundert“ reicht nicht. Advisor braucht im Median 5,4 s je Partie (p95 20,4 s), das sind 2,7 h je Paar auf einem Kern.
6. [Hypothese] **(c) „10- bis 30-mal teurer“ ist eine geratene Zahl.** 22,6 ms gelten für 1 Aktion in Zug 2 (agent3:94, 182). Ein MCTS-Rollout umfasst mehrere Aktionen und spätere Bretter. Der Faktor ist eher eine Untergrenze. Die Richtung der Empfehlung stimmt, die Zahl gehört als Hypothese markiert.

## Riskante Entscheidungen (Schritt 1)

- [Fakt] seededRandom ist unverändert, duel.js nutzt weder lookahead noch advisor (grep leer). Gespeicherte Combos sind also nicht berührt. Es fehlt aber ein Goldwert-Test für `seededRandom([..])`, nur der würde (e) künftig schützen.
- [Fakt] Neue Probewelt-Seeds ändern das Spielverhalten von Lookahead und Advisor. Alle alten Zahlen (AUDIT, baseline) sind damit ungültig, nicht nur „zu optimistisch“.
- [Fakt] Der Test prüft, dass sich die Zufallsfolgen unterscheiden, nicht die Decks. Das reicht. duel-core.test läuft grün.
- [Fakt] chain.js:123: Das `;` steht im Kommentar, die Zeile funktioniert nur durch ASI.
- [Fakt] `tally()` (bot-eval.mjs) und `summarize()` (arena/stats.mjs) zählen offene Partien doppelt, ebenso wilson/signTest in bot-audit.mjs:24/31 und stats.mjs:7/16. Das sind parallele Agents in derselben Frage.
- [Fakt] `seedsDistinct` in stats.mjs:68 zählt Seeds, nicht Mischungen. Den ursprünglichen Fehler hätte es nicht gefunden.

## Bessere Alternative / Lücken im Schwarm-Plan

- [Fakt] **Kein Seat-Swap:** bot-eval sendet nie `first`, also zieht der Bot immer als Zweiter (duel-server.mjs:195).
- [Hypothese] **Nicht-zufälliger Gegner:** alter Bot gegen neuen Bot, gespiegelt und mit Seat-Swap. selfplay.mjs kann das als Grundlage liefern. Wichtiger als S4.
- [Fakt] **Leck-Prüfung:** audit-leak prüft nur die erste Hauptphasen-Entscheidung. g.view() ist ungefiltert (duel-core.js:247-255), Ketten- und Angriffsentscheidungen sind ungeprüft. Besser wäre eine gefilterte Sicht als einzige Bot-Schnittstelle statt weiterer Audits.
- [Fakt] **Kein CI-Test:** Es gibt nur fetch-cards.yml.
- **Laufzeitbudget je Entscheidung** als harte Grenze im Runner.
- **run.mjs ersetzt** bot-eval/advisor-eval/botChecks, statt als vierter Runner danebenzustehen.

## Prozess und Kosten

- [Fakt] Rund 18 Tsd. Wörter Bericht für 3 Zeilen Befund (duel-core.js:60, lookahead.js:63/68). Fehler 1 ist mit einem `node -e`-Einzeiler bewiesen. Agent 7 nannte ihn sogar „kein akuter Fehler“ (agent7:63).
- [Fakt] Die Zeilennummern des Leads stimmen (geprüft). Übernommen hat er dagegen die Begriffe „zu optimistisch“ und „10–30x“, ohne Markierung.
- [Fakt] S2 und S3 sind schon geschrieben, bevor diese Kritik vorliegt. Der Kritiker kommt also zu spät.
- [Offen] Welche Modelle verwendet wurden. Lesen und Grep geht auch mit Sonnet oder Haiku.

**Regeln für den Lead:** (1) Erst ein Befehl, dann ein Agent. (2) Höchstens 3 parallele Agents, keine zwei an derselben Frage oder Datei. (3) Jede Zahl im Plan mit Befehl, sonst [Hypothese]. (4) Kritiker vor dem Start eines Schwarms, nicht danach. (5) Leseaufgaben mit Sonnet, Opus nur für Entscheidungen.

## Was gut war

- Reviews haben nachgerechnet (review-a5: 100 Seeds → 7).
- seedWords lässt Combos unberührt, dazu gibt es einen Test.
- Offene Partien werden jetzt getrennt gezählt.

**Empfehlung:** ändern: gigavise-Aussage zurückziehen, Baseline-Befehl reparieren, Seat-Swap und Bot-gegen-Bot vor S4, Statistik-Duplikate zusammenlegen.
