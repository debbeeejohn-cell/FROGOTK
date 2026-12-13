// Kennzahlen einer Partie aus Endzustand g, Trace-Log und g.events (Ereignisse: js/duel-core.js:191-202).
// Nicht gemessen (Grenze): verpasster tödlicher Schaden (Events tragen weder offene ATK-Summe noch Battle-Phase-Verzicht sauber),
// Handgröße exakt am Zugende (nur der letzte Trace-Eintrag des Zugs, also ein Näherungswert).

/** botSide: 'bot' (wie im Ereignisstrom, js/duel-core.js:171 side()). */
export function gameMetrics(g, log, botSide = 'bot') {
  const ev = g.events;
  const mine = (e) => e.side === botSide;
  const attacks = ev.filter((e) => e.type === 'attack' && e.from.side === botSide); // duel-core.js:200
  const lastHand = new Map(); // Zug -> Hand beim letzten Eintrag des Zugs (Trace: handBot)
  for (const l of log) lastHand.set(l.turn, l.handBot);
  const botTurns = new Set(ev.filter((e) => e.type === 'turn' && mine(e)).map((e) => e.turn)); // duel-core.js:191
  const hands = [...botTurns].filter((t) => lastHand.has(t)).map((t) => lastHand.get(t));
  return {
    turns: g.turn, winner: g.winner === null ? null : g.winner === g.bot ? 'bot' : 'me',
    handMean: hands.length ? hands.reduce((a, b) => a + b, 0) / hands.length : null,
    attacks: attacks.length,
    attacksFaceDown: attacks.filter((e) => e.to?.down).length, // Ziel verdeckt (at(): duel-core.js:174)
    attacksDirect: attacks.filter((e) => !e.to).length,
    summons: ev.filter((e) => e.type === 'summon' && mine(e)).length, // normal, special, flip
    sets: ev.filter((e) => e.type === 'set' && mine(e)).length, // duel-core.js:195; Namen des Bots bleiben null
    hookShare: log.length ? log.filter((l) => l.by === 'hook').length / log.length : null,
    decisions: log.length
  };
}
