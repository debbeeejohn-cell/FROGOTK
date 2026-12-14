# Bewertungssystem (Advisor): Kartenvorteil und situative Aktionsbewertung

Eigene Bot-Variante in `js/advisor/`, getrennt vom bisherigen Bot (`js/decide.js`). Sie ist standardmäßig aus.
Der bisherige Bot ist die Vergleichsbasis (Git-Tag `bot-baseline` = `c937ecd`, Zahlen in `data/bot-baseline.json`).

## Prinzip

Der Bot rechnet Plus und Minus, ohne Kartenregeln zu kennen. Die **Engine führt jede legale Aktion in Probewelten aus**,
und der Zustand davor und danach wird verglichen. Kosten, Mengen, Obergrenzen, Kettenreaktionen und „der Tribut stirbt
ohnehin“ stecken damit schon im Messwert. Es gibt keine Regel für Heavy Storm, Stratos oder Icarus Attack.

Probewelten entstehen aus dem öffentlichen Stand. Verdeckte Gegnerkarten werden aus dem Restpool seiner Decklist gezogen
(`js/guess.js`), vorher entfernt `sanitize()` alles Verdeckte aus der Ansicht. Test: andere verdeckte Karten ergeben
dieselbe Messung.

## Dimensionen (je Aktion A gegen Nichtstun P)

| Dimension | Was sie misst | Wo |
|---|---|---|
| Raw Card Advantage | Δ Pool eigen − Δ Pool Gegner. Pool = Hand + Feld, Tokens zählen nicht. Hand → Feld und Zonenwechsel ändern nichts, Deck → Hand ist +1. | `resources.js` |
| Card Quality | nur der Überschuss über 1 je bewegter Karte (Extra Deck, ATK, Effekt), aus Kartendaten | `dimensions.js` |
| Tempo | Brettpräsenz (ATK offener Angriffsmonster) | `dimensions.js` |
| Graveyard Value | nutzbarer Friedhofseffekt neu im Friedhof (aus dem Skript gelesen: `SetRange(LOCATION_GRAVE`), zählt nicht als Karte | `dimensions.js` |
| Opportunity Cost | jede Dimension als Differenz Aktion − Nichtstun, gemessen | `probe.js`, `chain.js` |
| Timing | Anteil des Potenzials, den die Aktion jetzt erreicht (Anzeige) | `dimensions.js` |
| Future | Verschwendung: Potenzial minus Ertrag jetzt, als Strafe | `dimensions.js`, `potential.js` |

Raw und Strategie sind strikt getrennt: Der Rohwert steht immer einzeln im Log, die Gewichte für den Rest in
`data/advisor-weights.json`. Das Potenzial einer Karte misst die Engine einmal in einer reichen Teststellung (`potential.js`).

## Wo das System entscheidet

1. **Erste Hauptphasen-Aktion jedes Bot-Zuges** (`probe.js`). Wert ≥ 0, sonst entscheidet der bisherige Bot.
2. **Antwort in einem Kettenfenster** (`chain.js`), wenn der Auslöser nachspielbar ist: Der Gegner aktiviert eine bekannte
   Zauber-/Fallenkarte (Kettenlänge 1), oder der Bot greift an und der Gegner antwortet mit einer bekannten Falle.
   Eine Antwort braucht Wert > 0 gegenüber „nicht antworten“, sonst passt der Bot.

Alles andere entscheidet der bisherige Bot, im Log als „nicht messbar“ vermerkt. Mit `live` entscheidet der Advisor jede
Haupt- und Battle-Phase-Frage des Bot-Zuges (Abschnitt „Live-Evaluation“).

## Log

`g.advisorLog`, in der Brücke `state.advisor`. Je Entscheidung: Zug, Art (`main`/`chain`), Auslöser, Wissensklassen der
Gegnerkarten (bekannt, vermutet, unbekannt), jede legale Aktion mit allen Dimensionen, Streuung und Einzelwerten je Probewelt,
Potenzial, Timing, Verschwendung, Teilwerte, Gesamtwert, gewählte Aktion oder Rückfall.

## Benutzen

```
POST /new { ..., advisor: true }       # Hauptphase und Ketten
POST /new { ..., advisor: "main" }     # nur Hauptphase
POST /new { ..., advisor: "live" }     # jede Haupt- und Battle-Phase-Frage, Gewinnersuche, Risiko (live.js)
node --no-warnings scripts/bot-eval.mjs 100 advisor        # Siege und Züge gegen Zufallsspieler
node --no-warnings scripts/advisor-eval.mjs 100            # alt gegen neu: Siege, Kartenvorteil, Entscheidungen, Zeit
```

