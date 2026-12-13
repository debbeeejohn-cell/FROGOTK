# Agent 4: Menschliches Verhalten, Profile und Messung (Phase 1, nur Analyse)

Kennzeichnung: [Fakt] = im Code belegt, [Hypothese] = aus Gedächtnis/Schluss, [Offen] = ungeklärt. Keine Repo-Datei geändert. Kein Web-Zugriff genutzt, daher ist alles Edison-Menschenverhalten Hypothese.

## 1. Untersuchte Dateien und Quellen

`CLAUDE.md`, `js/decide.js`, `js/guess.js`, `js/lookahead.js`, `js/advisor/{index,dimensions,probe,chain}.js`, `js/duel-core.js` (botAnswer, Zeilen 339-372), `docs/ADVISOR.md`, `docs/AUDIT_REPORT.md`, `data/advisor-weights.json`, `data/set-tendencies.json`, `data/open-8k-3des.json`, `scripts/audit-referee.mjs`, Grep nach Zufall/Temperatur. Nicht gelesen: `potential.js`, `resources.js`, `bot-eval/advisor-eval/selfplay`, `data/lines.json` (4 Einträge), `line-catalog.json`.

## 2. Festgestellte Fakten

### 2.1 Vorhandene Stellschrauben (Datei:Zeile)

| Schraube | Ort | Wirkung |
|---|---|---|
| `MAX_BACKROW = 3` | decide.js:8, genutzt :84 | Bot setzt höchstens 3 Fallen (Heavy-Storm-Furcht) |
| `MAX_BOARD_INTO_BACKROW = 3` | decide.js:9, genutzt :80 | Spezialbeschwörungen nur bis 3 Monster, wenn Gegner 2+ Back-Row-Karten hat (Mirror-Force-Furcht) |
| `MAX_ACTIONS_PER_TURN = 15` | decide.js:10, :105 | Schleifenbremse, auch Geduld |
| `SPELL_WHEN` | decide.js:12-19 | MST bei foe.backrow>0, Heavy Storm bei foe>=2 und foe>own, Trunade, Brain Control: das ist die Fallen-/Back-Row-Politik |
| `CHAIN_WHEN` | decide.js:25-27 | Nur Icarus Attack hat eine Bedingung; alle anderen Ketten immer an (:111) |
| `STRONG_ATK = 1500` | decide.js:28 | Schwelle "wertvolles Ziel" |
| `FACEDOWN_GUESS = 1500` | decide.js:6, :114, :160 | Wie stark der Bot ein verdecktes Monster einschätzt: bestimmt Angriffsbereitschaft gegen Gesetztes (Angriff nur wenn ATK > 1500, :118-119, :134) |
| `WEIGHTS` (board 0.1, damage 0.1, hand 10, risk 10, kind-Staffel 4000/3000/2000/1000/500/0) | decide.js:34-37, `score` :39-41 | Das Merkmalsmodell Board/Resources/Damage/Risk. Kategorie-Abstand 1000 dominiert, Merkmale entscheiden nur innerhalb einer Kategorie (:30-33) |
| `pickSoftmax(scored, temperature, rand)` | decide.js:44-54 | Fertige Zufallsauswahl, Kommentar ":43 Phase 4 setzt die Temperatur je Profil". In Produktionscode NICHT aufgerufen (Grep: nur `duel-core.test.mjs:174-176`) |
| Angriffsregel: kleinste ATK zuerst, Ziel = stärkstes schlagbares Monster | decide.js:98, :118-119, :132-135 | Feste Regel, kein Parameter |
| Advisor-Gewichte raw 1, quality 0.5, tempo 0.25, graveyard 0.4, future 0.6 | advisor-weights.json:4-8, angewandt dimensions.js:72-80 | Strategische Prioritäten: Kartenvorteil vs. Brett vs. Zukunft (Verschwendung) |
| Qualitätsparameter extraDeck/effect/atkFrom/atkPer1000/atkCap | advisor-weights.json:10-16, dimensions.js:18-26 | Wie viel eine "gute" Karte zählt |
| Advisor-Schwellen: Hauptphase Wert >= 0 (index.js:38), Kette Wert > 1e-9 (index.js:28), `worlds` Standard 4 (index.js:18) | | Risikobereitschaft (ab wann handelt er) und Suchbreite |
| Lookahead `CANDIDATES = 3`, `WORLDS = 4`, `STOP_TURN = 4` | lookahead.js:12-13 | Suchtiefe/-breite; Bewertung `value` = LP-Differenz + ATK-Differenz + 300 pro Karte (lookahead.js:73-79) |
| Setz-Tendenzen | set-tendencies.json:4-14, genutzt `guess.js:21-25`, `lookahead.js:55` | Nur für das Schätzen des Gegners, nicht für das eigene Setzen |

