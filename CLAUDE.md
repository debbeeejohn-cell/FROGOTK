# Frog OTK Lab (Edison-Lernseite)

Deutschsprachige Lern- und Übungsseite für das Yu-Gi-Oh!-Edison-Format (Banlist März 2010):
Frog OTK, Gigavise, Jinzo OTK, Blackwing. Statische Seite, Vanilla-ES-Module, kein Build-Schritt.
GitHub Pages veröffentlicht den Branch `main`.

## Lokal starten

```
python -m http.server 8130      # dann http://localhost:8130/ öffnen
```

`index.html` per Doppelklick funktioniert nicht (ES-Module und `fetch` brauchen http).

## Tests

```
node --no-warnings js/duel-core.test.mjs    # Bot Duel auf der echten Engine
node js/calc.test.mjs && node js/decklist.test.mjs && node js/sandbox.test.mjs && node js/ydk.test.mjs
```

Kein Test-Framework: jede Datei ist ein `assert`-Skript und endet mit „all checks passed“.
Alle `*.test.mjs` laufen auf GitHub bei jedem Pull Request (`.github/workflows/tests.yml`, etwa 1 Minute).

## Aufbau

- `index.html`, `css/style.css`, `js/app.js`: Tabs Lernen, Quiz, Rechner, Sandbox, Bot Duel, Lexikon, Fortschritt.
  Globaler Deck-Schalter (`[data-deck-switch]`), Einstellungen in localStorage `frogOtk.v1` (`js/store.js`).
