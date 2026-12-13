# Agent 3: Entscheidungsarchitektur (Phase 1, nur Analyse)

Legende: [Fakt] = im Code gelesen oder gemessen, [Hypothese] = begründete Annahme, [Offen] = Messung fehlt.
Keine Datei im Repo wurde geändert. Messskripte: `measure.mjs`, `split.mjs`, `par.mjs` in diesem Ordner.
Messumgebung: Node 22.23, 4 Kerne, Decks blackwing/frogOtk/jinzoOtk/gigavise.

## 1. Untersuchte Dateien und Quellen

CLAUDE.md, docs/PROJECT_ARCHITECTURE.md, DEVELOPMENT_ROADMAP.md, ADVISOR.md, AUDIT_REPORT.md (13.11.2026);
js/duel-core.js, decide.js, guess.js, lookahead.js, js/advisor/{index,probe,chain,dimensions,resources,potential}.js;
scripts/duel-server.mjs, selfplay.mjs, bot-eval.mjs, advisor-eval.mjs, audit-leak.mjs, bot-audit.mjs (Kopf), guess-eval.mjs (Kopf);
data/advisor-weights.json, data/set-tendencies.json; vendor/ocgcore/index.js (nur exportierte Namen).

## 2. Festgestellte Fakten

### 2.1 Entscheidungsweg heute

- [Fakt] Einstieg ist `run()` in duel-core.js:197. Fragt die Engine den Bot (`last.player === BOT`, :207), läuft
  `lib.duelSetResponse(h, opts.botHook?.(last, g) || (opts.botPlays && botPlay(last, table, g)) || botAnswer(last, table, g))` (:212).
  Reihenfolge: Hook (Lookahead oder Advisor) -> Faustregeln `botPlay` (decide.js:101) -> passiver Fallback `botAnswer` (duel-core.js:340).
- [Fakt] Vor jeder Bot-Frage wird `features(last, table, g, g.bot)` berechnet und nur in `g.features` abgelegt (:211). Es entscheidet nichts,
  kostet aber je Bot-Frage ein `g.view()` (decide.js:155).
- [Fakt] Beobachtung = `g.view()` (duel-core.js:230-240): beide Seiten komplett (Hand, Feld, Friedhof, Extra Deck mit Codes), Abfrage-Flags
  `CODE|POSITION|ATTACK|DEFENSE`, Deck nur als Anzahl. Die Sicht ist NICHT gefiltert, auch der Gegnerhand-Code ist enthalten.
  Dazu die offene Frage `g.prompt` (Engine-Nachricht `m`) und flüchtige Merker: `g.chainBy`, `g.chainCode`, `g.chainSize`, `g.attackBy`,
  `g.attackInfo`, `g.botActs`, `g.botAtk`, `g.active`, `g.phase`, `g.turn`, `g.lp` (duel-core.js:130-150).
- [Fakt] Vom Bot genutzte Felder (decide.js): `view[g.me].mz` (Positionen, ATK/DEF offener Monster, :102-103,114), `sideOf` (:61-65: Anzahl Karten,
  Backrow, offene/starke Monster), `foe.st` verdeckte Anzahl (:159), `g.lp`, `g.chainBy/attackBy` (:26), `m.attacks/summons/...`.
  Verdeckte Gegnermonster zählen pauschal 1500 (`FACEDOWN_GUESS`, :6, :114, :160). Die Gegnerhand (`theirs.hand`) wird in decide.js nirgends gelesen.
- [Fakt] Der Gegner wird in Probewelten durch `mirror = Object.assign(Object.create(g), {bot: g.me, me: g.bot})` mit denselben Faustregeln gespielt
  (lookahead.js:304, probe.js:111, chain.js:181). Das ist das einzige "Gegnermodell": Spiegel des eigenen Bots.

### 2.2 Verdeckte Information und audit-leak.mjs

- [Fakt] Sichergestellt wird nur durch Disziplin plus Prüfung, nicht durch Typ/Schnittstelle: `g.view()` liefert alles; der Advisor ruft vorher
  `sanitize()` (probe.js:68-77: Gegnerhand, verdeckte Karten, Extra Deck werden zu Platzhaltern). Lookahead (lookahead.js:325) und
  `botPlay` bekommen die rohe Sicht.
