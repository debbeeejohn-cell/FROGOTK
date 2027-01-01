# Schule: neuer Bot lernt vom alten, ein Richter passt auf

Stand 14.12.2026. Code: `scripts/schule/`. Daten: `data/schule/` (Schüler-Gewichte gepackt in `schueler.json.gz`). Test: `node --no-warnings scripts/schule/schule.test.mjs`.

## Die drei Rollen

| Rolle | Wer | Weiß über Yu-Gi-Oh! | Datei |
|---|---|---|---|
| **Schüler** | neuer, lernender Bot | nichts. Er sieht Kartennummern (ohne Namen oder Text), Zahlen in Stufen, Anzahlen, Phase, LP und die legalen Antworten der Engine. Er kennt keine Regeln und keine Faustregeln. | `student.mjs` |
| **Lehrer** | der bisherige aktive Bot (Combo-Pläne `data/combos/<deck>.json` über `js/combo-plan.js`, dann `js/decide.js` `botPlay`, sonst `botAnswer`), plus Korrekturen | seine Faustregeln und Combo-Linien | `teacher.mjs` |
| **Richter** | spielt eine Frage in der echten Partie mit beiden Antworten aus | sieht alles (beide Hände, die Stapel), wie ein Schiedsrichter am Tisch | `judge.mjs` |

Combo-Pläne im Lehrer (22.12.2026): Mit Gigavise und gigaviseDamien (gleiche Plan-Datei, alle Plan-Karten in beiden Listen) spielt der
Lehrer zuerst die Combo-Linien; `match.mjs` gibt jedem Platz sein eigenes Deck als `deckName` mit, der Haken hängt je Partie und Platz daran.
Gepaart gegen den Lehrer ohne Pläne (je Deck gegen die 6 anderen, 60 Seeds, beide Plätze, 1440 Paare): 31 Partien gewonnen statt verloren,
6 umgekehrt (Vorzeichentest p < 0,001); ein Plan startet in etwa 5 % der Partien. `teacher(env, korr, { plans: false })` schaltet sie ab. Übergabe aller Gigavise-Video-Änderungen: `docs/ai/gigavise-mentor.md`.

Sichtgrenze: Der Schüler sieht beim Spielen nur, was ein Spieler sieht (`observe`): eigene Hand, offene Karten, Anzahlen.
Verdeckte Gegnerkarten sind „verdeckt“, die Gegnerhand ist nur eine Zahl. Der Test prüft das in echten Partien. Nur der
Richter sieht mehr, und er urteilt nur im Training.

Die Regeln bestimmt immer die Engine: Jede Antwort, die der Schüler geben kann, hat die Engine angeboten. Bei Summen und
Ansagen (Kartenname, Zahl, Typ) antwortet er noch mechanisch mit der ersten gültigen Antwort. Bei Gleichstand wählt er
zufällig, nicht „die erste“: Die Engine listet Beschwörungen vor „Zug beenden“, das wäre schon Wissen.

## Eine Lektion

Der Schüler spielt gegen den Lehrer. An jeder Stelle, an der er wählen muss:

1. Der Lehrer sagt, was er tun würde (Lektion).
2. Sind sich beide einig und der Schüler sicher (Wahrscheinlichkeit ≥ 60 %), lernt er das und spielt weiter.
3. Sonst **fragt der Schüler**: „Warum a (Lehrer) und nicht b (mein Favorit bzw. meine zweite Wahl)?“
4. Der Lehrer **begründet**, wenn seine Regeln einen Grund haben (z. B. „Normalbeschwörung (Wert 3000) vor Falle setzen
   (Wert 500)“), oder sagt „weiß ich nicht“ (Standardantwort, Gleichstand, die andere Aktion steht nicht auf seiner Liste).
