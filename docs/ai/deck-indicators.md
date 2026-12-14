# KI-Indikatoren je Deck: Warum spielt der Bot ein Deck schwach?

Stand: 14.12.2026, Bot = aktueller `botPlay` (js/decide.js) auf beiden Seiten. Deckpläne: `data/deck-plans.json`.

```
node --no-warnings scripts/arena/deck-report.mjs 30                 # alle 7 Decks × 7 Gegner, 30 Seeds, ca. 105 s
node --no-warnings scripts/arena/deck-report.mjs 30 advisor         # Seite B spielt den Advisor (langsam: ca. 2 s je Partie)
node --no-warnings scripts/arena/deck-report.mjs 5 --decks frogOtk,blackwing --json /tmp/r.json --plans /tmp/plans.json
node --no-warnings scripts/arena/indicators.test.mjs                # Test
node --no-warnings scripts/arena/watch.mjs <A> <B> <seed>           # Beispiel nachsehen (A = Erster/unten, B = Zweiter/oben)
```

## Aufbau

- `scripts/arena/indicators.mjs`: `indicatorHook(table, plan, side)` liefert einen Beobachter. `rec.observe(m, g, resp)` wird vor
  jeder Antwort einer Seite aufgerufen (für den Bot im `botHook`, für die gespiegelte Seite in der Spielschleife mit dem Spiegel
  `Object.create(g)`). `gameIndicators(g, rec, errors)` fasst am Ende zusammen. `bestDamage(atks, foes)` = größter Schaden einer
  Battle Phase (Vollsuche über Angreifer → Ziel/direkt/keiner).
- `scripts/arena/deck-report.mjs`: spielt jedes geordnete Paar (49 inkl. Spiegel) mit Seeds 1..N (`seedWords(s)` wie `watch.mjs`)
  und beobachtet BEIDE Seiten. Jedes Deck hat so je Seed 7 Partien als Erster und 7 als Zweiter. Mit Variante (`advisor`,
  `passiv`) spielt nur Seite B die Variante, und nur Seite B zählt.
- Sichtgrenze: `observe` nutzt nur, was die Seite fair weiß (eigene Hand, eigenes Extra Deck, offenes Feld, Prompt der Engine,
  LP). Verdeckte Gegnerkarten gehen nur als „verdeckt“ mit Schätzwert ein (Monster 1500 wie in decide.js, Zauber/Falle 1000).
  `gameIndicators` darf das Endbrett lesen (Auswertung, kein Bot-Input). Nichts davon fließt in Entscheidungen.
- Ohne `data/deck-plans.json` laufen alle deck-unabhängigen Indikatoren; die planabhängigen (keyCardDead, bombUnused, comboFailed,
  killLate, plan-`waste`) fehlen dann.

## Definitionen (je Partie, aus Sicht der beobachteten Seite)

Jeder Indikator hat `hit` (ausgelöst ja/nein), `opp` (gab es eine Gelegenheit), `turn` (erster Fall) und `text`. Einige haben dazu
eine Rate je Gelegenheit (`rate = [Treffer, Gelegenheiten]`).

| Indikator | Definition |
|---|---|
| missedLethal (hart) | Battle Phase verlassen (TO_M2/TO_EP), obwohl die Summe der direkt angreifbaren Monster ≥ Gegner-LP war; oder Zug ohne Battle Phase beendet, Gegner ohne Monster, ATK-Summe ≥ LP. Wie die Schiedsrichter-Regel. |
| lethalNotConverted | Im ersten Battle-Fenster des Zugs (oder beim Beenden ohne Battle Phase) ergab `bestDamage` ≥ Gegner-LP (Verteidiger: offene Werte, verdeckt = 1500), der Gegner lebte nach dem Zug, und der Gegner hat in diesem Abschnitt NICHTS gekettet. Misst schlechte Angriffsreihenfolge/-ziele. |
| lethalInterrupted | wie oben, aber mit Gegnerkette (Gorz, Mirror Force, …): kein Bot-Fehler, nur zur Trennung. |
| keyCardDead | Karte aus `keyCards` ∪ `bombs` (ohne `holdCards`) wurde in einem eigenen Zug als Beschwörung/Spezialbeschwörung/Aktivierung **aus der Hand** angeboten und lag am Zugende noch in der Hand, in ≥ 2 eigenen Zügen. |
| bombUnused | Bombe gezogen (je in der eigenen Hand gesehen) oder angeboten (Extra Deck), aber nie beschworen/aktiviert (Ereignisse `summon`/`chain` der Seite). |
| normalSummonUnused | Eigene Züge, in denen eine Normalbeschwörung oder ein Monster-Setzen angeboten, aber nicht genutzt wurde. Rate je Zug. |
| tributeSummonUnused | Teilmenge: unter den Angeboten war eine Karte Stufe ≥ 5 (Tribut, Gemini oder Sonderregel wie Sirocco). Rate je solchem Zug. |
| extraSummonUnused | Extra-Deck-Beschwörung angeboten, im ganzen Zug keine gemacht. Rate je Zug. |
| graveEffectUnused | Effekt aus dem Friedhof angeboten (Fishborg Blaster, Plaguespreader), im ganzen Zug keiner genutzt. Rate je Zug. |
| removalWaste | Kartenwahl auf dem Gegnerfeld nach eigener Aktivierung (kein Angriffsziel). Wert: Spielstein 0, offenes Monster ATK, verdecktes Monster 1500, verdeckte Z/F 1000, offene Z/F 1200. Verschwendet, wenn ein anderes wählbares Gegnerziel ≥ 1000 mehr wert war, oder `plan.removal[].waste` (nur als Liste von Namen/`token`/`facedownST`/`facedownMonster`; Prosa wird ignoriert). Rate je Ziel. |
| setTrapsUnused | Am Ende noch verdeckt liegende eigene Karte, die mindestens ein angebotenes Kettenfenster abgelehnt hat. |
| comboFailed | Eine Menge aus `comboPieces` lag gleichzeitig vor (Hand + offenes Feld, Extra-Deck-Teile zählen als vorhanden, mindestens ein Teil muss aus Hand/Feld kommen; Mehrfachnennung zählt), aber kein `synchroTargets` wurde je beschworen. Grob: nicht jede Combo endet in einem Synchro. |
| killLate | Nur Siege: Sieg erst nach `targetKillTurn` eigenen Zügen. |
| Tempo | `killTurn` (eigene Züge bis zum Sieg), Schaden je eigenem Zug, Handgröße am Ende bei Niederlage (tote Hand). |
| actionCap | Ein eigener Zug mit > 15 Hauptphasen-Entscheidungen (MAX_ACTIONS_PER_TURN in decide.js, Schleifen). |
| engineError / openGame | Engine-Fehler oder Ausnahme / Partie bei Zug 40 offen. |

