# Edison-Bot

Ein Trainingsgegner für das Edison-Format (März 2010). Er rechnet wie ein Schachprogramm voraus, kennt aber nur, was ein Mensch an seinem Platz auch wüsste: Deine Handkarten und gesetzten Karten muss er schätzen.

Er spielt fünf Decks: **Frog OTK**, **Blackwing**, **Vayu Turbo** und **Hero Frogs** aus echten Turnierlisten und **Gladiatorbestien** nach einer Referenzliste. Du kannst mit jedem davon gegen jedes andere antreten.

![Oberfläche](docs/bild.png)

## Starten

1. [Node.js](https://nodejs.org) installieren, Version 20 oder neuer. Mehr braucht es nicht.
2. Im Ordner `edison-bot` ein Terminal öffnen und `npm start` eingeben.
3. Im Browser <http://localhost:4321> öffnen, Decks wählen, spielen.

Alles läuft auf deinem Rechner, ohne Konto und ohne Internet.

## Was du beim Training bekommst

- **Siegchance** zu deiner Stellung, neu berechnet vor jeder Entscheidung
- **Tipps**: die besten Züge mit ihrer Siegchance
- **Zugkritik**: wie viel Siegchance dich ein Zug gekostet hat und was besser gewesen wäre
- **Vermutete Karten des Bots**: was dein Gegner wahrscheinlich auf der Hand und gesetzt hat, damit du das Einschätzen übst
- **Zurücknehmen**, um eine Stelle anders zu spielen, und eine **Nachschau** nach der Partie
- **Bedenkzeit** einstellbar: Mehr Zeit macht den Bot stärker

## Wie der Bot denkt

```
Was sehe ich?            Bauchgefühl                 Vorausrechnen                  Entscheidung
view.js            ->    heuristics.js + decks/  ->  search.js                 ->   decide()
nur erlaubtes Wissen     Deckwissen, Kill-Rechner    in vielen möglichen Welten     bester Zug, fast
                         + Netz aus Selbstspiel      (belief.js)                    gleich gute gemischt
```

1. **Regeln.** Den Ablauf bestimmt der echte EDOPro-Kern mit den echten Kartenskripten, umgestellt auf Edison: Zündpriorität nach Beschwörungen, alte Kartentexte (Brionac, Goyo, Brain Control, Ryko und andere). Der Bot kann keinen Zug machen, den diese Engine nicht erlaubt.
2. **Bauchgefühl.** Jedes Deck hat ein eigenes Modul. Bei Frog OTK zählt es zum Beispiel vor jeder Entscheidung, ob das Material für den Kill reicht. Ein kleines neuronales Netz verbessert diese Regeln. Es hat gelernt, indem der Bot gegen sich selbst gespielt hat.
3. **Gegner einschätzen.** Aus allen gesehenen Karten berechnet der Bot, welches Deck du spielst und was du wohl auf der Hand und gesetzt hast. Hast du auf eine Gelegenheit nicht reagiert, werden die passenden Karten unwahrscheinlicher. Wie stark, hat er aus eigenen Partien gelernt (`gelernt.js`).
4. **Vorausrechnen.** Er würfelt mögliche Welten aus, die zu diesem Wissen passen, und spielt die besten Kandidaten in denselben Welten durch. Die Zeit fließt nach und nach in die Züge, die noch im Rennen sind.
5. **Undurchschaubar bleiben.** Sind Züge praktisch gleich gut, wechselt er zufällig ab. So kannst du aus einem Zug weniger ablesen. Bluffs entstehen daraus und aus dem Selbstspiel, es gibt keine feste Bluff-Regel.

## Wie stark ist er?

Gemessen, jede Paarung mit wechselndem Beginner. In Klammern steht der Bereich, in dem der wahre Wert mit 95 % Sicherheit liegt.

| Vergleich | Siege | Duelle |
|---|---|---|
| Deckregeln gegen Zufallszüge | 99,7 % | 600 |
| Netz gegen Deckregeln | 76 % (75 bis 78) | 2000 |
| Vorausrechnen (0,4 s) gegen Netz | 74 % (65 bis 83) | 58 |
| Fassung 2 gegen Fassung 1, gleiche Bedenkzeit (0,25 s) | 63 % (59 bis 67) | 500 |
| Fassung 2 (1,5 s) gegen einen regelbasierten Bot, beide mit derselben Blackwing-Liste | 88 % (81 bis 93) | 120 |
| Diese Fassung gegen Fassung 2, nur die vier alten Decks, gleiche Bedenkzeit (0,12 s): Gleichstand | 51 % (47 bis 56) | 500 |
| Gladiatorbestien gegen die vier anderen Decks, beide Seiten mit Vorausrechnen (0,12 s) | 52 % (47 bis 57) | 400 |

Wie die Decks gegeneinander stehen, wenn auf beiden Seiten nur das Netz spielt (Zeile gegen Spalte, 1250 bis 3000 Duelle je Feld, Schwankung 2 bis 3 Punkte):

| | Frog OTK | Hero Frogs | Vayu Turbo | Blackwing |
|---|---|---|---|---|
| **Gladiatorbestien** | 57 % | 55 % | 49 % | 41 % |
| **Blackwing** | 57 % | 54 % | 49 % | |
| **Vayu Turbo** | 50 % | 48 % | | |
| **Hero Frogs** | 52 % | | | |

Das sagt etwas darüber, wie gut der Bot die Decks spielt, nicht wie stark die Decks bei Turnierspielern sind.

## Aufbau

| Ordner | Inhalt |
|---|---|
| `engine/` | Regel-Kern als WebAssembly, dazu `bot_api.cpp` und das Bauskript |
| `src/engine/` | `core.js`: ein Duell führen, sichern, zurücksetzen. Jede Frage hat die Form „wähle eine von n Möglichkeiten“ |
| `src/bot/` | der Bot: Sicht, Deckwissen (`decks/`), Netz, Gegnerschätzung, Suche. `brain.js` ist der Eingang |
| `web/` | die Oberfläche |
| `data/` | Decklisten, Karten und Skripte, das gelernte Netz (`net.bin`) |
| `docs/DECKS.md` | Strategie-Leitfaden zu den fünf Decks mit Quellen |
| `tools/` | Server, Arena (Bot gegen Bot), Kartendaten bauen |
| `train/` | Selbstspiel-Training |
| `test/` | Regeln, Engine, Suche, Deckwissen, „kennt er wirklich keine verdeckten Karten?“ |

Den Bot selbst in Code benutzen:

```js
import { decks, engine } from './src/bot/load.js';
import { Duel } from './src/engine/core.js';
import { Brain } from './src/bot/brain.js';

const duel = new Duel(await engine(), { decks: [decks.blackwing, decks.frogOtk], seed: 1 });
const brain = new Brain({ decks });
const a = await brain.think(duel, { deck: 'blackwing', ms: 2000 }); // { choice, win, options, belief, ... }
duel.choose(a.choice);
brain.stop();
```

## Für Entwickler

```bash
npm test                                             # alle Tests
npm run arena -- search:500 net --games 40           # Bot gegen Bot; Spieler: random, heur, net, search:<ms>
python3 train/ppo.py --minutes 60 --run train/lauf --resume data/net.bin --gegner alt1.bin alt2.bin   # weiterlernen, auch gegen ältere Netze (numpy, gcc)
cp train/lauf/net.bin data/net.bin                   # neues Netz einsetzen, vorher in der Arena prüfen
node train/belief.mjs                                # danach: Schätzung verdeckter Karten neu anpassen
python3 tools/build-data.py <BabelCDB> <CardScripts> # nach Änderungen an data/decks.json
bash engine/build.sh                                 # nur bei Änderungen am Kern (emsdk)
bash engine/net.sh                                   # nur bei Änderungen am Rechenkern des Netzes, engine/net.c (emsdk)
```

**Neues Deck:** Liste in `data/decks.json` und Namen in `src/bot/decknames.js` eintragen, `build-data.py` laufen lassen. Neue Karten hängt es hinten an, denn ihre Reihenfolge gehört zum Netz. Platz ist für 127 Karten, 126 sind belegt; für ein sechstes Deck `NC` in `src/bot/features.js` vergrößern und das Netz umbauen und weiterlernen lassen. Stark wird das Deck erst mit einem eigenen Modul in `src/bot/decks/`.

## Grenzen

- **Nur fünf Decks.** Er kennt Frog OTK, Blackwing, Vayu Turbo, Hero Frogs und Gladiatorbestien. Gegen andere Decks fehlt ihm das Wissen, und seine Schätzung deiner Hand wäre falsch. Side Deck und Best-of-3 gibt es noch nicht.
- **Er greift auch in Fallen an.** Das Netz bekommt die Gefahr durch Gorz, Kalut und gesetzte Fallen als Zahl mit, getroffen wird es trotzdem etwa so oft wie die erste Fassung. Zusätzliche Vorsicht wurde an je 5000 Duellen ohne Vorausrechnen geprüft: Keine Stufe brachte mehr Siege, und wer den Kampf stark meidet, gewinnt weniger (56 statt 61 %).
- **Lange Duelle.** Er schaut einige Züge weit voraus, nicht bis zum Ende. Gegen Frosch-Mauern spielt er deshalb manchmal planlos.
- **Mehr Selbstspiel bringt kaum noch etwas.** Das Netz hat rund 14 Stunden auf vier Kernen gelernt. Die letzten Stunden machten die alten Decks nur ohne Vorausrechnen etwas stärker (53 %). Der nächste Hebel wäre, das Netz aus dem eigenen Vorausrechnen lernen zu lassen.
- **Kein bewiesenes Turnier-Niveau.** Gemessen ist er nur gegen andere Bots, noch nicht gegen starke Menschen.

## Lizenz

AGPL-3.0, weil der Regel-Kern ([edo9300/ygopro-core](https://github.com/edo9300/ygopro-core)) und die Kartenskripte ([ProjectIgnis](https://github.com/ProjectIgnis/CardScripts)) so lizenziert sind. Wer den Bot veröffentlicht oder als Webdienst anbietet, muss den Quelltext mitgeben. Yu-Gi-Oh! gehört Konami; dies ist ein Fanprojekt.
