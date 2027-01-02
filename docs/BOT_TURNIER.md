# Bot-Turnier: welcher Bot ist der stärkste?

Alle Varianten spielen unter gleichen Bedingungen (`scripts/arena/tournament.mjs`): beide Plätze werden gleich gefragt, jede Runde wird
doppelt gespielt, mit gleichen Seeds und Decks und getauschten Plätzen. Ohne eigene Angabe alle sieben Decks der Website, auch im Spiegel.

## Ergebnis

Auf der Website spielt je Bot-Deck der stärkere (`bot: 'stark'`, `EDISON_DECKS` in `js/decks.js`):

- **Blackwing (beide Listen) und Frog OTK:** der Edison-Bot (`vendor/edison-bot`), ein im Selbstspiel gelerntes Netz mit Vorausrechnen.
- **Gigavise und Jinzo OTK (je beide Listen):** die Deckstrategie (`js/strategy.js`). Diese Decks hat der Edison-Bot nie gelernt.

## Edison-Bot gegen Deckstrategie

In der Engine des Edison-Bots (`--engine edison`), Gegner sind alle sieben Decks. Runden 50 bis 1029, 1.960 Partien, ohne Vorausrechnen:

| Deck des Edison-Bots | Siege | Niederlagen |
| --- | --- | --- |
| blackwing | 221 | 59 |
| blackwingLotario | 213 | 67 |
| frogOtk | 218 | 62 |
| gigavise | 37 | 243 |
| gigaviseDamien | 37 | 243 |
| jinzoOtk | 84 | 196 |
| jinzoOtkCyberdueler | 91 | 189 |

Mit Vorausrechnen (40 Probespiele je Frage wie auf der Website, nur Blackwing und Frog OTK gegeneinander): 130 von 144 Partien gewonnen (90,3 %,
84,3–94,1), 59 Runden gewonnen und 1 verloren (Runden 3001 bis 3072).

## Die übrigen Varianten gegen die Deckstrategie

| Variante | Siege | Partien | Quote (95 %-Bereich) |
| --- | --- | --- | --- |
| Combo Engine | 32 | 98 | 32,7 % (24,2–42,4) |
| Combo Engine (Stand PR 17) | 32 | 98 | 32,7 % (24,2–42,4) |
| Vorausrechnen (`lookahead`) | 265 | 980 | 27,0 % (24,4–29,9) |
| Faustregeln (`aktiv`, bis PR 26 der Standard) | 233 | 980 | 23,8 % (21,2–26,5) |
| Advisor | 21 | 98 | 21,4 % (14,5–30,5) |
| Advisor live (PR 8) | 21 | 98 | 21,4 % (14,5–30,5) |
| Schule mit Gewichten aus PR 13 | 170 | 980 | 17,3 % (15,1–19,8) |
| Schule | 141 | 980 | 14,4 % (12,3–16,7) |
| Passiv | 3 | 980 | 0,6 % (0,2–1,3) |

Jede Variante verliert deutlich gegen die Deckstrategie. Archiviert heißt: Code, Branches und PRs bleiben bestehen.

## Die übrigen Varianten untereinander

Quote der Zeile gegen die Spalte, alle sieben Decks, normale Engine. 98 Partien je Paarung ab Runde 1, mit ¹ 196 und mit ² 980 Partien. Bei 98
Partien reicht der Zufall bis etwa zehn Punkte nach oben und unten: Werte zwischen 40 und 60 % heißen „kein Unterschied belegt“.

| | Combo PR 17 | Vorausrechnen | Advisor live | Advisor | Faustregeln | Schule PR 13 | Schule |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Combo Engine | 52,0 | 52,0 | 54,1 | 56,1 | 58,2 | 69,4 | 72,4 |
| Combo PR 17 | | 48,0 | 51,0 | 52,0 | 58,2 | 68,4 | 74,5 |
| Vorausrechnen | | | 50,0 | 51,0 | 56,6¹ | 66,8¹ | 76,5¹ |
| Advisor live | | | | 58,2 | 58,2 | 59,2 | 69,4 |
| Advisor | | | | | 51,0 | 64,3 | 71,4 |
| Faustregeln | | | | | | 59,2² | 65,7² |
| Schule PR 13 | | | | | | | 58,2² |

Passiv spielte nur gegen die Deckstrategie, der Edison-Bot ebenso: Er läuft in seiner eigenen Engine.

## Optimierungsrunde der Deckstrategie

Zehn Änderungen an `js/strategy.js`, je 980 Partien gegen die bisherige Fassung (Runden 1001 bis 1490). Die zwei aussichtsreichsten danach auf
frischen Runden (50001 bis 52450, je 4.900 Partien):

| Änderung | Siege | Niederlagen | Runden | p |
| --- | --- | --- | --- | --- |
| bis zu vier statt drei verdeckte Karten | 2469 | 2431 | 57:38 | 0,064 |
| Bottomless Trap Hole nur gegen starke Monster | 2453 | 2447 | 6:3 | 0,51 |

Keine ist belegt besser, deshalb wurde nichts übernommen.

## Wiederholen

    node --no-warnings scripts/arena/tournament.mjs --x edison --y strategie --engine edison --from 50 --to 1029
    node --no-warnings scripts/arena/tournament.mjs --x edison:-40 --y strategie --engine edison --decks blackwing,blackwingLotario,frogOtk
    node --no-warnings scripts/arena/tournament.mjs --x aktiv --y strategie --from 1 --to 490

`edison` spielt nur nach dem Netz, `edison:MS` rechnet MS Millisekunden je Frage, `edison:-N` genau N Probespiele. Eine andere Fassung des
Codes misst `variante@/pfad/zum/checkout`.
