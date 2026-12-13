# Agent 2: Edison Rules Expert, Phase 1 (nur Analyse, keine Repo-Änderung)

## 1. Untersuchte Dateien und Quellen
- data/decks.json (7 Decks), data/core-cards.json (`cards`-Liste, Name = letztes Feld), data/core-scripts.json (`scripts["c<Passcode>.lua"]`), data/edison-texts.json, data/edison-scripts.json, data/edison-banlist.json, js/duel-core.test.mjs, docs/DEVELOPMENT_ROADMAP.md (Punkt 7, Z. 20), js/duel-core.js:97 (MODE_MR1).
- Web: yugipedia.com ist im Sandbox-Netz nicht auflösbar (ENOTFOUND). Es gibt daher KEINE geöffnete externe Quelle. Alle Edison-Rulings unten sind [Offene Frage] bzw. [Hypothese]. Netz-Freigabe für yugipedia.com (und ggf. db.ygorganization.com) wäre nötig.
- Banlist-Quelle laut Datei: edisonformat.net, "nicht gegen Konami-Original geprüft".

## 2. Festgestellte Fakten (Daten/Code)
Tabelle (Skript = c<Code>.lua in core-scripts.json; Edison-Text = Eintrag in edison-texts.json):

| Karte | Passcode | im Deck | Skript | Edison-Text | Banlist | getestet |
|---|---|---|---|---|---|---|
| Gorz | 44330098 | frogOtk, jinzoOtkCyberdueler, blackwingLotario | ja | nein | limited | nur Kommentar Z.74 (Angriffsreihenfolge-Faustregel), kein Regeltest |
| Battle Fader | 19665973 | frogOtk, jinzoOtkCyberdueler | ja | nein | nicht gelistet | nein |
| Honest | (nicht in core-cards) | in keinem Deck | NEIN | nein | semiLimited | nein |
| Kalut | 85215458 | blackwing, blackwingLotario | ja | nein | nicht gelistet | indirekt Z.185-200 (Bot aktiviert Kalut), kein Regeltest zum Schadensschritt |
| Ryko | 21502796 | jinzoOtk | ja | nein | nicht gelistet | nein |
| Dupe Frog | 46239604 | frogOtk | ja | nein | – | ja, Z.102-125 |
| Substitoad | 20663556 | frogOtk | ja | nein | – | indirekt Z.108-110 (als Kostenquelle) |
| Treeborn Frog | 12538374 | frogOtk | ja | nein | semiLimited | nein |
| Caius | 9748752 | frogOtk, jinzoOtk | ja | nein | nicht gelistet | nein |
| Black Whirlwind | 91351370 | blackwing(+Lotario) | ja | nein | semiLimited | nur als Deckkarte Z.191, 255 |
| Blizzard | 22835145 | blackwing(+Lotario) | ja | nein | nicht gelistet | nein |
| Gladiator Beasts | – | in keinem Deck (nur Bestiari in der Banlist, limited) | kein c-Skript für GB gefunden (Suche nach "Gladiator" in core-scripts: nur cards_specific_functions.lua) | nein | Bestiari limited | nein |
| Goyo Guardian | 7391448 | alle 7 | ja, per Override | ja (Anzeige) | limited | Z.99 |
| Brionac | 50321796 | alle 7 | ja (aktuell) | ja (Anzeige) | limited | nein |

