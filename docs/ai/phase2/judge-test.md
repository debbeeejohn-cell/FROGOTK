# Judge für Edison-Regeln: Kosten und Machbarkeit (Agent 5)

## 1. Bestand
- [Fakt] scripts/audit-referee.mjs (77 Z.): `referee().check(m,g,resp)` je Bot-Entscheidung, 4 Regeln (tödlicher Schaden = hart; freier Angriff, Normalbeschwörung, leerer Zug = weich), Gegenprobe "passiv". Das ist schon ein Offline-/Inline-Judge, aber nur für Strategie, nicht für Regeln.
- [Fakt] js/duel-core.js:270 `teach()` prüft dieselben Dinge (tödlicher Schaden, Battle Phase übersprungen, Normalbeschwörung) für MEINE Seite plus Treeborn-Frog-Hinweis. Doppelung: audit-referee.mjs:3 nennt teach selbst als Vorlage; die Schadensformel steht zweimal (audit-referee.mjs:25-26,41-44 und duel-core.js:277-286).
- [Fakt] scripts/audit-leak.mjs (102 Z.) prüft Sichtgrenze, kein Regel-Judge. scripts/arena/trace.mjs (23 Z.) loggt je Frage Zahlen/Typ, enthält aber NICHT die Bot-Antwort des Fallbacks (trace.mjs:5).
- [Fakt] data/scenarios/regeln.json: 4 Fälle (Dupe/Substitoad-Kosten, Scapegoat-Token, Heavy Storm, Mirror Force); strategie.json 5 Fälle. `node --no-warnings scripts/arena/scenarios.test.mjs`: 0,42 s, 8 grün, 1 erwartet "offen" (Tribut für Letal).
- [Fakt] Deck-Legalität gegen data/edison-banlist.json existiert schon in js/app.js:411-525 (UI), nicht im Duell-Kern/Test.
- [Fakt] Die Engine bietet dem Bot nur legale Optionen an (SELECT_*-Listen, duel-core.js:229 wählt daraus). Illegale Bot-Züge sind also nicht möglich.

## 2. Drei Formen
| | (a) Online-Judge | (b) Offline über Trace | (c) Nur Goldfälle |
|---|---|---|---|
| Aufwand [Hypothese] | 150-250 Z. + Hook-Weg, Eingriff in duel-core | 60-120 Z., Erweiterung audit-referee | 8-12 JSON-Fälle, ~0 Z. Code |
| Laufzeit | [Hypothese] je Frage Mikrosekunden; teuer nur mit Probewelten | Zusatz zur Partie ≈ 0; Partien kosten ohnehin (bot-audit --quick ca. 6 min, CLAUDE.md) | [Fakt] 0,42 s für 9 Fälle, ca. 0,05 s je Fall |
| Findet | Strategiefehler vor dem Senden, kann korrigieren | Dieselben Fehler gebündelt, nur melden | genau die Regel, die man gebaut hat |
| Widerspricht der Engine? | Nein, nur der Strategie | Nein | Ja: ein Fall fällt, wenn Engine/Skript abweicht |
| Risiko | Zweite Regelimplementierung; Bot-Pfad wird langsamer und komplexer | Gering | Gering |

## 3. Kann ein Judge der Engine widersprechen?
[Fakt] Engine = Regelinstanz (offering nur legaler Züge, Skripte von ProjectIgnis). Ein JS-Judge für Missing Timing, SEGOC, Priority, Kettenauflösung baute die Regeln nach, ohne Gegenbeleg: Fehler würden doppelt entstehen. [Hypothese] Sinnvoll nur dort, wo die Engine bewusst abweicht oder nichts prüft:
1. Bekannte Skriptabweichungen (CLAUDE.md: Brionac nur gegnerische Ziele, Goyo Guardian optional statt Pflicht): Goldfall als Regressionstest, der heute ROT bzw. "offen" ist und beim Edison-Skript grün wird.
2. Deck-Legalität: bestehende app.js-Logik in einen Test ziehen (kleiner Schritt, nur falls Deck-Import ins Duell kommt).
3. Strategie-Regeln (tödlicher Schaden): bereits (b).
"Optimale Chain Resolution" ist kein Regelthema, sondern Bot-Strategie (Kettenreihenfolge); als Judge nicht prüfbar ohne Probewelten.

