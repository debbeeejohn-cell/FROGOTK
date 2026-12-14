# Deckpläne: wie ein starker Spieler die 7 Decks spielt

Stand 14.12.2026. Daten: `data/deck-plans.json` (ein Eintrag je Deck aus `data/decks.json`, Kartennamen exakt wie dort).
Zweck: Ein Indikator-System misst, wo der Bot vom Plan abweicht. Jeder Eintrag in `mistakes` ist so formuliert, dass er sich
aus Duell-Log und Brettzustand zählen lässt („Bedingung erfüllt, Aktion fehlte“ oder „Aktion mit falschem Ziel“).

Felder: `winCon`, `otk`, `targetKillTurn` (eigener Zug, 1 = erster eigener Zug; wer anfängt, kann im 1. Zug nicht angreifen),
`keyCards` (spielen, wenn gezogen), `bombs`, `removal` (beste Ziele / Verschwendung), `comboPieces`, `synchroTargets`
(auch Fusionen aus dem Extra Deck), `holdCards`, `mistakes`.

Prüfung der Namen (jeder Name muss in main/extra/side des Decks stehen):

```
node -e 'const d=require("./data/decks.json"),p=require("./data/deck-plans.json");for(const[id,x]of Object.entries(p)){const s=new Set([...d[id].main,...(d[id].extra||[]),...(d[id].side||[])].map(c=>c.card));for(const n of[...x.keyCards,...x.bombs,...x.removal.map(r=>r.card),...x.comboPieces.flat(),...x.synchroTargets,...x.holdCards])if(!s.has(n))console.log(id,n)}'
```

Allgemeine Messgrößen für alle Decks: Siegzug (Median) gegen `targetKillTurn`, Anteil der `keyCards`, die gezogen und nie
benutzt wurden, Removal auf Ziele aus `waste`, Karten aus `holdCards` im eigenen Zug beschworen oder abgeworfen.

## Frog OTK (`frogOtk`)

**Plan.** Reines OTK. Ein starker Spieler zählt am Anfang der Main Phase die Hand (Zählregel aus dem Video: Salvage/Pot of
Avarice 2, Dandylion 3, Foolish Burial auf Dandylion 2, One for One und Fishborg auf der Hand 0, sonst 1) und wählt die Linie
nach dem Gegnerfeld. Reicht der Zählwert nicht, setzt er Reckless Greed und passt; Gorz, Battle Fader und Tragoedia bleiben auf
der Hand.

**Linien.**
- Open Field 8k (leeres Feld, 6 Materialien): Swap Frog durch Abwerfen von Fishborg, Fishborg kommt zurück, Substitoad holt
  Frösche, Synchro Goyo + Brionac, dazu Des Frog + Swap Frog, Angriff für 8000.
- 8k durch Gorz: doppeltes Armory Arm auf Des Frog, Goyo greift zuerst an.
- Colossal + Armory (Gegnermonster in Angriff mit >= 1900 ATK): Armory Arm an das Gegnermonster, Colossal rammt und kommt zurück.
- Doppel-Armory auf schwaches Gegnermonster (<= 800 ATK), Kiss from a Rose (Black Rose dreht verdeckten Dupe Frog, ATK 0).
- Regeln: Des Frogs und der letzte Swap Frog bleiben im Deck; Swap Frog schickt Füller (Treeborn, Unifrog, Flip Flop, Dupe);
  Pot of Avarice mischt nie Fishborg zurück; Salvage nimmt zwei Substitoads oder zwei Materialien.

**Messgrößen für schlechtes Spiel.**
- Sieg bis 2. eigenen Zug bei leerem Gegnerfeld und Zählwert >= 6 (Mensch: meist ja; Bot heute laut Messung 0 bis 4 von 100).
- Des Frog nie beschworen, obwohl Swap Frog + Substitoad auf dem Feld und Des Frog im Deck.
- Des Frog oder letzter Swap Frog aus dem Deck geschickt; Swap Frog nicht über Fishborg beschworen.
- Fishborg-Friedhofseffekt ungenutzt bei offenem WASSER-Monster Stufe <= 3.
- Salvage, Moray, One for One, Foolish Burial gezogen und nie aktiviert (vor PR 7: 0 Nutzungen in 100 Partien).
- Brionac, Colossal Fighter, Black Rose nie beschworen.

## Gigavise (`gigavise`, `gigaviseDamien`)