5. Der **Richter** prüft jede Antwort ohne Begründung und 20 % der begründeten (höchstens 4 Prüfungen je Partie):
   Er spielt die Partie bis zu dieser Stelle nach, spielt einmal a und einmal b und lässt beide mit dem Lehrer auf beiden
   Seiten zu Ende laufen, in 3 Welten mit je etwas Zufall. Klar besser heißt: deutlich mehr Siege, oder bei gleich vielen
   Siegen nach dem nächsten Gegnerzug 1500 Punkte Vorsprung (LP + ATK auf dem Feld + 300 je Karte).
   - Richter bestätigt a: Schüler lernt a doppelt.
   - Richter sagt b: **der Richter antwortet beiden**. Der Schüler lernt b, der Lehrer bekommt eine Korrektur „statt a lieber b“.
     Hatte der Lehrer a begründet, zählt das als **Unfug** (Spalte `unfug`).
   - Kein klarer Unterschied, Lehrer hatte einen Grund: Schüler lernt a.
   - Kein klarer Unterschied und kein Grund: **Unklarheit**, nichts wird gelernt, der Fall kommt auf Leopes Liste.
   - Welten, in denen die Engine einen Fehler meldet, abbricht oder die Antwort ablehnt (`g.rejected`), zählen nicht. Bleibt für
     a oder b keine übrig, ist das Urteil **ungültig** (Spalte `richterUngueltig`): nichts wird gelernt, keine Unklarheit.
     Vorher zählte so eine Welt still als Unentschieden. Nachmessung 15.12.: 99 Prüfungen, 0 ungültig.
6. Ohne Prüfung und ohne Grund lernt der Schüler a nur leise (Gewicht 0,3).

**Eigenständig** (ab Runde 2 jede zweite Partie): Der Schüler fragt nicht den Lehrer, sondern lässt den Richter seine zwei
besten Antworten vergleichen. So lernt er auch dort weiter, wo der Lehrer nichts weiß oder falsch liegt. Hätte der Lehrer
an dieser Stelle die schlechtere Antwort genommen, bekommt auch er eine Korrektur: Der Schüler hat ihm etwas beigebracht.

## Gegenseitig besser werden

- Der Schüler lernt vom Lehrer (Lektionen) und vom Richter (Fragen, eigenständige Prüfungen).
- Der Lehrer lernt aus den Urteilen des Richters und aus Leopes Korrekturen (`data/schule/korrekturen.json`). Eine Korrektur
  heißt „in dieser Art Lage statt a lieber b“ (Fragetyp, wessen Zug, ob der Gegner Monster hat, a, b) und gilt überall dort.
- **Richter-Korrekturen kommen erst auf Probe.** In der Prüfung spielt der Lehrer mit den neuen Korrekturen gegen sich selbst
  ohne sie (gleiche Seeds, beide Plätze). Gewinnt er damit mehr Partien, gelten sie, sonst fallen sie weg (`probe` im Verlauf).
  Grund: Im ersten Lauf ohne Probe hat der Lehrer 78 Korrekturen gesammelt und gegen sich ohne Korrekturen von 126 auf 107
  von 280 Siegen verloren. Ein einzelnes Urteil in einer Partie gilt nicht in jeder ähnlichen Lage. Leopes Korrekturen gelten sofort.
- Gemessen wird beides in jeder Runde: Schüler gegen Lehrer und Lehrer gegen den Lehrer ohne Korrekturen (`lehrer-v0`).

## Unklarheiten (Leopes Liste)

`data/schule/unklarheiten.json`, häufigste zuerst. Ein Eintrag:

```json
{
 "id": "gigavise-100001-3", "anzahl": 2, "deck": "gigavise",
 "lage": "Zug 1 (eigener Zug), LP 8000 gegen 8000. Hand: … Gegner: keine Monster, …",
 "stand": { "zug": "1 (eigener Zug)", "phase": "Main Phase 1", "lp": "8000 gegen 8000", "hand": "…",
   "ich": { "monster": "…", "zauberFallen": "Reckless Greed (gesetzt)", "feldzauber": "–", "friedhof": "…", "verbannt": "–", "deck": 33 },
   "gegner": { "monster": "verdecktes Monster", "zauberFallen": "gesetzte Karte", "…": "…", "hand": 5 },
   "kette": "Ich habe One for One aktiviert (Kettenglied 1)", "angriff": "–" },
 "frage": "Warum „Normalbeschwören: Lonefire Blossom“ und nicht „Setzen: Super Solar Nutrient“?",
 "a": "Normalbeschwören: Lonefire Blossom", "b": "Setzen: Super Solar Nutrient",
 "optionen": ["Normalbeschwören: Lonefire Blossom", "Setzen: Super Solar Nutrient", "Battle Phase", "Zug beenden", "…"],
 "lehrer": "Normalbeschwörung steht auf meiner Liste, die andere Aktion nicht. Warum, weiß ich nicht genau.",
 "richter": "Mit a: 1 von 3 Welten gewonnen, … Kein klarer Unterschied.",
 "korrektur": null, "wahl": null, "notiz": ""
}
```