Schwächen-Ranking: Kosten = Auslösequote × (Siegquote ohne − Siegquote mit), innerhalb von Schichten gleicher Partielänge
(eigene Züge ≤ 3, 4–6, 7–10, > 10), gewichtet mit den Partien mit Auslösung. Lange Partien lösen sonst fast alles öfter aus.
Indikatoren in ≥ 90 % der Partien heißen „Dauerbefund“: ohne Vergleichsgruppe ist ihre Wirkung nicht schätzbar, sie sind aber
immer da. Alles bleibt korrelativ; der Beweis ist ein gepaarter Vergleich nach der Bot-Änderung (`scripts/bot-eval.mjs`).

## Ergebnis (30 Seeds je Paar, 1470 Partien, 2940 beobachtete Seiten, 105 s ≈ 70 ms je Partie)

Siegquote = Siege / beendete Partien; „als Erster/Zweiter“ = Siege / alle Partien (offene zählen dort mit).
Keine Engine-Fehler. missedLethal: 0 in allen Decks (der Bot greift bei sicherem Lethal immer an).

### Deck-Indikatoren (30 Seeds je Paar, Variante aktiv, 1470 Partien, 105 s)

| Deck | Partien | Siegquote (95 %) | als Erster | als Zweiter | Kill-Zug (eigene) | Schaden/Zug | tote Hand bei Niederlage |
|---|---|---|---|---|---|---|---|
| frogOtk | 420 | 32 % (28 %–37 %) | 32 % | 30 % | 9.1 | 468.2 | 4.7 |
| gigavise | 420 | 17 % (13 %–21 %) | 15 % | 15 % | 9.8 | 259.3 | 4.3 |
| gigaviseDamien | 420 | 18 % (14 %–22 %) | 19 % | 14 % | 9.5 | 272.5 | 4.3 |
| jinzoOtk | 420 | 62 % (58 %–67 %) | 66 % | 59 % | 6.0 | 1212.7 | 3.4 |
| jinzoOtkCyberdueler | 420 | 65 % (61 %–70 %) | 66 % | 65 % | 5.7 | 1327.2 | 2.7 |
| blackwing | 420 | 75 % (70 %–79 %) | 79 % | 70 % | 5.7 | 1384.4 | 1.9 |
| blackwingLotario | 420 | 75 % (70 %–79 %) | 75 % | 74 % | 5.7 | 1422.1 | 1.8 |

Auslösequote je Partie (Anteil Partien mit mindestens einer Auslösung); in Klammern Siegquote mit / ohne Auslösung.