Tests: `node js/advisor/resources.test.mjs`, `dimensions.test.mjs`, und mit der Engine
`node --no-warnings js/advisor/probe.test.mjs`, `chain.test.mjs`, `potential.test.mjs`, `index.test.mjs`, `live.test.mjs`.

## Live-Evaluation (`js/advisor/live.js`)

Schalter: `advisorHook(opts, weights, { live: true, kb })`, Brücke `POST /new { advisor: "live" }`, Arena-Variante `live`,
`bot-eval.mjs`/`advisor-eval.mjs` Variante `advisor-live`. Ohne `live` bleibt der Advisor unverändert.

- **Jede Entscheidung, Trail-Nachspiel.** Bei der ersten Hauptphasen-Frage eines Zuges merkt sich der Bot die bereinigte Ansicht
  und die LP (`g.liveStart`), danach jede eigene Haupt- und Battle-Phase-Antwort als `{ action, code }` (`g.liveTrail`). Jede
  Probewelt startet am Zuganfang und spielt den Trail nach (gleiche Aktion per Passcode, Unterfragen nach Faustregeln). So kennt
  sie „Normalbeschwörung schon genutzt“ und „einmal pro Zug“. Eine Welt zählt nur, wenn ihr öffentliches Brett danach dem echten
  gleicht (`print`). Passt keine (der echte Gegner hat im Zug etwas getan, z. B. Reckless Greed), misst der Advisor vom jetzigen
  Stand aus (Log `anchor: "jetzt"`, wie bisher am Zuganfang: ohne die Merker des Zuges). Ein Kandidat braucht Wert > 0;
  Gleichstand bei 0 (z. B. Setzen) entscheiden die Faustregeln mit ihren Grenzen (MAX_BACKROW).
- **Aktionslimit** wie `js/decide.js`: ab 15 Hauptphasen-Aktionen im Zug nur noch Faustregeln, ohne Suche und Messung.
- **Gewinnersuche zuerst.** Billiger Vorfilter aus Daten, die der Bot kennt (ATK eigener Monster + stärkste Monster aus Hand,
  Extra Deck und eigener Decklist für die freien Zonen + stärkstes offenes Gegnermonster gegen Gegner-LP). Dann Tiefensuche (Tiefe 3) über eigene Haupt- und Battle-Phase-
  Aktionen; jeder Knoten ist ein Start der Probewelt, den Rest des Zuges spielen die Faustregeln, der Gegner reagiert in der Welt
  (seine gezogenen Fallen aktiviert er). Jede gefundene Line wird in allen Welten nachgespielt: Quote = Siege / max(messbare
  Welten, Untergrenze), Untergrenze = max(min(Welten, 2), Welten/2). Zerbricht die Line in einer passenden Welt (Falle zerstört
  das Schlüsselmonster), zählt das als Niederlage; nur Welten, die nicht zum echten Spiel passen, fallen heraus.
  Gewählt wird die robusteste Line (höchste Quote, dann die kürzere), gesammelt bis `lethalBudget` Starts je Zug oder 100 % in allen
  Welten. Ab
  `lethalMin` spielt der Bot sie, nichts überstimmt das (Log `kind: "lethal"`, „tödlich in 3 von 4 Welten“).
- **Risiko aus der Kontext-Datenbank** (`data/card-context.json`, `js/advisor/context.js`). Je verdeckter Gegnerkarte in der
  Zauber-/Fallenzone: Belief aus dem Restpool seiner Decklist (`guess.js`, nur Nicht-Monster), nur Bedrohungen mit `from: "set"`.
  Offene Karten sind bekannt (p = 1), nur Bedrohungen mit `from: "field"` (aktive Royal Oppression; eine verdeckte wirkt noch
  nicht). Aktionen mit Beschwörungseffekt (Kontext-DB `does: special` oder Rolle `extender`, z. B. Substitoad) werden zusätzlich
  als Spezialbeschwörung eines unbekannten Monsters geprüft. Risiko = P(mindestens eine trifft, `1 − Π(1 − p_i)`) × Verlust
  (`kb.value` der Karte, bei Torrential das ganze Feld eigen minus Gegner), × `riskMitigated`, wenn der Bot eine Antwort aktivieren
  kann (`kb.answers` einer Karte in seiner Zauber-/Fallenzone oder eines Schnellzaubers auf der Hand, z. B. gesetzte Return from
  the Different Dimension gegen „banish“; ob die Falle schon aktivierbar ist, wird nicht geprüft). Teilwert `parts.risk`,
  Erklärung `risk.threats` (Karte, Wahrscheinlichkeit, Wirkung, Verlust). Gewicht `weights.risk`.