Beantworten: `"wahl"` auf den Text einer der `optionen` setzen (alle Aktionen, die die Engine an der Stelle anbietet),
in `"notiz"` gern der Grund. Das Unklarheiten-Studio fragt dafür „Was würdest du hier machen und warum?“ und zeigt alle
Optionen als Knöpfe. Die alte Form `"korrektur": "a"` (der Lehrer hatte recht) bzw. `"b"` gilt weiter. Der nächste Lauf von
`train.mjs` lernt daraus: Der Schüler übt die gewählte Aktion (Gewicht 3). Weicht sie vom Lehrer ab, bekommt der Lehrer eine
Korrektur von Leope („statt a lieber die gewählte Aktion“); ist es die Wahl des Lehrers, fällt eine gegenteilige
Richter-Korrektur weg. Der Eintrag verschwindet
dann von der Liste. Die Lernspur dazu (Merkmale der Lage) liegt in `unklarheiten-lern.json`.

`stand` ist der volle Spielstand, wie ihn der Spieler am Tisch sieht: eigene Karten mit Namen (auch gesetzte), gegnerische
verdeckte Karten nur als „verdecktes Monster“ bzw. „gesetzte Karte“, dazu Friedhöfe, Verbannte, Phase, offene Kette und
laufender Angriff. Einträge vor dem 15.12. hatten nur `lage`, Einträge vor dem 16.12. keine `optionen`; beide Male wurde
die Liste neu erzeugt.

## Rating

`scripts/arena/rating.mjs` aus dem Deck-Rating, unverändert. Jede Runde endet mit einer Prüfung: alle 7 Decks im Spiegel
(gleiches Deck auf beiden Seiten), 20 Seeds, jeder Bot auf beiden Plätzen (gepaart), Schüler ohne Zufall.

- `rating` = Bradley-Terry, verankert: Lehrer ohne Korrekturen (`lehrer-v0`) = 1500. Ein Schüler, der so stark wie der
  Lehrer spielt, steht bei 1500, ein besserer darüber. Skala 100..2000 wie beim Deck-Rating.
- `leope` = Leopes Regel (Start 100, Sieg +2, Niederlage −1) über alle Prüfungen bisher.
- `gegenLehrer` = Siege des Schülers gegen den Lehrer mit Wilson-Intervall (offene Partien zählen als nicht gewonnen).

Der Verlauf steht in `data/schule/verlauf.json` (eine Zeile je Runde, mit allen Prüfungspartien).

## Ergebnis des ersten Laufs (14.12.2026)

Befehl: `train.mjs --runden 1 --lektionen 0 --pruefung 20 --neu`, dann `--runden 8 --lektionen 40 --pruefung 20`
(~2,5 min je Runde, ein CPU-Kern). Prüfung: 7 Decks × 20 Seeds × beide Plätze = 280 Partien je Paarung.

| Runde | Lektionen bisher | Schüler gegen Lehrer | Schüler-Rating | Lehrer gegen lehrer-v0 | Lehrer-Rating | Korrekturen (Probe) |
|---|---|---|---|---|---|---|
| 1 | 0 (weiß nichts) | 5 / 280 (2 %) | 876 | 126 / 280 | 1501 | 0 |
| 2 | 40 | 111 / 280 (40 %) | 1441 | 126 / 280 | 1500 | 0 (11 abgelehnt) |
| 3 | 80 | 123 / 280 (44 %) | 1476 | 126 / 280 | 1500 | 10 (angenommen) |
| 4 | 120 | 139 / 280 (50 %) | 1524 | 127 / 280 | 1501 | 21 |
| 6 | 200 | 132 / 280 (47 %) | 1503 | 128 / 280 | 1503 | 21 |
| 8 | 280 | 139 / 280 (50 %) | 1509 | 126 / 280 | 1497 | 39 |
| 9 | 320 | 128 / 280 (46 %) | 1482 | 126 / 280 | 1496 | 39 |

Gleich starke Bots gewinnen hier etwa 126 von 280 (offene Partien zählen als nicht gewonnen), das zeigt Lehrer gegen sich selbst.

- **Der Schüler hat das Niveau des Lehrers erreicht**: von 2 % auf 46–50 % Siege gegen ihn nach 80–120 Lektionen.
  Besser als der Lehrer ist er noch nicht messbar: Ab Runde 4 schwankt er um 1500 ± 22 (Standardfehler).