- [Fakt] Prüfverfahren (audit-leak.mjs:1-3, 45-66): echte Stellung am Zug des Bots (`position`, nur Zug 2, :35), daraus zwei Welten
  mit gleichem öffentlichen Brett und verschieden gezogenen verdeckten Gegnerkarten (`worlds`, :60-65, Bot-Seite identisch kopiert, `differ` prüft
  Unterschied). `decision` (:45) lässt den Bot in beiden Welten entscheiden; Antworten müssen gleich sein. Gegenprobe (:72) liest die
  Gegnerhand und muss durchfallen. Stand 13.11.: 40/40 gleich (alt, Advisor), Gegenprobe 40/40 verschieden (AUDIT_REPORT.md).
- [Fakt] Lücken des Tests: (a) nur die erste Hauptphasen-Entscheidung in Zug 2 (`game.turn !== 2`, :49); Battle-, Ketten-, Kartenwahl-Fragen und spätere
  Züge werden nicht geprüft. (b) Nur Hand/Deck/verdeckte Karten werden variiert; Extra Deck und Decklist sind in beiden Welten gleich.
  (c) Der Test zeigt Unabhängigkeit von der Stichprobe, nicht von Informationen, die in beiden Welten gleich "leaken".
- [Fakt] Strukturelle Annahme: Der Bot kennt die komplette Decklist des Gegners inklusive Extra Deck (`opts.me.main` in lookahead.js:254/265,
  probe.js:133; `sanitize` setzt das echte `opts.me.extra` ein, probe.js:75). Das ist beabsichtigt (Restpool-Schätzung, guess.js:7), aber gegen
  einen Menschen nicht gegeben. [Hypothese] Für "starke KI" ist Deck-Inferenz aus offenen Karten + Archetyp der realistische Ersatz.
- [Fakt] Mögliche echte Lücke: lookahead.js:274 `hidden[zone].pop() ?? c.code`. Ist der gezogene Pool kleiner als die Zahl verdeckter Karten
  (Gewicht 0 für falschen Typ, :266-267), fällt es auf den echten Code `c.code` der Rohsicht zurück. Im Advisor-Pfad ist `c.code` schon der Platzhalter,
  im Lookahead-Pfad (Rohsicht) wäre es echte Information. [Offen] Häufigkeit nicht gemessen.

### 2.3 Bausteine: was existiert, wo, wie gut

| Baustein | Stand | Ort |
|---|---|---|
| State Representation | Nur `g.view()`-Arrays + g-Merker, kein eigener Typ; Advisor hat `sideState`/`observe` (Gegner verdeckt = `{down:true}`) | duel-core.js:230; resources.js:254-265 |
| Observation Model | Teilweise: `observe()` (Beobachtung des Bots), `sanitize()`, `knowledge()` (bekannt/vermutet/unbekannt, nur Log) | resources.js:265,307; probe.js:68 |
| Legal Action Evaluation | Engine liefert `g.prompt`; Hauptphase: `candidates(m)` (probe.js:80), `mainCandidates` (decide.js:68, nach Faustregel-Filter). Allgemeine Aufzählung aller Fragetypen existiert nur in `describe(p)` der Brücke (duel-server.mjs:79) und in `botAnswer` | s. Spalte |
| Feature Extraction | `features()` (decide.js:154): boardGain, handCost, damage, risk je legaler Aktion; nur Hauptphase/Kampf | decide.js:154-181 |
| Action Scoring | decide.js `score()` (:39): Kategorien dominieren (kind 500..4000, Board 0,1*ATK <=280, Risiko 10*n <=30), also faktisch feste Reihenfolge; Advisor `combine()` (dimensions.js:227) | |
| Softmax | `pickSoftmax` (decide.js:44) nur im Test (duel-core.test.mjs:174-176), nirgends im Bot aufgerufen [Fakt, bestätigt per Grep] | |
| Duel Memory | Nicht vorhanden. Nur Turn-Merker (`botActs`, `advisorTurn`, `lookTurn`); `g.events`/`g.log` sind für UI da, nicht als Eingabe | |
| Opponent Modeling | Statisch: Decklist-Restpool (guess.js:7) + Setz-Tendenzen (data/set-tendencies.json, nur für verdeckte Monster, lookahead.js:266) + Spiegelbot. Kein Lernen in der Partie | |
| Multi-Step Planning | Lookahead: 3 Kandidaten x 4 Welten, Spiel bis Zug 4 (lookahead.js:223-224); Advisor: nur die ERSTE Hauptphasen-Aktion je Zug (index.js:32-33), Ketten Länge 1. Danach Faustregeln | |
| Player Profiles | Nicht vorhanden (Grep ohne Treffer). Gewichte als Daten: advisor-weights.json | |
| Bewertungsfunktion Lookahead | `value()` (lookahead.js:284): LP-Differenz + ATK-Differenz + 300*Kartenzahl-Differenz, Gewinn = +-1e6 | |

