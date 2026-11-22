# Duell-Umgebung (zweites Projekt)

Nur Look und Animationen der Duell-Umgebung im 5D's-Nachtstadion-Stil. Der Bot-Trainer im Hauptprojekt (Repo-Wurzel,
`js/duel.js`) soll später diese Darstellung nutzen. Hier gibt es keine Spielregeln und keinen Bot.

## Quelle der Wahrheit

`.claude/skills/yugioh-duel-ui/` (Kit des Nutzers, Stand 22.11.2026, mit 3D-Stadion):

- `SKILL.md` Regeln und Vorgehen, `UI-SPEC.md` Maße, Farben, Kamera, Abläufe, `EVENTS.md` Schnittstelle zur Spiellogik.
- `reference/duel-preview.html` ist die lauffähige Vorlage, `reference/stadium.glb` das Stadion (Blender-Modell des Nutzers).
- Kleine Abweichung zum Original: in der HTML-Kopie steht `<meta charset="utf-8">` in Zeile 1 (sonst zeigen einfache Server
  wie `python -m http.server` kaputte Anführungszeichen).

Vor jeder Arbeit an Darstellung, HUD, Kamera oder Effekten `SKILL.md`, `UI-SPEC.md`, `EVENTS.md` lesen und die Referenz ansehen.

## Referenz ansehen

```
cd .claude/skills/yugioh-duel-ui/reference
python -m http.server 8080        # dann http://localhost:8080/duel-preview.html
```

Braucht Internet (Three.js 0.160.0 von jsDelivr, Schriften Anton und Barlow von Google Fonts). Mit „Nächster Schritt“ alle
vier Takte durchklicken. Ohne WebGL oder Netz erscheint das gemalte Ersatz-Stadion.

## Regeln

- Look und Timing wie das Kit. Abweichen nur auf Wunsch des Nutzers, Abweichungen benennen.
- Logik und Darstellung getrennt: Die Logik gibt Ereignisse nach `EVENTS.md` aus, die Darstellung spielt sie nacheinander ab.
- Keine Konami-Inhalte: keine Kartenbilder, Logos, Seriencharaktere oder Monster-Designs im Repo. Figuren und Karten sind
  Platzhalter aus Code. (Die Kartenbilder des Trainers liegen nur lokal, gitignored, siehe Hauptprojekt.)
- Das Stadion ist `stadium.glb`: laden und mit der Kamera koppeln (`UI-SPEC.md` Abschnitt 8a), nicht nachbauen.
- Barrierefreiheit: Schalter für Blitze und Wackeln, `prefers-reduced-motion` stoppt Dauer-Animationen.
- Leuchteffekte sind erlaubt (Entscheidung des Nutzers, 21.11.2026).

## Anbindung an den Trainer (Entwurf, noch nicht geprüft)

Der Kern des Trainers (`js/duel-core.js`) liefert `g.events` mit `turn, phase, draw, summon, set, move, chain, negate, attack,
damage/pay/heal, win`. Zuordnung zu `EVENTS.md`:

| Kern | Darstellung |
| --- | --- |
| turn, phase, draw, set, attack, win | gleiche Namen |
| damage, pay, heal | `damage` (Zahl und LP-Ring) |
| summon, move (Ziel Feld) | `summon` mit `from` hand, grave oder extra |
| move (Ziel Friedhof) | `to_grave`, bei Kampf zusätzlich `destroy` |
| chain | `activate` (Falle klappt auf) und `effect_hit` |
| fehlt im Kern | `say` (aus der gewählten Aktion ableiten), `target`, `synchro` mit Materialien |

## Nächste Schritte

1. Nutzer prüft die Referenz im eigenen Browser.
2. Eigene Seite mit Ereignis-Queue, die Beispielereignisse aus `EVENTS.md` abspielt (Bühne, Feld, HUD, Stadion).
3. Three.js 0.160.0 (MIT) lokal ablegen statt CDN, wegen der CSP des Hauptprojekts (`script-src 'self'`). Vorschlag, offen.
4. Kern anbinden, fehlende Ereignisse (`say`, `target`, `synchro`) im Kern ergänzen.
5. Abgleich: dieselbe Szene in Umsetzung und Referenz, Screenshots nebeneinander.
