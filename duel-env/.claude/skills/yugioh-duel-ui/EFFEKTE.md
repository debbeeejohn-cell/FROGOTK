# Leuchteffekte mit Effekseer

[Effekseer](https://github.com/effekseer/Effekseer) ist ein freier Partikel-Editor (MIT) mit Laufzeiten für Web, Godot und Unity.
Im Bot Duel spielt `js/duel-effects.js` fertige Effekte auf einer Leinwand über dem Feld ab. Alle ansehen:
Server im Hauptordner starten (`python -m http.server 8130`), dann `http://localhost:8130/docs/duel-ui/effekte.html`.

## Was wann läuft

| Moment | Effekt | Ort |
|---|---|---|
| Angriff | nach Eigenschaft: `fire`, `water`, `wind`, `earth`, `light`, `dark`; Blackwings `feathers`, Spielmarken `slash` | Ziel, beim Einschlag; bei Feuer, Wasser und Finsternis fliegt vorher ein Geschoss (`SHOTS`) |
| Zauber aktiviert | `spell` (türkis) | hinter der großen Karte |
| Falle aktiviert | `trap` (violetter Blitz) | hinter der großen Karte |
| Monstereffekt | wie beim Angriff | hinter der großen Karte |
| Einzelne Karten | `BY_CARD`, z. B. Giant Trunade `wind`, Torrential Tribute `water`, Mirror Force `light`, Icarus Attack `feathers` | hinter der großen Karte |
| Beschwörung / Synchro und Fusion | `summon` / `synchro` | Zone, nach der Show |
| Karte mit eigener Inszenierung (`STRIKES`) | Schwerer Sturm, Mystischer Raum-Taifun, Dark Armed Dragon, Judgment Dragon | ganzes Feld, beim Auflösen statt der Einzelflüge |
| Zerstörung (`destroyed: true`) | `destroy` | alte Zone der Karte |
| Kampf- und Effektschaden | `damage` | LP-Kreis |

## Regeln

- **Nur Ereignisse der Engine lösen Effekte aus.** Kein Effekt entscheidet oder verrät etwas, was die Logik nicht gemeldet hat.
- **Nur bei „Animationen an“.** Reduziert, Aus und `prefers-reduced-motion` zeigen keine Leuchteffekte, weil manche blitzen.
- **Effekte sind Beiwerk.** Sie laufen neben den Schritten her und halten das Spiel nie auf. Ohne WebGL fehlen sie einfach.
- **Grellen Anfangsblitz überspringen** (`start` im Rezept), besonders bei großen Effekten.
- **Nur CC-0 oder eigene Effekte**, keine aus Spieldateien. Quelle in `assets/effects/README.md` eintragen.

## Karte oder Effekt ändern

- Andere Wirkung für eine Karte: eine Zeile in `BY_CARD` (`js/duel-effects.js`).
- Eigene Inszenierung: Karte in `STRIKES` eintragen und die Szene in `strikes` (`js/duel-fx.js`) schreiben. Sie bekommt alle Karten,
  die diese Karte beim Auflösen vom Feld nimmt (`by` am Ereignis `move`), ihren eigenen Platz und ihren Friedhof. Unterbrochene Effekte
  nehmen nichts vom Feld und zeigen deshalb keine Szene. Bausteine: `light` (Effekt, der sich bewegen lässt), `shoot`, `lift`, `shake`.
- Farbe eines Effekts: `tint` im Rezept färbt helle Effekte ein.
- Größe, Tempo, Ausschnitt: das Rezept in `EFFECTS` (`size` in Kartenhöhen, `start`/`end` in Bildern zu 1/60 s, `speed`).
- `node --no-warnings js/duel-view.test.mjs` prüft Zuordnung und fehlende Texturen.

## Neuen Effekt aufnehmen

1. Effekt im Effekseer-Editor bauen oder von der [Beispielseite](https://effekseer.github.io/en/contribute.html) laden (CC-0-Abschnitt).
2. In das Laufzeitformat `.efk` umwandeln, im Editor oder ohne Fenster:
   `Effekseer -cui -in Quelle.efkproj -e assets/effects/Autor/Name.efk`
   (Linux: `xvfb-run` davor, braucht `libopengl0`, `libglu1-mesa`). Nicht `.efkefc` verwenden: Das Paketformat lädt Bilder als `blob:`,
   was die CSP der Seite sperrt.
3. Verwendete Texturen, Modelle und Materialien mit denselben Unterordnern daneben legen. Klänge vorher entfernen.
4. Rezept in `EFFECTS` ergänzen, auf der Vorschauseite prüfen, `unit` am Durchmesser des Effekts ausrichten.

Schwarz ist auf der Leinwand unsichtbar (`mix-blend-mode: screen`). Dunkler Rauch wirkt deshalb hell, rein schwarze Effekte sieht man nicht.

## Godot

Für das 3D-Feld gibt es [EffekseerForGodot4](https://github.com/effekseer/EffekseerForGodot4). Die Zuordnung oben gilt dort genauso,
die Auslöser kommen aus `state.events`. Im Projekt ist das noch nicht eingebaut.
