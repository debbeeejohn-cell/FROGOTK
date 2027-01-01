# Eigene Grafik

Dateien hier werden automatisch benutzt, sobald sie existieren. Der Dateiname ist der Kartenname
in Kleinbuchstaben, alles außer Buchstaben und Ziffern wird zu `_`:

- `cards/swap_frog.png`: Kartenbild für „Swap Frog“ (liegt auf der Karte, Seitenverhältnis 59:86).
- `models/swap_frog.glb`: 3D-Figur für „Swap Frog“ (steht auf der Karte, Füße im Ursprung, etwa 1,5 bis 2,5 hoch).
  Blick nach +Z. Heißen ihre Bewegungen `Ruhe`, `Angriff` (Treffer bei 0,55 s), `Treffer` und `Zerstoerung`, spielt die Regie sie ab.
- `models/quarzling.glb`: die Probekreatur, ein eigener Entwurf. Sie steht für alle Monster ab Stufe 5 ohne eigene Grafik,
  Kristalle in der Farbe der Eigenschaft (abschalten: `STAND_IN_LEVEL` in `duel3d/card_view.gd`). Gebaut wird sie vollständig von
  `models/quarzling.py` (`pip install bpy numpy`, dann `python quarzling.py`, etwa 3 Sekunden). Form, Farben und Bewegungen stehen dort.
- `models/duelist.glb`: Figur für beide Duellanten.

Nur eigene oder frei lizenzierte Grafik verwenden. Kartenbilder und Figuren von Konami sind geschützt.

- `sprites/<name>.png`: eigenes 2D-Design eines Monsters, steht aufrecht über der Karte (lokal, nicht im Repo, Vorgaben in `sprites/README.md`).