- **Keine Doppelzählung.** In den Mess-Welten passt der Gegner während des Bot-Zuges; die Messung zeigt den ungestörten Ertrag,
  Fallen stehen nur im analytischen Risiko. Gewählt, weil gezogene Fallen in 4 Welten verrauschen und die Probewelt jede Falle
  ohne Bedingung kettet. Die Gewinnersuche dagegen lässt den Gegner reagieren: dort zählt nur „gewinnt die Line trotzdem?“.
- **Debug `opts.perfectInfo === true`:** Der Belief ist die echte verdeckte Karte. Nur für Tests und Gegenproben.
- `scripts/audit-leak.mjs` vergleicht jetzt jede Haupt- und Battle-Phase-Entscheidung des Bot-Zuges, solange das öffentliche Brett
  in beiden Welten gleich ist, und prüft die Variante „advisor live“ mit.

Grenzen: Angriffs-Bedrohungen (Mirror Force, Dimensional Prison) stehen nicht im Risiko; Battle-Phase-Entscheidungen trifft live
nur über die Gewinnersuche, sonst `botPlay`. `bombProgress`/`isBomb` der Kontext-DB sind noch nicht angebunden (offen: Abzug,
wenn eine Aktion Ressourcen einer Bomb verbraucht, z. B. Allure verbannt DAD, obwohl ein anderes FINSTERNIS-Monster auf der Hand
ist; Unterfragen wie diese trifft heute `botAnswer`). Weicht der echte Zug von den Faustregeln der Welt ab (Ziele, Kosten, Reaktion des Gegners), fällt die Welt weg; das
kostet die Merker des Zuges. Angriffsziele verzweigt die Gewinnersuche nicht. Der Risiko-Term sieht nur einen Schritt: „erst
Köder, dann Schlüsselmonster“ belohnt er, weil der Köder weniger Wert riskiert, aber nicht als geplante Folge (das tut nur die
Gewinnersuche). Beliefs je gesetzter Karte gelten als unabhängig; Handfallen zählen nicht; Burn und ATK-Erhöhungen fehlen im
Laufzeit (Bot blackwing gegen frogOtk, Seeds 1–5, Rechner unter Last): advisor 2,1–3,7 s, live 11–17 s je Partie.

## Grenzen (bekannt)

- **Ohne `live` nur die erste Aktion einer Hauptphase.** Die Probewelt beginnt am Zuganfang und kennt „Normalbeschwörung schon
  genutzt“ und „einmal pro Zug“ nicht. Spätere Aktionen entscheidet der bisherige Bot.
- **Ketten:** nur Länge 1, nur Zauber/Fallen als Auslöser, Auslöser Aktivierung oder Angriff. Monstereffekte und längere Ketten sind
  nicht messbar. Ziele des Gegners wählt die Probewelt nach den Faustregeln des Bots, nicht wie der echte Gegner.
- **Zielwahl und Mengen** (z. B. „bis zu 2 zerstören“) übernimmt die Faustregel des bisherigen Bots. Sie wählt oft die kleinste
  Zahl. Das wirkt auf Messwerte und auf das Potenzial (Icarus Attack zeigt −1).
- **Karten ohne Skript** im Pool (Stratos, Card Trooper) lassen sich nicht messen. Der Mechanismus deckt sie ab, sobald ihr Skript
  geladen ist (`scripts/fetch-core.mjs`); getestet ist er an Machina Gearframe (sucht beim Beschwören, bleibt auf dem Feld: +1).
- **Rohwert nach Kartenzahl:** Der Mirror-Force-Fall mit ohnehin verlorenem Tribut ist gegenüber Nichtstun 0, nicht +1. Das
  stimmt mit der Rechnung „2:2, Nullspiel“ überein. Der strategische Vorteil gegenüber einem blinden Icarus zeigt sich im Tempo
  (kein Monster geht umsonst verloren), nicht in der Kartenzahl.
- **Gewichte** sind Startwerte, keine Regeln.
