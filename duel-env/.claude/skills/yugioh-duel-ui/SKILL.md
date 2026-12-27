---
name: yugioh-duel-ui
description: Gibt den verbindlichen Look und die Animationen des Duell-Simulators vor (5D's-Nachtstadion, schräges 3D-Feld, 2D-Figuren, Synchro-Ringe, Sprechblasen, LP-Ringe). Verwenden, sobald Darstellung, HUD, Kamera, Effekte oder Animationen des Simulators gebaut oder geändert werden.
---

# Yu-Gi-Oh-Duell-UI im Anime-Stil

Der Simulator soll genau so aussehen und sich so bewegen wie die Referenz in
`reference/duel-preview.html`. Diese Datei ist die Wahrheit für Look und Timing.
`UI-SPEC.md` beschreibt sie in Zahlen, `EVENTS.md` beschreibt die Schnittstelle zur Spiellogik.
`EFFEKTE.md` beschreibt die Leuchteffekte (Effekseer) für Angriffe, Zauber, Fallen und Beschwörungen.

## Vorgehen

1. **Referenz ansehen, bevor du etwas baust.** Im Ordner `reference/` einen lokalen Server starten
   (`python3 -m http.server 8080`), `http://localhost:8080/duel-preview.html` öffnen (oder per Playwright
   screenshoten) und alle vier Schritte mit „Nächster Schritt“ durchklicken. Der Server ist nötig, weil die
   Seite das Stadion `stadium.glb` nachlädt; Three.js kommt vom CDN jsDelivr. Ohne Netz oder WebGL
   erscheint stattdessen das gemalte Ersatz-Stadion.
2. **`UI-SPEC.md` lesen.** Maße, Farben, Schriften, Kamera-Zoomstufen, Abläufe und Timings stehen dort.
   Weiche nur ab, wenn der User es verlangt.
3. **Logik und Darstellung trennen.** Die Spiellogik ändert nur Zustand und gibt Ereignisse aus
   (`EVENTS.md`). Die Darstellung spielt die Ereignisse der Reihe nach ab und enthält keine Regeln.
   Zeige nie etwas an, das die Logik nicht als Ereignis gemeldet hat.
4. **Am Stack des Projekts bleiben.** Web-Projekt: die Referenz-Funktionen (`summon`, `synchroFx`,
   `say`, `flipTrap`, `trappedAttack` …) übernehmen und an die Ereignis-Queue hängen.
   Godot/Unity: den Abschnitt „Umsetzung je Engine“ in `UI-SPEC.md` befolgen.
5. **Leuchteffekte aus Effekseer nehmen**, nicht selbst zeichnen: Zuordnung, Einbau und neue Effekte stehen in `EFFEKTE.md`.
6. **Prüfen durch Vergleich.** Dieselbe Szene im Simulator und in der Referenz abspielen und
   Screenshots an denselben Momenten nebeneinanderlegen: Ruhebild, Synchro-Ringe mit Sternen,
   aufgeklappte Falle, Zoom auf getroffenen Spieler. Abweichungen benennen, nicht verschweigen.

## Feste Regeln

- **Keine Konami-Inhalte.** Keine Kartenbilder, Logos, Seriencharaktere, Signer-Male oder
  Monster-Designs nachbauen, auch nicht aus Spieldateien. Kartennamen und Werte nur als Text.
  Figuren bleiben eigene Platzhalter, bis der User eigene Grafiken liefert.
- **Das Stadion ist `reference/stadium.glb`.** Nicht nachbauen oder ersetzen, sondern laden und mit
  der Kamera koppeln (`UI-SPEC.md` Abschnitt 8). Das gemalte Stadion bleibt als Rückfallebene.
- **Barrierefreiheit bleibt.** Schalter für Blitze und Wackeln sowie `prefers-reduced-motion` müssen
  in jeder Version funktionieren.
- **Feedback nach Wichtigkeit staffeln** (Tabelle in `UI-SPEC.md`). Hit-Stop und starkes Wackeln
  nur bei Einschlägen, nie bei Routineaktionen.
- **Hit-Stop in Echtzeit zurücksetzen**, nie über einen Timer, der selbst verlangsamt wird.
- **Regeln korrekt darstellen:** ein Angriff pro Monster und Zug, Synchro = Empfänger-Stufe +
  Nicht-Empfänger-Stufen, Empfänger wird zu so vielen Ringen wie seine Stufe, die übrigen
  Materialien zu so vielen Sternen wie ihre Stufen.