**Plan.** Kein OTK, sondern Motor: Gigaplant mit Supervise ist sofort effektiv und holt jede Runde eine Pflanze aus Hand oder
Friedhof zurück. Daraus entstehen jede Runde Synchros (Brionac mit Pflanzen-Abwurf, die Gigaplant zurückholt; Black Rose bei
vollem Gegnerfeld; Stardust und Power Tool als Schutz). Hidden Armory (vor der Normalbeschwörung!) sucht Supervise oder Mark of
the Rose; Lonefire opfert sich für Gigaplant oder Dandylion; Gold Sarcophagus und D.D.R. holen verbannte Karten; Cyber Valley
zieht 2 mit Token. Sieg über Kartenvorteil etwa im 5. eigenen Zug. Die beiden Listen unterscheiden sich kaum (Damien: Solemn
Judgment statt Damage Condenser).

**Linien.**
- Normalbeschwörung Lonefire, Tribut Lonefire: Gigaplant aus dem Deck; Supervise darauf; Gigaplant holt Lonefire zurück;
  Lonefire opfert sich erneut (Dandylion → 2 Tokens), Tuner (Copy Plant, Nettles) + Material → Synchro.
- Hidden Armory → Supervise auf Gigaplant (Gemini im Friedhof gilt als Normalmonster; verlässt Supervise das Feld,
  kommt Gigaplant zurück).
- Miracle Fertilizer erst nach der Normalbeschwörung (sonst keine Normalbeschwörung im Zug).

**Messgrößen für schlechtes Spiel.**
- Gigaplant offen ohne Supervise und ohne zweite Normalbeschwörung, obwohl Supervise/Hidden Armory auf der Hand.
- Hidden Armory nach der Normalbeschwörung blockiert (Reihenfolge falsch).
- Gigaplant-Effekt in einem eigenen Zug mit effektivem Gigaplant nicht genutzt.
- Black Rose zerstört mehr eigene als gegnerische Karten; Brionac wirft Supervise/Gigaplant ab.
- Heavy Storm zerstört eigenes Supervise bei höchstens 1 Gegner-Backrow.

## Jinzo OTK (`jinzoOtk`, dary.arw)

**Plan.** OTK. Future Fusion (Chimeratech Overdragon angesagt) schickt Cyber Dragon und Maschinen aus dem Deck in den
Friedhof, vor allem alle Jinzo - Returner und Jinzos. Jeder Returner im Friedhof holt einen Jinzo zurück; die Jinzos sperren
alle Fallen, Limiter Removal verdoppelt die ATK (3 Jinzo = 7200, mit Limiter 14400). Overload Fusion verbannt danach Cyber Dragon
+ Maschinen aus dem Friedhof für einen großen Overdragon. Nebenweg: Machina Gearframe sucht Machina Fortress, Fortress kommt
durch Abwurf von 8+ Stufen Maschinen. Ziel: Sieg im 2. eigenen Zug.

**Linien.**
- Future Fusion → Returner-Kette → 2 bis 3 Jinzos → Heavy Storm/Trunade gegen Schnellzauber → Limiter Removal → Angriff.
- Future Fusion (Zug 1) + Overload Fusion (Zug 2) → Overdragon mit 800 × Material ATK und ebenso vielen Angriffen.
- Gearframe → Machina Fortress (Abwurf Fortress + Machina Force) → Beatdown mit Fallen-Schutz durch Jinzo.

**Messgrößen für schlechtes Spiel.**
- Future Fusion schickt keine Returner; Returner-Trigger ungenutzt.
- Limiter Removal ohne tödlichen Schaden (die Maschinen sterben in der End Phase).
- Kein Sieg bis zum 2. eigenen Zug trotz Future Fusion + Jinzo-Quelle.
- Machina Fortress auf der Hand, Abwurfkosten bezahlbar, nicht beschworen.
- Overload Fusion mit weniger als 4 Maschinen im Friedhof.

## Jinzo OTK (`jinzoOtkCyberdueler`)

**Plan.** Gleiche Kernlinie (Future Fusion + 3 Returner + 3 Jinzo + Limiter Removal), aber ohne Overload Fusion und mit
FINSTERNIS-Motor: Armageddon Knight, Dark Grepher und Allure füllen den Friedhof für Dark Armed Dragon, Emergency Teleport
holt Krebons als Tuner, Gorz und eigene Fallen (Mirror Force, Torrential, Solemn) geben Rückhalt. Weniger explosiv: Ziel 3. eigener
Zug. Achtung Selbstsperre: Jinzo offen sperrt auch die eigenen Fallen.

