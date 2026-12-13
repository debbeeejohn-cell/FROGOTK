# Agent 5: Tests und Messwerkzeuge (Phase 1, nur Analyse)

Stand: Repo unverändert (`git status --short` leer), keine Datei im Repo geändert, `docs/AUDIT_REPORT.md` nicht neu geschrieben.

## 1. Untersuchte Dateien und Quellen

Gelesen (vollständig oder relevante Teile): `CLAUDE.md`, `scripts/selfplay.mjs`, `scripts/selfplay.test.mjs`, `scripts/bot-eval.mjs`, `scripts/advisor-eval.mjs`, `scripts/bot-audit.mjs`, `scripts/bot-audit.test.mjs`, `scripts/audit-leak.mjs`, `scripts/audit-referee.mjs`, `scripts/duel-server.mjs` (Kopf, `start`, `state`), `js/duel-core.js` (`seededRandom`, `newGame`), `js/decide.js` (Protokoll `logBattle`), `js/advisor/index.js` (Kopf, `advisorLog`), `js/lookahead.js` (Kopf), `data/audit-thresholds.json`, `data/bot-baseline.json`, `docs/AUDIT_REPORT.md`, `data/.meta.json`, `data/Forgs_Lines_OTK.csv` (Kopfzeile).

Ausgeführte Befehle und Ergebnisse siehe Abschnitt 2 (Befehlsausgaben in `scratchpad/phase1/*.out`). Hilfsskripte liegen ausschließlich im Scratchpad: `power.mjs`, `seedcheck.mjs`, `seedcheck2.mjs`, `e2e-seed.mjs`.

## 2. Festgestellte Fakten

### 2.1 Testläufe (alle bestanden)

| Befehl | Ergebnis | Dauer |
|---|---|---|
| `node --no-warnings js/duel-core.test.mjs` | exit 0, „duel-core: all checks passed“ [Fakt] | 3 s |
| `node --no-warnings scripts/selfplay.test.mjs` | exit 0, „selfplay: all checks passed“ [Fakt] | 1 s |
| `node --no-warnings scripts/bot-audit.test.mjs` | exit 0, „bot-audit: all checks passed“ [Fakt] | 9 s |
| `timeout 300 node --no-warnings scripts/bot-eval.mjs 20` | exit 0, Ausgabe unten [Fakt] | 13 s |

Messung `bot-eval.mjs 20` (Seeds 1000 + i·7, je Paar 20 Partien):

| Paarung (Bot gegen ich) | Bot gewinnt | Züge Median | Referenz `data/bot-baseline.json` (100 Partien) |
|---|---|---|---|
| frogOtk gegen blackwing | 9/20 | 25 | 45/100, Median 23 |
| blackwing gegen frogOtk | 20/20 | 6 | 100/100, Median 5 |
| gigavise gegen jinzoOtk | 1/20 | 23 | 10/100, Median 21 |

Die Werte liegen im Bereich der Basis, aber bei 20 Partien ist das kein Vergleich (siehe 2.4). Kein Repo-Schreibzugriff, die Ausgabe geht nur an die Konsole [Fakt, `scripts/bot-eval.mjs:57-68`].

Nicht ausgeführt, mit Begründung: `scripts/bot-audit.mjs` (schreibt `docs/AUDIT_REPORT.md`, Zeile 179), `scripts/advisor-eval.mjs` (zu langsam für das Zeitlimit: Advisor-Median 5,4 s je Partie laut `docs/AUDIT_REPORT.md:62`, nicht selbst gemessen).

### 2.2 Werkzeuge und Parameter

