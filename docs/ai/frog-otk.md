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

## Messung (14.12.2026, gleiche Seeds, vorher = main b1c90c2)

| Messung | vorher | nachher |
|---|---|---|
| Szenario `frog-colossal-arm` | kein Sieger | Sieg Zug 3 |
| Goldfish frogOtk gegen passiv, 100 Seeds (`scripts/arena/goldfish.mjs`) | 76 Siege, Median Zug 13 | 71 Siege, Median Zug 11 |
| Goldfish gigavise, 150 Seeds | 68 | 66 |
| Goldfish blackwing / jinzoOtk, 50 Seeds | 44 / 45 | 44 / 45 |
| `scripts/bot-eval.mjs 50`: frogOtk-Bot gegen Zufallsspieler | 14/50 | 22/50 |
| `scripts/bot-eval.mjs 50`: gigavise-Bot | 2/27 beendete | 3/28 beendete |

## Offen

- `frog-open-8k` (Szenario, `erwartet: offen`): die Standard-Linie über Des Frogs, Goyo und Brionac. Braucht Zählen der Materialien
  vor dem Start (Zählregel aus dem Video) und einen Plan je Linie aus der CSV.
- Kein Sieg bis Zug 4 im Goldfish: Der Bot startet die OTK noch nicht aus der Starthand.