### 2.4 Abbildung der fünf Merkmale

| Merkmal | decide.js | lookahead.js | advisor | Lücke |
|---|---|---|---|---|
| Board | `boardGain` = ATK der Beschwörung (:166), `sideOf` | ATK-Summe offener Angreifer (:287) | `tempo` = ATK-Summe offener Angriffsmonster (dimensions.js:199,210) | DEF/Positionen, Kartenwert, Schutz fehlen |
| Resources | `handCost` (:166) | 300*(Hand+Feld) (:288) | `raw` (Pool Hand+Feld, resources.js:276), `quality`, `graveyard` | Deck/Extra-Ressourcen, Once-per-turn-Optionen |
| Damage | `damage` nur Angriff (:176) | LP-Differenz (:289) | KEINE Dimension (sideState hat kein LP, resources.js:254) | Lethal-Planung außer Faustregel |
| Future Value | fehlt | implizit durch Spiel bis Zug 4 | `potential`/`waste` (dimensions.js:229-235, potential.js) | echter Mehrzug-Wert, Gegner-Antwort |
| Risk | `risk` = Anzahl verdeckter Gegner-Backrow (:159) | nur indirekt | `spread` (Std. der Probewelten, probe.js:125) nur im Log, NICHT im Gesamtwert (combine, dimensions.js:227-236) | s. u. |

Trennung Risiko vs. Informationsunsicherheit [Fakt/Hypothese]: `risk` in decide.js zählt verdeckte Gegnerkarten = Informationsunsicherheit (öffentliche Anzahl, Identität
unbekannt), nicht Varianz des Ausgangs. `spread` im Advisor ist die Streuung über gezogene Verdeckte-Karten-Welten (probe.js:136-140) bei festem Engine-Seed
`[1n,1n,1n,1n]` (probe.js:110), also ebenfalls Informationsunsicherheit. Echte Ergebnisvarianz (Münz-/Würfeleffekte, Zielwahl des Gegners) wird nicht gemessen,
weil der Engine-Seed fixiert ist und der Gegner deterministisch als Spiegelbot spielt. [Hypothese] Edison hat wenig Zufallseffekte; die relevante Varianz ist
die Reaktion des Gegners (Gegner-Policy-Unsicherheit), die das Modell ebenfalls nicht abbildet.

### 2.5 Gemessene Kosten (Messskripte oben)

| Messung | Ergebnis (Median, n=20) |
|---|---|
| Frisches Duell aus Decks bis erste Frage | 21-22 ms (blackwing/frogOtk 21,8; jinzoOtk/gigavise 20,9) |
| Davon `loadScript` constant.lua + utility.lua | 15,7 ms; Karten anlegen 5,7 ms; createDuel 0,2 ms; destroy 0,6 ms |
| `snapshot()` (Probewelt-Stellung bauen) | 0,3 ms |
| `newGame({start})` bis erste Frage (Stellung, Zug 1) | 21,5 ms (p90 30,5) |
| `g.view()` | 0,1 ms |
| Probepartie bis stopTurn 3 / 4 (beide Seiten Faustregeln) | 26,3 ms / 34,3 ms (p90 34,5 / 44,5) |
| `branch()` = 1 Probewelt, 1 Aktion (probe.js:93) | 22,6 ms (n=110, p90 25,8) |
| Kandidaten pro Hauptphasen-Stellung (12 Stellungen, Zug 2) | 7-12 |
| Advisor-Entscheidung (Hauptphase, worlds=4, ohne Ketten, ohne Kaltstart-Potenzial) | median 1,10 s, min 0,70 s, max 1,71 s (n=8) |
| Lookahead-Entscheidung (3 Kandidaten x 4 Welten, bis Zug 4) | median 0,36 s (n=8) |
| Durchsatz Probestarts 1 / 2 / 4 Worker (worker_threads) | 45 / 84 / 129 Starts/s |