### 2.2 Wichtige Lücken (belegt)

- [Fakt] `mainCandidates` bietet nie `monster_sets` an: Sets nur für Fallen (`decide.js:84-86`, Filter `TYPE_TRAP`). Das Feature `monster_sets` wird berechnet (:168), aber nicht als Kandidat verwendet. Der Bot setzt also nie ein Monster verdeckt und nie einen Zauber, und er normalbeschwört nur Level <= 4 (:79), ohne Tribut (Kommentar :99).
- [Fakt] Es gibt keinen Bluff: Gesetzt wird nur, was eine Falle ist. Setz-Tendenzen wirken nur auf der Schätzseite (`guess.js`, `lookahead.js:55`) und modellieren, wie *ich* (der Mensch) setze.
- [Fakt] Alle Entscheidungen sind deterministisch, `pickSoftmax` ist unbenutzt. Der Advisor nutzt feste Seeds (`probe.js:93`, `chain.js:123`). Gleicher Seed ergibt gleiche Partie (AUDIT_REPORT:59,63).
- [Fakt] Der alte Bot kettet immer, was die Engine anbietet (`botAnswer` :347, `botPlay` :111-112). Er kennt kein Zurückhalten von Fallen, kein Bluffen mit Passen.
- [Fakt] Der Advisor entscheidet nur die erste Hauptphasen-Aktion je Zug und Ketten der Länge 1 (ADVISOR.md:33-38, 60-64); den Rest macht der alte Bot.
- [Fakt] Der Schiedsrichter prüft nur Mindeststandards: tödlicher Schaden (hart), freier Angriff, ungenutzte Normalbeschwörung, leerer Zug (audit-referee.mjs:28,36,37,39,40). Aktuell 0 % bei allen weichen Regeln (AUDIT_REPORT:39-41,44-46).
- [Fakt] Stärke-Messung läuft gegen einen Zufallsspieler bzw. gespiegelten alten Bot (AUDIT_REPORT:5,47), die Grenze "ersetzt keinen Menschen" steht dort selbst.
- [Fakt] Die einzige aufgezeichnete Line (`data/open-8k-3des.json`) hat 26 Aktionen eines Spielers (duelingbook-log), nur eigene Züge: summon 1, toGrave 9, specialSummon 9, returnToDeck 1, activateEffect 2, token 2, removeToken 2. Keine Gegnerreaktion, keine Alternativen, keine Fallenentscheidungen.

## 3. Probleme

1. Spielstil ist heute nicht steuerbar: Das einzige Zufallswerkzeug ist ungenutzt, und die Kategorie-Staffel (1000er-Abstand) verhindert, dass Gewichte Prioritäten umdrehen.
2. Der Bot ist in allem "perfekt konsequent": Gleiche Lage gleiche Antwort, null Varianz. Das wirkt unmenschlich, auch wenn der Zug gut ist.
3. Es fehlen Verhaltensweisen, die Profile unterscheiden würden: Monster verdeckt setzen, Bluff-Fallen, Tribut, Zurückhalten von Ketten, Passen mit offener Falle.
4. Messung "menschlich" existiert nicht; Schiedsrichter misst nur Mindeststandard, Stärke gegen Zufallsspieler.
5. Setz-Tendenzen sind eine Einzelmeinung des Nutzers (set-tendencies.json:2), nur 11 Karten, ohne Daten belegt.

## 4. Verbesserungsvorschläge

### 4.1 Architektur für Profile
Ein Profil ist ein Datensatz (`data/profiles.json`), den `decide.js` und `advisor` lesen. Er ersetzt feste Konstanten durch Parameter: `{ maxBackrow, maxBoardIntoBackrow, spellWhen-Schwellen, facedownGuess, kindOffsets, advisorWeights, advisorMinValue, worlds, temperature, errorRates }`. Zufall per Seed (`seededRandom`, wie lookahead.js:116), damit Determinismus und Replay (Rückgängig) erhalten bleiben. Ponytail: erst ein Profil umsetzen (Anfänger), dann kopieren.

Wichtig: Kategorien-Staffel (decide.js:36) pro Profil überschreibbar machen; nur so lässt sich z. B. "Falle setzen vor Beschwören" (Kontrolle) abbilden. Softmax-Temperatur dient nur zum Rauschen, nicht zur Strategie.

