# Agent 1: Edison-Strategie, Phase 1 (nur Analyse)

Legende: [Fakt] = im Repo belegt (Quelle genannt). [Hypothese] = Edison-Wissen aus dem Gedächtnis, keine Quelle geöffnet. [Offen] = ungeklärt.
Webzugriff: edisonformat.net und portal.ygoprodeck.com ließen sich nicht auflösen (Netzwerk-Allowlist der Sitzung). Eine Websuche lieferte nur Überblicksseiten ohne Detail (z. B. videogamer.com/guides/best-yu-gi-oh-decks-edison, ygoprodeck.com/article/an-introduction-to-sjc-edison-format-93251). Alle Strategieaussagen unten sind deshalb [Hypothese].

## 1. Untersuchte Dateien und Quellen
CLAUDE.md; data/decks.json, opponent-lists.json, edison-banlist.json, edison-db.json, core-scripts.json, set-tendencies.json, line-catalog.json, lines.json, materials.json, advisor-weights.json; js/decide.js (181 Z.), js/guess.js, js/lookahead.js, js/advisor/{index,dimensions,potential,resources}.js; js/duel-core.js (botAnswer, teach, wantsChain); docs/ADVISOR.md, DEVELOPMENT_ROADMAP.md, PROJECT_ARCHITECTURE.md, AUDIT_REPORT.md. Nicht gelesen: chain.js, probe.js im Detail, godot/.

## 2. Festgestellte Fakten

### 2.1 Vorhandene Decks (data/decks.json) und Gegnerlisten
[Fakt] 7 Decks, alle 40 Main, alle gegen die Banlist-Datei legal (eigene Prüfung: Kopienzahl <= Limit in edison-banlist.json).
- frogOtk: 3 Des Frog, 3 Dupe Frog, 3 Substitoad, 3 Swap Frog, 1 Flip Flop, 1 Treeborn, 1 Unifrog, 3 Fishborg Blaster, 1 Battle Fader, 1 Dandylion, 1 Gorz, 1 Tragoedia, 3 Moray of Greed, 3 Pot of Avarice, 3 Salvage, 3 Reckless Greed, Brain Control, Foolish Burial, Giant Trunade, Heavy Storm, One for One, Scapegoat. Extra: Mist Wurm, Red Dragon Archfiend, 2 Colossal Fighter, Thought Ruler, Stardust, BRD, Goyo, Gaia Knight, Brionac, Uruquizas, Magical Android, Catastor, 2 Armory Arm. Side: Caius x3, Raiza x2, Soul Exchange x3, Raigeki Break x3 u. a.
- gigavise (crevice) und gigaviseDamien: Plant-Gigavise (Gigaplant, Lonefire, Dandylion, Tytannial, Cyber Valley, Hidden Armory, Supervise, Gold Sarcophagus, Mark of the Rose, Miracle Fertilizer); Extra u. a. Power Tool Dragon, Armory Arm, Ancient Fairy, Queen of Thorns.
- jinzoOtk (dary.arw): Machina Force/Fortress/Gearframe, 3 Jinzo, 3 Jinzo - Returner, 3 Dekoichi, Black Salvo, Ryko, Overload/Future Fusion, Limiter Removal, Book of Moon; Extra 3 Chimeratech Overdragon. jinzoOtkCyberdueler: Armageddon Knight, Krebons, Dark Armed Dragon, Dark Grepher, Gorz, Necro Gardna, Plaguespreader, Call of the Haunted, Mirror Force, Solemn.
- blackwing (eigene Liste) und blackwingLotario: Blizzard/Bora/Kalut/Shura/Sirocco x3, Gale x1, Vayu, Dark Armed Dragon, Black Whirlwind, Icarus Attack x3, Dimensional Prison, Bottomless, Mirror Force, Solemn, Royal Oppression.
- data/opponent-lists.json: frogMonarch (Battle Fader, Caius/Raiza x3, Thestalos x2, Soul Exchange x3, Enemy Controller x3, Upstart Goblin x3) und lightsworn (Celestia, Ryko, Wulf, Lyla, Judgment Dragon, Honest, Solar Recharge, Charge of the Light Brigade, Card Destruction, Threatening Roar). Das sind Gegnerlisten für Schätzungen, nicht als Bot-Decks verdrahtet [Fakt: js/lookahead.js nutzt opts.me.main und opts.bot.main als Listen; Verdrahtung in duel-server nicht geprüft, [Offen]].
- Quellen der Listen: Beispiellisten von cardcluster.com, "nicht von Konami geprüft" (decks.json, Feld source).