| Deck | Lethal verschenkt (direkt) | Lethal auf dem Feld, nicht umgesetzt | Schlüsselkarte tot in der Hand | Bombe gezogen, nie eingesetzt | Normalbeschwörung ungenutzt | Stufe-5+-Beschwörung ungenutzt | Extra Deck angeboten, nicht beschworen | Friedhofseffekt ungenutzt | Entfernung verschwendet | Falle gesetzt, Fenster ausgelassen | Combo gezogen, Linie nicht gemacht | Aktionsgrenze erreicht | Engine-Fehler | offen (Zuglimit) |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| frogOtk | 0 % (–/31 %) | 1 % (60 %/31 %) | 96 % (32 %/19 %) | 61 % (36 %/24 %) | 49 % (37 %/25 %) | 42 % (40 %/24 %) | 6 % (48 %/30 %) | 47 % (34 %/29 %) | 4 % (17 %/32 %) | 0 % (–/31 %) | 83 % (30 %/36 %) | 3 % (25 %/31 %) | 0 % (–/31 %) | 3 % (0 %/32 %) |
| gigavise | 0 % (–/15 %) | 1 % (60 %/15 %) | 93 % (16 %/0 %) | 95 % (16 %/9 %) | 38 % (32 %/5 %) | 38 % (32 %/5 %) | 2 % (44 %/15 %) | 0 % (–/15 %) | 6 % (20 %/15 %) | 0 % (0 %/15 %) | 73 % (14 %/19 %) | 0 % (–/15 %) | 0 % (–/15 %) | 10 % (0 %/17 %) |
| gigaviseDamien | 0 % (–/17 %) | 0 % (100 %/16 %) | 93 % (17 %/11 %) | 93 % (17 %/10 %) | 36 % (35 %/6 %) | 36 % (35 %/6 %) | 5 % (60 %/14 %) | 0 % (–/17 %) | 8 % (22 %/16 %) | 0 % (–/17 %) | 73 % (18 %/14 %) | 0 % (–/17 %) | 0 % (–/17 %) | 7 % (0 %/18 %) |
| jinzoOtk | 0 % (–/62 %) | 5 % (74 %/62 %) | 80 % (63 %/61 %) | 81 % (61 %/67 %) | 45 % (74 %/53 %) | 45 % (74 %/53 %) | 2 % (71 %/62 %) | 0 % (–/62 %) | 3 % (21 %/64 %) | 0 % (–/62 %) | 45 % (66 %/60 %) | 0 % (–/62 %) | 0 % (–/62 %) | 0 % (–/62 %) |
| jinzoOtkCyberdueler | 0 % (–/65 %) | 4 % (76 %/65 %) | 73 % (67 %/63 %) | 84 % (68 %/54 %) | 50 % (71 %/60 %) | 50 % (71 %/60 %) | 3 % (86 %/65 %) | 30 % (65 %/66 %) | 5 % (53 %/66 %) | 2 % (100 %/65 %) | 50 % (68 %/63 %) | 0 % (–/65 %) | 0 % (–/65 %) | 0 % (–/65 %) |
| blackwing | 0 % (–/74 %) | 1 % (75 %/74 %) | 78 % (76 %/69 %) | 80 % (79 %/54 %) | 41 % (68 %/78 %) | 40 % (68 %/78 %) | 10 % (80 %/73 %) | 2 % (56 %/74 %) | 10 % (68 %/75 %) | 15 % (84 %/72 %) | 27 % (60 %/79 %) | 0 % (–/74 %) | 0 % (–/74 %) | 1 % (0 %/75 %) |
| blackwingLotario | 0 % (–/75 %) | 1 % (100 %/74 %) | 80 % (77 %/64 %) | 68 % (79 %/66 %) | 52 % (71 %/79 %) | 52 % (71 %/79 %) | 11 % (91 %/73 %) | 3 % (54 %/75 %) | 10 % (65 %/76 %) | 27 % (87 %/70 %) | 27 % (59 %/80 %) | 0 % (–/75 %) | 0 % (–/75 %) | 0 % (0 %/75 %) |

Raten je Gelegenheit (95 %): Normalbeschwörung = ungenutzte / angebotene Züge, Entfernung = verschwendete / alle Ziele auf dem Gegnerfeld.

| Deck | Normalbeschwörung ungenutzt je Zug | davon Stufe 5+ je Zug | Extra Deck ungenutzt je Zug | Friedhofseffekt ungenutzt je Zug | Entfernung verschwendet je Ziel | Sieg später als Plan (unter Siegen) |
|---|---|---|---|---|---|---|
| frogOtk | 18 % (16 %–19 %) | 29 % (27 %–32 %) | 46 % (39 %–54 %) | 100 % (100 %–100 %) | 7 % (5 %–11 %) | 100 % (97 %–100 %) |
| gigavise | 22 % (20 %–24 %) | 65 % (61 %–68 %) | 12 % (7 %–19 %) | – | 5 % (4 %–8 %) | 80 % (68 %–88 %) |
| gigaviseDamien | 21 % (19 %–23 %) | 61 % (57 %–65 %) | 31 % (23 %–40 %) | – | 7 % (5 %–10 %) | 79 % (68 %–87 %) |
| jinzoOtk | 19 % (17 %–21 %) | 43 % (39 %–46 %) | 12 % (7 %–20 %) | – | 7 % (4 %–11 %) | 96 % (93 %–98 %) |
| jinzoOtkCyberdueler | 21 % (19 %–23 %) | 51 % (48 %–55 %) | 8 % (5 %–12 %) | 100 % (99 %–100 %) | 13 % (9 %–19 %) | 80 % (74 %–84 %) |
| blackwing | 18 % (17 %–20 %) | 34 % (32 %–37 %) | 12 % (9 %–15 %) | 100 % (90 %–100 %) | 7 % (5 %–9 %) | 55 % (49 %–60 %) |
| blackwingLotario | 24 % (23 %–26 %) | 39 % (37 %–42 %) | 13 % (10 %–16 %) | 100 % (92 %–100 %) | 7 % (5 %–9 %) | 57 % (51 %–62 %) |

Häufigste Karten je Indikator (Anzahl Partien bzw. Züge):

