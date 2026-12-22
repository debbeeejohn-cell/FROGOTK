# Gigavise-Mentor: Änderungen aus dem Video von Marcus (Übergabe an andere Bots)

Stand 22.12.2026, Branch `claude/gigavise-video` (PR #16), baut auf `claude/gigavise-combos` (PR #15) auf.
Quelle: YouTube „Teach Me How to Cook ft MarcuslolYGO | Gigavise | Ep14“ (https://www.youtube.com/watch?v=4xWV1BJjpsw),
Marcus war damit Top 8 bei der YCS Orlando. Regeln aus dem Video (M1 bis M12): `/mnt/project-files/edison-replays/gigavise-marcus.md`.

## Begriffe

- **Mentor / Lehrer**: `scripts/schule/teacher.mjs`. Von ihm lernt der neue Bot (Schüler) in der Schule (`docs/ai/schule.md`).
- **Aktiver Bot**: `js/decide.js` `botPlay`, Faustregeln. Der Lehrer nutzt ihn.
- **Combo-Pläne**: feste Gigavise-Linien GC1 bis GC8b in `data/combos/gigavise.json`, ausgeführt von `js/combo-plan.js` `comboHook`
  (aus PR #15, Herkunft und Linien: `/mnt/project-files/edison-replays/gigavise-combos.md`). Ein Haken je Partie und Seite, weil er den
  laufenden Plan im Speicher hält. Bricht ein Plan ab (Falle, Power-Tool-Zufall), spielt `botPlay` weiter.

## Was PR #15 schon brachte (Grundlage)

- Combo-Pläne für den Bot in Web-App und Brücke (`opts.plans` in `js/duel-core.js`), gemessen 103 Partien besser, 16 schlechter.
- Extender-Regeln in `js/decide.js` (`EXTENDERS.on`, Funktion `extenderPick`): Gold Sarcophagus, Super Solar Nutrient, D.D.R.
- Edison-Skripte für Armory Arm und Brionac (`data/edison-scripts.json`).

## Was PR #16 ändert

1. **Lehrer spielt die Combo-Pläne** (`scripts/schule/teacher.mjs`). Reihenfolge: Plan → `botPlay` → `botAnswer`, danach wie bisher die
   Korrekturen. Neue Quelle `'plan'`; `explain` gibt dann „sicher“ mit der Combo-ID zurück. Abschalten: `teacher(env, korr, { plans: false })`.
   Die Plandatei kommt aus dem eigenen Deck: `gigaviseDamien` nutzt `gigavise.json` (Tabelle `PLAN_FILE`), andere Decks haben keine.
   Der Haken liegt in einer WeakMap am Objekt, das `deckName` selbst trägt. `scripts/schule/match.mjs` setzt `deckName` auf dem Spiel
   (Platz B) und auf dem Spiegel (Platz A), so treffen auch die `Object.create`-Hüllen aus `train.mjs` denselben Haken.
   Messung (gepaart, gleicher Seed und Platz, Lehrer mit gegen ohne Pläne, 60 Seeds × 6 Gegner × 2 Plätze je Deck):
   gigavise 12 besser / 2 schlechter, gigaviseDamien 19 / 4, zusammen **31 / 6, p = 0,00004**. Ein Plan startet in etwa 5 % der Partien.
2. **Supervise im Deck lassen** (`js/decide.js`, Schalter `VIDEO.supervise`, Zweig in `extenderPick`), Regel M2 aus dem Video:
   Hidden Armory holt Supervise nur, wenn keines auf der Hand oder in den eigenen Zauber/Fallen-Zonen liegt, sonst Mark of the Rose,
   dann eine andere Ausrüstung, Supervise zuletzt. Power Tool Dragon zeigt möglichst viele Supervise, dann Mark (vorher nahm die
   Standardantwort die ersten drei). Liegt die gewünschte Karte im Friedhof, kommt sie von dort, damit das Deck seine Supervise behält.
   D.D.R. zählt für die Engine als Ausrüstung. Combo-Pläne wählen weiter selbst.
   Messung: `node --no-warnings scripts/arena/combo-eval.mjs --deck gigavise --seeds 300 --what supervise` (beide Seiten mit Plänen
   und Extendern, nur der Schalter wechselt): gigavise 176 / 157 (p 0,32), gigaviseDamien 164 / 132 (p 0,07), zusammen **340 / 289,
   p 0,046**. Knapp; gegen frogOtk für gigaviseDamien schlechter (23 / 32).
3. **Kleines Leck geschlossen** (`js/combo-plan.js` `context`): Der Plan las die ATK verdeckter Gegner-Monster, jetzt zählen sie als 0.
   Das ändert auch das Spiel des Bots außerhalb der Schule.
4. `scripts/arena/combo-eval.mjs`: `--what supervise`; Decks, deren Name mit `gigavise` beginnt, nutzen `data/combos/gigavise.json`.

## Gemessen und verworfen

- **Gorz-Vorsicht** (Regel M1: Gegnerfeld leer, Gegner hat Handkarten, voller Angriff tötet nicht → nur ein Monster greift an):
  gigavise 6 besser / 142 schlechter, gigaviseDamien 16 / 124, auch gegen Decks mit Gorz. Die Gegner-Bots bestrafen selten mit Gorz,
  der fehlende Schaden wiegt schwerer. Nicht im Code. Gegen Menschen kann es anders aussehen; nicht ohne neue Messung wieder einbauen.

## Wichtig für die nächste Änderung

- Nur öffentliche Information und eigenes Wissen: `node --no-warnings scripts/audit-leak.mjs` muss bestehen.
- Bot-Regeln immer hinter einem Schalter einbauen und gepaart messen (`combo-eval.mjs`, Vorzeichentest in `scripts/arena/stats.mjs`).
- Ratings der Schule vor diesem Stand sind nicht direkt vergleichbar: `lehrer-v0` in `train.mjs` spielt jetzt auch Pläne.
- Offen aus dem Video (noch nicht gebaut): M4 Tytannial vor Stardust, M6 Black Rose mit Supervise-Gigaplant, M7 Gigaplant gegen
  D.D. Crow aus der Hand, M8 MST für den Combo-Stopper aufheben, M9 einen Zug warten bei gegnerischer Backrow, M10 Battle-Fader-Trick,
  M12 nach Trap Dustshoot nur kleinen Schaden machen.
- Tests: `node --no-warnings js/duel-core.test.mjs`, `node --no-warnings scripts/schule/schule.test.mjs`.
