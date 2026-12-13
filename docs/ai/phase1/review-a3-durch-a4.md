# Review Agent 3 (Architektur) durch Agent 4 (Profile)

## Bestätigt
- [Fakt] `pickSoftmax` nur im Test (decide.js:44, duel-core.test.mjs:174-176), keine Profile im Code. Deckt sich mit meinem Bericht 2.2.
- `risk` = Informationsunsicherheit: stimmt. `risk` zählt verdeckte Gegner-Backrow (decide.js:159), `spread` streut über gezogene Verdeckte-Karten-Welten (probe.js:125). Beides ist keine Ergebnisvarianz. Für meine Profile passt das: "Risiko-Neigung" heißt hier Umgang mit verdeckten Fallen (Heavy-Storm-Furcht, `MAX_BACKROW`, `FACEDOWN_GUESS`), nicht Würfelglück.
- Profil als Daten (`profile` in der Policy), `spread` als Abzug je Profil (Schritt 4), Mehrschritt-Advisor (Schritt 3) und Hook-Kette statt exklusiver Hooks (index.js:2 / duel-server.mjs:196) tragen meine Tabelle.
- `damage` fehlt im Advisor (Problem 4, resources.js:254 ohne LP). Das ist für das Profil "Aggressiv" tragend: ohne Schadensdimension kann man Tempo/Lethal-Priorität nicht über Gewichte steuern.

## Widerspruch oder Fehler
1. **Softmax vs. Fehlerinjektion.** Agent 3 (Schritt 6): Softmax "für Spielstil/Varianz". Meine Sicht: Softmax ist nur Kompetenz-/Rauschregler, Spielstil sind Gewichte. Typische Fehler (Zielwahl, Position, Kette index 0 immer, Angriff in Verdecktes) sind systematisch und brauchen Fehlerinjektion je Entscheidungsart mit Rate. Hohe Temperatur wählt unsystematisch Schlechtes. Beides gehört in die Schnittstelle: `trace.p` (Softmax) und `trace.injected` (Fehlertyp).
2. **"Top-K filtert, Engine misst" ist profilblind.** Der Filter `mainCandidates` (decide.js:68-89) bietet nie `monster_sets` (nur Fallen, :84-86), nur Level <= 4 (:79), Zauber nur laut `SPELL_WHEN` (:12-19) und "Nichtstun" nur als Battle-Phase-Kandidat. Bluff, Tribut, Zurückhalten (Kontrolle) und "schlechte" Kandidaten für Anfängerfehler kommen so gar nicht in die Messung. Außerdem sortiert `score` mit 1000er-Staffel (:36), Top-K ist praktisch die feste Kategorie-Reihenfolge. Der Filter muss profilabhängig oder entfallen (Kandidaten aus `candidates()` in probe.js:36-46, das alle legalen Aktionen kennt).
3. **Advisor-Rückfall.** Wert < 0 liefert `undefined`, dann entscheidet der alte Bot (index.js:38-42). Ein Kontrollprofil mit "Passen lohnt" oder ein Anfänger würde stillschweigend vom Standard-Bot überstimmt. Rückfall muss je Profil definiert sein.
4. Agent 3 nennt `lookahead.js:274`; laut Lead gilt :63. Betrifft mein Profil-Thema nicht, aber der Leck-Rückfall `?? c.code` gilt dann auch für Profil-Läufe (Test mit Profilen wiederholen).

## Fehlt
- Bluff: kein Baustein. `monster_sets`/Zauber-Setzen als Kandidat plus ein Wert im Gegnermodell (Wahrscheinlichkeit, dass er das Gesetzte als Falle liest, vgl. `faceDownOdds`, guess.js:21). Probewelten spielen den Gegner als Spiegelbot (lookahead/probe/chain), also reagiert er nie auf einen Bluff. Bluff lässt sich so nicht messen, nur per Regel mit Rate setzen.
- Gegnermodell je Profil: ein Turnierspieler rechnet mit Heavy Storm, Spiegelbot nicht.
- Fehlerinjektion außerhalb der Hauptphase: Zielwahl (decide.js:132-141), Position (duel-core.js:365), Ketten (duel-core.js:347). Die Zielschnittstelle `legal` deckt alle Fragetypen ab (gut), aber der heutige Hook-Pfad (index.js:32, `MAIN1` nur) tut es nicht.
- Eigener Zufallsstrom für Profil-Rauschen. Die vom Lead bestätigte Seed-Kollision (duel-core.js:60) heißt: Profil-RNG darf nicht denselben Seed-Raum wie das Mischen teilen, sonst verschiebt ein Profilwechsel die Kartenreihenfolge und macht gepaarte Vergleiche ungültig.
- Zeitbudget je Profil (Anfänger `worlds` 0, Turnier hoch). Agent 3 lässt das Budget [Offen].

## Auswirkung auf den Plan
1. Policy-Interface mit Pflichtfeld `profile` (Gewichte, Kandidatenregeln, Rückfall, `errorRates`, `temperature`, `riskAversion`, `worlds`) und getrenntem RNG-Strom.
2. Kandidatenerzeugung vom Heuristik-Filter lösen; Filter nur als optionale Vorauswahl je Profil.
3. `damage` und `spread`-Abzug in `combine` (dimensions.js:72-80) vor dem Aggressiv-/Kontrollprofil.
4. `trace` um `p`, `injected` und `profile` erweitern, damit Kennzahlen aus meinem Bericht 4.2 ableitbar sind.
5. Bluff erst nach Monster-Setzen, zunächst als Rate-Aktion (ponytail), später gegen ein reagierendes Gegnermodell.