| Deck | Normalbeschwörung ungenutzt | Schlüsselkarte tot | Bombe nie eingesetzt | Extra Deck ungenutzt | Falle nie aktiviert |
|---|---|---|---|---|---|
| frogOtk | Des Frog 349×, Gorz the Emissary of Darkness 105×, Tragoedia 78×, Fishborg Blaster 28× | Salvage 225×, Moray of Greed 220×, Fishborg Blaster 138×, Foolish Burial 128× | Heavy Storm 103×, Giant Trunade 97×, Gorz the Emissary of Darkness 92×, Substitoad 55× | Armory Arm 75×, Ally of Justice Catastor 37×, Magical Android 36×, Gaia Knight, the Force of Earth 27× | – |
| gigavise | Gigaplant 396×, Tytannial, Princess of Camellias 62×, Cyber Valley 1× | Hidden Armory 282×, Gold Sarcophagus 201×, Mark of the Rose 155×, One for One 133× | Supervise 265×, Mark of the Rose 232×, Gigaplant 180×, Heavy Storm 110× | Power Tool Dragon 10×, Black Rose Dragon 10×, Ancient Fairy Dragon 10×, Armory Arm 8× | Raigeki Break 1× |
| gigaviseDamien | Gigaplant 348×, Tytannial, Princess of Camellias 64×, Lonefire Blossom 1× | Hidden Armory 268×, Gold Sarcophagus 207×, Mark of the Rose 150×, Foolish Burial 136× | Supervise 239×, Mark of the Rose 235×, Gigaplant 210×, Heavy Storm 122× | Armory Arm 31×, Ally of Justice Catastor 27×, Goyo Guardian 25×, Brionac, Dragon of the Ice Barrier 25× | – |
| jinzoOtk | Jinzo 224×, Cyber Dragon 178×, Caius the Shadow Monarch 116×, Machina Fortress 40× | Gold Sarcophagus 205×, Jinzo 99×, Caius the Shadow Monarch 63×, Black Salvo 56× | Jinzo 202×, Overload Fusion 128×, Caius the Shadow Monarch 99×, Giant Trunade 87× | Black Rose Dragon 11×, Ally of Justice Catastor 8×, Goyo Guardian 5×, Brionac, Dragon of the Ice Barrier 5× | – |
| jinzoOtkCyberdueler | Jinzo 250×, Cyber Dragon 136×, Machina Fortress 39×, Gorz the Emissary of Darkness 36× | Gold Sarcophagus 192×, Jinzo 102×, Reinforcement of the Army 97×, Jinzo - Returner 58× | Jinzo 227×, Dark Armed Dragon 91×, Brionac, Dragon of the Ice Barrier 81×, Heavy Storm 50× | Brionac, Dragon of the Ice Barrier 15×, Flamvell Uruquizas 15×, Red Dragon Archfiend 13×, Colossal Fighter 13× | Solemn Judgment 7×, Mirror Force 1×, Call of the Haunted 1× |
| blackwing | Blackwing - Sirocco the Dawn 382×, Blackwing - Blizzard the Far North 9× | Blackwing - Sirocco the Dawn 242×, Blackwing - Blizzard the Far North 115×, Blackwing - Vayu the Emblem of Honor 103×, Heavy Storm 59× | Brionac, Dragon of the Ice Barrier 212×, Icarus Attack 109×, Heavy Storm 69×, Dark Armed Dragon 64× | Blackwing Armed Wing 41×, Brionac, Dragon of the Ice Barrier 41×, Goyo Guardian 30×, Ally of Justice Catastor 25× | Icarus Attack 56×, Mirror Force 6×, Bottomless Trap Hole 3×, Dimensional Prison 2× |
| blackwingLotario | Blackwing - Sirocco the Dawn 490×, Gorz the Emissary of Darkness 39×, Blackwing - Blizzard the Far North 1×, Gigaplant 1× | Blackwing - Sirocco the Dawn 273×, Blackwing - Blizzard the Far North 101×, Heavy Storm 78×, Blackwing - Vayu the Emblem of Honor 37× | Icarus Attack 113×, Heavy Storm 83×, Gorz the Emissary of Darkness 77×, Dark Armed Dragon 77× | Brionac, Dragon of the Ice Barrier 46×, Blackwing Armed Wing 46×, Goyo Guardian 39×, Ally of Justice Catastor 33× | Icarus Attack 92×, Seven Tools of the Bandit 28×, Dimensional Prison 6×, Solemn Judgment 2× |


## Die 3 größten Schwächen je Deck (mit Beispiel)

Alle Beispiele sind verlorene Partien des genannten Decks. Befehl: `node --no-warnings scripts/arena/watch.mjs <A> <B> <seed>`;
in Klammern die Seite des Decks (A unten = Erster, B oben = Zweiter). Zahlen mit × zählen Partien, bei Normalbeschwörung Züge.

**frogOtk (32 %)** – siegt nie bis zum 2. eigenen Zug (0 von 131 Siegen im Plan-Zug), Kill im Schnitt erst im 9. eigenen Zug.
1. Ressourcen-Zauber werden nie gespielt (Dauerbefund 96 %): Salvage 225×, Moray of Greed 220×, Foolish Burial 128× tot in der Hand.
   `watch.mjs gigaviseDamien frogOtk 1` (B), Zug 4: Dupe Frog, Foolish Burial, Salvage liegen Zug um Zug.
2. Synchros gesperrt: Extra Deck in 46 % der angebotenen Züge ungenutzt (Armory Arm 75×). `watch.mjs frogOtk frogOtk 4` (A), Zug 5:
   Armory Arm, Black Rose, Goyo angeboten, Gegner hat 3 gesetzte Karten → Feldgrenze 3 greift. Dazu Fishborg Blaster aus dem Friedhof
   nie (100 % je Zug): `watch.mjs gigaviseDamien frogOtk 1` (B), Zug 16.
3. Des Frog wird nie als Tributbeschwörung gespielt (349 Züge): `watch.mjs frogOtk frogOtk 2` (A), Zug 3. Nebenbefund:
   Aktionsgrenze 15 in 3 % der Partien (Frosch-Schleifen), `watch.mjs frogOtk frogOtk 2`, Zug 13.

**gigavise (17 %)** – 10 % offene Partien (Zuglimit), Schaden je Zug 259.
1. Gigaplant nie normal-/tributbeschworen (396 Züge; 65 % der Züge mit Stufe-5+-Angebot): `watch.mjs gigavise frogOtk 1` (A), Zug 27.
2. Suchzauber und Ausrüstungen nie gespielt (Dauerbefund 93 %): Hidden Armory 282×, Gold Sarcophagus 201×, Mark of the Rose 155×;
   Supervise 265× als Bombe nie eingesetzt. `watch.mjs frogOtk gigavise 1` (B), Zug 4.