- `js/calc.js`: exakter hypergeometrischer Rechner (BigInt), Deck-Import über `js/decklist.js`.
- `js/sandbox.js`: aufgezeichnete Frog-OTK-Line nachspielen (`data/open-8k-3des.json`).
- **Bot Duel**
  - `vendor/ocgcore/`: EDOPro-Engine als WebAssembly (ocgcore-wasm 0.1.6, MIT; ygopro-core AGPL-3.0).
  - `js/duel-core.js`: Engine-Nachrichten → Spielzustand mit EINER offenen Frage (`g.prompt`).
    Enthält: seeded Deck-Mischen (die Engine mischt nicht), automatische Antworten (Zonen, leere
    Kettenfenster), passiven Bot (`botAnswer`), aktiven Bot nach Faustregeln (`botPlay`),
    Lehrer (`teach`, `compareCombo`). Regelmodus `MODE_MR1` = Regeln von 2010.
  - `js/duel.js`: Oberfläche. Zeigt nur Aktionen, die die Engine anbietet; Dialoge für Ketten,
    Kartenwahl, Summen, Position, Ansagen. Rückgängig = Duell mit gleichem Seed neu abspielen.
    Combos (Setup + Seed + Antworten) liegen in localStorage `duelLines`, dazu je Antwort ein Fingerabdruck der Lage (`comboChecks`).
    Beim Abspielen prüft `comboFits` vorab alles und stoppt vor der ersten Antwort, die nicht mehr zur Aufnahme passt.
    Das Spielfeld ist ein 7-Spalten-Raster, das `css/duel.css` per `perspective` und `rotateX` nach hinten kippt (eigener Code,
    Hintergrund aus CSS-Verlauf). Hände nicht gekippt, meine als Fächer.
  - `js/duel-view.js`: reine Hilfen ohne DOM (Aktionen je Karte, Phasenmenü, Zonenzahlen, Summenregel, Animationsschritte
    aus `g.events`, LP-Kreis, ATK-Rechner `atkTotal` für die Anzeige oben in der Seitenleiste), Test `js/duel-view.test.mjs`.
  - `js/duel-fx.js`: Animationen in einer Ebene `.dl-fx` außerhalb des Feldes (Web Animations API, keine Bibliothek), gespielt aus den
    Schritten von `animationSteps` (`g.events`): Phasen-Banner für alle sechs Phasen, LP-Kreis mit Zählen und schwebender Zahl,
    wandernde Karten (Geister fliegen von Quelle zu Ziel, das Feld zeigt schon den Endzustand, Zielkarten sind bis zur Landung
    unsichtbar), Beschwörungs-Show, Effekt-Aktivierung mit Kettennummer, Angriff mit Wackeln. Orte finden sie über `data-z`
    (Spieler:Ort:Platz bzw. Spieler:Stapel, Abbildung `zoneKey`). Moduswechsel Angriff ↔ Verteidigung dreht sich per CSS-Übergang.
    Eine Antwort läuft Abschnitt für Abschnitt (`animationPlan`): `newGame({ frames: true })` hält vor jeder Bot-Entscheidung den
    echten Zwischenstand fest (`g.frames`), `js/duel.js` zeigt je Bot-Aktion das Brett von damals, spielt die Schritte darauf und
    wartet 0,35 s; am Ende steht das echte Endbrett. Läuft nur nach `answer()` (nicht bei Rückgängig, Start, Combo); währenddessen
    sind Eingaben gesperrt, der Knopf „Überspringen“, ein Klick oder Escape überspringt. Respektiert „Animationen“ (`data-anim-mode`) und `prefers-reduced-motion` (die gelten nicht für die Web Animations API,
    deshalb prüft `speed()` sie selbst).
  - `js/duel-effects.js`: Leuchteffekte mit Effekseer (`vendor/effekseer`, WebGL/WASM, MIT; Effekte in `assets/effects`, CC-0), neben den
    Schritten von `js/duel-fx.js`: Angriff nach Eigenschaft (Blackwings: Federn), Zauber, Falle, Beschwörung, Synchro, Zerstörung, Schaden, einzelne Karten
    in `BY_CARD`. Ganze Szenen (`STRIKES`, Code in `js/duel-fx.js`) für Heavy Storm, Mystical Space Typhoon, Dark Armed Dragon, Judgment Dragon. Nur bei „Animationen an“; ohne WebGL oder auf zu langsamen Geräten entfallen sie. Vorschau aller Effekte:
    `/docs/duel-ui/effekte.html`. Neue Effekte: `duel-env/.claude/skills/yugioh-duel-ui/EFFEKTE.md`.
  - Standard im Duell ist `bot: 'stark'`: je Bot-Deck der stärkere Bot, gemessen in `docs/BOT_TURNIER.md` (`scripts/arena/tournament.mjs`).
    `EDISON_DECKS` (`js/decks.js`) spielt der Edison-Bot, den Rest die Deckstrategie.
  - `js/edison-engine.js`: Edison-Bot (`vendor/edison-bot`, AGPL-3.0, Netz und Suche) im Duell. Er spielt in seiner eigenen gepatchten
    Engine, die hier die Schnittstelle von ocgcore-wasm bekommt, damit `newGame` unverändert läuft. Wird erst bei Bedarf geladen. Nur EIN Duell
    zur Zeit: nach `comboChecks`/`comboFits` spielt `again()` in `js/duel.js` meines neu ab. Feste Zahl Probespiele statt Zeit, damit Rückgängig
    und Combos dasselbe ergeben. Test `js/edison-engine.test.mjs`.
  - `js/strategy.js`: Deckstratege (`bot: 'strategie'`, `opts.strategist` in `newGame`; `'aktiv'` = Faustregeln aus `js/decide.js`).
    Linien je Deck und Bedingungen für Torrential Tribute, Solemn Judgment, Mirror Force, Abwurf und schwache Monster. Ersetzt `botPlay`, Combo-Pläne
    kommen weiter zuerst. Stellungstests `js/strategy.test.mjs`, Messung `scripts/arena/ladder.mjs` (Varianten `strategie`, `strategie:/pfad/strategy.js`).
  - Kettenfrage: `chainReason` (`js/duel-view.js`) sagt, worauf man reagiert, und nennt nie eine verdeckte Karte. Schalter Auto / An / Aus im Dialog und im Menü:
    jede Antwort trägt ihn als `response.chains`, damit Rückgängig und Combos dieselben Fragen stellen.
  - `js/decide.js`: Entscheidungen des aktiven Bots (Merkmale, Score, Angriffsregel).
  - `js/guess.js`: Schätzung verdeckter Karten aus Decklist, offen gesehenen Karten, Zone und Setz-Tendenz
    (`data/set-tendencies.json`). Messung gegen die Engine: `node --no-warnings scripts/guess-eval.mjs`.
  - `js/lookahead.js`: Bot rechnet am Zuganfang seine 3 besten Kandidaten in je 4 Probewelten durch (neues Duell
    aus dem öffentlichen Brett, meine verdeckten Karten aus dem Restpool gezogen). Schalter: `opts.botHook = lookahead(opts)`,
    in der Brücke `POST /new { lookahead: true }`. Standard aus. Messung: `node --no-warnings scripts/bot-eval.mjs 100 lookahead`.
    `newGame` kann dafür eine ganze Stellung starten (`opts.start`) und an einem Zug anhalten (`opts.stopTurn`).
  - `js/advisor/`: Bewertungssystem für Kartenvorteil und situative Aktionswahl, als eigene Bot-Variante neben dem bisherigen Bot
    (Schalter `advisor` in `POST /new`, Standard aus). Die Engine misst jede Aktion in Probewelten, Dimensionen und Grenzen
    stehen in `docs/ADVISOR.md`, Gewichte in `data/advisor-weights.json`. Vergleich: `scripts/advisor-eval.mjs`; Vergleichsbasis
    ist der Tag `bot-baseline` (`data/bot-baseline.json`).
  - `js/combo/`: Combo Engine, dritte Bot-Variante (Schalter `combo` in `POST /new`, Standard aus). Probewelten spielen den laufenden
    Zug nach, Mehrschritt-Suche über ganze Aktionen, Ziele, Muster (`data/combos/patterns.json`), Gewinnprüfung, Unterbrechungen,
    Profile/Budgets in `data/combo-profiles.json`. Test `js/combo/combo.test.mjs`, `js/combo/world.test.mjs`. Werkzeuge
    `scripts/combo-{analyzer,benchmark,cases,calibration}.mjs`. Stand, Messungen, offene Punkte: `docs/ai/COMBO_ENGINE_PROGRESS.md`.
  - `scripts/arena/`: Übungsumgebung. `watch.mjs` zeigt Bot gegen Bot live als ASCII-Brett
    (`node --no-warnings scripts/arena/watch.mjs frogOtk blackwing 7 advisor 400`: Deck A, Deck B, Seed, Variante B, ms je Schritt;
    Variante `bot-v0` = eingefrorener Bot aus Commit d84437b per git worktree unter `.arena/`, Liste `VERSIONS`),
    `scenarios.mjs` + `data/scenarios/*.json` Goldfälle, `stats.mjs` Wilson/Vorzeichentest, `trace.mjs` Entscheidungsprotokoll.
  - `js/combo-plan.js`: Combo-Pläne als Schrittfolgen (`data/combos/gigavise.json`, Linien GC1–GC8b aus dem Gigavise-Combo-Video,
    `/mnt`-Bericht `gigavise-combos.md`). Prüfstand `scripts/arena/combos.mjs` (feste Stellung, Engine prüft jeden Schritt, `--seeds 60`
    für Power-Tool-Zufall), Bot-Haken `comboHook` (spielt den ersten passenden Plan zu Beginn der Main Phase 1; Standard an für das Bot-Deck Gigavise über
    `opts.plans` in `newGame`, in der Brücke abschaltbar mit `POST /new { plans: false }`),
    Messung `scripts/arena/combo-eval.mjs --seeds 500` (gepaart, Vorzeichentest).
    Extender-Regeln in `js/decide.js` (`EXTENDERS`, `extenderPick`): Gold Sarcophagus, Super Solar Nutrient, D.D.R. wählen ihre Karten
    nach Lage; Messung `combo-eval.mjs --what extenders` (500 Seeds: 762 besser, 448 schlechter).
    Supervise-Wahl aus dem Video (`VIDEO.supervise`): Hidden Armory nimmt Supervise nur ohne Supervise in Hand/Feld, sonst Mark of the Rose;
    Power Tool zeigt möglichst viele Supervise. Messung `--what supervise` (300 Seeds je Deck: Gigavise 176/157, Damien 164/132, nicht signifikant).
    Übergabe der Video-Änderungen (Lehrer mit Plänen, Supervise, verworfene Gorz-Vorsicht): `docs/ai/gigavise-mentor.md`.
  - `scripts/bot-audit.mjs`: Prüfwerkzeug mit Ampeln (`--quick` ca. 6 min, `--full`), schreibt `docs/AUDIT_REPORT.md`.
    Prüft alle Tests, Einrückung, Links, Legalität, Determinismus, Laufzeit und Stärke (alt gegen Advisor, gleiche Seeds,
    Wilson-Intervall, Vorzeichentest), dazu `scripts/audit-leak.mjs` (nutzt der Bot verdeckte Gegnerkarten? Gegenprobe liest
    die Gegnerhand und muss durchfallen) und `scripts/audit-referee.mjs` (Schiedsrichter-Regeln je Bot-Entscheidung: tödlicher
    Schaden ungenutzt = hart; freier Angriff, Normalbeschwörung, leerer Zug = Hinweis; passiver Bot als Gegenprobe). Schwellen: `data/audit-thresholds.json`. Misst Stellvertreter, ersetzt keinen Menschen.
  - `scripts/schule/`: Schule für einen neuen, lernenden Bot (Doku `docs/ai/schule.md`). Schüler (`student.mjs`, lineares Modell,
    kein Yu-Gi-Oh!-Wissen, nur öffentliche Merkmale und legale Antworten), Lehrer (`teacher.mjs`, der aktive Bot plus Korrekturen,
    begründet seine Wahl), Richter (`judge.mjs`, spielt eine Frage in der echten Partie mit beiden Antworten aus). `train.mjs`:
    Lektionen, Warum-Fragen, eigenständiges Lernen, Prüfung mit Rating (`scripts/arena/rating.mjs`). Daten in `data/schule/`,
    Leopes Liste `unklarheiten.json` (Feld `korrektur` auf "a" oder "b" setzen). Test `scripts/schule/schule.test.mjs`.
