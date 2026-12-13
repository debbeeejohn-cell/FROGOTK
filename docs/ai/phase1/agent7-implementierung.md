# Agent 7: Implementierungs-Analyse (Phase 1, nur Lesen)

Markierung: [Fakt] = im Code gelesen oder gemessen, [Hypothese] = Schluss daraus, [Offen] = nicht geprüft.
Es wurde keine Datei im Repo geändert (Git-Stand: HEAD 47f81d1).

## 1. Untersuchte Dateien und Quellen

Gelesen: CLAUDE.md, js/duel-core.js, js/decide.js, js/guess.js, js/lookahead.js, js/advisor/index.js, probe.js, chain.js (Z. 40-142), Kopf von dimensions.js, scripts/duel-server.mjs, selfplay.mjs, bot-eval.mjs. Per Grep: js/duel.js, advisor-eval/audit-Skripte (nur Aufrufer). Nicht gelesen: potential.js, resources.js (nur Exporte), docs/ADVISOR.md, docs/PROJECT_ARCHITECTURE.md, data/advisor-weights.json [Offen].

Zeilenzahlen (wc -l): duel-core.js 372, decide.js 181, guess.js 30, lookahead.js 124, advisor/{chain 142, dimensions 81, index 44, potential 51, probe 111, resources 78}, duel.js 547, duel-view.js 141, duel-server.mjs 263, selfplay.mjs 90, bot-eval.mjs 69, advisor-eval.mjs 55.

## 2. Festgestellte Fakten

### 2.1 Landkarte Bot-Seite (Exporte, Aufrufer, Tests)

| Modul | Exporte | Aufrufer (Datei:Zeile) | Test |
|---|---|---|---|
| js/duel-core.js | loadCore, cardTable, seededRandom, newGame, botAnswer, autoAnswer, traceOf, compareCombo, PLACE/ZONE/PHASE, L,P,M,R,IDLE,BATTLE (Z. 11-87, 285-340) | duel.js:4, duel-server.mjs:25, lookahead.js:8, advisor/probe.js:10, chain.js:11 | duel-core.test.mjs (303 Z.), duel-view.test.mjs:125 |
| js/decide.js | botPlay (101), mainCandidates (68), features (154), score (39), pickSoftmax (44), WEIGHTS, CHAIN_WHEN | duel-core.js:5/211/212 (features, botPlay), lookahead.js:9, probe.js:11, chain.js:12, audit-leak.mjs:6, audit-referee.mjs:6 | nur indirekt in duel-core.test.mjs:5 (features, score, pickSoftmax, CHAIN_WHEN) und Spielfällen mit botPlays:true (Z. 75, 89, 120, 195, 206) |
| js/guess.js | unseenPool (7), faceDownOdds (21), inHandChance (28) | lookahead.js:10 (nur unseenPool) | guess.test.mjs (39 Z.) |
| js/lookahead.js | snapshot (38), rollout (82), lookahead (106) | duel-server.mjs:23/197; probe.js:12 und chain.js (snapshot); duel-core.test.mjs:6/232 | duel-core.test.mjs |
| js/advisor/index.js | advisorHook (18) | duel-server.mjs:24/198, audit-leak.mjs:8:70, audit-referee.mjs:7:49, bot-audit.mjs | index.test.mjs (51 Z.) |
| probe/chain/potential/resources/dimensions | evaluateMain, sanitize, candidates, branch; evaluateChain, branchChain, stimulusOf, restage; richStart, potentialOf; sideState, observe, knowledge, movement; measure, compare, combine, graveOption | nur advisor/index.js und Tests | je eine *.test.mjs (51-103 Z.) |

Alle Bot-Aufrufe laufen über genau eine Stelle: duel-core.js:211-212, in der Schleife `run()`, wenn die offene Engine-Frage dem Bot gehört:
`lib.duelSetResponse(h, opts.botHook?.(last, g) || (opts.botPlays && botPlay(last, table, g)) || botAnswer(last, table, g))`.
Kette also: botHook, dann botPlay (aktiver Bot), dann botAnswer (passiver Bot, immer eine Antwort). `features()` wird davor nur protokolliert (g.features, Z. 211).

duel.js (UI) ruft weder botPlay noch decide noch lookahead noch advisor auf; es setzt nur `botPlays: chosen.bot !== 'passiv'` (duel.js:375) und `frames: true`. Die UI kennt den Hook also nicht, Lookahead/Advisor sind nur über die Brücke (`POST /new`) erreichbar.