### 2.2 Fehlende Archetypen und Legalität
[Fakt] Banlist-Datei = "TCG März 2010", abgerufen 2026-10-21, nicht gegen Original geprüft. Verboten u. a. Dark Hole, Raigeki, Monster Reborn, Pot of Greed, Graceful Charity, Change of Heart, Snatch Steal, Tsukuyomi, Dark Strike Fighter, Crush Card Virus, Magician of Faith, Witch of the Black Forest, Thousand-Eyes Restrict, Chaos Emperor Dragon, BLS Envoy, Cyber Jar, Makyura.
[Fakt] Eigene Prüfung gegen edison-db.json (3665 Karten): Alle Gladiator-Beast-Kerne (Gyzarus 3, Bestiari 1, Laquari, Darius, Hoplomus, Equeste, Heraklinos, Alexander, Gaiodiaz, War Chariot), Red/Yellow/Green Gadget, Gadget Soldier, Zombie World, Vampire Lord, Dragged Down into the Grave, Infernity Archfiend/Beast, Gravekeeper's, HERO-Karten, Monarchs (Caius, Raiza, Thestalos, Zaborg, Mobius) sind in der DB und nicht verboten. Elemental HERO Stratos 1, Card Trooper 1, Plaguespreader 1, Dark Armed Dragon 1, Gorz 1, Necro Gardna 1, Sangan 1 (Limited).
[Fakt] Skripte (data/core-scripts.json, 150 Einträge): Für die 149 Karten aus decks.json plus opponent-lists.json fehlen 26 Skripte, darunter alle Lightsworn (Celestia, Wulf, Lyla, Aurkus, Ehren, Garoth, Jain, Lumina), Judgment Dragon, Honest, Thestalos, Enemy Controller, Upstart Goblin, Solar Recharge, Charge of the Light Brigade, Card Destruction, Light and Darkness Dragon, Snowman Eater, Junk Synchron. Keine Skripte für Gladiator Beasts, Gadgets, Stratos. Solche Decks sind im Duell derzeit nicht spielbar (CLAUDE.md "Offen 1": Skripte nur für 7 Decks). Hinweis: Die Liste "fehlend" ist eine Prüfung per Schlüssel c<id>.lua; Frog Monarch/Lightsworn laufen nur, sobald fetch-core sie lädt [Offen: ob opponent-lists dafür schon abgerufen wurde].
Nicht als Bot-Deck vorhanden: Gladiator Beast (Tag-/Beast-Synchro), Frog Monarch (nur Gegnerliste), Lightsworn (nur Gegnerliste, Skripte fehlen), Quickdraw/Mist-Valley-Plant (Mist Valley Falcon, Quickdraw Dandywolf nicht in edison-db: [Hypothese] erschien nach der Ära), Zombie, Machina Gadget, Tele-DAD (Karte "Tele-DAD" nicht in edison-db), HERO-Beatdown, Gravekeeper, Chaos-Control/Dark Armed, Infernity. [Hypothese] Zu den Spitzendecks der Zeit zählten Gladiator Beasts, Frog Monarch, Lightsworn, Plant-Synchro, Zombie, Machina Gadget, Blackwings; Karten-Anwesenheit in der DB beweist dafür nur Legalität, nicht Spielstärke.

