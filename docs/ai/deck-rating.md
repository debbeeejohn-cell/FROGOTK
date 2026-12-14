# Deck-Rating: Wie gut spielt der Bot jedes Deck?

Stand 14.12.2026. Code: `scripts/arena/rating.mjs` (reine Funktionen), `scripts/arena/ladder.mjs` (Liga), Test
`scripts/arena/rating.test.mjs`. Ergebnis: `data/deck-ratings.json`.

## Problem

Jedes der 7 Decks aus `data/decks.json` soll eine Zahl von 100 (absolut schlecht) bis 2000 (Spitze) bekommen, die sagt, wie gut
**der Bot** dieses Deck spielt. Annahme des Nutzers: Die Decks sind theoretisch alle 1500+, der Rest ist Bot-Können.

Leopes Regel: alle starten bei 100, Sieg +2, Niederlage −1. Sie bleibt als Modus `leope` erhalten.

## Leopes Regel unter der Lupe

Erwartete Änderung je Partie bei Siegquote p: `2p − (1 − p) = 3p − 1`. Das ist schon ab p > 1/3 positiv. Die Zahl misst also
vor allem, **wie viele** Partien gespielt wurden, und erst danach, wie gut.

Simulation (feste Siegquote p, Mittel aus 200 Läufen, Grenzen 100..2000; Befehl siehe unten):

| p | nach 100 Partien | nach 500 | nach 2000 |
|---|---|---|---|
| 20 % | 101 | 102 | 101 |
| 34 % | 111 | 129 | 174 |
| 50 % | 153 | 351 | 1109 |
| 80 % | 241 | 799 | 2000 (Decke) |

Belege aus der echten Liga (unten):

- **Inflation:** blackwing hat nach Seeds 1–20 den Wert 441, nach Seeds 1–40 den Wert 777, bei gleicher Siegquote.
  Bradley-Terry bleibt bei 1500 / 1500.
- **Boden:** frogOtk (29 %), gigavise (14 %) und gigaviseDamien (13 %) stehen alle bei 100. Die Regel unterscheidet sie nicht.
- **Gegnerstärke zählt nicht:** Ein Sieg gegen gigavise (13 %) bringt so viel wie einer gegen blackwing (80 %).
- **Deck und Bot vermischt:** In Selbstspiel ist das Mittel aller Siegquoten 50 %, also steigt die Summe aller Ratings
  um 0,5 je Deck und Partie, ohne dass irgendein Bot besser wird.

Fazit: Als Zähler für „wie viel geübt“ taugt sie, als Rating nicht.

## Vergleich der Verfahren

| Verfahren | Gegnerstärke | konvergiert | Reihenfolge egal | Unsicherheit | trennt Bot vom Deck | Hier |
|---|---|---|---|---|---|---|
| Leope +2/−1 | nein | nein (wächst mit n) | fast (nur Grenzen) | nein | nein | Modus `leope` |
| Elo (K 16, sequenziell) | ja | ja, rauscht um ±K | nein: eine Reihenfolge streut ±28–36 (sd), Spannweite bis 147 | nein | nein | Modus `elo`, Mittel über 50 Reihenfolgen |
| Glicko-2 | ja | ja | nein | ja (RD) | nein | nicht gebaut: für eine abgeschlossene Liga liefert der BT-Fit dasselbe Mittel plus Standardfehler (≈ RD) ohne Reihenfolge |
| **Bradley-Terry-ML mit Priori** | ja | ja | ja (Fit über alle Partien) | ja (`btSe`) | relativ, siehe unten | **Modus `bt`, empfohlen** |
| Gepaart gegen Referenz-Bot | ja | ja | ja | ja | ja, absolut zur Referenz | `--ref`, braucht zweiten Bot in der Liga |

## Empfehlung: `bt` = Deckpotenzial − Bot-Lücke

1. Alle Partien einer Liga gehen in einen Bradley-Terry-Fit (Maximum Likelihood, Elo-Einheiten: 400 Punkte Abstand = 10:1).
   Remis zählt halb, offene Partien (Zug 40 erreicht) gar nicht. Eine schwache Normal-Priori (σ = 400) hält 0 %/100 % endlich.
2. Weil die Decks laut Annahme gleich stark sind (1500), ist jeder Abstand im Fit Bot-Lücke. Das am besten gespielte Deck
   bekommt 1500, jedes andere `1500 − Abstand`. Geklemmt auf 100..2000.
3. `btSe` ist der Standardfehler in Elo-Punkten (wie RD bei Glicko). Mehr Partien → kleiner, der Wert selbst bleibt stehen.
4. Mit einer Referenz-Variante in der Liga (`--ref bot-v0`, Partien `deck@bot-v0`) wird statt „bestes Deck = 1500“ das Mittel
   der Referenz auf einen festen Wert gesetzt. Dann wird auch eine Verbesserung sichtbar, die alle Decks gleich trifft.
5. Leopes Zahl und Elo stehen daneben in derselben Datei, damit man vergleichen kann.

## Benutzen

```
node --no-warnings scripts/arena/ladder.mjs --seeds 40 --out /tmp/ladder.jsonl      # schreibt /tmp/deck-ratings.json; ins Repo nur mit --ratings data/deck-ratings.json
node --no-warnings scripts/arena/rating.test.mjs
```