3. Combo gezogen, keine Synchro-Linie (73 % der Partien, Kosten 4,8 Punkte): `watch.mjs frogOtk gigavise 1` (B), Zug 2.

**gigaviseDamien (18 %)** – wie gigavise.
1. Gigaplant nie beschworen (348 Züge, 61 % je Stufe-5+-Zug): `watch.mjs gigavise gigaviseDamien 1` (B), Zug 12.
2. Hidden Armory / Gold Sarcophagus tot (Dauerbefund 93 %): `watch.mjs jinzoOtkCyberdueler gigaviseDamien 2` (B), Zug 4.
3. Extra Deck ungenutzt in 31 % der angebotenen Züge: `watch.mjs frogOtk gigaviseDamien 5` (B), Zug 30 (Goyo, Brionac, Queen of Thorns).

**jinzoOtk (62 %)** – 96 % der Siege nach dem Plan-Zug 2.
1. Jinzo, Cyber Dragon, Caius nie beschworen (224 / 178 / 116 Züge; 43 % der Stufe-5+-Züge): `watch.mjs blackwing jinzoOtk 1` (B), Zug 12.
2. Bomben ungenutzt (81 %, Kosten 4,0 Punkte): Overload Fusion 128×, Gold Sarcophagus 205× tot. `watch.mjs blackwingLotario jinzoOtk 1` (B).
3. Lethal auf dem Feld nicht umgesetzt (5 % der Partien, 19 Fälle ohne Gegnerkette): `watch.mjs jinzoOtk jinzoOtk 6` (A), Zug 15
   (3900 möglich gegen 3900 LP).

**jinzoOtkCyberdueler (65 %)**
1. Jinzo / Cyber Dragon nie beschworen (51 % der Stufe-5+-Züge): `watch.mjs jinzoOtk jinzoOtkCyberdueler 3` (B), Zug 4.
2. Reinforcement of the Army, Gold Sarcophagus, Jinzo - Returner tot: `watch.mjs blackwing jinzoOtkCyberdueler 1` (B), Zug 4.
3. Entfernung verschwendet: 13 % je Ziel, höchster Wert aller Decks (Brain Control nimmt 1400 statt 2500):
   `watch.mjs jinzoOtkCyberdueler jinzoOtkCyberdueler 6` (A), Zug 3. Dazu Plaguespreader aus dem Friedhof nie (30 % der Partien):
   `watch.mjs jinzoOtkCyberdueler jinzoOtkCyberdueler 1` (B), Zug 12.

**blackwing (75 %)**
1. Sirocco nie beschworen (382 Züge; Normalbeschwörung ungenutzt kostet 4,7 Punkte): `watch.mjs blackwing blackwing 1` (A), Zug 3.
2. Icarus Attack bleibt bis zum Ende liegen (15 % der Partien, 56×): `watch.mjs blackwing jinzoOtk 2` (A). Dort auch Zug 1:
   Allure of Darkness verbannt den einzigen FINSTERNIS-Blackwing und nimmt so die Normalbeschwörung weg.
3. Extra Deck ungenutzt in 12 % der Züge (Armor Master, Black Rose; Brionac 212× als Bombe nie): `watch.mjs jinzoOtkCyberdueler blackwing 6` (B), Zug 2.

**blackwingLotario (75 %)**
1. Sirocco nie beschworen (490 Züge, Kosten 6,1 Punkte): `watch.mjs blackwing blackwingLotario 1` (B), Zug 10.
2. Icarus Attack liegen (27 % der Partien, 92×): `watch.mjs blackwingLotario blackwing 2` (A).
3. Extra Deck ungenutzt (13 % je Zug): `watch.mjs jinzoOtkCyberdueler blackwingLotario 6` (B), Zug 2.

## Verbesserungsvorschläge (priorisiert nach erwartetem Gewinn)

1. **Tribut- und Sonderbeschwörungen** – `js/decide.js`, `mainCandidates`: heute `m.summons` nur bei `level <= 4`. Regel: Stufe 5+
   in `m.summons` zulassen, wenn das Ergebnis mehr ATK bringt als die Tribute kosten (Spielsteine, schon benutzte Monster, schwächste
   zuerst; Tribut-Auswahl in `botPlay` für `SELECT_TRIBUTE` nach kleinstem Wert). Ohne Tribut angebotene Stufe-5+-Karten (Sirocco,
   Cyber Dragon, Gemini-Zweitbeschwörung von Gigaplant auf dem Feld) immer. Betrifft alle 7 Decks (18–24 % der Züge mit ungenutzter
   Normalbeschwörung, bei Gigavise 61–65 % der Stufe-5+-Züge). Größter erwarteter Gewinn für gigavise, jinzoOtk*, blackwing*.
2. **Zauber-Whitelist erweitern** – `js/decide.js`, `SPELL_WHEN`: Normal-, Ausrüstungs- und Schnellzauber außerhalb der Liste werden
   nie gespielt. Regeln: Foolish Burial, One for One, Gold Sarcophagus, Reinforcement of the Army, Moray of Greed immer;
   Salvage bei ≥ 2 WASSER ≤ 1500 ATK im Friedhof; Hidden Armory vor der Normalbeschwörung; Overload Fusion mit Material im Friedhof;
   Supervise auf Gigaplant; Mark of the Rose / Mind Control auf das stärkste Gegnermonster. Besser: Normalzauber standardmäßig
   spielen, mit kleiner Sperrliste (Bedingungen nur für Massenzerstörung). Größter Gewinn für gigavise* und frogOtk.