Testlauf (Punkt 7): `node --no-warnings js/duel-core.test.mjs` und alle 6 `js/advisor/*.test.mjs`: alle bestanden (duel-core, chain, dimensions, index, potential, probe, resources: "all checks passed"). Gesamtzeit ca. 11 s im ersten Lauf (time-Ausgabe im Log), die vier Tests nach index wurden wegen eines abgebrochenen Hintergrundlaufs noch einmal einzeln im Vordergrund ausgeführt, Exit 0.

### 2.2 Stabile Schnittstellen

1. `newGame(opts)` (duel-core.js:78-87): lib, table, scripts, me/bot {main, extra}, preset, hand, second, seed, askAllChains, botPlays, start {lp, cards}, botHook, stopTurn, frames. Zusätzlich liest der Code `opts.tendencies` nicht in duel-core, sondern der Advisor (index.js:19). Rückgabe g: me, bot, lp, turn, active, phase, winner, log, events, frames, errors, prompt, hint, error, respond(), view(), close(), dazu vom Bot gesetzte Merker (botActs, botAtk, botLog, features, lookTurn, advisorTurn, advisorLog, lookLog).
2. `botHook(m, g) -> Antwort | undefined` (duel-core.js:84, 212). Antwort ist ein Engine-Response-Objekt `{type: R.*, ...}`. `undefined`/falsy heißt: Fallback auf den Legacy-Bot.
3. Brücke (duel-server.mjs:9-16): `POST /new {deck, opp, hand, first, bot:"aktiv"|"passiv", askAll, seed:[4 Strings], lookahead, advisor:false|true|"main"}`, `POST /answer {choice}|{pick}|{name}`, `POST /undo`, `GET /state|/decks|/card|/image`. lookahead und advisor schließen sich aus (Z. 196). Zustand (Z. 171-178): `ok, duel, turn, active, phase, lp, winner, field{me,bot}, prompt, events, log, review, error, decisions (g.botLog), advisor (g.advisorLog), cards`. Der Godot-Client hängt daran (godot/bridge/).
4. selfplay-Ausgabe (selfplay.mjs:82): eine JSON-Zeile je Partie `{id, deck, opp, seed, winner, turns, lp, steps, stuck, answers}`. Replay (Z. 57-64) ruft `/new` nur mit `{deck, opp, seed, bot:'aktiv'}`, ohne lookahead/advisor.
5. g.advisorLog-Eintrag (index.js:21-22, 29, 39): `{turn, kind:'main'|'chain', worlds, weights, knowledge, candidates[{key,label,dims,spread,samples,potential,timing,waste,parts,total}], chosen, fallback}`. bot-audit/advisor-eval/Godot lesen das; Felder nicht umbenennen.
6. Export-Namen aus duel-core.js, die die Advisor-Module importieren (seededRandom, botAnswer, newGame, L,P,M,R,IDLE,BATTLE): bleiben.

### 2.3 Andockpunkt für ein neues Entscheidungsmodul

[Fakt] Es gibt schon einen sauberen Hook: `opts.botHook` (duel-core.js:212). Lookahead und Advisor nutzen ihn bereits (`lookahead(opts)` lookahead.js:106, `advisorHook(opts, weights, {worlds, chain})` index.js:18). Ein `opts.bot`-Callback existiert nicht; `opts.bot` ist die Deckliste des Bots (Z. 79), kein Hook. Kein Eingriff in duel-core.js nötig.

Was der Hook bekommt: `m` = die offene Engine-Frage des Bots (vollständige Liste legaler Aktionen, z. B. m.summons, m.activates, m.attacks, m.selects), und `g` = das ganze Spiel.