- [Fakt] Die Engine bietet keinen Fork/Snapshot (exportierte Namen in vendor/ocgcore/index.js: createDuel, destroyDuel, duelNewCard, duelProcess,
  duelSetResponse, duelGetMessage, duelQuery*, loadScript, startDuel). Jede Probewelt = neues Duell; die Kosten sind fix ca. 20 ms und
  wachsen mit der gespielten Länge nur wenig (Zug 1 -> Zug 4: +13 ms).
- [Fakt] Konsistenz: 9 Kandidaten x 4 Welten x 22,6 ms = 0,81 s, gemessen 1,1 s. Advisor-Partie laut Audit Median 5,4 s / p95 20,4 s (alt 0,2 / 0,5 s).
- [Hypothese] Der Fixanteil (Lua-Prelude 15,7 ms) liegt in der Engine; ohne Engine-Änderung (z. B. Bytecode-Cache oder vorgeladenes Lua) nicht senkbar.
  Messung fehlt, ob ocgcore-wasm das zulässt [Offen].

## 3. Probleme

1. Keine Typgrenze zwischen Wahrheit und Beobachtung: `g.view()` ist ungefiltert, der Schutz hängt an Disziplin und einem Test mit enger Abdeckung (2.2).
2. Entscheidungsqualität unbelegt gegen Gleichwertige: Stärkemessung nur gegen Zufallsspieler, der nie "Zug beenden" wählt (AUDIT_REPORT: 14-16 abgebrochene Partien);
   in 2 von 3 Paarungen "nicht unterscheidbar", gigavise-gegen-jinzoOtk 6/50 -> 29/50. Schwache Basis, sagt wenig über starkes Spiel.
3. Advisor entscheidet nur die erste Hauptphasen-Aktion je Zug (index.js:32-33) und Ketten der Länge 1; spätere Aktionen, Kampf, Zielwahl und Mengen laufen über Faustregeln (ADVISOR.md "Grenzen").
4. Advisor bewertet keinen Schaden/LP (resources.js:254 ohne LP), also Lethal- und Race-Entscheidungen liegen vollständig bei Faustregeln.
5. Gesamtwert enthält keine Unsicherheit: `spread` wird geloggt, aber nicht verrechnet (dimensions.js:227-236).
6. Keine Duell-Gedächtnis-/Gegnermodell-Eingabe: Der Bot nutzt weder bisher gespielte noch passierte Dinge des Gegners (z. B. nicht-aktivierte Fallen). Verdeckte Karten werden nur aus Restpool + statischer Tendenz geschätzt.
7. Hooks schließen sich aus (server: duel-server.mjs:196; index.js:2). Eine Kombination Advisor + Lookahead ist nicht vorgesehen.
8. Softmax/Profile sind Platzhalter: `pickSoftmax` ungenutzt, Temperatur 0, keine Profile, keine Auswahlwahrscheinlichkeiten im Log (PROJECT_ARCHITECTURE.md "Fehlt").
9. Probewelt-Fehler: fester Engine-Seed, Gegner = Spiegelbot, keine Zähler/Once-per-turn-Marken (lookahead.js:12-13, ADVISOR.md). Systematische Verzerrung bei Karten mit Zählern.
10. Hartkodierter Namensbezug in der Heuristik (SPELL_WHEN, CHAIN_WHEN decide.js:12-27, Treeborn-Hinweis duel-core.js:276) ist nicht generisch für beliebige Decks (Roadmap-Punkt 1 in CLAUDE.md).

## 4. Verbesserungsvorschläge

Bewertung der Suchverfahren mit DIESER Engine (Kosten je Probewelt c = 22-34 ms, kein Fork, 4 Worker = 129 Starts/s):

