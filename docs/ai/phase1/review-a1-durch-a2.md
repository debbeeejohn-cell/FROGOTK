# Review Agent 1 (Strategie) durch Agent 2 (Regeln)

## Bestätigt
- [Bestätigt per Prüfung] 150 Skripte in data/core-scripts.json; 149 verschiedene Kartennamen in decks.json + opponent-lists.json (123 in decks.json, 26 nur in Gegnerlisten). 26 Skripte fehlen, die Zahl stimmt. Suche: Name -> Passcode über core-cards.json -> Schlüssel c<Code>.lua.
- Liste stimmt: Aurkus, Celestia, Ehren, Garoth, Jain, Lumina, Lyla, Wulf, Judgment Dragon, Light and Darkness Dragon, Honest, Thestalos, Enemy Controller, Upstart Goblin, Solar Recharge, Charge of the Light Brigade, Card Destruction, Junk Synchron, Snowman Eater, Avenging Knight Parshath, Dark Dust Spirit, Imperial Iron Wall (Passcode 30459350 vorhanden, Skript fehlt), Nobleman of Extermination, Royal Decree, Vanity's Fiend, X-Saber Urbellum.
- Treeborn-Regel (nur eigener Standby, keine eigenen Zauber/Fallen) und Dupe Frog sucht Frog sowie Substitoad beschwört Frog entsprechen den Skripten (c12538374, c46239604, c20663556).
- Gegenmaßnahmen Gorz/Battle Fader als Handtrap-Priors: Skripte bestätigen sie als Handkarten-Trigger (Gorz bei EVENT_DAMAGE, Fader bei Direktangriff).

## Widerspruch oder Fehler
1. Zahl für decks.json: 0 fehlende Skripte. Alle 26 stehen ausschließlich in opponent-lists.json (frogMonarch, lightsworn), keine in einem Bot-Deck. Agent 1 Z.23/44/106 ("26 Skripte fehlen für Deck-/Gegnerlisten") ist dort richtig, aber Z.78 und Test 7 ("bricht bei 26") sollten auf Gegnerlisten beschränkt werden. Heute spielt der Bot alle seine 7 Decks mit Skript.
2. Z.23/44 nennt Gladiator Beast, Gadget, Stratos in einem Atemzug mit den 26. Sie stehen in keiner Liste, gehören also nicht zu den 26, sondern sind ein anderes Problem (fehlen im Kartenbestand, core-cards.json).
3. Z.90: Fishborg Blaster als "Tuner-Futter" für Goyo ist unvollständig. Das Skript c93369354 beschränkt Fishborg als Synchro-Material auf WATER (EFFECT_SYNCHRO_MAT_RESTRICTION); Goyo ist EARTH. [Hypothese, Skriptbeleg] Das erklärt ROADMAP Punkt 7 (Z.20). Z.79 zählt die Abweichung als Engine-Fehler, wahrscheinlich ist sie Kartenregel.
4. Z.95 "Honest und Gorz als Verteidiger" bei Lightsworn: Gorz steht nicht in der Lightsworn-Liste. [Hypothese] mit Fakt vermischt.

## Hypothesen als Fakt formuliert
- Z.33 und Z.90: "Dupe Frog sucht Frog" ist Skript-Fakt, aber Deck oder GY. Das Skript sucht Deck ODER Friedhof; Edison-Text [Offene Frage].
- Z.42 [Hypothese] korrekt markiert; Z.96 "Verwechslung bei Beschwörungs-Reihenfolge" ohne Quelle, unklar.
- Z.94 Frog-Monarch-Plan (Tribut mit Frogs) als Strategie ohne Quelle, aber im Abschnitt als Hypothese deklariert.
- Z.23 "Judgment Dragon, Honest ... fehlen": Ob die Karten Engine-Skripte im Edison-Pool brauchen, ist Fakt; Honest auch semiLimited laut Banlist.

## Fehlt
- Regeln: Kalut-Schadensschritt, Gorz-Bedingung "keine eigenen Karten", Missing Timing von Dupe Frog (test Z.102-125) fehlen in Agent 1; Caius-Tribut als Pflicht.
- Tribut-Plan hängt an Skripten von Thestalos/Enemy Controller; ohne sie ist der Frog-Monarch-Gegner nicht spielbar.

## Auswirkung auf den Plan
- Skript-Nachladen (scripts/fetch-core.mjs) betrifft Gegnerlisten und neue Decks, nicht den bestehenden Bot. Priorität niedriger als Zielwahl-Logik, aber Voraussetzung für Frog Monarch/Lightsworn als Gegner.
- Goyo-Fishborg zuerst als Regel (WATER-Restriktion) klären, nicht als Bug.
- Lead-bestätigt: Seed-Kollision js/duel-core.js:60 (mulberry32 aus XOR der 4 Seed-Wörter: ungleiche Seeds können dasselbe Mischen ergeben); Leck-Rückfall js/lookahead.js:63 (verdeckte Karten per `hidden[...].pop() ?? c.code`-Rückfall, Zeilen 58-66 gelesen). Nicht eigenständig bewertet.