Skript-Inhalte (aktuelle ProjectIgnis-Skripte):
- Dupe Frog (c46239604): EVENT_TO_GRAVE, EFFECT_TYPE_SINGLE+TRIGGER_O, Bedingung "vorher auf dem Feld", sucht Frog aus Deck ODER Friedhof (aux.NecroValleyFilter). [Spätere Errata?] Ob die Edison-Fassung "Deck" oder "Deck oder Friedhof" sagt, ist [Offene Frage].
- Substitoad (c20663556): Ignition, Kosten = 1 Monster tributieren (Release REASON_COST), dann SS Frog aus dem Deck. Indestructable-by-Battle für Frogs.
- Ryko (c21502796): Flip, Operation fragt SelectYesNo (Zerstörung 1 Karte, optional) und milled danach 3. Kein Ziel (Wahl in der Operation). Passt zur Pflicht-Flip-Struktur; Edison-Text [Offene Frage].
- Kalut (c85215458): QUICK_O aus der Hand, EFFECT_FLAG_DAMAGE_STEP, Bedingung Phase==PHASE_DAMAGE und nicht IsDamageCalculated (also nach Schadensschritt-Beginn, vor Berechnung), Kosten SelfToGrave, +1400 ATK. [Bestätigtes Ruling]: keines geöffnet. Skript nutzt moderne "Cost.SelfToGrave".
- Gorz (c44330098): e1 TRIGGER_O aus der Hand bei EVENT_DAMAGE, nur wenn man keine Karten kontrolliert (Filter STATUS_LEAVE_CONFIRMED), EFFECT_FLAG_DAMAGE_STEP; Token-Summon (Pflicht) bei Kampfschaden, Effektschaden-Rückgabe sonst. Optional (TRIGGER_O) für das Einwechseln; Token/Schaden TRIGGER_F.
- Battle Fader (c19665973): TRIGGER_O aus der Hand bei EVENT_ATTACK_ANNOUNCE, Bedingung Angreifer des Gegners UND Angriffsziel==nil (nur Direktangriff). Beendet Battle Phase per SkipPhase, wird beim Verlassen verbannt (EFFECT_LEAVE_FIELD_REDIRECT). Moderne Fassung; die Edison-Fassung ("when opponent's monster declares a direct attack ... end the Battle Phase") [Historischer Kartentext, ungeprüft].
- Treeborn Frog (c12538374): Standby-Phase-Trigger aus dem Friedhof, nur eigener Zug, nur bei keinen eigenen Zauber/Fallen und keinem offenen Treeborn auf dem Feld.
- Caius (c9748752): TRIGGER_F bei Summon-Erfolg, Bedingung IsTributeSummoned, Ziel (CARD_TARGET) beliebige Feldkarte, 1000 Schaden nur bei DARK-Monster. Entspricht dem bekannten Text; [Offene Frage] ob Edison "Pflicht" war (Skript = Pflicht).
- Black Whirlwind: TRIGGER_O auf EVENT_SUMMON_SUCCESS (Normal/Flip? hier nur SUMMON_SUCCESS, also keine Spezialbeschwörung) eigener Blackwing, sucht Blackwing mit ATK kleiner als der Beschworene. [Offene Frage]: Edison-Text "Normal oder Spezial"? Der Skript-Code reagiert nur auf Normalbeschwörung (FLIP/SPSUMMON fehlen). Prüfen.
- Blizzard (c22835145): TRIGGER_O, SUMMON_SUCCESS, Ziel Blackwing Lv<=4 im eigenen Friedhof, SS in Verteidigung; kann nicht anders SS werden.
- Goyo: data/edison-scripts.json entfernt die EARTH-Bedingung (Commit 588c1d2); aktuelle Edison-Anzeige in edison-texts.json: Effekt bei Kampfzerstörung mit SS in Verteidigung, "optional (can)". CLAUDE.md nennt den Unterschied (Edison: Pflicht).
- Brionac: edison-texts.json zeigt "You can discard any number...then target that many cards on the field" (Anzeige), das Skript erlaubt laut CLAUDE.md nur gegnerische Ziele (nicht zeilengenau geprüft, da core-scripts.json Einzeiler).
- Fishborg Blaster (c93369354) hat EFFECT_SYNCHRO_MAT_RESTRICTION = nur WATER-Synchros. Goyo Guardian ist EARTH. Mit dem Skript ist Goyo mit Fishborg Blaster als Material NICHT erlaubt. Das erklärt Roadmap-Punkt 7 sehr wahrscheinlich: kein Engine-Fehler, sondern Kartenregel. [Hypothese, belegt durch Skriptfund; Originaltext der Karte nicht per Quelle geprüft.]
- Tests: `node --no-warnings js/duel-core.test.mjs` läuft durch: "duel-core: all checks passed" (Probewelt 79 ms).

## 3. Probleme
1. Honest und alle Gladiator Beasts fehlen vollständig im Skriptbestand (core-cards/core-scripts), obwohl Honest semiLimited und Bestiari limited laut Banlist sind. Kein Deck nutzt sie, daher heute kein Fehler; Blocker für "alle Decks" (CLAUDE.md offener Punkt 1, 2).
2. data/edison-texts.json enthält nur 2 Karten (Goyo, Brionac). Alle anderen geprüften Karten laufen mit aktuellem Text ohne Edison-Abgleich. [Offene Frage] bei Dupe Frog (Deck vs Deck+GY), Battle Fader, Black Whirlwind.
3. Kalut-Bedingung `not IsDamageCalculated` und Gorz' EVENT_DAMAGE-Pfad (EFFECT_FLAG_DAMAGE_STEP) sind ungetestet.
4. Black Whirlwind reagiert nur auf EVENT_SUMMON_SUCCESS. [Offene Frage]: Edison-Text nennt "Normal Summoned or Special Summoned"? Ohne Quelle nicht entscheidbar.
5. Goyo-Pflicht/optional und Brionac-Ziel weichen bewusst ab (CLAUDE.md), nicht getestet.