| Verfahren | Machbarkeit | Begründung (Messung) |
|---|---|---|
| Regelbasierte Heuristik (heute) | gut, 0,2 s/Partie | Reihenfolge fest, keine Situationsanpassung. Behalten als Kandidatenfilter und Fallback. |
| Hybrid: Heuristik filtert Top-K, Engine misst (Advisor/Lookahead) | **empfohlen als Basis** | Läuft bereits, 0,4-1,1 s je Entscheidung. Ausbau auf mehrere Aktionen je Zug ist die kleinste Lücke. |
| Beam Search über eigene Hauptphasen-Züge | machbar, wenn parallel | Knoten = neues Duell mit Replay des Präfixes. Tiefe 4, Breite 3, ca. 9 Kandidaten: ca. 108 Starts x 25 ms = 2,7 s je Welt; 4 Welten ca. 11 s einkernig, ca. 3,5 s mit 4 Workern. Nur sinnvoll mit Kandidatenfilter und Zeitbudget. [Offen] Budget je Zug nicht festgelegt. |
| Begrenzte Minimax-Suche (Gegnerzug) | nur 1 Gegnerzug sinnvoll | Gegner antwortet in Probewelt mit Spiegelbot; echte Minimax bräuchte Gegnerkandidaten (Faktor ca. 9 mehr). Mit Hidden-Hand-Sampling ist es Expectimax, Kosten x Welten. Nicht zuerst. |
| Monte-Carlo-Rollouts (zufällig/Faustregel bis Partieende) | machbar zur Wertschätzung | Zug-4-Rollout 34 ms; ca. 100/s auf 4 Kernen. Für 10 Aktionen x 30 Welten = 300 Rollouts = 3 s. Rauschen unbekannt [Offen]. |
| MCTS / ISMCTS | nicht jetzt | Braucht tausende Iterationen je Entscheidung (Faustwert, nicht gemessen); bei 100 Rollouts/s nicht innerhalb vertretbarer Zeit, kein Fork, Zustandsreplay je Knoten. |

Konkrete Schritte (nach Aufwand/Nutzen):
1. Beobachtungsgrenze erzwingen: `observe(g)` als einzige Eingabe der Policy (Typ `Observation`), `g`/`opts.me` dem Policy-Code nicht übergeben. Macht audit-leak strukturell statt stichprobenartig.
2. audit-leak erweitern: alle Entscheidungstypen und mehrere Züge (Battle, Kette, Kartenwahl), Variation von Extra Deck/Decklist, Prüfung des Fallbacks `?? c.code` (lookahead.js:274).
3. Advisor-Mehrschrittigkeit: statt "erste Aktion" nach jeder Aktion neu bewerten, mit Replay der bereits gespielten Aktionen des Zuges in der Probewelt (behebt die dokumentierte Grenze, Kosten +ca. 5 ms je Probewelt) [Hypothese].
4. LP/Schaden und Unsicherheit in `combine`: `spread` als Abzug (Risikoaversion je Profil), `damage` als Dimension (LP aus `observe`).
5. Duel Memory als reiner Zustand aus `g.events` (Gegner passte bei 2+ gesetzten Karten usw.), als Eingabe für `faceDownOdds`-Gewichte.
6. Softmax: erst bei Profilen. Sinnvoll für Spielstil/Varianz, nicht für Stärke; Log mit Wahrscheinlichkeiten (reproduzierbar mit Seed).
7. Parallelisierung der Probewelten mit `worker_threads` (gemessen 2,9x bei 4 Workern) vor jeder Erhöhung der Weltenzahl.

### Zielschnittstelle KI <-> Engine (Entwurf, keine Änderung)

```
Policy = { name, version, profile }       // profile = Daten (Gewichte, Temperatur, Risiko-Aversion, Zeitbudget)
decide(input) -> { response, trace }

input = {
  moduleVersion: "advisor@x.y.z+weights-hash",      // Pflichtfeld im Log
  seed: BigInt[4],                                  // abgeleitet: opts.seed + g.turn + Entscheidungszähler
  obs: Observation,                                 // aus observe(g): eigene Seite voll, Gegner nur öffentlich (Anzahlen, offene Karten, GY, Banished), LP, Phase, Zug, Kettenzustand
  memory: DuelMemory,                               // aus g.events abgeleitet (öffentliche Ereignisse des Gegners)
  deckBelief: { section, seenNames }                // Decklist-Annahme als Daten (nicht opts.me)
  legal: LegalAction[],                             // aus g.prompt: { id, kind, label, response }; Hauptphase aus candidates(), sonst aus describe()
  budget: { ms, worlds }
}
trace = { kind, legalCount, scored: [{id, features, score, p}], chosen, fallback, worlds, spread, timeMs }
```

Kompatibel mit dem Bestand: `botHook = (m, g) => policyHook(policy, opts)(m, g)` baut `input` aus `m`/`g`, ruft `decide` und gibt `response` zurück
oder `undefined` für den Rückfall `botPlay`/`botAnswer` (duel-core.js:212). `trace` ginge in `g.advisorLog`/`g.botLog` (Brücke: `state.decisions`, `state.advisor`,
duel-server.mjs:176-177). Mehrere Policies (Advisor, Lookahead) laufen als Kette `hooks.find(h => h(m,g) !== undefined)`, statt sich auszuschließen.
`legal` muss aus der Engine-Frage stammen (Regel "Engine ist einzige Quelle legaler Aktionen", PROJECT_ARCHITECTURE.md Frage 3).