- `docs/duel-ui/`: Wunschbild des Nutzers für Look und Animationen (5D's-Nachtstadion, schräges Feld, LP-Ringe, Phasenleiste,
  Ansagen mit Hologramm und Sprechblase, Synchro-Ringe). `reference/duel-preview.html` im Browser öffnen (braucht Internet für die
  Schriften), `UI-SPEC.md` hat Maße, Farben und Abläufe, `EVENTS.md` die Ereignis-Schnittstelle. Nur Referenz, noch nicht umgesetzt.
  Leuchteffekte sind im Duell-Look erlaubt (Entscheidung des Nutzers, 21.11.2026), Kartenbilder kommen lokal per
  `scripts/fetch-images.mjs` (die Referenz nutzt nur Platzhalter aus Code). Umgesetzt: Nachtstadion, blau/rote LP-Ringe, Phasen-Chips.
- Daten: `data/decks.json` (7 Decks), `data/cards.json` + `assets/cards-small/` (YGOPRODeck),
  `data/core-cards.json` + `data/core-scripts.json` (BabelCDB + ProjectIgnis CardScripts),
  `data/edison-banlist.json`.
- `data/edison-texts.json`: Edison-Kartentexte, die die aktuellen Texte überschreiben (nur Anzeige).
  Wird beim Erzeugen von `cards.json` angewendet (`scripts/fetch-cards.mjs`).
  Die Engine führt weiter die aktuellen Skripte aus, außer wo `data/edison-scripts.json` sie anpasst.
