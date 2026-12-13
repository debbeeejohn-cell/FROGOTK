# Review Agent 4 (Verhalten/Profile) durch Agent 1 (Strategie)

## Bestätigt
- [Fakt] Stellschrauben und Lücken stimmen mit meiner Lesung überein: kein Monster-Set-Kandidat (js/decide.js:84-86 nur TYPE_TRAP), keine Tribute (decide.js:99), pickSoftmax ungenutzt (decide.js:44), Auswahlfragen "erste Option" (js/duel-core.js:348-353), Setz-Tendenzen nur auf der Schätzseite (js/guess.js:21).
- [Fakt] "Kein Bluff, kein Zurückhalten von Ketten" deckt sich mit meinem Befund (CHAIN_WHEN nur Icarus, decide.js:25).
- Fehlerliste (Overextension, Heavy Storm ohne Bedarf, Angriff in Gesetztes, Gorz-/Tributfehler) passt zu meinen typischen Edison-Fehlern [Hypothese, beide].
- Fehlerinjektion je Entscheidungsart statt hoher Temperatur ist die richtige Richtung.

## Widerspruch oder Fehler
1. **Profile sind nur Zahlen, nicht Deckrollen.** [Hypothese] In Edison hängt "Aggressiv/Kontrolle" vom Deck und Matchup ab, nicht vom Spieler: Frog OTK und Jinzo OTK sind Kombo, Blackwing Tempo, Gigavise Synchro-Kontrolle. Ein "Kontrolle"-Profil mit Frog OTK (tempo 0.1, maxBoard 2) würde den OTK sabotieren. Profile brauchen eine zweite Achse (Deckplan aus meiner Wissensbasis), sonst widersprechen sie ihr.
2. **maxBackrow 1-2 für Aggressiv** ist für Blackwing falsch [Hypothese]: Icarus Attack x3, Dimensional Prison x3, Bottomless sind deren Tempo-Mittel (data/decks.json blackwing). Die Schraube ist deckblind (siehe mein Problem 4).
3. **Temperaturen unpassend skaliert** [Fakt]: decide.js:30-33 gibt Kategorie-Abstand 1000 und Innenwerte <= 280; Temperatur 10/40/100 sind dort alle praktisch deterministisch, 600 ist der einzige wirksame Wert. Der Advisor rechnet in Kartenwerten um 1 (advisor-weights.json), dort wären 40-600 reiner Zufall. Eine Temperatur pro Pfad nötig.
4. **Test 5 (Anfänger 30-45 % gegen alten Bot)** ist nicht aussagekräftig: Der alte Bot erreicht in der Arena selbst nur 39/120 (docs/AUDIT_REPORT.md) und alle Quoten sind durch die vom Lead bestätigte Seed-Kollision (duel-core.js:60) auf wenige Startdecks verzerrt. Tests 1 und 5 erst nach Seed-Fix.
5. Test 3 (Leak-Test je Profil) muss den Lookahead-Pfad einschließen: Turnier-Profil "mehr worlds" erbt den Leck-Rückfall (lookahead.js:63, vom Lead bestätigt).
6. Anfänger "MST/Heavy Storm auf eigene Back-Row": SPELL_WHEN-MST verlangt schon foe.backrow>0 (decide.js:15); das Verhalten bräuchte zusätzlich eine Zielwahl-Fehlerinjektion in SELECT_CARD, kein SPELL_WHEN-Schalter.

## Fehlt
- **Fallen-Respekt** als Parameter (Mirror Force, Torrential, Solemn, Dimensional Prison, Bottomless): FACEDOWN_GUESS betrifft nur gesetzte Monster. Es fehlt die Angriffsbereitschaft gegen gesetzte Back-Row aus Restpool-Wahrscheinlichkeit (guess.js faceDownOdds). Hier unterscheiden sich Profile in Edison am stärksten [Hypothese].
- **Handtraps/Defensivmonster-Respekt** (Battle Fader, Gorz, Necro Gardna, Kalut) und Monster-Setzen als Kandidat: [Fakt] Bot setzt nie Monster; Flip-Karten (Flip Flop Frog), Sangan/Gorz-Bluff und Köder-Sets fehlen komplett.
- **Kennzahlen:** OTK-Konversion (Zug des Kills, Schaden je Zug), durch Fallen verlorene Karten (Mirror/Torrential/Heavy Storm-Treffer), Kartenvorteil-Verlauf pro Zug, LP-Verlauf, Winrate je Matchup und je Zugposition (MR1: Erster zieht, duel-core.js:97), Anteil Combo-Linien vollständig gespielt.
- Sinnarm: "Ø Handgröße am Zugende" und "Zugdauer" ohne Deckbezug (Kombo-Decks leeren die Hand regulär); Entscheidungsentropie ist nur mit Fehlerinjektion sinnvoll.
- Setz-Gewohnheiten (set-tendencies.json) sind eine Ein-Personen-Meinung (11 Karten) und taugen nicht als Menschenmaß.

## Auswirkung auf den Plan
Profile als Datensatz zweiachsig bauen: Skill (Fehlerraten, Temperatur, Suchtiefe) × Deckplan/Rolle (aus `data/strategy/<deck>.json`, mein Abschnitt 4.1). Fallen-Respekt und Monster-Setzen als neue Kandidaten zuerst; Messungen erst nach Seed- und Lookahead-Leckfix.