### 2.3 Was der Code strategisch abbildet
- js/decide.js:12-19 SPELL_WHEN: wenige Zauber mit Brettbedingung (Heavy Storm nur bei >= 2 gegnerischen Backrow-Karten und mehr als eigene). decide.js:25-27 CHAIN_WHEN nur für Icarus Attack. Ab decide.js:79 werden nur Normalbeschwörungen mit Level <= 4 gewählt: [Fakt] keine Tributbeschwörung (Kommentar decide.js:99).
- decide.js:8-9 MAX_BACKROW 3 und MAX_BOARD_INTO_BACKROW 3: pauschale Overextension-Vorsicht gegen Heavy Storm / Mirror Force, ohne Kenntnis der Gegnerliste.
- decide.js:114-135 Angriff: kleinster Angreifer zuerst, Ziel das stärkste noch besiegbare Monster, verdeckte Monster pauschal als 1500 (decide.js:6). Keine Wertung "welches Monster ist gefährlich", kein Schutz von Schlüsselmonstern.
- decide.js:120-144 und duel-core.js:351-365 botAnswer: Alle Auswahlfragen (SELECT_CARD, SELECT_TRIBUTE, SELECT_SUM, EFFECTYN, YESNO, OPTION) beantwortet der Bot mit "erste Auswahl / Ja" [Fakt]. Ausnahme in botPlay: Zielwahl bei Angriff und Fernzerstörung (Icarus, DAD). Das ist die größte strategische Lücke: Removal-Ziele, Suchziele (Sangan, Dandylion), Synchro-Material, Friedhof-Kosten sind nicht bewertet.
- Es gibt keinen Deckplan: decide.js:99 "no per-deck combo plans"; ROADMAP Zeile 6: kein Gegner-Modell, kein Duell-Gedächtnis, Profile und pickSoftmax ungenutzt [Fakt, decide.js:44].
- js/guess.js (30 Z.): Restpool, Setz-Tendenz (data/set-tendencies.json nur Blackwing Shura/Bora 0.2, Lightsworn 0.2, Ryko 3), Zonenfilter. Kein Modell von "Welche Karte tut der Gegner jetzt?" (Handtrap/Fallen-Priors je Deck).
- js/lookahead.js:13-14 und 93: 3 Kandidaten x 4 Probewelten, Bewertung nach LP-Differenz, ATK-Differenz, +300 je Kartenzahl (lookahead.js:60-66). Nach dem ersten Zug spielen beide Seiten Faustregeln; Mensch-Gegner in der Probe ist botPlay-Spiegel. Standard aus.
- js/advisor/: Raw Card Advantage (resources.js:216), Quality (dimensions.js:62), Tempo (dimensions.js:99, ATK-Summe), Graveyard (dimensions.js:76, SetRange-Regex), Gewichte data/advisor-weights.json. Entscheidet NUR die erste Hauptphasen-Aktion (index.js:32-33, eine Entscheidung je Zug) und Ketten Länge 1 (docs/ADVISOR.md "Grenzen"). Kein Spielplan, keine Kampfentscheidung, keine Zielwahl, kein Tribut, keine LP-Betrachtung, keine Zugfolge.
- Audit (docs/AUDIT_REPORT.md): Stärke wird gegen Zufallsspieler gemessen, nicht gegen starke Gegner; frogOtk als Bot gewinnt nur 25/50 gegen einen Zufallsspieler (Zeile "Stärke frogOtk"): [Fakt] der Bot spielt sein bestes OTK-Deck schwach, Folge des fehlenden Plans.
- Lehrer: duel-core.js:253-290 sind Regelchecks (Tödlicher Schaden, Normalbeschwörung, Treeborn-Hinweis), keine Strategie.

## 3. Probleme
1. [Fakt] Kein Deckplan: Das Frog-OTK-Deck braucht Kombo-Reihenfolgen (data/open-8k-3des.json, line-catalog.json mit 2 Linien, Materialtabelle materials.json); der Bot nutzt sie nicht. Die Kombo-Daten sind nur für Lernseite/Sandbox da.
2. [Fakt] Auswahlfragen "erste Option" (duel-core.js:351-353): bei Frog, Machina, Blackwing entscheidet gerade die Zielwahl.
3. [Fakt] Keine Tribute (decide.js:79), also Monarch-, Jinzo- und Dark-Armed-Pläne unspielbar.
4. [Fakt] Defensiv-Heuristik ist pauschal (MAX_BACKROW, decide.js:8), unabhängig von Gegnerdeck und eigenem Plan. [Hypothese] Gegen Frog OTK ist Zurückhalten falsch, gegen Gladiator Beast/Zombie oft richtig.
5. [Fakt] Messbasis ist ein Zufallsgegner, dadurch sagt "Advisor besser" wenig über menschliche Stärke (AUDIT_REPORT Grenzen).
6. [Fakt] 26 Skripte fehlen für Frog-Monarch/Lightsworn; Gladiator Beast, Gadget, Stratos ganz ohne Skript.
7. [Fakt] data/edison-banlist.json "nicht gegen Konami-Original geprüft"; data/edison-texts.json hat nur 2 Einträge (Goyo, Brionac); bekannte Edison-Abweichungen der Engine (CLAUDE.md): Brionac nur gegnerische Ziele, Goyo optional.