- `data/edison-scripts.json`: eigene Anpassungen an den Engine-Skripten für 12 Karten. Liste, Zugregeln (Zündeffekt-Priorität) und Quellen:
  `docs/EDISON.md`, ein Fall je Karte in `js/edison-rules.test.mjs`. GitHub ist die einzige Fassung, der Ordner auf dem Windows-PC nur Herkunft.
  Wird von `scripts/fetch-core.mjs` angewandt; ohne Neu-Laden: `node --no-warnings scripts/apply-edison-overrides.mjs`.
- `scripts/fetch-images.mjs`: lädt die Bilder des ganzen Edison-Pools (`data/edison-db.json`, 3665 Karten, ca. 6 Min, nur lokal,
  `assets/cards-small/` ist gitignored) und setzt `img: 1` in `data/cards.json`. Idempotent. `node scripts/fetch-images.mjs`.
- `scripts/fetch-cards.mjs`, `scripts/fetch-core.mjs`: laden die Daten neu. Nötig nach Änderungen an
  `data/decks.json` (neue Karten brauchen Kartendaten und Lua-Skript). Workflow „Karten laden“ macht beides.

## Godot-Brücke

`scripts/duel-server.mjs` stellt den Duell-Kern lokal als JSON über HTTP bereit (nur 127.0.0.1, Port 8131),
damit ein Godot-Projekt nur die Darstellung bauen muss. Routen und Zustandsformat stehen im Dateikopf.