- **`scripts/selfplay.mjs`**: spielt Partien mit Zufallsantworten für mich und dem aktiven Bot als Gegner. Argumente Zeile 71-78: `<games=10> <out=selfplay.jsonl> [deck=frogOtk] [opp=blackwing]`, oder `--replay <file> <index>`. Eine Zeile je Partie: Decks, Seed, alle meine Antworten, Ergebnis. Zufall: `Math.random` für Antworten (Zeilen 28, 29, 33) und Seeds (Zeile 66). Die Erzeugung ist also nicht wiederholbar, die Wiedergabe schon (`playGame` 39-54, `replayGame` 57-64; Test prüft exakte Wiedergabe für 3 Seeds). Statistik: nur Zählung, keine Intervalle.
- **`scripts/bot-eval.mjs`**: Argumente Zeile 58 und 63: `[games=100] [variant]` mit `variant` ∈ {'', lookahead, advisor, advisor-main}. Meine Züge über `mulberry32` mit festem Seed (Zeilen 11-19), Partie-Seed `1000 + i·7` als Zahl (Zeile 63), an den Server als `[seed, seed+1, seed+2, seed+3]` (Zeile 42). Ausgabe: Siege, Zug-Median. Keine Intervalle.
- **`scripts/advisor-eval.mjs`**: `[games=100] [variants=,advisor-main,advisor]` (Zeile 12-13), Ausgabe Siege, Zug-Median, Kartenvorteil in Zug 7 (`poolDiff`, Zeilen 18-23, Mittelwert Zeile 28/44), Advisor-Entscheidungszahlen, Sekunden je Partie. Schreibt JSON nur bei gesetzter Umgebungsvariable `ADVISOR_EVAL_OUT` (Zeile 54).
- **`scripts/bot-audit.mjs`**: `[--quick|--full]`, schreibt immer `docs/AUDIT_REPORT.md` (Zeile 179). Schwellen aus `data/audit-thresholds.json` (Partien quick 10 / full 50 je Paar, Leak-Positionen 12/40, Schiedsrichter-Partien 6/40). Statistik: Wilson-Intervall (Zeilen 23-29, bestätigt durch Test auf 5/10), exakter zweiseitiger Vorzeichentest (Zeilen 31-39, Test prüft 10:0, 6:4, 3:3). Stärke-Vergleich gepaart über gleiche Seeds (Zeilen 115-124). Determinismus: drei Partien neu gespielt (Zeile 109-112). Laufzeit: p95 gegen `maxSecondsPerGame` (Zeile 108).
- **`scripts/audit-referee.mjs`**: Regeln je Bot-Entscheidung. Hart: tödlicher Schaden in der Battle Phase (Zeile 28) oder beim Zugende ohne Battle Phase (Zeile 36). Weich: freier Angriff (37), Normalbeschwörung (39), leerer Zug (40). Partien: Seeds `[3000+i·11, 1, 2, 3]` (Zeile 75), Gegner spielt die Regeln des alten Bots gespiegelt (Zeile 45-46, 59).
- **`scripts/audit-leak.mjs`**: Gleicher Zustand, zwei Welten mit anderen verdeckten Gegnerkarten, erste Hauptphasen-Entscheidung muss gleich sein (Zeilen 59-66, 76-101). Gegenprobe liest die Gegnerhand und muss durchfallen (Zeile 72, 98).
- **Protokolle**: `js/decide.js:56-57` und `121-127` schreiben nur Angriffsentscheidungen in `g.botLog`. `js/advisor/index.js:29` und `39` schreiben jede Advisor-Entscheidung (Haupt- und Kettenphase) in `g.advisorLog`. `scripts/duel-server.mjs:176-177` gibt beides mit jedem Zustand aus (`decisions`, `advisor`).

### 2.3 Seeds und Reproduzierbarkeit