## 4. Fehlende Szenarien (Format wie regeln.json; Kartennamen/Seeds sind [Hypothese] bis geprüft)
Prüftypen vorhanden: sieger, log, logNicht, lpMeKleiner, lpBot, gefragtNicht, zone. Für Kettenreihenfolge fehlt ein Check "logReihenfolge" (ca. 5 Z. in CHECKS).
```json
{ "id":"regel-missing-timing-kosten-tribut","art":"regel",
  "beschreibung":"Dupe Frog als Tribut für Normalbeschwörung verlässt das Feld: kein Suchtrigger (bereits ähnlich Substitoad).",
  "seed":[1,1,1,1],"stopTurn":2,"lp":{"me":8000,"bot":8000},
  "karten":[{"seite":"me","karte":"Dupe Frog","ort":"mz","platz":0,"lage":"offenAngriff"},{"seite":"me","karte":"Des Frog","ort":"hand","platz":0}],
  "ich":["summon:Des Frog","ep"],"pruefung":[{"typ":"gefragtNicht","frage":"effectyn"}] },
{ "id":"regel-segoc-beide-optional","art":"regel",
  "beschreibung":"Gleichzeitig zwei optionale Trigger beim selben Spieler (z.B. Treeborn + Flip-Effekt): Engine bildet EINE Kette, Reihenfolge wählt der Besitzer.",
  "karten":"TODO echte Paarung per Skriptsuche wählen","pruefung":[{"typ":"log","text":"aktiviert"}] },
{ "id":"regel-priority-turnspieler-zuerst","art":"regel",
  "beschreibung":"Mandatory Trigger beider Seiten: Turnspieler legt zuerst, Bot-Trigger liegt höher in der Kette.",
  "pruefung":[{"typ":"logReihenfolge","erst":"Du: aktiviert","dann":"Bot: aktiviert"}] },
{ "id":"regel-nomi-monster-kein-sum","art":"regel",
  "beschreibung":"Nomi (Gigavise/Gigobyte-Typ): Kann nicht normalbeschworen/gesetzt werden; Engine bietet es nicht in summons an.",
  "karten":[{"seite":"me","karte":"Gigobyte","ort":"hand","platz":0}],"ich":["summon:Gigobyte","ep"],
  "pruefung":[{"typ":"zone","seite":"me","ort":"mz","karte":"Gigobyte","anzahl":0}] },
{ "id":"regel-spezial-brionac-ziel","art":"regel","erwartet":"offen",
  "beschreibung":"Brionac darf Edison-gemäß beliebige Karte bouncen; Engine nur gegnerische. Bekannte Abweichung, fällt erwartet durch." },
{ "id":"regel-goyo-pflicht","art":"regel","erwartet":"offen",
  "beschreibung":"Goyo Guardian: Edison Pflicht, Engine optional." }
```
Fehlende Gruppen: Missing Timing (Kosten, "when"-Optionals nach Chain-Ende), SEGOC, Priority/Kettenreihenfolge, Nomi (Gigobyte, Chaos-/Synchro-Rückkehr), Spezialbeschwörungs-Lücken (Gorz-Antwort, Solemn Judgment auf Spezialbeschwörung, Torrential Tribute-Pflicht).

## Empfehlung
(c) zuerst: 6-8 Goldfälle + Check `logReihenfolge`; kostet Minuten, Laufzeit < 1 s, ist als einzige Form fähig, der Engine zu widersprechen. (b) nur schlank: teach() und referee teilen die Schadensformel (ein Nutzer mehr, jetzt erlaubte Abstraktion) und trace.mjs bekommt die Antwort. (a) Online-Judge NICHT bauen: die Engine bietet nur Legales an, ein Judge dupliziert Regeln und verlangsamt den Bot. Brionac/Goyo als "offen"-Fälle festhalten; eigene Edison-Skripte (data/edison-scripts.json) sind der echte Fix.