[Fakt] Der Hook ist NICHT frei von verdeckten Informationen. `g.view()` (duel-core.js:230-240) liefert für beide Spieler die echten Codes von Hand, gesetzten Karten, Extra Deck, dazu Deckanzahl. Auch `g.log` nennt meine Züge ("Du ziehst X", Z. 132) und `g.events` nennt Karten, die "ich" kennen darf (known/isMine, Z. 164-168), also meine verdeckten Karten. Die Trennung ist eine Konvention des Moduls, kein Schutz der API:
- Advisor: `sanitize(view, g.me, {foeMain, foeExtra})` (probe.js:24-33) ersetzt Gegnerhand/verdeckte Karten/Extra durch Platzhalter, bevor Probewelten entstehen (probe.js:88; chain.js:118). Das Gegenstück `audit-leak.mjs` prüft das mit einer Gegenprobe.
- Lookahead: kein sanitize. `snapshot` (lookahead.js:38-71) liest nur öffentliche Dinge, aber an Z. 63 steht `hidden[zone].pop() ?? c.code`: ist der Restpool leer, wird der ECHTE Code der verdeckten Gegnerkarte übernommen [Fakt, Randfall]. Ob audit-leak das für Lookahead abdeckt: [Offen] (audit-leak.mjs:69-70 kennt nur 'alter Bot' und 'advisor').
- Legacy-Bot: `features()` kapselt per FACEDOWN_GUESS (decide.js:6, 160); `botPlay` Z. 114 liest nur Position/ATK sichtbarer oder als 1500 geschätzter Karten.

[Hypothese] Für ein neues Modul ist ein einziger Beobachtungs-Baustein sinnvoll, der nur das liefert, was der Bot sehen darf (sanitize + LP, Zug, Phase, chainBy/attackBy, eigene Karten), und der als einzige Eingabe der Policy dient. Kein Lesen von g.log, g.events, g.view()[me].hand.

### 2.4 Reproduzierbarkeit

- Deck-Mischen: `seededRandom(opts.seed)` (duel-core.js:59-67, 116), mulberry32, Seed = XOR der 4 BigInts, nur die unteren 32 Bit (Z. 60). Ohne Seed: `crypto.getRandomValues` (Z. 76), danach in `opts.seed` gemerkt (Z. 89), damit Rückgängig dasselbe Duell neu spielt (duel-server.mjs:213-221, duel.js:433).
- Engine-Zufall: `createDuel({seed: opts.seed})` (Z. 98).
- Bot-Auswahl: deterministisch. Legacy-Bot wählt `mainCandidates()[0]` (sortiert mit Gleichstand nach Index, decide.js:88), Advisor argmax mit Gleichstand nach Rang des Legacy-Bots (index.js:35-37). `pickSoftmax` (decide.js:44, einziges Math.random im Bot-Modul, Standardparameter) wird von keinem Bot-Pfad aufgerufen, nur vom Test (duel-core.test.mjs:174-176).
- Probewelten: `seededRandom([opts.seed[0] ^ BigInt(g.turn*16 + w), ...rest])` (lookahead.js:116, probe.js:93, chain.js:123 mit `(turn*16+w)*3+1`). Rollouts laufen mit festem Engine-Seed `[1n,1n,1n,1n]` (lookahead.js:92, probe.js:66, chain.js:78).
- Merker pro Zug liegen am Spiel `g` (lookTurn, advisorTurn), nicht im Hook: ein Replay entscheidet gleich (Kommentar lookahead.js:107).
- Math.random im Repo: js/app.js:35 und :214 (Lernen/Quiz, nicht Bot), decide.js:44 (unbenutzt, s. o.), scripts/selfplay.mjs:28, 29, 33, 66 (zufällige Antworten und Seeds von "mir", werden aber in der Ausgabe festgehalten). Date.now/performance.now nur als Zeitmessung (bot-audit.mjs:57-87, advisor-eval.mjs:33). Kein ungeseedetes Zufallselement im Entscheidungspfad des Bots [Fakt].
- Schwäche [Hypothese]: Wegen der 32-Bit-XOR-Mischung ergeben verschiedene 4er-Seeds mit gleichem XOR dasselbe Deck-Mischen (bot-eval.mjs:42 nutzt seed..seed+3, XOR ist je Partie verschieden, kein akuter Fehler). Der feste Engine-Seed in allen Probewelten macht engine-interne Zufälle (Münze, Würfel) in allen Welten gleich [Offen, Auswirkung].

### 2.5 Strategie in der Oberfläche?

[Fakt] Nein für den Bot. duel.js importiert weder decide.js noch lookahead noch advisor. Strategie-nahe Logik gibt es nur als Lehrer für MICH (nicht den Bot): `teach()` und `compareCombo()` stehen in duel-core.js:253-303 (Faustregeln "Tödlicher Schaden", "Normalbeschwörung nicht genutzt", Treeborn-Frog-Sonderfall Z. 276), nicht in duel.js. duel.js:297 enthält nur Beschreibungstext des Bots. Platzierung des Lehrers in der Engine-Datei ist ein Schönheitsfehler, kein Verstoß.