- Der Engine-Seed wird in `js/duel-core.js:59-60` per XOR der vier Werte auf 32 Bit gebracht (`… & 0xffffffff`, 0 wird zu 1). Das Mischen (`shuffle`, Zeile 68 und 116) nutzt nur diesen Wert.
- **Befund (verifiziert):** Bei den Partie-Seeds `[s, s+1, s+2, s+3]` mit `s = 1000 + 7i` ergeben nur wenige verschiedene XOR-Werte. Ergebnis der Auswertung (Hilfsskript `seedcheck.mjs`, `seedcheck2.mjs`):
  - 100 Partien je Paar: **7** verschiedene effektive Seeds, 99 Partien mit Doppelgänger.
  - 50 Partien (audit full): **7**. 10 Partien (audit quick): **5**. 20 Partien (bot-eval 20): **6**.
  - Ende-zu-Ende (`e2e-seed.mjs`): Seeds `1000..1003` und `1028..1031` (beide XOR 0) ergeben den **identischen Anfangszustand** (`true`). `1000..1003` gegen `1001..1004` nicht (`false`).
- Die Referenz-Seeds `[3000+11i, 1, 2, 3]` (Schiedsrichter) und `[2000+13i, 1, 2, 3]` (Leak) sind dagegen eindeutig (40 von 40 verschieden).
- Meine Zufallszüge in `bot-eval` nutzen die Zahl `seed` (`rng(seed)`, Zeile 41), also unterscheiden sie sich je Partie. Die Decks sind trotzdem gleich. Die Partien sind also nicht unabhängig.
- Mögliche Zusatzquelle: `scripts/selfplay.mjs:29` sortiert mit `sort(() => Math.random() - 0.5)`. Das ist keine gleichverteilte Mischung. `scripts/bot-eval.mjs:32` nimmt dagegen immer die ersten `count` Wahlmöglichkeiten (keine Mischung). Beide Varianten weichen voneinander ab (`bot-eval` hat zusätzlich `Nein` in PASS, Zeile 8, `selfplay` nicht, Zeile 15).

### 2.4 Auswertung der Zählung (Bot gegen Zufallsspieler)

- Unvollendete Partien (600 Antworten, `selfplay.mjs:13`, `bot-eval.mjs:45`) zählen in `bot-eval` und `bot-audit` nur als „kein Bot-Sieg“ (`winner === 'bot'` in `bot-eval.mjs:64`, `bot-audit.mjs:105`, `wins()` Zeile 118). Sie gehen also als Niederlage in die Quote ein. Im Bericht sind das im alten Bot 16 von 150 Partien (`docs/AUDIT_REPORT.md:57`). [Fakt zur Zählweise; [Offen] welche Richtung der Verzerrung das bei der Stärke hat.]
- Der Gegner ist ein Zufallsspieler, der nie freiwillig „Zug beenden“ wählt (Messartefakt, `bot-audit.mjs:106`). Das ist kein Maß für menschliches Spiel.
- Das Wilson-Intervall und der Vorzeichentest setzen unabhängige Partien voraus. Wegen 2.3 ist das nicht erfüllt. Die Intervalle und p-Werte im Bericht sind zu optimistisch. [Fakt zur Abhängigkeit; Hypothese zur Größe des Fehlers.]
- Im Bericht steht „Advisor klar besser“ für gigavise (26 gegen 3 Partien, p=0,000, `AUDIT_REPORT.md:66`). Die Partien stammen aus nur 7 verschiedenen Anfangsstapeln. Die Aussage bleibt mit dieser Stichprobe vorsichtig zu lesen.

### 2.5 Abgleich mit den gewünschten Kennzahlen

