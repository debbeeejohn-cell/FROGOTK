# Review A1 (Wissensbasis-Schema) und A2 (10 Regeltests) durch Agent 7

## Bestätigt

- [Fakt] `data/line-catalog.json` existiert (beginnt mit `{"lines":[{"id":"open-8k-3des","family",...,"steps":[...]}]}`), ebenso `data/open-8k-3des.json`. A1 verweist zu Recht darauf (agent1 Z. 39, 102).
- [Fakt] Ein policyHook kann das Schema lesen. Der Hook wird für JEDE Bot-Frage aufgerufen (`js/duel-core.js:212`), nicht nur für Hauptphase. Er kann also Suchziel (SELECT_CARD), Material (SELECT_SUM/SELECT_UNSELECT_CARD), Tribut (SELECT_TRIBUTE), Position (SELECT_POSITION) und Option (SELECT_OPTION) beantworten, die heute `botAnswer` mit "erste Option" erledigt (`duel-core.js:350-365`). Dafür ist keine Engine-Änderung nötig. `m.selects[i].code` liefert die Kandidaten, Antwortformen stehen in `botAnswer`.
- [Fakt] Alle 12 geprüften Karten aus A2 haben Skript und Kartendaten (Kalut, Gorz, Battle Fader, Ryko, Dupe Frog, Substitoad, Treeborn, Caius, Black Whirlwind, Blizzard, Goyo, Fishborg: je `cNNN.lua` in `core-scripts.json` und Zeile in `core-cards.json`). "Fehlende Skripte" ist kein Hindernis.

## Widerspruch oder Fehler

1. [Fakt] A1 4.1 nimmt an, der Bot wisse, WARUM eine Auswahlfrage kommt (`priorities.searchTargets`, `discardCost`, `removal`). Der Bot bekommt aber keinen Hinweistext: `g.hint` wird nur für meine Seite gesetzt (`duel-core.js:129`, `m.player === ME`). Der Hook sieht nur `m.selects`, deren Orte (Deck/Friedhof/Feld) und `g.chainCode`/`g.chainBy`. Suchziel (Quelle Deck) lässt sich meist erkennen, Kosten gegen Ziel nicht sicher. Fix wäre eine 1-Zeilen-Änderung (Hinweis auch für den Bot merken) in `duel-core.js:129`, also eine Engine-Datei-Änderung mit Testfall zuerst (CLAUDE.md).
2. [Fakt] Felder wie `"if": "hand.has(Mirror Force)"`, `"when": "foe.backrow>=2"` sind Ausdrücke in Strings. Dafür gibt es keinen Interpreter im Repo, ein Parser widerspricht "schlank, keine Abstraktion". Nutzbar ist nur ein festes Vokabular (wenige benannte Bedingungen als JS-Funktionen, vgl. `SPELL_WHEN`/`CHAIN_WHEN` in `decide.js:12-27`).
3. [Fakt] `threats[].respect` und `matchups` brauchen Gegnerwissen. Erlaubt ist nur Restpool aus Decklist (`js/guess.js`, `unseenPool`); die Sicht muss über `sanitize` (`probe.js:24`) laufen, sonst Leck.
4. [Fakt] Laden: Hook läuft in Node und im Browser (duel.js nutzt kein `fs`). Das Schema muss per Parameter in `policyHook(opts, plan)` übergeben werden, wie `weights` beim Advisor (`index.js:18`), nicht per `fs` im Modul.
5. [Fakt] A2 Test 5a/5b gibt es schon (`duel-core.test.mjs:102-125`), nur 5c (Effektzerstörung) ist neu. A2 Test 2 enthält abgebrochenen Text ("halbem... gemäß Skript Wert ev"); nicht umsetzbar, bis neu formuliert.

## Fehlt

- Nutzbare Trennung Plan-Daten (JSON) und Plan-Ausführung (Funktionen). A1 liefert nur das Datenformat.
- Test-Fall-Reihenfolge nach CLAUDE.md fehlt in A1 für Hint-Änderung.

## Umsetzbarkeit der 10 Tests von A2 (Muster `start({hand, preset, botPlays, seed})`, Zeilen 22-26, 75-125; ganze Stellungen über `start: {lp, cards}` wie `duel-core.test.mjs:259`)

Direkt umsetzbar:
- 5c Dupe Frog durch Effekt zerstört (Stellung per `start.cards`, Zerstörer als Handkarte).
- 6 Substitoad (Muster Z. 105-117 vorhanden, volle Zonen über `start.cards`).
- 8 Caius (Tributbeschwörung mit `SELECT_TRIBUTE`, Gegner-DARK-Monster per `preset.monsters`).
- 4 Ryko (Flip, SELECT_EFFECTYN/YESNO, GY-Zählung wie `summonSwapFrog`).
- 7 Treeborn (mehrere Züge mit passivem Bot; `teach` kennt den Fall schon, `duel-core.js:276`).
- 1 Kalut, 3 Battle Fader, 2 Gorz: umsetzbar, brauchen `botPlays: true` plus `askAllChains: true` (damit das Kettenfenster erscheint, `duel-core.js:192`) und eine Stellung aus `start.cards`. Aufwand höher, Erwartungswerte aus dem Skript ablesen.

Nicht direkt: 9 (Blizzard-Revive) und 10 (Goyo/Fishborg): "Erwartung gemäß Quelle klären" ist keine Zusicherung; zuerst Sollwert festlegen (Edison-Regel oder Skript), erst dann testen. Ob das Skript Edison-genau ist, steht in CLAUDE.md (Abweichungen Brionac, Goyo).

## Auswirkung auf den Plan

- Der erste Schnitt (policyHook, Rückfall) bleibt ohne Engine-Änderung machbar; Auswahlfragen können in Schnitt 2 über das feste Vokabular laufen.
- Schnitt 0 (klein, mit Testfall zuerst): Bot-Hinweis in `g` ablegen, sonst bleibt Zweck-Erkennung geraten.
- A1-Schema auf feste Felder kürzen (keine Ausdruckstrings), A2-Tests 1-8 als Regelfälle in `duel-core.test.mjs` aufnehmen, 9-10 erst nach Sollwert-Klärung.