3. **Feldgrenze nicht für Synchros** – `js/decide.js`, `mainCandidates`: `MAX_BOARD_INTO_BACKROW` sperrt alle Spezialbeschwörungen bei
   ≥ 2 gegnerischen Backrow-Karten, auch Synchros, die das Feld verkleinern. Regel: Karten mit `location === L.EXTRA` von der Grenze
   ausnehmen. frogOtk: 46 % der Züge mit Synchro-Angebot ungenutzt.
4. **Effekte aus Friedhof und Zauberzone** – `js/decide.js`, `mainCandidates`: nur `activates` mit `location === L.MZONE` (Monster)
   oder Zauber aus der Hand werden bewertet. Regel: Friedhofseffekte (Fishborg Blaster, Plaguespreader) und Effekte offener
   Dauerzauber (Miracle Fertilizer) als Kategorie `effect` zulassen. frogOtk, jinzoOtkCyberdueler, gigavise*.
5. **Icarus Attack und Allure** – `js/decide.js`, `CHAIN_WHEN['Icarus Attack']`: zusätzlich in der End Phase des Gegners bzw. wenn
   der Bot sonst angreifen will und 2 Gegnerkarten (davon 1 Bedrohung) da sind; `SPELL_WHEN['Allure of Darkness']`: nur wenn
   danach noch eine Normalbeschwörung in der Hand bleibt (nicht den einzigen FINSTERNIS-Normalbeschwörer verbannen). blackwing*.

Danach: Entfernungsziel nach Wert (Brain Control: `botPlay` hat für `SELECT_CARD` nur auf dem Gegnerfeld keine Regel, `botAnswer` nimmt die erste angebotene Karte),
Aktionsgrenze 15 für Frosch-Züge. Jede Änderung mit `scripts/bot-eval.mjs` (gepaart, gleiche Seeds) und diesem Bericht nachmessen.

## Grenzen

- Korrelativ: Kosten zeigen Zusammenhang, nicht Ursache. Dauerbefunde (≥ 90 %) lassen sich so gar nicht bewerten.
- Gegner ist immer derselbe Bot; die Siegquote ist relativ zu diesem Feld, nicht zu Menschen.
- Die gespiegelte Seite (A) sieht nur Prompts, die die Engine nicht selbst beantwortet (leere/automatische Kettenfenster fehlen);
  setTrapsUnused ist für Seite A daher etwas niedriger.
- Seeds 1..30 je Paar sind für beide Seiten dieselben Partien (A und B derselben Partie sind nicht unabhängig).
- comboFailed misst nur „Synchro-Ziel kam“; Linien ohne Synchro (Pot of Avarice + Des Frog) zählen als gescheitert.
- `plan.removal[].waste` ist in der aktuellen Plan-Datei Prosa und wird nicht ausgewertet; nur die Wert-Heuristik greift.

## Phase 2: Verbesserungen

Stand 14.12.2026. Jede Änderung einzeln in `js/decide.js`, zuerst als Fall in `js/duel-core.test.mjs`, dann gemessen.

**Messung:** gepaart, gleiche Seeds. Der aktuelle Bot spielt jedes Deck gegen den eingefrorenen `bot-v0` (alle 42 Paare ohne Spiegel,
beide Richtungen: `ladder.mjs --botB bot-v0` und `--botA bot-v0`, je 30 Seeds ab 1001 = 2520 Partien je Lauf). Basis ist der Stand
vor der Änderung. Ein Paar = dieselbe Partie (Deckpaar, Seite, Seed) mit Basis und Variante; „+/−“ zählt die Paare, die nur die
Variante bzw. nur die Basis gewinnt, p = exakter Vorzeichentest (`scripts/arena/stats.mjs`). bt = Bradley-Terry mit Anker
Mittel(`deck@bot-v0`) = 1500. Behalten nur, wenn insgesamt nicht schlechter und mindestens ein Deck klar besser.
Abschlussmessung auf frischen Seeds 9001–9040 (3360 Partien), siehe unten.