## 3. Probleme

1. Der Hook-Vertrag verlangt keine Sicht-Beschränkung; jedes neue Modul kann g.view()[me].hand lesen (siehe 2.3). Schutz nur durch Audit (audit-leak.mjs).
2. lookahead.js:63 Fallback auf echten Code (Randfall, Restpool leer). Wegen CLAUDE.md "Bot rechnet nie mit meinen echten verdeckten Karten" prüfenswert.
3. Hook-Aufruf nur im Bot-Prompt der Hauptschleife; entschieden werden vom Advisor nur die erste Hauptphasen-Aktion je Zug und Kettenfenster (index.js:24-33, probe.js-Kopfzeile "Grenze"). Alle späteren Aktionen, Kampf (BATTLECMD, Angriffsziel), Positions-/Karten-/Summen-/Tributfragen entscheidet weiterhin decide.js/botAnswer.
4. Tests von decide.js nur indirekt; keine eigene decide.test.mjs. Änderungen an botPlay haben nur Spielfälle als Netz.
5. selfplay-Replay kennt lookahead/advisor nicht (selfplay.mjs:40, 58): Aufzeichnung mit Advisor-Bot wäre nicht wiedergebbar. Heute nutzt selfplay nur den Legacy-Bot.
6. Probewelten sind teuer: Kosten ca. Kandidaten x Welten Duelle je Entscheidung; Messwerte in docs/AUDIT_REPORT.md [Offen, nicht gelesen].

## 4. Verbesserungsvorschläge

### Erster Implementierungsschnitt (klein, rückgängig, Legacy bleibt)

Ziel: ein eigenständiges Entscheidungsmodul als dritte Hook-Variante, ohne Änderung an duel-core.js.

Neu:
- `js/policy/observe.js`: `observe(g, opts) -> obs`. Baut aus `sanitize` (probe.js:24, wiederverwenden, nicht kopieren) plus öffentlichen Feldern: `{ view, lp, turn, phase, active, me, bot, chainBy, attackBy, deckCounts, ownHand }`. Nichts aus g.log/g.events. Exportiert zusätzlich `HIDDEN_GUARD`: Proxy-freie Variante reicht (Objekt mit Platzhaltern).
- `js/policy/index.js`: `policyHook(opts, policy) -> (m, g) => Antwort | undefined`. Signatur wie advisorHook (index.js:18). Ruft `policy(obs, m, opts.table)`; Rückgabe `undefined` heißt Fallback auf Legacy-Bot. Entscheidung je Prompt-Typ (anfangs nur SELECT_IDLECMD Main 1 und SELECT_BATTLECMD); Merker `g.policyLog` wie advisorLog, damit Brücke und Audit es anzeigen können.
- `js/policy/rules.js` (erste Policy): deterministische Regeln, z. B. "tödlicher Schaden zuerst" und Angriffsreihenfolge, verwendet `candidates(m, table)` aus probe.js:36 und `features` aus decide.js:154 als Bausteine. Keine neuen Datenformate.
- Tests: `js/policy/policy.test.mjs` im Stil der anderen (assert-Skript, endet mit "all checks passed"): (a) obs enthält keine echten verdeckten Gegnercodes (gegen g.view() vergleichen), (b) `policyHook` gibt für leeres Ergebnis `undefined` und der Legacy-Bot spielt weiter, (c) volles Duell mit Seed: legal (`g.errors` leer), zweimal gespielt identische `g.log` (Determinismus), (d) Fälle der CLAUDE.md-Regel "Engine-Änderung zuerst als Fall" entfallen, da duel-core.js nicht geändert wird.

Geändert (je wenige Zeilen):
- `scripts/duel-server.mjs:195-198`: ein weiterer Schalter `policy: true` im Muster von advisor, gegenseitig ausschließend. Zustand erhält optional `policy: g.policyLog?.splice(0) ?? []` (rückwärtskompatibel).
- `scripts/bot-eval.mjs:42`: Variante `policy` durchreichen. `scripts/bot-audit.mjs` und `audit-leak.mjs:69-70` bekommen eine Zeile für die neue Variante.