```
node --no-warnings scripts/duel-server.mjs        # Brücke starten
node --no-warnings scripts/duel-server.test.mjs   # Test
```

`godot/bridge/` in ein Godot-4.3-Projekt kopieren (als `res://bridge/`) und `bridge_demo.tscn` starten:
ein komplettes Duell mit Text und Knöpfen. `state.events` ist der Ereignisstrom für einen Director.
Hauptszene ist `godot/duel3d/duel3d.tscn` (3D-Feld, Hand, LP-Ringe, Kartenbilder über `GET /image`, Friedhof per Klick,
Karten-Detail, Zieh-Animation). Der Nutzer startet sie in Godot. Prüfen ohne Bildschirm: Godot 4.7 von den GitHub-Releases
laden, dann `godot/tests/test_creature.gd` (Aufruf im Dateikopf); Bilder über `xvfb-run` mit `mesa-vulkan-drivers` und `--write-movie`.
Offene Design-Punkte für den Anime-Look: `godot/ROADMAP.md`.

## Regeln für Änderungen

- Schlank bleiben: keine Abhängigkeiten, kein Build, keine Abstraktion ohne zweiten Nutzer.
- Jede Engine-Änderung zuerst als Fall in `js/duel-core.test.mjs`, dann die Oberfläche.
- HTML nur über `esc()` (`js/util.js`) zusammenbauen. CSP steht in `index.html`
  (`script-src 'self' 'wasm-unsafe-eval'`).
- Gestaltung: keine Leuchtschatten (Ausnahme: Duell-Look in `css/duel.css` und `js/duel-fx.js`), keine dicken farbigen Seitenränder, Innenabstand mindestens 8 px,
  Bedienelemente mindestens 44 px hoch.
- Fallen der Engine: Abfrage-Flag `TYPE` bricht den Parser von `duelQueryLocation`; Handkarten haben
  für die Engine die Position „verdeckt“; Tokens haben eigene Passcodes und kein Skript.

## Stand und offene Punkte

Fertig: Starthand wählen, Combos speichern/abspielen, Lehrer (Regel-Checks und Combo-Vergleich),
aktiver Bot (Zauber, Tribut- und Spezialbeschwörungen, Synchros, Angriff mit kleinster ATK zuerst).

Offen:
1. Eigene Decks im Duell: Skripte für den ganzen Edison-Pool statt nur für die 7 Decks (Grundlage Deckbuilder).
2. Bot: Deckpläne für Gladiator Beast und Frog Monarch
   (Decklisten fehlen noch).
3. Lehrer Stufe 3: Engine sucht bessere Züge (erst Laufzeit messen).
4. Deutsche Texte für die Engine-Fragen.
5. Seite privat machen (Vorschlag: Cloudflare Pages + Access). Die Fußzeile mit Quelltext-Link, Lizenzen und
   Fan-Projekt-Hinweis steht seit 01.2027.
6. KI-Neubau (Edison-KI): Phase-1-Analyse in `docs/ai/phase1/`, Seeds repariert (`seedWords`). Phase 2 (Übungsumgebung,
   kein Laufzeit-Judge, Kreislauf für Bot-Änderungen): `docs/ai/phase2/PLAN.md`. Nächster Schritt: alten Bot einfrieren, Sichtgrenze.
