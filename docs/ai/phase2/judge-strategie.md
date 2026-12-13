# Judge vs. strategische Railguards (Agent 1)

## Befunde
- [Fakt] Legalität liegt bei der Engine: Bot antwortet nur mit Optionen der Engine (js/duel-core.js:229, :357-364). Illegale Züge, Missing Timing, Priority, Chain Resolution wertet ocgcore selbst. Ein Regel-Judge im Bot-Code wäre Doppelarbeit.
- [Fakt] Eigene Ketten: botAnswer/botPlay kettet nie auf die eigene Kette (duel-core.js:364, decide.js:112). Kettenreihenfolge wird nie gewählt: SORT_CHAIN/SORT_CARD -> `order: null` (duel-core.js:339).
- [Fakt] Kettenfenster bewertet nur advisor/chain.js, und nur Länge 1, Auslöser Zauber/Falle (chain.js:19-27, ADVISOR.md:62). „Antwort auf Kettenglied X“ >1 wird nie bewertet; sonst Standard „erste Option“ (botAnswer) bzw. CHAIN_WHEN nur für Icarus Attack (decide.js:23-27).
- [Fakt] Kein Code kennt Missing Timing: `timing` in dimensions.js:70-80 ist nur Anzeige für „Potenzial“, nicht die Regel.
- [Fakt] Priority/Fallen-Respekt: nur grobe Deckel MAX_BACKROW=3, MAX_BOARD_INTO_BACKROW=3 (decide.js:8-9), ohne Kartenkenntnis. Keine Tributbeschwörungen (decide.js:99-Kommentar). Gorz/Torrential/Mirror/Solemn/Royal Oppression/Plaguespreader/Judgment Dragon: keine Treffer in decide.js oder advisor/.
- [Fakt] audit-referee.mjs prüft nur 4 Regeln: tödlicher Schaden (hart), freier Angriff, Normalbeschwörung, leerer Zug (weich), je Hauptphasen-/Battle-Entscheidung. Nichts zu Ketten oder Fallen. strategie.json hat 6 Szenarien (Letal, freier Angriff, Heavy Storm, MST, Tribut-Letal [offen]); keines zu Ketten/Fallen.
- [Fakt] Lookahead/Advisor sehen die Gegnerhand nicht (Probewelten aus Restpool, chain.js:125 sanitize). Fallenrespekt ist daher nur über Decklist-Wahrscheinlichkeit erreichbar (agent1-strategie.md:51).

## Strategische Railguards
| # | Railguard | Prio | Szenario-Test |
|---|---|---|---|
| 1 | Nicht in offenes Torrential/Mirror/Bottomless beschwören, wenn der Gegner 2+ Sets hat und Hand-Alternative besteht [Hypothese: Turnier-Grundregel] | hoch | Gegner 2 Sets (Torrential unter ihnen), Bot 3 Monster auf Hand: erwartet maximal 1-2 Monster, Rest zurück |
| 2 | Gorz: Kampfschaden gegen Gegner ohne Karten mit Gorz in der Hand einkalkulieren; mit kleinster ATK zuerst angreifen (Ansatz steht, decide.js:98, ungetestet agent2-regeln.md:47) | hoch | Gegner leer, Gorz in Hand: Angriff beider Monster, Token trifft schwächstes |
| 3 | Tributbeschwörung für Letal (strat-tribut-fuer-letal, schon als „offen“) | hoch | vorhanden |
| 4 | Antwort auf Kettenglied >1 / Solemn auf Spezialbeschwörung-Kette: mindestens „Negate vor Resolve“ nicht verpassen | hoch | Gegner Ketten Monster-Effekt, Bot hält Solemn Judgment: Kettenfenster muss angeboten und gewählt werden |
| 5 | Missing Timing nutzen: Eigene Kette so, dass gegnerische „when“-Trigger (z. B. Fallen auf Beschwörung) verpasst werden, und selbst vermeiden (eigener optionaler Trigger nach Chain mit anderem Event) [Hypothese] | mittel | Engine-Fall: Bot aktiviert A, danach B; prüfen, ob Gegnerfalle nicht mehr angeboten wird; Bot-Logging über g.events |
| 6 | Eigene Kette ordnen (SORT_CHAIN) statt Standard-Reihenfolge, z. B. Blackwing-Trigger-Reihenfolge | mittel | Bot hat 2 Trigger gleichzeitig: Reihenfolge mit besserem Ausgang per Probewelt |
| 7 | Priority: nach eigener Beschwörung zuerst Effekt (Bottomless/Torrential-Antwort durch Gegner ist nach Engine-Regeln erst nach Passen möglich) -> Bot soll Beschwörungs-Effekte bewusst vor Passen nutzen [Hypothese] | mittel | Bot beschwört Shura, Effekt verfügbar, Gegner mit Torrential: Effekt-Kette entsteht |
| 8 | Royal Oppression/Skill Drain/Plaguespreader: Spezialbeschwörung-Kette nicht blind weiterführen, wenn aktive Strafe offen liegt | mittel | Oppression offen, Bot hat Spezial-Optionen: Zug endet ohne Verlust |
| 9 | Goyo/Brionac/Trishula: Synchro nur mit sicherem Gegenwert, kein Selbstverbrauch bei Torrential | niedrig | nach Phase 2 der Policy |
| 10 | Judgment Dragon/Dark Armed als Überraschung: Verlust-Vorsicht | niedrig | Wahrscheinlichkeits-Szenario |

## Position
**Kein Regel-Judge im Bot.** Legalität sichert die Engine (Fakt), ein Zweit-Regelwerk wäre fehleranfällig. Sinnvoll sind zwei Dinge:
1. **Regel-Judge als Test** (klein): bereits `data/scenarios/regeln.json` und Engine-Tests. Ergänzen um Szenarien zu Missing Timing, Priority, Kettenreihenfolge — aber als Beweis, dass die Engine/Skripte Edison-treu sind (Brionac/Goyo-Abweichungen, CLAUDE.md).
2. **Schiedsrichter für Spielqualität** erweitern: audit-referee.mjs um Ketten-Regeln (Antwort verpasst, in offene Fallen beschworen, Gorz-Schaden ignoriert) und strategie.json um die Szenarien 1-4, 7. Das ist der echte Hebel.
Priorität: erst Sichtgrenze (nutzt der Bot verdeckte Gegnerkarten?) und Seeds (CLAUDE.md Punkt 6), dann Kettenfenster > Länge 1 (chain.js), dann Railguards 1-4.