| Kennzahl | heute vorhanden? (Datei:Zeile) | was fehlt |
|---|---|---|
| Winrate | ja, gegen Zufallsspieler: `bot-eval.mjs:64`, `bot-audit.mjs:118` | Unabhängige Seeds, Auswertung der unvollendeten Partien, Intervall ohne Abhängigkeitsannahme |
| Match-Winrate (Best of 3) | nein | Keine Matchlogik in `selfplay`, `bot-eval` oder Server. Umrechnung f(p)=3p²−2p³ möglich, siehe Abschnitt 5 |
| durchschnittliche Duelllänge | teils: Median der Züge `bot-eval.mjs:65`, `advisor-eval.mjs:44` | Mittelwert, Verteilung, Sekunden und Schritte je Partie fehlen |
| durchschnittliche Handkartenzahl | nicht ausgegeben, Daten vorhanden (`advisor-eval.mjs:20-21` liest `hand`) | Sammeln je Zug (Bot und ich) fehlt |
| Ressourcenverbrauch | teils: Kartenvorteil nur in Zug 7, ohne Tokens (`advisor-eval.mjs:11, 18-23`) | Verlauf über alle Züge, Verbrauch Hand und Feld je Zug, Friedhof und Verlust fehlen |
| verpasste Spielabschlüsse | teils: „tödlicher Schaden“ nur bei Angriff und Zugende (`audit-referee.mjs:26-36`) | Kartenschaden und Effekte fehlen; Fälle sind nur Stichprobe (Schwelle hart = 0) |
| schlechte Angriffe | nein; nur „freier Angriff“ als weicher Hinweis (`audit-referee.mjs:37`) | Verlustrechnung eines Angriffs (Ziel, Ergebnis, Gegenangriff) fehlt |
| unnötiges Removal | nein | Ziel-Bewertung nach Zerstörung und Wert fehlt |
| erfolgreiche Combos | teils: `compareCombo` für den Lehrer (`js/duel-core.js:292`, Test `duel-core.test.mjs:152-155`) | Keine Messung gegen den Bot. Verbindung mit `data/open-8k-3des.json` fehlt |
| Fehler gegen gegnerische Antworten | teils: Verdeckte Information (`audit-leak.mjs`), Engine-Fehler (`audit-referee.mjs:137`) | Keine Messung, ob der Bot auf Antworten (Ketten, Gegner-Effekte) richtig reagiert |
| Entscheidungsähnlichkeit zu Menschen | nein. `data/Forgs_Lines_OTK.csv` sind kuratierte Lines (Kopfzeile: Use-Case, Schaden), keine Entscheidungen | Menschliche Entscheidungsdaten fehlen vollständig |

### 2.6 Entscheidungs-Log

- Vorhanden: Advisor-Log vollständig (Kandidaten, Dimensionen, Wahl, Rückfall, `advisor/index.js:6, 29, 39`). Angriffs-Log des alten Bots (`decide.js:121-127`). Partie-Replay über `selfplay.mjs` (Antworten und Seed), mit Wiedergabe über `replayGame`.
- Fehlt: Ein Eintrag je Bot-Entscheidung für Hauptphase, Kettenfenster, Angriffsziel und Beschwörungen des alten Bots. Außerdem Zug-Nummer und Index in der Partie, Optionen mit Bewertung, Seed (nur am Partie-Kopf), und Zustandsfingerabdruck je Schritt zum Vergleich zweier Versionen.
- Die Wiedergabe der Partie reicht für eine spätere Analyse, weil der Bot deterministisch ist (`bot-audit.mjs` Determinismus, 3/3 bestanden laut Bericht). Die Begründung der Wahl fehlt aber.

## 3. Probleme