- **Der Lehrer ist nicht messbar besser geworden.** 39 Korrekturen haben die Probe bestanden, gegen lehrer-v0 bleibt er bei
  126 von 280. Die Probe ist knapp entschieden (z. B. 127 gegen 126), sie verhindert Schaden, beweist aber keinen Nutzen.
- Je Runde: etwa 150–280 Warum-Fragen, ein Drittel davon begründet der Lehrer, 55–78 Prüfungen durch den Richter,
  0–2 Fälle „Unfug“, 2–9 Antworten des Richters, gut 50 Unklarheiten (302 verschiedene auf der Liste).
- Leopes Zählung (+2/−1) steigt mit jeder Partie, der Lehrer steht nach 9 Runden an der Decke 2000, der Schüler bei 1045.
  Darum ist `rating` die Zahl, die die Stärke zeigt (siehe `deck-rating.md`).

Nächste Hebel, falls der Schüler den Lehrer überholen soll: mehr eigenständige Partien gegen sich selbst statt gegen den
Lehrer, Fortsetzungen im Richter, die nicht nur der Lehrer spielt, und Leopes Antworten auf die häufigsten Unklarheiten.

## Vergleich: weiter mit dem Lehrer oder Selbstspiel (15.12.2026)

Beide Läufe starten mit dem Schüler aus Runde 9 (128 von 280 gegen den Lehrer), je 6 Runden mit 40 Partien, gleiche Prüfung
(280 gepaarte Partien gegen den Lehrer, gleiche Seeds wie bisher). Befehle:
`train.mjs --runden 6 --lektionen 40 --pruefung 20 --ordner <Kopie von data/schule>`, einmal ohne und einmal mit `--selbstspiel`.

- **Weiter mit dem Lehrer** (wie bisher: Lektionen, jede zweite Partie eigenständig): 122, 130, 128, 123, 123, 131 von 280.
  Rating 1418 bis 1452. Der Schüler hält das Niveau des Lehrers, wird aber nicht besser.
- **Selbstspiel** (`--selbstspiel`: Schüler gegen sich selbst, er lernt nur über den Richter, keine Lektionen): 81, 79, 84, 78,
  65, 72 von 280. Rating 1272 bis 1331. Der Schüler wird **deutlich schlechter**, schon nach der ersten Runde.

Warum (Vermutung, nicht gemessen): Im Selbstspiel fragt der Schüler den Richter nur, wo er unsicher ist (etwa 155 Urteile je
Runde), und lernt sonst nichts. Seine Gegner sind er selbst, die Lagen weichen von den Partien gegen den Lehrer ab, und ohne
Lektionen verschiebt jedes Richterurteil die Gewichte ohne Gegenhalt. Selbstspiel in dieser Form ist darum nicht der Weg zum
Überholen. Die Daten in `data/schule/` sind die vom 14.12., beide Versuche lagen in Kopien.

## Benutzen

```
node --no-warnings scripts/schule/train.mjs --runden 3 --lektionen 40 --pruefung 20   # weiterlernen (~2 min je Runde)
node --no-warnings scripts/schule/train.mjs --neu ...                                # Schüler von vorn (Unklarheiten und Korrekturen bleiben)
node --no-warnings scripts/schule/train.mjs --ordner /tmp/versuch ...                 # Versuch außerhalb von data/schule
```

Weitere Schalter: `--decks frogOtk,blackwing`, `--richter 4` (Prüfungen je Partie), `--stichprobe 0.2`, `--selbstspiel` (Schüler gegen sich selbst, nur Richter).

## Grenzen

- Der Schüler ist ein lineares Modell über gehashte Merkmalspaare (Antwort × Lage). Klein und auf der CPU in Sekunden
  trainierbar; ein Netz erst, wenn das messbar sättigt.
- Der Richter urteilt mit dem Lehrer als Fortsetzung. Was der Lehrer gar nicht spielt (z. B. Tributbeschwörung), bewertet
  er schwächer, als es ist.
- Der Richter sieht die echten Karten. Ein Urteil gilt für diese Partie; über viele Partien gemittelt lernt der Schüler
  daraus, was im Schnitt besser ist, aber einzelne Urteile können Glück enthalten.
- Lehrer-Korrekturen gelten für grobe Lagen (zwei Merkmale). Eine Korrektur kann in einer ähnlichen, aber anderen Lage
  falsch sein; darum misst die Prüfung den Lehrer jede Runde gegen `lehrer-v0`.