- Optionen: `--base 1` (Seeds `seedWords(BigInt(base + i))`, i = 0..N−1, für alle Paare gleich, wie `watch.mjs`),
  `--decks a,b`, `--botA`, `--botB` (`''` aktueller Bot, `passiv`, `bot-v0`, `advisor` nur für B), `--ratings <datei>`, `--ref <variante>`.
- Paare: alle geordneten Paare ohne Spiegel, A beginnt immer, also spielt jedes Deck je Paar beide Seiten. 42 Paare.
- Hook für Indikatoren: `play(env, deckA, deckB, seed, { playA, playB, onDecision(m, g, resp, side) })`.
- Aus einer JSONL-Datei neu rechnen: `rateGames(lines)` aus `rating.mjs` (oder `report` aus `ladder.mjs` mit Wilson).
- Simulation oben: Schleife mit `leopeUpdate` über n Zufallspartien mit Siegquote p, 200 Läufe gemittelt.

## Stand nach Phase 2 (Datei `data/deck-ratings.json`)

Die Datei hält jetzt den Abschlusslauf der Bot-Verbesserungen: aktueller Bot gegen `bot-v0` in beiden Richtungen, Seeds 9001–9040,
3360 Partien, Anker Mittel(`deck@bot-v0`) = 1500 (`--ref bot-v0`, zusammengeführt mit `--from a.jsonl,b.jsonl`). Damit sind die Zahlen
absolut zur Referenz: frogOtk 1471, gigavise 1483, gigaviseDamien 1481, jinzoOtk 1728, jinzoOtkCyberdueler 1744, blackwing 1849,
blackwingLotario 1862 (bot-v0 auf denselben Decks: 1354, 1193, 1022, 1694, 1683, 1755, 1798). Vorher/nachher je Änderung:
`docs/ai/deck-indicators.md`, Abschnitt „Phase 2: Verbesserungen“. Die Tabelle unten ist der ältere Selbstspiel-Lauf (Phase 1).

## Ergebnis Phase 1 (aktueller Bot auf beiden Seiten, 40 Seeds × 42 Paare = 1680 Partien, 34 offen)

| Deck | leope | elo | **bt (empfohlen)** | ± | Siegquote (95 % Wilson) | Partien |
|---|---|---|---|---|---|---|
| blackwing | 777 | 1803 | **1500** | 22 | 80 % (77–84 %) | 478 |
| blackwingLotario | 761 | 1784 | **1487** | 22 | 79 % (76–83 %) | 479 |
| jinzoOtkCyberdueler | 574 | 1669 | **1362** | 21 | 66 % (62–70 %) | 480 |
| jinzoOtk | 550 | 1652 | **1346** | 21 | 65 % (60–69 %) | 480 |
| frogOtk | 100 | 1307 | **990** | 24 | 29 % (25–33 %) | 469 |
| gigavise | 100 | 1146 | **822** | 28 | 14 % (11–17 %) | 453 |
| gigaviseDamien | 100 | 1140 | **808** | 28 | 13 % (10–16 %) | 453 |

- Laufzeit: 103 s für 1680 Partien in einem Prozess, je Partie im Mittel 61 ms (Median 55, p95 107).
- Stabilität: Seeds 1–20 gegen 21–40 ergeben bt 1500/1500, 1474/1500, 993/989, 835/807, 873/743, 1320/1374, 1370/1354.
  gigaviseDamien schwankt am stärksten (130 Punkte), der Rest um höchstens 54.
- Lesart: Der Bot spielt Blackwing am besten, Frog OTK rund 500 Punkte schlechter (gewinnt gegen den Bot-Blackwing etwa 5 %),
  Gigavise rund 700 Punkte schlechter. Gerade Frog OTK ist ein Kombodeck, das menschlich gespielt deutlich stärker ist:
  Die Lücke ist dort Bot-Können, nicht Deck.
- Erster Spieler gewinnt 846 von 1646 entschiedenen Partien (51 %), der Zugvorteil ist klein.

## Grenzen

- **Annahme „alle Decks gleich stark“:** Ohne sie lassen sich Deck und Bot aus reinem Selbstspiel nicht trennen. Ist ein Deck
  wirklich schwächer, erscheint das hier als Bot-Lücke.
- **Anker „bestes Deck = 1500“** ist eine Obergrenze: Auch Blackwing spielt der Bot nicht perfekt. Eine gleichmäßige Verbesserung
  des Bots auf allen Decks ändert `bt` nicht. Abhilfe: Referenz-Bot in die Liga (`--botB bot-v0 --ref bot-v0`, siehe Stand nach Phase 2). Der eingefrorene
  Bot braucht den git worktree `.arena/bot-v0` (legt `watch.mjs` beim ersten Aufruf an).
- **Nicht transitiv:** Bradley-Terry nimmt eine Stärke je Deck an. Echte Matchups sind einseitig (gigavise gegen blackwing 0/40)
  und teils Schere-Stein-Papier. Das Rating ist ein Mittel über das Feld der 7 Decks, keine Matchup-Tabelle.
- **Selbstspiel-Spiegel:** Der Gegner ist immer derselbe Bot. Spielt der Bot ein Deck schlecht, spielt er es auch als Gegner
  schlecht; das geht in die Gegnerstärke ein.
- **Offene Partien** (Zug 40 erreicht, 2 %) fallen heraus, nicht als Niederlage.
- Unabhängige Partien angenommen; gleiche Seeds für alle Paare machen die Paare vergleichbar, nicht unabhängig.