1. **Seed-Kollisionen (hoch):** Siehe 2.3. 100 Partien sind effektiv 7 Anfangsstapel. Betrifft `bot-eval`, `advisor-eval`, `bot-audit` (Stärke, Legalität, Laufzeit, Determinismus). Die Intervalle sind zu eng, die p-Werte zu klein.
2. **Unvollendete Partien als Niederlage (mittel):** `bot-eval.mjs:64`, `bot-audit.mjs:118`.
3. **Zufallsspieler als Gegner (mittel):** Kann nicht als Stärkemaß gegen Menschen gelten (`bot-audit.mjs:4` sagt das selbst).
4. **Zwei unterschiedliche Zufallsspieler (niedrig):** `selfplay.mjs:29` (unvollständige Zufallsmischung) gegen `bot-eval.mjs:32` (immer die ersten Wahlmöglichkeiten). Dazu unterschiedliche PASS-Listen (`bot-eval.mjs:8`, `selfplay.mjs:15`). Ergebnisse beider Werkzeuge sind nicht direkt vergleichbar.
5. **Erzeugung in `selfplay` nicht reproduzierbar (niedrig):** `Math.random` in `selfplay.mjs:28, 29, 33, 66`. Die Wiedergabe ist reproduzierbar, die Auswahl der Partien nicht.
6. **Bericht ohne Lauf-Datum (niedrig):** `docs/AUDIT_REPORT.md:1` nennt nur den Modus `full`, kein Datum und keinen Commit. Nicht prüfbar, ob der Bericht zum aktuellen Code passt.
7. **`bot-audit` schreibt immer den Bericht (niedrig):** `bot-audit.mjs:179`. Ein Testlauf ändert das Repo.
8. **Entscheidungs-Log unvollständig (mittel):** nur Angriff (`decide.js:121`) und Advisor.

## 4. Verbesserungsvorschläge

1. Seed-Ableitung ändern: die vier Werte mit einer Mischfunktion (z. B. splitmix64 über alle vier Werte nacheinander) statt XOR zusammenführen, und einen Test in `js/duel-core.test.mjs` hinzufügen, der je Seed-Liste verschiedene Anfangsstapel verlangt. Die Engine-Änderung zuerst als Testfall (CLAUDE.md-Regel). Achtung: Das ändert alle bisherigen Partien und damit die Basis in `data/bot-baseline.json`.
2. Auswertung: unvollendete Partien separat ausweisen, nicht als Niederlage zählen; Intervalle mit Blick auf distinkte Seeds (Cluster-Bootstrap über Seed) berechnen.
3. Eine Messfunktion für Best of 3 (Matchsieg) ergänzen, nur Auswertung, keine Engine-Änderung.
4. `selfplay`: Mischung mit Fisher-Yates und dem bestehenden `rand` (`js/duel-core.js` hat `shuffle`). Zufalls-Seed als Parameter setzen, damit die Erzeugung wiederholbar wird.
5. Entscheidungs-Log für den alten Bot: je Eintrag Zug, Phase, Optionen mit Bewertung, Wahl, Index in der Partie. Vorlage: `advisor/index.js:29`.
6. `bot-audit` nur mit Flag schreiben lassen (z. B. `--write`), damit Testläufe das Repo nicht ändern.

## 5. Technische Abhängigkeiten

- Alle Messskripte hängen an `scripts/duel-server.mjs` (in-process HTTP auf Port 0), an `js/duel-core.js` und an `vendor/ocgcore` (WebAssembly). Änderungen an der Seed-Ableitung wirken auf `bot-eval`, `advisor-eval`, `bot-audit`, `selfplay` und `data/bot-baseline.json`.
- `bot-audit` nutzt `bot-eval.mjs` (PAIRS, play), `audit-leak.mjs` (setup, leakRows), `audit-referee.mjs` (refereeGames).
- Vergleichbarkeit mit `data/bot-baseline.json` setzt die alten Seeds voraus. Eine Änderung der Seed-Ableitung macht die Vergleichsbasis ungültig (neu erzeugen nötig).
- Match-Winrate: Umrechnung aus der Einzelspiel-Quote p über f(p)=3p²−2p³ setzt unabhängige Spiele voraus (2.3 verletzt das). Bei p=0,5 steigt eine Differenz von 5 Punkten im Einzelspiel auf etwa 7,5 Punkte im Match (berechnet, `scratchpad/phase1/power.mjs`).

## 6. Unsicherheiten

