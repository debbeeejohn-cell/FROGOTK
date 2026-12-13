# Edison-Judge: Railguards und wer sie heute durchsetzt (Agent 2)

Skripte der Messungen: `scratchpad/phase2/judge/e1..e8.mjs` (Harness `h.mjs`, `drv.mjs`). Repo unverändert.

| Railguard | wer setzt durch | Beleg | Lücke |
|---|---|---|---|
| Missing Timing, optional "when" | Engine | [Fakt] e2.mjs E1b: Dupe Frog als Substitoad-Kosten getributet, keine Suche. Skript `c46239604`: TRIGGER_O, EVENT_TO_GRAVE, kein `EFFECT_FLAG_DELAY`. Test `js/duel-core.test.mjs:102-117` | Nur 5 von ca. 45 Trigger-Skripten haben DELAY (Mega Hamster, Virus). Ob "when/if" je Karte dem Edison-Druck entspricht, prüft niemand [Hypothese: kommt aus dem heutigen OCG-Text] |
| Missing Timing, Pflicht-Trigger | Engine | [Fakt] E1a: Sangan (TRIGGER_F) als Kosten getributet, Suche kommt trotzdem. Entspricht 2010 [Hypothese, Gedächtnis] | keine |
| Dupe Frog stirbt durch Torrential Tribute | Engine | [Fakt] e4.mjs: Suche wird angeboten (EFFECTYN) | keine |
| Spezialbeschwörung Nomi/Revival | Engine | [Fakt] e7.mjs: Call of the Haunted mit Chimeratech Overdragon, Brionac und Des Frog im Friedhof: nur Des Frog wählbar (`EnableReviveLimit`) | keine für die 7 Decks |
| Synchro-Material | Engine (`Synchro.AddProcedure` im Skript) | [Fakt] Skripte; Test Blackwing-Synchro `duel-core.test.mjs:88-99` | keine bekannt |
| Edison-Kartenpool (kein Xyz/Pendel/Link, Extra Deck 15) | Daten + Anzeige, nicht die Engine | [Fakt] `data/edison-db.json`: 3665 Karten, Typen nur Fusion/Synchro/Ritual usw.; Extra-Grenze nur `js/app.js:486` | Engine zählt Extra Deck nicht; heute egal, weil nur 7 feste Decks |
| Priority nach Beschwörung | Engine (MR1) | [Fakt] e6.mjs botsummon: Bot beschwört, Engine fragt erst Bot (p1), dann mich (p0); bei meiner Beschwörung erst mich. Im Beschwörungsfenster wird die Ignition des beschworenen Monsters angeboten (Substitoad, `OBSOLETE_IGNITION`) | Ob das Fenster dem Stand 2010 entspricht: [Hypothese] |
| Auto-Pass nimmt Priority weg? | unser JS | [Fakt] `duel-core.js:206-233`: Passen nur wenn `selects` leer (Engine-Frage) oder kein Ereignis, kein `forced`, `spe_count==0`. In allen Läufen hatte jede echte Option `spe_count>0` (1, 127). Die Antwort wird nur für mich ersetzt, nie für den Bot | [Hypothese] Fall `selects>0` mit `spe_count==0` und `event==false` nicht gefunden, aber nicht bewiesen unmöglich. `g.respond` setzt `event=false` (`:240`) und kann das Folgefenster verlieren |
| SEGOC, Kettenaufbau | Engine | [Fakt] e5.mjs: Torrential zerstört beide Sangan + Dupe Frog. Kette: mein Sangan (1), Bot-Sangan (2), mein Dupe Frog (3). Reihenfolge meiner Pflicht-Trigger kommt als `forced` SELECT_CHAIN (e6 sort: "Sangan, Dandylion") | `SORT_CHAIN` wird auto-beantwortet (`:340`), kam in keinem Lauf vor |
| Spell Speed | Engine | [Fakt] ocgcore-Kern, Fenster zeigen nur legale Optionen. Kein eigener JS-Test | kein Test von uns [Hypothese] |
| Auflösung der Kette | Engine | [Fakt] Mirror Force / Torrential im Test | keine |
| Optimale Auflösung (bester Kettenzug) | niemand | [Fakt] Bot-Chain-Regeln sind Faustregeln (`js/decide.js` CHAIN_WHEN); Lehrer `teach` (`duel-core.js:270`) prüft nur Battle Phase, Normalbeschwörung, Treeborn | echte Lücke, aber Strategie, keine Regel |
| Brionac | Engine mit falschem Skript | [Fakt] Skript zielt nur auf `0,LOCATION_ONFIELD` (gegnerisch), Text in `edison-texts.json` sagt "cards on the field", `CountLimit(1,id)` | Anzeige und Engine widersprechen sich |
| Goyo Guardian | Override | [Fakt] `data/edison-scripts.json` entfernt ERDE-Bedingung. Skript bleibt TRIGGER_O, Text Edison sagt Pflicht (CLAUDE.md) | optional statt Pflicht |
| `edison-texts.json` | niemand | [Fakt] nur 2 Einträge (Goyo, Brionac), nur Anzeige. Andere Karten zeigen YGOPRODeck-Text von heute (z. B. Sangan "once per turn") | Skript und Edison-Text für die übrigen ca. 120 Karten ungeprüft |
| Karte ohne Skript/Kartendaten | niemand (stumm) | [Fakt] e8.mjs: Man-Eater Bug (nicht in `core-cards.json`): kein Fehler, Karte liegt in der Hand, nicht beschwörbar. `scriptReader` gibt für fehlende `cNNN.lua` ein leeres Skript zurück (`duel-core.js:117`) | 3541 von 3665 Poolkarten ohne Skript; Effekt-Monster würden wie Vanilla laufen. Die 7 Decks sind vollständig |
| Deck-Legalität (Banlist, 40-60, Extra/Side 15) | nur Anzeige | [Fakt] `js/app.js:482-526` (Lexikon), Zähler über Main+Extra+Side. Duell, `newGame`, `duel-server.mjs` prüfen nichts. Alle 7 Decks sind legal (Skript, siehe Befehl in Zusammenfassung) | irrelevant, solange Decks fest sind; Pflicht bei eigenen Decks (offener Punkt 1) |