**Messgrößen für schlechtes Spiel.**
- Dark Armed Dragon auf der Hand bei genau 3 FINSTERNIS im Friedhof nicht beschworen.
- Armageddon Knight schickt ein FINSTERNIS-Monster ohne Plan (nicht Jinzo für Returner, nicht für die Dark-Armed-Zahl).
- Eigene Fallen gesetzt, dann Jinzo offen beschworen.
- Gorz als Normalbeschwörung verwendet.

## Blackwing (`blackwing`, `blackwingLotario`)

**Plan.** Tempo-Beatdown, kein OTK. Black Whirlwind zuerst, dann jede Blackwing-Normalbeschwörung sucht einen schwächeren
Blackwing; Bora und Gale kommen kostenlos dazu, Sirocco ohne Tribut, wenn nur der Gegner Monster hat. Blizzard holt einen
Blackwing aus dem Friedhof für eine Synchro (Armor Master, Stardust, Goyo, Brionac); Vayu macht aus dem Friedhof eine
Blackwing-Synchro. Icarus Attack räumt 2 Karten für einen entbehrlichen Blackwing, Kalut bleibt für den Kampf auf der Hand,
Dark Armed Dragon räumt das Feld vor dem letzten Angriff. Sieg etwa im 4. eigenen Zug. Lotario: Gorz, Torrential, Seven Tools,
2 Legacy statt Royal Oppression und Starlight Road.

**Linien.**
- Black Whirlwind → Normalbeschwörung Blackwing (Suche) → Bora/Gale Spezial → Synchro oder Sirocco-Angriff mit summierter ATK.
- Blizzard (Tuner) holt Blackwing zurück → Synchro Stufe 6 bis 8.
- Icarus Attack in der Gegner-End-Phase oder vor dem Angriff auf 2 Karten.

**Messgrößen für schlechtes Spiel.**
- Blackwing normalbeschworen, während Black Whirlwind auf der Hand lag und nicht zuvor aktiviert wurde.
- Icarus Attack mit nur 1 Ziel; Kalut ohne Kampfwirkung benutzt.
- Bora/Gale/Sirocco auf der Hand, Spezialbedingung erfüllt, nicht beschworen.
- Tuner + Nicht-Tuner mit passender Stufensumme, keine Synchro bis Zugende.
- Volle Angriffsphase in 2+ gesetzte Gegnerkarten ohne vorherige Räumung (Mirror Force).

## Quellen

- Repo: `data/decks.json`, `docs/ai/phase1/agent1-strategie.md`, `data/scenarios/strategie.json`, `data/Forgs_Lines_OTK.csv`.
- `/mnt/project-files/frog-otk/frog-otk-analyse.md` (Zählregel, Linien, Spielregeln aus dem Video „How to Play Frog OTK | Part 1“,
  https://youtu.be/vX9JcM2amnE; Messung 0/100 Siege bis Zug 4).
- PR 7, `docs/ai/frog-otk.md` (Branch `claude/frog-otk-plan`): Behalte-Reihenfolge, Combo-Suche, Messung nach Änderung.
- PR 8, `data/card-context.json` (Branch `claude/live-eval`): Rollen „bomb“/„removal“ je Karte.
- `/mnt/project-files/agent6_decks/BERICHT_Agent6_CPU_Decks.md` (Tech-Rahmen, gemeinsame Kartenlogik + deckspezifische Module).
- Jinzo OTK: https://www.wikiformat.com/en/mazzi/jinzo-otk/ (Future Fusion + Jinzo - Returner, Limiter Removal nur für den Kill,
  Gearframe → Fortress); https://www.formatlibrary.com/decktypes/jinzo_machina?format=edison.
- Gigavise: https://edisontcg.com/en/mazzi/classici/deck-gigavise.html (Gigaplant + Supervise, Hidden Armory sucht Supervise/Mark of
  the Rose); https://www.formatlibrary.com/decktypes/gigavise?format=edison.
- Blackwing: https://ygoprodeck.com/article/edison-format-deck-introduction-blackwings-94007 und TCGplayer „Edison Format Deck Guide:
  Blackwings And Vayu Turbo“ (Black Whirlwind als Bindeglied).
- Nicht belegt, aus Spielwissen: `targetKillTurn` für Gigavise (5) und Blackwing (4), die Zuordnung „bestTargets/waste“ im Detail.
  Jinzo - Returner holt nach Kartentext Jinzo aus dem Friedhof (card-context.json); wikiformat schreibt „Deck, Hand oder Friedhof“,
  vor Nutzung im Bot am Engine-Skript prüfen.