### 4.2 Profiltabelle (alles [Hypothese], zu kalibrieren)

| | Anfänger | Aggressiv | Kontrolle | Erfahren | Turnier |
|---|---|---|---|---|---|
| Strategisches Ziel | Karten ausspielen, was geht | Schnell LP senken, Brett voll | Kartenvorteil, Gegner-Back-Row zerstören | Solides Tempo plus Vorteil | Maximaler Gewinnpfad, Decknachweis |
| Advisor `raw`/`quality`/`tempo`/`graveyard`/`future` | 0.3/0.2/0.5/0.1/0.0 | 0.5/0.3/1.0/0.2/0.2 | 1.5/0.8/0.1/0.6/1.0 | 1.0/0.5/0.25/0.4/0.6 (heutig) | 1.2/0.6/0.3/0.5/0.9 |
| `maxBackrow` (decide.js:8) | 3 (setzt alles) | 1-2 | 3 | 3 | 3 |
| `maxBoardIntoBackrow` (:9) | 5 (kein Furcht) | 5 | 2 | 3 | 3, aber Gorz-Vorsicht |
| MST/Heavy Storm (SPELL_WHEN :15-16) | sofort bei jeder Karte, auch eigener Back-Row (kein `foe>own`) | MST immer, Heavy Storm nur zum Durchbrechen vor Angriff | spart Heavy Storm bis foe>=3 oder bis Bedrohung (Continuous) | wie heute | Heavy Storm nur nach Information, MST auf Ziel mit Wert (nicht auf Gesetztes ohne Grund) |
| Angriff in gesetzte Karten (`FACEDOWN_GUESS` :6) | 800 (greift oft hinein) | 1000 | 1800 (selten) | 1500 | geschätzt via `guess.js` (p der Falle) statt Konstante |
| Bluff (leere Zone setzen) | nie | gelegentlich, wenn Druck | häufig, um Heavy Storm zu locken | situativ | nur wenn Gegner-Deck Reaktion erwartet [Offen: braucht Setzen von Monstern/Zaubern] |
| Ressourcen vs. Tempo | Hand leeren | Tempo | schont (Ø Hand am Zugende hoch) | ausgewogen | rechnet Kosten durch (Lookahead) |
| Suchtiefe (`worlds`, `CANDIDATES`) | 0 (nur Faustregeln) | 1 | 4/3 | 4/3 | 8/5 und Ketten an |
| Advisor-Mindestwert (index.js:38) | -inf (nimmt jede) | -0.5 | +0.2 | 0 | 0 |
| Typische Fehler | s. 4.3 | übersieht Falle bei Angriff | zu passiv (verpasst tödlichen Schaden selten) | seltene Lücke | keine, kleiner Rest-Zufall |
| Temperatur (pickSoftmax :44) | 600 | 150 | 100 | 40 | 0-10 |

Messbare Kennzahlen je Profil (aus `botLog`/`advisorLog` und Referee-Hooks ableitbar):
- Anteil Angriffe auf verdeckte Ziele an allen Angriffen (`botLog.weakest.faceDown`, decide.js:121-126): Anfänger hoch, Kontrolle niedrig.
- Ø Handgröße am Zugende (neu zu zählen, im Referee bei `IDLE.TO_EP`).
- Ø eigene Back-Row-Karten am Zugende, Anteil Zähler mit gesetzter Falle (Fallen-Nutzung).
- Zeitpunkt Heavy Storm/MST: Foe.backrow bei Aktivierung (MST bei foe.backrow=1 vs. >=2).
- Anteil leerer Züge, freie Angriffe ausgelassen, Normalbeschwörung ungenutzt (Referee-Weichregeln: vorhandene Zähler, audit-referee.mjs:36-40): Anfänger-Zielwerte >0 (z. B. 5-15 %), Turnier ~0 %.
- Anteil Ketten, die der Bot nicht ausspielt, obwohl legal (Advisor `fallback: 'keine Antwort lohnt sich'`, index.js:30).
- Zugdauer/Aktionszahl je Zug.

### 4.3 Fehlerprofile und Abbildbarkeit über Engine-Entscheidungen