## Position zum Judge

**Nein als Laufzeit-Schicht, ja als Prüfwerkzeug.**

1. Die Engine bietet nur legale Aktionen an (`js/duel.js:2`). Ein Laufzeit-Judge, der Züge blockiert, hat nichts zu tun. Missing Timing, SEGOC, Priority, Revival und Kettenreihenfolge sind bewiesen richtig oder stehen im Engine-Kern.
2. Die Lücken liegen woanders: Skript und Edison-Text weichen ab (Brionac, Goyo, ungeprüfte Rest), und fehlende Skripte werden stumm zu Vanilla. Das fängt kein Judge zur Laufzeit, das fängt ein Audit vor dem Lauf.
3. Form, die sich lohnt (klein, ohne Abstraktion):
   - `scripts/audit-rules.mjs`: für jede Poolkarte mit Kartendaten Skript vorhanden? Trigger "when/if" und DELAY gegen den Edison-Text (Liste, Nutzer prüft). Läuft im `bot-audit`.
   - Fest verdrahtete Regel-Szenarien in `data/scenarios/regeln.json` (heute 4): ergänzen um Sangan-Kosten, Dupe Frog vs. Torrential, SEGOC mit drei Triggern, Revival-Sperre, Priority nach Beschwörung. Die Szenarien aus e1 bis e7 passen fast 1:1.
   - Beim Start eines Duells: Fehler statt Stille, wenn eine Deckkarte kein Skript hat (spätestens bei eigenen Decks).
4. "Optimale Chain Resolution" ist Strategie und gehört ins Policy-Modul, nicht in den Judge.

Offen und nicht beweisbar ohne Konami-Quelle: ob Fenster und Ignition-Priority von `MODE_MR1` genau 2010 entsprechen [Hypothese]; ob der Flag `FIRST_TURN_DRAW` (Erstspieler zieht) für Edison stimmt [Hypothese].
