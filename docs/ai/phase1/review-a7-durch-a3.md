# Review Agent 7 durch Agent 3

## Bestätigt
- [Fakt] Hook-Kette duel-core.js:212 (botHook, botPlay, botAnswer) und die Aussage, dass duel-core.js nicht geändert werden muss: deckt sich mit meinem Bericht.
- [Fakt] `g.view()` ungefiltert (duel-core.js:230-240), `sanitize` probe.js:24-33, Fallback `lookahead.js:63` (`?? c.code`), Seed-Mischung duel-core.js:59-67 (32 Bit XOR), Merker am Spiel statt am Hook.
- `pickSoftmax` nur im Test (duel-core.test.mjs:174-176). Fester Engine-Seed [1n,1n,1n,1n] in Probewelten.
- Sichtfilter-Vorschlag (eine Beobachtung als einzige Policy-Eingabe, nichts aus g.log/g.events) entspricht meinem Vorschlag 1.

## Widerspruch oder Fehler (mit Beleg)
1. **Meine Zeilenangaben waren versetzt, A7 und Lead haben recht.** Ich habe `cat -n` über mehrere Dateien in einem Aufruf gelesen; die Nummerierung lief weiter. Korrekt: lookahead.js:274 -> 63, :254/:265 -> 43/54, :279 -> 68 (echtes Extra Deck), :266 -> 55, :223-224 -> 12-13, :284 -> 73, :304 -> 93, :325 -> 114. probe.js: sanitize 68 -> 24, candidates 80 -> 36, branch 93 -> 49, Seed 110 -> 66, spread 125 -> 81, evaluateMain 131 -> 87. dimensions.js: power 199 -> 44, measure/tempo 210 -> 55, combine 227-236 -> 72-81. resources.js: sideState 254 -> 18, observe 265 -> 29, rawAdvantage 276 -> 40, knowledge 307 -> 71. chain.js:181 -> 78. Unverändert richtig: duel-core.js, decide.js, guess.js, audit-leak.mjs, duel-server.mjs, index.js. Mein Bericht muss entsprechend korrigiert werden; die Aussagen selbst bleiben.
2. A7 sagt "audit-leak kennt nur alter Bot und advisor [Offen]": bestätigt (audit-leak.mjs:68-73). Lookahead wird nicht geprüft.
3. A7 "Hook bekommt m und g": Der Plan `policyHook(opts, policy)` reicht `opts` (mit `opts.me.main` und echtem `opts.me.extra`) in `observe(g, opts)`. Damit bleibt die echte Gegner-Decklist im Zugriff der Policy. Das ist die Annahme "Decklist bekannt" (lookahead.js:43/68 ff.), aber nicht als Datenobjekt getrennt.

## Fehlt (Unverzichtbares im ersten Schnitt)
- **Leckquellen-Abdeckung:** sanitize deckt g.view (Hand, Verdecktes, Extra) ab. Nicht abgedeckt: `g.log` (Z. 132: "Du ziehst X", Z. 136 "setzt X" nennen die Karten des Menschen, aus Bot-Sicht der Gegner), `g.events` (draw/move/set mit Namen bei `known`, Z. 164-177), `g.frames` (rohe Views, Z. 210), `g.botLog`/`g.lookLog`. A7 nennt log/events richtig; im Entwurf fehlt der Test, der sie ausschließt (Beobachtungs-Typ ohne diese Felder, `Object.freeze`, nur `obs` an die Policy).
- **Rückgabe `{response, trace}`:** A7s Policy gibt nur eine Antwort zurück. Ohne trace (Kandidaten, Scores, Wahlwahrscheinlichkeit, Rückfall, Zeit) bleibt das Log Nebeneffekt der Policy statt Teil der Schnittstelle.
- **Modulversion:** kein Feld in `g.policyLog`. Nötig: Version plus Hash der Gewichte/Profile je Eintrag.
- **Seed je Entscheidung:** Ableitung fehlt. Wegen XOR-Kollision (duel-core.js:60: alle vier Wörter werden zu 32 Bit gefaltet) darf der Entscheidungs-Seed nicht per `seed[0] ^ n` gebildet werden, wie lookahead.js:116 es tut; besser Hash über alle Wörter + Zug + Entscheidungszähler.
- **Aktionsliste `legal`:** `candidates()` (probe.js:36) kennt nur Hauptphase (IDLECMD). A7 plant auch BATTLECMD; dafür gibt es keinen Aufzähler (nur `describe` in duel-server.mjs:79, nicht importierbar). Entweder dort herausziehen oder Battle im ersten Schnitt weglassen.
- Kettenfenster-Felder in `obs` (`chainCode`, `chainSize`, `attackInfo`, für `stimulusOf`, chain.js) fehlen in A7s Feldliste.
- Memory/Profil: nicht im ersten Schnitt nötig, aber Platzhalter-Felder in `input` sparen späteren Umbau.

## Auswirkung auf den Plan
- Der erste Schnitt passt zu meiner Schnittstelle, wenn: (a) `policy(input) -> {response, trace}`; `policyHook` schreibt `trace` in `g.policyLog` und gibt `response` zurück; (b) `input = {obs, legal, seed, moduleVersion, deckBelief}` statt `opts`; (c) Entscheidungs-Seed per Hash.
- Zuerst Test, dann Code: audit-leak um Fall `policy` und um Zug > 2 sowie Battle/Kette erweitern; Gegenprobe, die `g.log` liest, muss durchfallen.
- Lookahead-Fallback lookahead.js:63 (und :68) vor dem Start beheben oder prüfen, sonst erbt eine Policy mit `snapshot` das Leck.
- Aufwand und Reihenfolge von A7 (neue Dateien, drei Schalter-Zeilen) bleiben gültig.