## 4. Verbesserungsvorschläge (nach Hebel)
1. Deckplan-Wissensbasis (Format 4.1) und ein Modul, das Aktionen des Bots nach Plan-Schritt, Rolle (Beatdown/Control/OTK) und Bedrohungsliste gewichtet. Die Engine bleibt Quelle der Legalität.
2. Auswahlfragen mit Prioritätslisten statt "erste Option" (Removal-Ziel, Suchziel, Friedhofkosten, Material, Position).
3. Spielphase und Rolle als Zustand ("bin ich der Beatdown?", LP-Abstand, Handgröße), sie steuern Overextension (MAX_BACKROW dynamisch) und Setz-Entscheidungen.
4. Gegner-Modell auf Deck-Ebene: aus opponent-lists/decks.json ableiten, welche Fallen/Handtraps (Mirror Force, Torrential, Solemn, Gorz, Battle Fader, Necro Gardna, Dimensional Prison) noch im Restpool sind; "Fallen-Wahrscheinlichkeit" in den Angriff einrechnen.
5. Tributbeschwörung, Monarch-Pläne, Synchro-Auswahl mit Bewertung (Stardust, Goyo, Brionac, BRD), jeweils zuerst als Fall in js/duel-core.test.mjs (CLAUDE.md Regel).
6. Messen gegen starke, gespiegelte Gegner (Deck gegen Deck mit Plänen), nicht gegen Zufall.

### 4.1 Datenformat-Vorschlag (nichts angelegt), `data/strategy/<deck>.json`
```json
{
  "id": "frogOtk", "archetype": "OTK", "role": "combo",
  "version": 1, "source": "Quelle + Prüfstatus (verified | hypothesis)",
  "goals": [{"id": "ko-turn", "text": "Gegner in einem Zug auf 0", "priority": 1}],
  "keyCards": {"engine": ["Des Frog", "Swap Frog"], "enablers": [], "payoffs": [], "stapleSpells": [], "floodCards": []},
  "plan": {
    "turnFirst": {"steps": [{"id": "set-trap", "if": "hand.has(Mirror Force)", "do": "set", "card": "...", "prio": 7}]},
    "turnSecond": {}, "lines": ["open-8k-3des"]
  },
  "phases": {"early": {"priorities": []}, "mid": {}, "late": {}},
  "priorities": {"normalSummon": [], "removal": [], "searchTargets": [], "discardCost": [], "synchroMaterial": [], "tributeOrder": []},
  "threats": [{"card": "Mirror Force", "when": "attack", "respect": 0.8, "answer": "bait|bounce|ignore"}],
  "matchups": {"blackwing": {"risk": [], "note": "", "plan": "race|control"}},
  "heuristics": [{"id": "keep-backrow", "when": "foe.backrow>=2", "weight": 0.5}],
  "mistakesToAvoid": []
}
```
Zusätzlich eine einzige `cards.json`-Ergänzung `data/strategy/cards.json` (Rolle pro Karte: engine/removal/tech/bait, Wert 0-1, Quelle), damit Deckdateien nur auf Namen verweisen. Das Entscheidungsmodul liest nur Felder, die es versteht (sonst Rückfall auf js/decide.js).

## 5. Technische Abhängigkeiten
- Entscheidungsmodul hängt an: botPlay (decide.js:101), botHook (index.js, lookahead.js), g.view() und Bot-Zustand in duel-core.js. Neue Auswahl-Logik muss in botAnswer (duel-core.js:340) oder als Hook davor eingreifen; Test-Fälle in js/duel-core.test.mjs.
- Deckpläne brauchen funktionierende Skripte; für Gladiator Beast/Gadget/Lightsworn zuerst scripts/fetch-core.mjs mit erweiterten Decklisten (CLAUDE.md "Offen 1").
- Frog-OTK-Plan hängt an data/open-8k-3des.json (aufgezeichnete Duelingbook-Log-Line, "beelzeNeedsReview": true) und an bekannter Goyo-Synchro-Abweichung (ROADMAP Schwachstelle 7).
- Edison-Skriptabweichungen (Brionac, Goyo) beeinflussen Pläne; data/edison-scripts.json.
- Messung: scripts/bot-eval.mjs, advisor-eval.mjs, bot-audit.mjs.

## 6. Unsicherheiten
- [Offen] Reale Edison-Metadaten (Tier, Spielanteile, Matchup-Zahlen) ohne zugängliche Quelle. Alles unten in 6a ist [Hypothese].
- [Offen] Ob die Banlist-Datei dem Original entspricht (Datei selbst weist darauf hin).
- [Offen] Ob frogMonarch/lightsworn Skripte/Bot-Zugang in der Brücke haben.
- [Offen] Qualität der cardcluster-Listen (Deckliste eines Spielers, kein Turnier-Standard).