Messung: `node --no-warnings scripts/bot-eval.mjs 100 policy` gegen `''` und `advisor`, gleiche Seeds (1000 + i*7, bot-eval.mjs:63). Dann `scripts/audit-leak.mjs` (Gegenprobe muss durchfallen) und `scripts/audit-referee.mjs`. Rückgängig: neuen Ordner und die drei Schalter-Zeilen entfernen; `data/bot-baseline.json` und Tag `bot-baseline` bleiben Vergleichsbasis.

### Weitere Vorschläge
- decide.js eine direkte Test-Datei geben (mainCandidates, botPlay-Zweige), bevor der Legacy-Bot als Rückfall für neue Policies verlassen wird.
- lookahead.js:63 Fallback prüfen (statt `?? c.code` den Dummy aus sanitize nehmen); mit Lookahead-Variante in audit-leak aufnehmen.
- selfplay um `lookahead`/`advisor`/`policy`-Feld im Datensatz erweitern, sonst sind Aufzeichnungen nicht wiedergebbar.
- seededRandom: volle 128 Bit mischen statt 32 Bit XOR (nur wenn Kollisionen messbar stören; ändert alle bestehenden Seeds, also gegen Replays von localStorage `duelLines` abwägen).

## 5. Technische Abhängigkeiten

- Alle Bot-Module hängen von duel-core.js-Exporten (newGame, botAnswer, seededRandom, Konstanten) ab. decide.js importiert direkt aus vendor/ocgcore/index.js (Z. 3), duel-core.js importiert decide.js (Z. 5): zyklische Nähe, aber ohne Kreis (decide importiert duel-core nicht).
- lookahead.js importiert decide.js und guess.js; advisor/probe.js und chain.js importieren lookahead.js (snapshot) und decide.js (botPlay); index.js importiert decide.js (mainCandidates).
- guess.js importiert js/calc.js.
- Daten: data/advisor-weights.json, data/set-tendencies.json (Brücke), data/core-cards.json, data/core-scripts.json, data/decks.json.
- Laufzeit: Node, WASM-Engine vendor/ocgcore, keine weiteren Pakete.

## 6. Unsicherheiten

- [Offen] Ob audit-leak.mjs Lookahead abdeckt; potential.js/resources.js, ADVISOR.md, AUDIT_REPORT.md nicht gelesen.
- [Offen] Ob `ctx.potential` (potentialOf, "gemerkt") über Spiele hinweg Zustand hält und Replays beeinflusst.
- [Hypothese] Fester Engine-Seed [1,1,1,1] in Rollouts verzerrt Karten mit Zufallseffekt (Münzwurf), im Edison-Pool selten.
- [Hypothese] 'frames: true' (duel-core.js:210) ruft g.view() je Bot-Prompt; ein neues Modul sollte das nicht zusätzlich verdoppeln.
- Rückgabe von `duel-core.test.mjs` zeigt nur das Schlussergebnis "all checks passed"; Detailabdeckung je Funktion nicht gemessen (kein Coverage-Werkzeug im Repo).

## 7. Konkrete Tests

Bereits grün (ausgeführt): duel-core.test.mjs, advisor/{chain,dimensions,index,potential,probe,resources}.test.mjs.

Für den ersten Schnitt neu:
1. policy.test.mjs / Beobachtung: `observe(g)` enthält für Gegnerhand und verdeckte Karten nur den Platzhalter (`deepEqual` gegen sanitize-Erwartung), LP/Zug/Phase korrekt.
2. policy.test.mjs / Fallback: Policy gibt `undefined` zurück, dann entspricht das Ergebnis (g.log) einem Duell ohne Hook, Seed [5n,6n,7n,8n] (wie index.test.mjs:34).
3. policy.test.mjs / Legalität und Determinismus: 3 Seeds, je zweimal, gleiche `g.log`, `g.errors` leer, bis Zug 5.
4. Leak-Gegenprobe: audit-leak.mjs um Variante `policy` erweitern; Test in bot-audit.test.mjs-Stil: "Verdeckte Information, policy" ok.
5. Brücke: duel-server.test.mjs-Fall `POST /new {policy:true}` liefert 200, schließt sich mit lookahead/advisor aus (400), Zustand enthält `policy`-Feld.
6. Stärke: bot-eval.mjs 100 Partien `policy` vs `''` vs `advisor`, Wilson-Intervall wie bot-audit.mjs.