| # | Änderung | frogOtk | gigavise | gigaviseDamien | jinzoOtk | jinzoOtkCyberdueler | blackwing | blackwingLotario | gesamt +/− (p) | Ergebnis |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | Tributbeschwörung Stufe 5+, wenn ATK > billigste Tribute (`tributeCost`); ohne Tribut angebotene (Sirocco, Gemini) immer; `SELECT_TRIBUTE` billigste zuerst | 28→35 % (+32/−7) | 14→21 % (+34/−10) | 13→21 % (+40/−9) | 66→68 % (+14/−7) | 66→70 % (+15/−3) | 79→84 % (+23/−5) | 76→83 % (+30/−6) | 188/47 (4e-21) | **behalten** (1c3ce90) |
| 2 | `SPELL_WHEN`: Foolish Burial, One for One, Gold Sarcophagus, Reinforcement, Moray, Salvage ab 2 Zielen, Hidden Armory ohne lohnende Normalbeschwörung, Overload Fusion ab 3 Maschinen, Supervise mit Gemini, Mark of the Rose / Mind Control; Kartenwahl nur auf dem Gegnerfeld nach Wert | 35→40 % (+36/−17) | 21→34 % (+72/−23) | 21→33 % (+69/−26) | 68→72 % (+24/−11) | 70→74 % (+30/−15) | 84→85 % (+2/−1) | 83→83 % (+1/−3) | 234/96 (2e-14) | **behalten** (6c18a6a) |
| 2a | dazu Allure of Darkness nur mit zweitem FINSTERNIS-Monster oder anderer Normalbeschwörung | gleich | gleich | gleich | gleich | 2/2 | **8:0 schlechter** (p 0,008) | 4/2 | – | **verworfen**, Allure bleibt „immer“ |
| 3 | Synchros (Extra Deck) von `MAX_BOARD_INTO_BACKROW` ausnehmen | 2/2 | 7/4 | 4/3 | 1/0 | 1/0 | 1/2 | 1/3 | 17/14 (0,72) | **verworfen** (kein Deck klar besser) |
| 4 | Effekte offener Dauerzauber (Miracle Fertilizer) als `effect` | gleich | 34→43 % (+31/−2) | 33→39 % (+24/−5) | +6/−2 | +1/−3 | gleich | gleich | 62/12 (3e-9) | **behalten** (cb0b484) |
| 4a | dazu Friedhofseffekte (Fishborg Blaster, Plaguespreader) | 8/14 | 0/0 | 0/0 | 0/0 | 1/4 | 5/0 | 1/1 | 15/19 gegen 4 ohne (0,61) | **verworfen** (keine Wirkung, Frosch tendenziell schlechter; Abwurfkosten nimmt der Bot blind die erste Handkarte) |
| 5 | Icarus Attack zusätzlich im eigenen Zug, wenn 2 Gegnerkarten und ein lohnendes Ziel da sind | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 1/2 | 5/3 | 6/5 (1,0) | **verworfen** |
| 6 | Ziel über beide Felder (Dark Armed Dragon, Caius) nach Wert statt erste Gegnerkarte | 0/0 | 0/1 | 2/0 | 1/0 | 0/0 | 1/1 | 1/3 | 5/5 (1,0) | **verworfen** |
| 7 | Heavy Storm nur mit Folgeangriff (Edison-Videos B1/F10/G8/J2) | 4/3 | 5/4 | 2/3 | 0/2 | 2/4 | 0/1 | 0/2 | 13/19 (0,38) | **verworfen** |
| 8 | Höchstens eine gesetzte Falle (`MAX_BACKROW = 1`, Videos B5/J4) | 4/2 | 19/26 | 17/18 | 0/0 | 16/10 | **12/36** | **20/41** | 88/133 (0,003) | **verworfen** (schadet Blackwing klar) |

Bei 1, 2 und 4 steht die Siegquote gegen bot-v0 vorher→nachher mit (+/−); sonst nur +/−. „Siegfenster für Icarus in der End Phase
des Gegners“ lässt sich ohne Änderung an `js/duel-core.js` nicht bauen: `wantsChain` öffnet freiwillige Kettenfenster nur in der End
Phase der Bot-Seite (Seite B). Verworfene Diffs liegen nicht im Repo, sie stehen hier beschrieben.

### Abschluss: frische Seeds 9001–9040 gegen bot-v0 (Stand 1a1b297 → cb0b484)

```
node --no-warnings scripts/arena/ladder.mjs --seeds 40 --base 9001 --botB bot-v0 --ref bot-v0 --out /tmp/nv.jsonl --ratings /tmp/nv.json
node --no-warnings scripts/arena/ladder.mjs --seeds 40 --base 9001 --botA bot-v0 --ref bot-v0 --out /tmp/vn.jsonl --ratings /tmp/vn.json
node --no-warnings scripts/arena/ladder.mjs --from /tmp/nv.jsonl,/tmp/vn.jsonl --ref bot-v0      # → data/deck-ratings.json
```

| Deck | Siegquote gegen bot-v0 vorher | nachher | +/− Paare | p | bt vorher | bt nachher | ± |
|---|---|---|---|---|---|---|---|
| frogOtk | 27,1 % | 41,7 % | 88/18 | 3e-12 | 1299 | 1471 | 22 |
| gigavise | 13,1 % | 39,0 % | 139/15 | 2e-26 | 1148 | 1483 | 21 |
| gigaviseDamien | 10,6 % | 36,9 % | 132/6 | 5e-32 | 1106 | 1481 | 20 |
| jinzoOtk | 70,0 % | 70,6 % | 31/28 | 0,79 | 1710 | 1728 | 21 |
| jinzoOtkCyberdueler | 65,4 % | 72,1 % | 53/21 | 0,0003 | 1668 | 1744 | 21 |
| blackwing | 75,6 % | 81,7 % | 36/7 | 9e-6 | 1767 | 1849 | 23 |
| blackwingLotario | 78,7 % | 83,5 % | 33/10 | 0,0006 | 1802 | 1862 | 23 |
| gesamt | | | 512/105 | 3e-65 | | | |

Siegquote = Siege / alle 480 Partien des Decks (offene zählen als Nicht-Sieg). bt vorher und nachher sind zwei getrennte Fits mit
demselben Anker (Mittel der sieben `deck@bot-v0` = 1500), also vergleichbar. jinzoOtk bewegt sich als einziges Deck nicht.

### Indikatoren vorher (Phase 1) → nachher (cb0b484), `deck-report.mjs 30`, Selbstspiel, dieselben Seeds 1–30