| Fehler | Profil | Über Engine-Entscheidung abbildbar? |
|---|---|---|
| Angriff in verdeckte Karte ohne Rechnung | Anfänger | Ja: `SELECT_BATTLECMD`/Zielwahl, Parameter `FACEDOWN_GUESS` |
| Heavy Storm/MST ohne Bedarf, in den eigenen Back-Row | Anfänger | Ja: SPELL_WHEN-Bedingung entschärfen |
| Alles auf einmal ausspielen (Overextend) | Anfänger | Ja: `MAX_BOARD_INTO_BACKROW` hoch |
| Eigene Falle zu früh ketten | Anfänger | Ja: `SELECT_CHAIN` (index 0 immer, duel-core.js:347) ist genau dieser Fehler |
| Falsche Zielwahl (schwächstes statt stärkstes) | Anfänger | Ja: `SELECT_CARD` (decide.js:132-141) mit Fehlerwahrscheinlichkeit |
| Falsche Position beim Beschwören (DEF statt ATK) | Anfänger | Ja: `SELECT_POSITION` (duel-core.js:365) |
| Normalbeschwörung vergessen | Anfänger/Erfahren | Ja: Kandidat weglassen (Referee zeigt es als "weich") |
| Tödlichen Schaden übersehen | selten alle | Ja, aber Referee "hart" bleibt Prüfer: nur bei Anfänger-Rate > 0 zulassen |
| Falsche Reihenfolge Combo (Normalbeschwörung vor Spezial) | Erfahren | Teilweise: nur die erste Aktion wird bewertet (ADVISOR.md:60) |
| Tribut-/Gorz-Fehler | Erfahren | Nein: Bot hat keine Tributbeschwörungen (decide.js:99) |
| Ressourcen-Fehlkalkulation (Hand leer vor Gegnerzug) | Erfahren | Ja über `future`-Gewicht (advisor-weights.json:8) |
| Information nicht genutzt (gesehene Karte vergessen) | Erfahren | Nein: Bot hat kein Gedächtnis außer Restpool (`guess.js:7-14`) |
| Falle zu spät/zu früh bluffen | Erfahren/Turnier | Nein, bis Monster/Zauber-Setzen existiert |
| Missclick/Reaktionsfehler | alle | Nicht Engine, aber über Softmax abbildbar |

Hinweis: Fehlerinjektion mit Rate pro Entscheidungsart (z. B. 10 % Zielfehler) ist einfacher und besser steuerbar als ein hoher Temperaturwert, der unsystematisch Schlechtes wählt.

### 4.4 Bluff-Verhalten (heute und Vorschlag)
[Fakt] Heute kein Bluff (siehe 2.2). Vorschlag: `monster_sets` und Zauber-`spell_sets` als Kandidaten in `mainCandidates` (decide.js:84-86 erweitern), Kategorie `bluff` mit Profil-Offset. Der Advisor misst Setzen heute als Rohwert 0 (Hand zu Feld). Bluff-Wert müsste im Gegner-Modell stecken: Wahrscheinlichkeit, dass der Gegner eine gesetzte Karte als Falle liest (vgl. `faceDownOdds`, guess.js:21, mit eigenen Tendenzen). [Offen]: Soll der Bot den Gegner als Bluff-Leser modellieren (Spieltheorie) oder nur die Zufalls-Aktion "sets Dummy" mit Rate haben (ponytail: Zweiteres).

## 5. Technische Abhängigkeiten

- Profil-Datei plus Durchreichen von `opts.profile` in `duel-server.mjs:198` (POST /new) und `mainCandidates`/`botPlay`/`advisorHook`. Der Bot-Code ruft `WEIGHTS` als Standardparameter (decide.js:39), `pickSoftmax` kann ohne Umbau angebunden werden.
- Determinismus: Alle Zufallsentscheidungen über `seededRandom` mit Seed plus Zugnummer (wie lookahead.js:116), sonst bricht Replay/Rückgängig (CLAUDE.md "Rückgängig = Duell mit gleichem Seed neu abspielen") und der Determinismus-Test (AUDIT_REPORT:59).
- Leak-Prüfung `scripts/audit-leak.mjs` darf nicht brechen: Profile dürfen verdeckte Gegnerkarten nicht lesen (nur `guess.js`).
- Referee-Schwellen (`data/audit-thresholds.json`) gelten für Standardprofil; Anfängerprofil braucht eigene Schwellen, sonst Ampel rot.
- `monster_sets`-Kandidat berührt Engine-Fallen: Handkarten tragen "verdeckt" (CLAUDE.md), Positionswahl.
- Rechenzeit: Advisor Median 5,4 s, p95 20,4 s je Partie (AUDIT_REPORT:62); Turnierprofil mit mehr `worlds` kann das sprengen.

## 6. Unsicherheiten

