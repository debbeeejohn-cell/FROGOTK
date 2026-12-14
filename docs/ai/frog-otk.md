# Frog OTK im Bot

Quellen: Combo-Video (https://youtu.be/vX9JcM2amnE), Linien-Tabelle `data/Forgs_Lines_OTK.csv`, Erklärung des Nutzers (14.12.2026).
Frog OTK ist kein Beatdown: Der Bot baut eine Linie auf und rennt absichtlich in ein Gegnermonster, weil er das Ergebnis kennt.

## Umgesetzt

- **Colossal-Arm** (`js/frog-plan.js`): Gegner hat ein offenes Monster mit mindestens 1900 ATK in Angriffsposition. Armory Arm an
  dieses Monster (+1000), Colossal Fighter greift an und wird zerstört. Armory Arm fügt die ATK des Zerstörten als Schaden zu,
  Colossal holt sich selbst zurück, nächster Angriff. Gilt nur im eigenen Zug und nur, wenn der Bot Frog-Karten hat
  (Gigavise hat Arm und Colossal auch, spielt die Linie aber schlechter als seine Faustregeln).
- **Armory Arm nach Edison** (`data/edison-scripts.json`): Das aktuelle Skript verlangt, dass das zerstörte Monster noch im Friedhof
  liegt. Kettet Colossal seinen Effekt dahinter, ist er beim Auflösen schon zurück und der Schaden fiel weg. Edison-Ruling: Der Loop
  funktioniert. Das Skript merkt sich die ATK beim Auslösen.
- **Behalte-Reihenfolge** (`KEEP` und `keepOrder` in `js/decide.js`): Abwerfen, Opfern, Friedhof, Verbannen zuerst Fishborg, Dandylion,
  Treeborn; Des Frogs bleiben im Deck; ein Swap Frog bleibt im Deck; Swap Frog bounct sich selbst, nie Des Frog.
  Synchro-Material (nur mit Frog-Karten) wählt die Teilmenge mit den entbehrlichsten Karten.
- Zauber Salvage, Moray of Greed, One for One und Foolish Burial (die letzten zwei nur mit Frog-Futter auf der Hand), Effekte aus dem
  Friedhof (Fishborg), Aktionsgrenze 40 statt 15 (eine Linie braucht 25 bis 40 Aktionen), an der Grenze angreifen statt End Phase.

- **Combo-Suche** (`js/combo-search.js`): Am Anfang der Hauptphase sucht der Bot in einer Probewelt eine Folge von Entscheidungen,
  die den Gegner in diesem Zug auf 0 bringt, und spielt sie im echten Duell nach Kartennamen nach. Damit braucht nicht jede Line aus
  der Tabelle eigenen Code: Die Suche probiert, die Regeln aus dem Video geben die Reihenfolge vor (Monstereffekte und Beschwörungen
  vor Synchros; Synchro nach Lage: Monster in Angriff → Armory Arm, Colossal; verdeckt → Black Rose; leer → Goyo, Brionac; Tuner
  auf dem Feld behalten; Colossal-Trigger annehmen; stärkster Angreifer zuerst). Probewelt: nur was der Bot sehen darf (js/lookahead.js
  `snapshot`), Gegnerhand leer. Grenzen je Suche: 3000 Entscheidungen oder 2 s. Eine Suche je Zug, eine zweite nur, wenn der Plan im echten Duell abweicht.
  Nur für Decks mit Frog-Karten. Zum Messen: Umgebungsvariablen `COMBO_BUDGET`, `COMBO_MS`.
- **Rechenzeit** (14.12.2026): Ein neues Probeduell kostet ca. 17 ms (die Engine lädt `utility.lua`), ein Schritt darin unter 1 ms,
  und die Engine kann kein Duell kopieren. Die Suche spielt deshalb den Hauptpfad im selben Duell weiter und startet nur für
  Abweichungen neu. Gleiche Suche: Open 8k 1041 ms → 54 ms, Lil-Arm 1499 → 68 ms. Probeduelle laden kein Xyz/Pendel/Link (ca. 10 %).

## Lines aus dem Video als Szenarien (`data/scenarios/frog-otk.json`)

Hand jeweils so groß, wie die Zählregel für die Line verlangt.

| Szenario | Line (CSV) | Ergebnis |
|---|---|---|
| `frog-open-8k` | Open 8k: Goyo + Brionac + Des + Swap | gewinnt |
| `frog-lil-arm` | Lil-Arm: Gegner mit 500-ATK-Monster | gewinnt |
| `frog-duped` | Duped!: Dupe Frog des Gegners in Angriff | gewinnt |
| `frog-colossal-arm` | Colossal-Arm aus fertigem Aufbau | gewinnt (js/frog-plan.js) |
| `frog-kiss-rose` | Kiss from a Rose: verdeckter Dupe Frog | gewinnt (Suche ca. 2 s) |
| `frog-anti-tyt` | Anti-Tyt: 2800-ATK-Monster | offen: Suche findet sie in 2,4 s, knapp über der Grenze |
| `frog-colossal-gorz` | Colossal-Arm aus der Hand gegen Gorz | offen: Suche findet sie in ca. 14 s |

Nicht als Szenario: die Gorz-, Necro-, Kalut- und Tyt-Varianten (brauchen eine Gegnerhand in der Probewelt) und Amma-killahs.

## Messung (14.12.2026, gleiche Seeds, vorher = main b1c90c2)

| Messung | vorher | nachher |
|---|---|---|
| Szenario `frog-colossal-arm` | kein Sieger | Sieg Zug 3 |
| Goldfish frogOtk gegen passiv, 100 Seeds (`scripts/arena/goldfish.mjs`) | 76 Siege, Median Zug 13 | 71 Siege, Median Zug 11 |
| Goldfish gigavise, 150 Seeds | 68 | 66 |
| Goldfish blackwing / jinzoOtk, 50 Seeds | 44 / 45 | 44 / 45 |
| `scripts/bot-eval.mjs 50`: frogOtk-Bot gegen Zufallsspieler | 14/50 | 22/50 |
| `scripts/bot-eval.mjs 50`: gigavise-Bot | 2/27 beendete | 3/28 beendete |

Mit Combo-Suche (Goldfish frogOtk, 100 Seeds): 78 Siege, Median-Siegzug 9, Siege im 2. Bot-Zug (Zug 3): 4. Ohne Suche: 71 / 11 / 0.
Budget 250 statt 60 (40 Seeds): 34 statt 32 Siege, Median 7 statt 9, dreifache Rechenzeit (24 s statt 8 s je Partie).
Andere Decks unverändert (Suche nur mit Frog-Karten).

Nach der Beschleunigung (Goldfish frogOtk, 100 Seeds, 4 Prozesse parallel): 85 Siege, Median-Siegzug 7, Siege in Zug 3: 12,
Rechenzeit je Partie im Median 3,7 s (vorher 10,2 s). Mit 1 s statt 2 s je Suche: 2,1 s je Partie, aber nur 9 statt 12 Siege in Zug 3.

## Offen

- Die drei offenen Szenarien oben. Ansatz: Suche zielgerichteter machen (Zielbrett aus der CSV als Bewertung statt nur Sieg ja/nein).
- Im Goldfish gewinnt der Bot erst selten im 2. Zug: Viele Hände brauchen eine Line, die mit 60 Probeduellen nicht gefunden wird.
- Gegnerhand (Gorz, Kalut, Crow) kennt die Probewelt nicht.