- [Offen] Richtung und Größe der Verzerrung durch unvollendete Partien (2.4). Das müsste man messen (Anzahl je Paar, Ergebnis wenn man sie separat zählt).
- [Offen] Ob die Seed-Kollision die Stärke-Aussagen im Bericht verändert. Dazu braucht man einen Lauf mit verbesserten Seeds.
- [Hypothese] Die Kollision betrifft nur die Anfangsstapel. Die Entscheidungen des Bots sind deterministisch, meine Zufallszüge verschieden. Der Effekt auf die Quote ist deshalb wahrscheinlich kleiner als die 7-Stapel-Zahl vermuten lässt. Nicht gemessen.
- [Offen] Ob `js/advisor/*` denselben Seed-Mechanismus nutzt (alle Advisor-Läufe gehen über `play()` aus `bot-eval.mjs`, also über dieselben Seeds). Nicht separat geprüft.
- [Offen] Tatsächlicher Laufzeitbedarf einer Stichprobe von 100 Partien mit Advisor (Median 5,4 s, p95 20,4 s laut Bericht; nicht selbst gemessen).

## 7. Konkrete Tests

Vorgeschlagene Tests (noch nicht geschrieben, Analyse only):

1. Seed-Test: für die Seed-Liste von `bot-eval` (1000 + 7i, i < 100) müssen mindestens 90 verschiedene effektive Seeds entstehen (heute 7). Ort: `js/duel-core.test.mjs` oder neuer Test in `scripts/`.
2. Ende-zu-Ende-Test: zwei Seed-Tupel mit gleichem Ergebnis der Mischung müssen verschiedene Anfangszustände erzeugen (Muster aus `e2e-seed.mjs`).
3. Zählung-Test: `bot-eval` mit einer künstlichen Partie, die 600 Schritte braucht, soll als „unvollendet“ und nicht als „Bot verloren“ gezählt werden.
4. Replay-Test für `selfplay`: bereits vorhanden und grün (`selfplay.test.mjs`).
5. Entscheidungs-Log-Test: Der alte Bot schreibt je Hauptphasen-Entscheidung einen Eintrag (heute nur Angriff).
6. Gegenprobe zur Auswertung: Ein Bot, der immer gleich entscheidet, muss in der Stärke-Auswertung „nicht unterscheidbar“ ergeben (heutige Verdachtsstelle: Vorzeichentest mit abhängigen Partien).

Messung zum Ausprobieren (nur wenn Seeds korrigiert sind): `node --no-warnings scripts/bot-eval.mjs 100` gegen `data/bot-baseline.json`.

## Anhang: Rechnung Stichprobengröße (`scratchpad/phase1/power.mjs`)

Zweiseitig, α = 0,05, Power 80 % (z = 1,960 und 0,842).

- Zwei unabhängige Gruppen, gleich groß, Differenz 5 Punkte: p = 0,5 gegen 0,55: **etwa 1562 Partien je Gruppe**. Bei p = 0,3 gegen 0,35: etwa 1374. Bei p = 0,9 gegen 0,95: etwa 432. Bei 10 Punkten (0,5 gegen 0,6): etwa 385.
- Gepaart mit gleichen Seeds (McNemar-Näherung, n = (z_a/2·√q + z_b·√(q−d²))² / d²), d = 0,05: Anteil unterschiedlicher Partien q = 0,1: etwa **312 Paare**; q = 0,2: etwa 626; q = 0,3: etwa **940**.
- Halbbreite 95-%-Intervall bei p = 0,5: n = 20: ±22 pp; 50: ±14 pp; 100: ±10 pp; 200: ±7 pp; 500: ±4,4 pp.
- Einordnung: Bei 100 Partien je Paar ist eine 5-Punkt-Differenz unabhängig nicht erkennbar (Halbbreite ±10 pp). Gepaart braucht man 300 bis 950 Paare, je nachdem wie oft sich die Partien unterscheiden. Dazu kommt die Seed-Kollision: Die 100 Partien sind effektiv 7 Anfangsstapel, daher ist die effektive Stichprobe deutlich kleiner.
