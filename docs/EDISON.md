# Edison-Regeln im Bot Duel

Die Engine läuft mit Master Rule 1 und den aktuellen Skripten von Project Ignis. Wo ein Skript oder die Engine von Edison (März 2010)
abweicht, korrigieren wir es hier. Tests: `node --no-warnings js/edison-rules.test.mjs`. Stand der Quellen: 01.01.2027.

## Karten (`data/edison-scripts.json`, Anzeigetexte `data/edison-texts.json`)

| Karte | In Edison |
| --- | --- |
| [Goyo Guardian](https://edisonrulings.org/cards/goyo-guardian) | Jeder Empfänger ist erlaubt, der Effekt ist freiwillig |
| [Brionac](https://edisonrulings.org/cards/brionac-dragon-of-the-ice-barrier) | Mehrmals pro Zug, auch auf eigene Karten |
| [Armory Arm](https://www.edisonformat.com/home/how-the-colossal-fighter-armory-arm-otk-works) | Schaden auch, wenn das zerstörte Monster den Friedhof schon verlassen hat |
| [Future Fusion](https://edisonrulings.org/cards/future-fusion) | Material sofort bei der Aktivierung, Beschwörung in der zweiten eigenen Standby Phase ohne neue Kette |
| [Brain Control](https://edisonrulings.org/cards/brain-control) | Jedes offene Monster des Gegners |
| [Sangan](https://edisonrulings.org/cards/sangan) | Mehrmals pro Zug, die gesuchte Karte ist sofort nutzbar |
| [Ryko](https://edisonrulings.org/cards/ryko-lightsworn-hunter) | Freiwilliges Ziel bei der Aktivierung, erst zerstören, dann immer drei Karten abwerfen |
| [Swap Frog](https://edisonrulings.org/cards/swap-frog) | Jede Kopie darf zurückgeben, es bleibt bei einer zusätzlichen Normalbeschwörung |
| [Treeborn Frog](https://edisonrulings.org/cards/treeborn-frog) | Nach einer Annullierung in derselben Standby Phase erneut möglich |
| [Machina Gearframe](https://edisonrulings.org/cards/machina-gearframe) | Höchstens ein Union-Monster je Monster, Schutz auch vor Karteneffekten, aber nicht, wenn beide zugleich zerstört werden |
| [Ancient Fairy Dragon](https://edisonrulings.org/cards/ancient-fairy-dragon) | Einmal pro Zug je Exemplar, auch ein gleichnamiger Feldzauber ist suchbar |
| [Mark of the Rose](https://edisonrulings.org/cards/mark-of-the-rose) | Der Kontrollwechsel in End Phase und Standby Phase startet je eine Kette |

## Zugregeln (`js/duel-core.js`)

- **Priorität nach einer Beschwörung:** Der Zugspieler darf einen beliebigen Zündeffekt als erstes Kettenglied nutzen, auch aus Hand oder
  Friedhof ([Plaguespreader Zombie](https://edisonrulings.org/cards/plaguespreader-zombie), [Erklärung](https://www.edisonformat.com/priority.html)).
  Das gilt auch, wenn eine Kette mit einer eigenen Beschwörung endet. Endet sie anders, sind zuerst nur schnelle Effekte erlaubt.
- **Phasenende:** Der Zugspieler gibt die Priorität vor jedem Phasenwechsel ab. Hast du im Zug des Bots einen aktivierbaren Effekt, wirst
  du deshalb vor dem Wechsel gefragt.
- **Gleichzeitige Auslöser:** Der frühere Auslöser eines Spielers kommt zuerst auf die Kette
  ([Sangan als Tribut für Caius](https://edisonrulings.org/cards/sangan)). Grenze: Gehört das geopferte Sangan dem Gegner, legt die Engine
  nach der Beobachtung in der Windows-Fassung Caius zuerst.

Alle übrigen Karten folgen weiter den aktuellen Skripten und sind nicht einzeln gegen Edison geprüft.
