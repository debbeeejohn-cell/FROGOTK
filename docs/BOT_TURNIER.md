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
| Vorausrechnen (`lookahead`) | 265 | 980 | 27,0 % (24,4–29,9) |
| Faustregeln (`aktiv`, bis PR 26 der Standard) | 233 | 980 | 23,8 % (21,2–26,5) |
| Advisor | 21 | 98 | 21,4 % (14,5–30,5) |
| Advisor live (PR 8) | 21 | 98 | 21,4 % (14,5–30,5) |
| Schule mit Gewichten aus PR 13 | 170 | 980 | 17,3 % (15,1–19,8) |
| Schule | 141 | 980 | 14,4 % (12,3–16,7) |
| Passiv | 3 | 980 | 0,6 % (0,2–1,3) |

Die Combo Engine rechnet je Partie am längsten und hat bisher nur eine Stichprobe: 1 von 4 Partien gewonnen, mit dem Stand aus PR 17 ebenso.

## Wiederholen

    node --no-warnings scripts/arena/tournament.mjs --x edison --y strategie --engine edison --from 50 --to 1029
    node --no-warnings scripts/arena/tournament.mjs --x edison:-40 --y strategie --engine edison --decks blackwing,blackwingLotario,frogOtk
    node --no-warnings scripts/arena/tournament.mjs --x aktiv --y strategie --from 1 --to 490

`edison` spielt nur nach dem Netz, `edison:MS` rechnet MS Millisekunden je Frage, `edison:-N` genau N Probespiele. Eine andere Fassung des
Codes misst `variante@/pfad/zum/checkout`.