- [Hypothese] Alle Gewichts- und Raten-Zahlen der Tabelle sind Startwerte ohne Messung.
- [Hypothese] Menschenverhalten im Edison-Format (Setz-Gewohnheiten, Bluff, Heavy-Storm-Timing) stammt aus Allgemeinwissen, nicht aus Quellen. [Offen]: Quellen (Turnierberichte, Edison-Foren, Replays) nicht gesichtet.
- [Offen] Wie wirkt sich der 1000er-Kategorien-Abstand auf Profile aus, wenn Gewichte skaliert werden? Muss gemessen werden.
- [Offen] Ob Fehlerinjektion gegen den Advisor-Fallback (kein Wert >= 0 führt zum alten Bot) kollidiert.
- [Offen] `potential.js` und `resources.js` nicht gelesen; Wirkung von `future` auf Anfängerverhalten unklar.
- Die Aufzeichnung (eine Line, 26 Aktionen) taugt nicht als Statistikbasis.

## 7. Konkrete Tests

1. Profil-Unterscheidbarkeit: Pro Profil 200 Partien mit festen Seeds (gleiche Seeds für alle, gepaart wie audit-referee.mjs:75). Kennzahlen aus 4.2 sammeln, erwartet: Rangordnung bei `Angriffe auf Verdecktes` Anfänger > Aggressiv > Erfahren > Kontrolle, Hand am Zugende Kontrolle > Erfahren > Aggressiv; Varianz-Test (Mann-Whitney) p<0,01.
2. Determinismus: gleicher Seed plus Profil gleiche Partie (3/3 wie AUDIT_REPORT:59); anderer Profilname andere Partie.
3. Leak-Test je Profil (`scripts/audit-leak.mjs`): 40/40 gleich entschieden, Gegenprobe fällt durch.
4. Legalität/Referee je Profil: hart = 0 für Erfahren/Turnier, Anfänger darf bei "tödlicher Schaden" bis zu der eingestellten Fehlerrate abweichen; Schwellen pro Profil.
5. Stärke-Rangfolge (Wilson-Intervall wie bot-audit): Turnier >= Erfahren >= Kontrolle/Aggressiv > Anfänger gegen denselben Gegnerbot; Anfänger muss schlagbar, aber nicht wertlos sein (z. B. 30-45 % gegen alten Bot).
6. Unit-Test `pickSoftmax`: Temperatur 0 immer Maximum, mit festem `rand` reproduzierbar; Einbindung in `mainCandidates`-Test.
7. Fehlerinjektion: Rate r gibt gemessene Fehlerquote r +/- Fehlerintervall (z. B. Zielwahlfehler im `botLog`).

### Wie misst man "menschlich wirkend" ohne Menschen-Daten
1. **Entscheidungsähnlichkeit zu aufgezeichneten Lines**: `data/open-8k-3des.json` (und `lines.json`) als Referenz: Für jeden Zustand der Line fragt man Bot/Profil nach der Aktion (Eröffnungsaktion, Wahl der Spezialbeschwörungen) und misst Top-1-/Top-3-Übereinstimmung. Grenze: nur 1-4 Lines, nur Frog-Eröffnung, keine Gegnerreaktion. Nützlich als Sanity-Test, nicht als Beweis.
2. **Fehlerprofil statt Perfektion**: Zielkennzahlen ("menschenähnliche" Fehlerrate je Entscheidungsart) vorab festlegen und messen; der Bot ist menschlicher, wenn ihre Verteilung realistisch ist (Anfängerrate/Erfahrenenrate), nicht wenn er nahe am Optimum liegt.
3. **Varianz/Konsistenz**: Mehrere Läufe mit gleicher Lage (verschiedene Seeds) müssen nicht immer gleich antworten (Entropie je Lage > 0 für Anfänger, ~0 für Turnier). Messbar über `Entscheidungsentropie`.
4. **Blindtest** (Menschen nötig, später): Nutzer sieht Replay-Paare (Bot-Profil vs. aufgezeichnete Line) und rät; Turing-ähnliche Trefferquote. Bei Phase 1 nur planen.
5. **Zugdauer/Aktionsmuster**: Pausen vor Entscheidungen proportional zur Komplexität (nur Darstellung, nicht Engine) sind ein starkes menschliches Merkmal [Hypothese]; hier Frage an Phase 2, Agent für UI.
6. **Datensammlung**: Eigene Duelle des Nutzers mit `duelLines` (localStorage, CLAUDE.md) als Menschen-Daten ab jetzt sammeln: Entscheidungen im Duell protokollieren (Combos sind bereits gespeichert: Setup + Seed + Antworten). Daraus wächst ein Eigenkorpus, auf dem 1. und 2. kalibriert werden.