| Deck | Normalbeschwörung ungenutzt je Zug | Stufe 5+ ungenutzt je Zug | Schlüsselkarte tot (Partien) | Entfernung verschwendet je Ziel | Kill-Zug | Schaden/Zug | tote Hand bei Niederlage | offen |
|---|---|---|---|---|---|---|---|---|
| frogOtk | 18 → 5 % | 29 → 5 % | 96 → 81 % | 7 → 2 % | 9,1 → 7,4 | 468 → 587 | 4,7 → 2,9 | 3 → 0 % |
| gigavise | 22 → 5 % | 65 → 7 % | 93 → 71 % | 5 → 3 % | 9,8 → 6,5 | 259 → 605 | 4,3 → 2,1 | 10 → 1 % |
| gigaviseDamien | 21 → 5 % | 61 → 7 % | 93 → 74 % | 7 → 3 % | 9,5 → 6,4 | 273 → 668 | 4,3 → 2,6 | 7 → 0 % |
| jinzoOtk | 19 → 8 % | 43 → 23 % | 80 → 58 % | 7 → 6 % | 6,0 → 5,4 | 1213 → 1241 | 3,4 → 2,7 | 0 → 0 % |
| jinzoOtkCyberdueler | 21 → 7 % | 51 → 21 % | 73 → 40 % | 13 → 6 % | 5,7 → 4,9 | 1327 → 1388 | 2,7 → 1,5 | 0 → 0 % |
| blackwing | 18 → 2 % | 34 → 4 % | 78 → 63 % | 7 → 6 % | 5,7 → 5,7 | 1384 → 1422 | 1,9 → 1,1 | 1 → 0 % |
| blackwingLotario | 24 → 4 % | 39 → 11 % | 80 → 64 % | 7 → 4 % | 5,7 → 5,7 | 1422 → 1401 | 1,8 → 1,1 | 0 → 0 % |

Dazu: „Sieg später als Plan“ gigavise 80 → 58 %, gigaviseDamien 79 → 51 %; Combo ohne Linie gigavise 73 → 61 %, jinzoOtk 45 → 37 %.
Unverändert oder schlechter: Friedhofseffekt ungenutzt (bewusst, 4a), Extra Deck ungenutzt je Zug bei gigavise 12 → 24 % (mehr
Gelegenheiten, weil Gigaplant jetzt liegt), Aktionsgrenze frogOtk 3 → 6 % (längere Züge). Die Siegquoten im Selbstspiel bleiben um
50 % (beide Seiten wurden besser); die Verbesserung zeigt nur die Messung gegen bot-v0.

### Edison-Videos (`/mnt/project-files/edison-replays/video-entscheidungen.md`)

- Umgesetzt und gemessen: B1/F10/G8/J2 (Heavy Storm nur mit Folgeangriff, Nr. 7, verworfen), B5/J4 (eine Falle, Nr. 8, verworfen),
  B8 teilweise (Icarus im eigenen Zug, Nr. 5, verworfen). G5 (Hidden Armory halten) ist in Nr. 2 als „nur ohne lohnende
  Normalbeschwörung“ enthalten.
- Neue Goldfälle in `data/scenarios/videos.json`: `video-b1-heavy-vor-angriff` (besteht), `video-b5-eine-falle` (offen),
  `video-f4-avarice-froesche` (offen: der Bot gibt bei Pot of Avarice die ersten fünf Karten zurück; PR 7 baut dafür `KEEP`).
- Nicht angefasst: Zählen vor dem OTK (F2/F3), um Gorz/Battle Fader spielen (F7/F9/F11), Kettenreihenfolge (G3), Feld statt Schaden
  im ersten Zug (G2): brauchen Vorausrechnung oder Deckpläne (PR 7: `js/frog-plan.js`, `js/combo-search.js`).

### Nächste Schritte (aus dem Indikatorbericht nach Phase 2)

1. Abwurf- und Kostenwahl aus der eigenen Hand (Fishborg, One for One, Moray, Allure): heute die erste Karte. PR 7 bringt `KEEP` für
   Frog-Karten; danach Friedhofseffekte (4a) neu messen.
2. jinzoOtk: Bomben (Jinzo, Caius, Overload Fusion) noch in 67 % der Partien ungenutzt; Stufe 5+ ungenutzt 23 % je Zug.
3. gigavise: Supervise als Bombe 206× ungenutzt, D.D.R. tot (171×).

### Konfliktstellen mit PR 7 (`claude/frog-otk-plan`)

- `SPELL_WHEN`: beide fügen Salvage, Moray of Greed, One for One, Foolish Burial hinzu, mit anderer dritter Parameterform
  (PR 7: Liste der Handnamen, hier: Objekt `x` mit hand/gy/field/summonable). Beim Merge eine Form wählen (`x.hand` enthält die Daten).
- `mainCandidates`: Zeile `m.summons.forEach` (hier Tribut-Regel) und Zeile `m.activates … L.MZONE` (PR 7: `|| L.GRAVE`, hier:
  `|| faceUpST(c)`; Friedhof war hier ohne Wirkung).
- `botPlay`: beide fügen vor `if (m.type === M.SELECT_CARD)` einen Block ein. PR 7 beantwortet `SELECT_TRIBUTE` mit `keepOrder`
  (gibt für Karten ohne KEEP-Eintrag die Engine-Reihenfolge zurück, nie null). Dann greift die Regel „billigste Tribute“ hier nie:
  `keepOrder` bei Gleichstand nach ATK ordnen oder die Tribut-Regel zuerst prüfen.
- Kopfkommentar von `botPlay` („ponytail: no tribute summons …“) beide geändert.
- `scripts/arena/scenarios.test.mjs`: beide heben die Grenze auf 40 (gleiche Zeile, gleicher Inhalt).