### 6a. Strategiewissen als [Hypothese] (aus dem Gedächtnis, ungeprüft)
- Frog OTK: Plan = Des Frog/Swap-Frog-Schleife, Dandylion-Material, Synchro in Goyo + Brionac für Direktschaden, Ende mit Swap Frog; Schlüsselinteraktionen: Dupe Frog sucht Frog, Substitoad beschwört Frog, Fishborg Blaster als Tuner-Futter, Treeborn Standby-Rückkehr nur ohne Zauber/Fallen (belegt in teach, duel-core.js:281). Removal-Priorität: Dupe/Des Frog nicht verlieren; Gegenstrategien: Handtraps (Battle Fader), Dimensional Prison/Mirror Force im Kampf, Gorz, Heavy Storm gegen Backrow; Ressource: Vorsicht mit Kartenverbrauch, Zugriff auf Pot of Avarice/Salvage/Moray als Rückholer.
- Gigavise/Plant: Lonefire + Gigaplant + Tuner, Synchro-Reihe (Black Rose Dragon, Power Tool Dragon, Stardust), Supervise/Hidden Armory/Gold Sarcophagus als Bezüge; Gegenspieler: Skill Drain, Mind Control. BRD sollte nicht vorzeitig verschwendet werden.
- Jinzo OTK/Machina: Jinzo hält Fallen aus, Machina Fortress/Gearframe/Force als Beatdown; Chimeratech Overdragon als Finisher; Limiter Removal als Kill; Kernrisiko Torrential/Mirror vor Jinzo, Heavy Storm.
- Blackwing: Tempo und Tuner-Synchro (Blizzard/Gale/Bora/Shura), Icarus Attack nur mit Mehrwert, Gorz/Dark Armed als Kontrolle; Gegner: Floodgates, AoJ Catastor.
- Frog Monarch: Tribut mit Frogs (Treeborn, Dupe), Caius/Raiza/Thestalos, Soul Exchange, Enemy Controller; Ressourcenverbrauch hoch, Tempo wichtig.
- Lightsworn: Selbstmühle, Judgment Dragon/Garoth/Wulf; Honest und Gorz als Verteidiger; Gegner: Skill Drain, Thestalos-Timing.
- Gladiator Beast: Tag-Wechsel, Gyzarus/Hoplomus/Bestiari, Verwechslung bei Beschwörungs-Reihenfolge; Fallen-Respekt (Mirror, Torrential, Solemn).
- Typische menschliche Fehler [Hypothese]: zu früh Heavy Storm/Dark Armed ohne Gegner-Backrow, Overextension in Mirror Force/Torrential, Battle-Phase ohne Fallenzählung, falsche Reihenfolge der Normalbeschwörung, Floodgates (Skill Drain) zu spät beantwortet, MST auf falsche Karte, Brain Control/Mind Control auf Karte mit Folgeeffekt, Gorz-Fehlklick, Synchro-Material aus falschem Slot, zu viel Zieh-Effekte vor dem Kill (Pot of Avarice nur bei sicherer Weiterführung), Zeitverlust.

## 7. Konkrete Tests
1. js/duel-core.test.mjs: Fall "SELECT_CARD wählt nicht die erste Option": Stellung mit Heavy Storm-Alternativen oder Icarus-Zielen, Erwartung = Prioritätsliste.
2. Test "Tribute": Bot mit Dark Armed Dragon (Level 7) und Level-4-Tribut in der Hand; erwartet Tributbeschwörung nur, wenn der Plan es erlaubt.
3. Frog-OTK-Plan: Startstellung aus data/open-8k-3des.json startHand; Bot (mit Plan) soll mindestens die ersten N Schritte der Linie spielen; Messgröße: Schadensrekord / Endboard gleich line-catalog endBoard.
4. Strategie-Format-Test: Schema jeder data/strategy/*.json gegen edison-banlist.json und edison-db.json (alle Namen existieren, Kopienzahl legal), analog scripts/edison-db.test.mjs.
5. Bot-Eval gegen starken Gegner: scripts/bot-eval.mjs mit Spiegel (frogOtk-Bot gegen blackwingLotario-Bot beide mit Plan), mindestens 100 Seeds, Wilson-Intervall wie bot-audit.mjs; vorher/nachher Tag bot-baseline.
6. Leak-Test (scripts/audit-leak.mjs) wiederholen: Pläne und Gegner-Modell dürfen keine verdeckten Karten nutzen.
7. Skriptabdeckung: Test, dass jede Karte der Deck-/Gegnerlisten ein Skript hat (bricht derzeit bei 26 Karten).