## 4. Verbesserungsvorschläge
- Quelle freigeben/öffnen (yugipedia, YGOrganization, Konami-Datenbank, Edison-Format-Archiv) und danach edison-texts.json für alle 14 geprüften Karten füllen.
- Fishborg-Befund als Erklärung in Roadmap Punkt 7 vermerken (nicht ändern in Phase 1).
- Falls Gladiator Beasts gebraucht: Skripte nachladen (scripts/fetch-core.mjs) und Tag-Out/Kontakt-Fusion-Fälle testen.

## 5. Technische Abhängigkeiten
- Overrides laufen über scripts/apply-edison-overrides.mjs / fetch-core.mjs; fetch-core überschreibt core-scripts.json, Overrides müssen danach erneut greifen.
- Neue Karten brauchen core-cards-Eintrag + Lua-Skript + cards.json (CLAUDE.md "Karten laden").
- Fishborg-Restriktion hängt an Engine-Konstante EFFECT_SYNCHRO_MAT_RESTRICTION.

## 6. Unsicherheiten
- Kein Zugang zu Online-Quellen: keine Edison-Rulings bestätigt. Alles Edison-spezifische ist [Offene Frage].
- Dupe-Frog-/Substitoad-Test (Z.102-118) behauptet "verpasstes Timing", das ist ein [Bestätigtes Ruling] nur im Sinne der Engine; Konami-Quelle nicht geöffnet. Allgemein gilt aber "When ... you can" verpasst das Timing, wenn es nicht das letzte Ereignis ist, [Hypothese ohne geöffnete Quelle].
- Whether Brionac/Gorz-Details exakt: core-scripts.json nicht zeilengenau für Brionac gelesen.

## 7. Konkrete Tests (Fallbeschreibungen, kein Code)
1. Kalut Schadensschritt: Eigenes Blackwing greift an, Gegner hat ATK-Gleichstand. In der Schadensschritt-Kampfphase (vor Berechnung) Kalut aktivieren: Erwartung +1400 ATK, Kalut im GY. Nach Berechnung (IsDamageCalculated) darf Kalut nicht angeboten werden.
2. Gorz: Gegner trifft mich mit Kampfschaden, ich kontrolliere keine Karten, Gorz in der Hand. Erwartung: Gorz angeboten (optional), Token mit ATK = halbem... gemäß Skript Wert ev; bei Effektschaden: Gorz kommt, Gegner erhält Schaden. Zusätzlich: mit einer Karte auf dem Feld kein Angebot.
3. Battle Fader: Direktangriff des Gegners -> Fader wählbar, Battle Phase endet, Fader wird beim Verlassen verbannt. Bei Angriff auf Monster: nicht wählbar.
4. Ryko Flip-Zerstörung: Flip, Gegner/Spieler wählt Ja/Nein; 3 Karten milled in jedem Fall.
5. Dupe Frog: (a) durch Kampf zerstört -> Trigger (vorhanden Z.120-125). (b) Als Kosten von Substitoad -> kein Trigger (vorhanden Z.102-118). (c) NEU: durch Effekt zerstört (Fallenzerstörung) -> Trigger; Ziel Deck vs GY laut Edison-Text prüfen.
6. Substitoad: Kosten-Tribut sofort, dann Deck-SS auch ohne freie Zone nach Tribut (Skript prüft ft>-1). Test: volle Zonen -> Ignition aktivierbar, SS gelingt nach Tribut.
7. Treeborn: Standby-Trigger nur bei keiner eigenen Zauber/Falle.
8. Caius: Tribut-Summon, DARK-Ziel -> 1000 Schaden; Flip/Normalsummon ohne Tribut -> kein Effekt.
9. Black Whirlwind/Blizzard: Normalbeschwörung triggert; Spezialbeschwörung (Blizzard-Revive) -> Erwartung gemäß Edison-Quelle klären.
10. Goyo/Fishborg: Fishborg als Material für Goyo (EARTH) ist nicht erlaubt; für ein WATER-Synchro erlaubt. Erwartung nach Skript, Quelle klären.