## 5. Technische Abhängigkeiten

- Probewelten brauchen `newGame(opts.start)` (duel-core.js:117) und `opts.me/bot/lib/table/scripts` (Zugriff auf echte Decklisten, siehe Problem 1).
- Kein Engine-Fork: jede Suche ist replay-basiert. Tiefe und Breite sind direkt durch ca. 22-34 ms je Start begrenzt.
- `worker_threads`: jeder Worker braucht eigenen WASM-Kern (`createCore`) und die 815 KB `core-scripts.json`; Init ca. 42-75 ms je Worker (gemessen, `par.mjs`).
- `data/advisor-weights.json`, `data/set-tendencies.json`, `data/bot-baseline.json` (Vergleichsbasis, Tag `bot-baseline`).
- Edison-Skriptabweichungen (CLAUDE.md: Brionac, Goyo) wirken auf Messwerte der Probewelten, nicht auf die Heuristik.

## 6. Unsicherheiten

- [Offen] Zeitbudget je Zug (Mensch wartet? Selfplay-Durchsatz?). Ohne Budget ist Beam/MC-Dimensionierung beliebig.
- [Offen] Rauschen der Advisor-Entscheidung: Stimmt die Wahl bei worlds=4 mit worlds=16 überein? Nicht gemessen (8 Entscheidungsmessungen für die Zeit, keine zur Stabilität).
- [Offen] Stärke gegen einen echten Gegner: alle Zahlen sind gegen Zufall (Audit-Grenzen).
- [Offen] Häufigkeit des Fallbacks lookahead.js:274; Anteil der Stellungen mit Zählern/Once-per-turn, die in Probewelten falsch laufen.
- [Offen] Ob ocgcore-wasm Lua-Prelude-Caching erlaubt (Fixkosten 15,7 ms).
- [Hypothese] Zeitgewinn bei Beam durch Prune auf Top-K aus `mainCandidates`: wird erst durch Messung der Kandidatentrefferquote bestätigt.
- Stichproben: Entscheidungs-Zeit n=8, 12 Stellungen nur Zug 2 (frühe Partie, kleine Bretter); spätere Züge sind vermutlich teurer (mehr Kandidaten).

## 7. Konkrete Tests

1. Beobachtungsvertrag: Test, dass `decide(obs, ...)` für zwei Zustände mit gleicher `obs` und verschiedenen echten Verdeckten dieselbe `trace` liefert, für ALLE Fragetypen (IDLE, BATTLE, CHAIN, CARD, SUM, POSITION), nicht nur Zug-2-Main (Erweiterung `audit-leak.mjs`).
2. Gegenprobe erweitern: Policies, die Extra Deck, Deckreihenfolge, verdeckte Fallen lesen, müssen jeweils durchfallen.
3. Fallback `lookahead.js:274`: Stellung mit mehr verdeckten Monstern als Pool-Monstern konstruieren, prüfen, dass `c.code` nie in die Probewelt gelangt.
4. Stabilität: `worlds` in {2,4,8,16} auf 40 Stellungen, Übereinstimmung der gewählten Aktion mit worlds=32 messen (Kosten/Nutzen der Weltenzahl).
5. Kosten je Entscheidung nach Zugnummer (2, 4, 6, 8) und Deck-Paar: Median/p95, Kandidatenzahl; entscheidet über Beam-Tiefe.
6. Beam-Prototyp (außerhalb des Repos) mit Tiefe 2-3 gegen aktuellen Advisor, gleiche Seeds, Gegner = alter Bot (nicht Zufall), Wilson-Intervall + Vorzeichentest wie bot-audit.mjs; Metrik Siege und Kartenvorteil Zug 7.
7. Determinismus: gleicher Seed + gleiche Profile + gleiche Modulversion = gleiche Partie (3/3 laut Audit; auf 20 Partien mit Worker-Parallelität prüfen, da Reihenfolge der Ergebnisse nicht die Entscheidung beeinflussen darf).
8. Worker-Skalierung: Gesamtdurchsatz 1/2/4 Worker mit echten Branches (nicht nur `newGame`), um die gemessenen 129 Starts/s zu bestätigen.
