// Test für scripts/arena/rating.mjs: node --no-warnings scripts/arena/rating.test.mjs
import assert from 'node:assert/strict';
import { leopeUpdate, eloUpdate, btFit, rateGames, MIN, MAX } from './rating.mjs';

// Leope: +2 / −1, Grenzen 100..2000, Remis bleibt.
assert.equal(leopeUpdate(100, 1), 102);
assert.equal(leopeUpdate(100, 0), 100);
assert.equal(leopeUpdate(150, 0), 149);
assert.equal(leopeUpdate(150, 0.5), 150);
assert.equal(leopeUpdate(1999, 1), MAX);

// Elo: gleich stark → ±K/2, Summe bleibt, Grenzen halten.
assert.deepEqual(eloUpdate(1500, 1500, 1), [1508, 1492]);
const [x, y] = eloUpdate(1700, 1300, 1); assert.ok(x - 1700 < 2 && x + y === 3000);
assert.equal(eloUpdate(MIN, 1500, 0)[0], MIN);

// Bradley-Terry: 75 % Siege ↔ ca. 191 Elo Abstand (400·log10(3)); symmetrisch zentriert.
const fit = btFit([[0, 400], [400, 0]], [[0, 300], [100, 0]], { sigma: 1e6 });
assert.ok(Math.abs(fit.r[0] - fit.r[1] - 400 * Math.log10(3)) < 0.5);
assert.ok(Math.abs(fit.r[0] + fit.r[1]) < 1e-9);
// 100 % Siege bleibt endlich dank Priori.
assert.ok(Number.isFinite(btFit([[0, 10], [10, 0]], [[0, 10], [0, 0]]).r[0]));

// Liga mit wahrer Stärke: A > B > C. Leope wächst mit der Partienzahl, bt konvergiert.
const games = (n) => {
  const out = []; let s = 7;
  const rand = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const str = { A: 200, B: 0, C: -200 };
  for (let i = 0; i < n; i += 1) for (const a of 'ABC') for (const b of 'ABC') if (a !== b) {
    out.push({ deckA: a, deckB: b, botA: '', botB: '', winner: rand() < 1 / (1 + 10 ** ((str[b] - str[a]) / 400)) ? 'A' : 'B' });
  }
  return out;
};
const small = rateGames(games(50)), big = rateGames(games(500));
assert.ok(big.A.bt > big.B.bt && big.B.bt > big.C.bt, 'Reihenfolge stimmt');
assert.equal(big.A.bt, 1500, 'bestes Deck = Anker');
assert.ok(Math.abs((big.A.bt - big.C.bt) - 400) < 60, 'Abstand ≈ wahre 400');
assert.ok(Math.abs((big.A.bt - big.C.bt) - (small.A.bt - small.C.bt)) < 150, 'bt inflationiert nicht');
assert.ok(big.B.leope > small.B.leope + 100, 'leope wächst mit Partien bei 50 %');
assert.ok(big.A.btSe < small.A.btSe, 'Unsicherheit sinkt');
assert.ok(big.A.elo > big.C.elo);

// Offene Partien zählen nicht; deck@bot getrennt; ref verankert die Referenz-Variante.
const r = rateGames([
  { deckA: 'X', deckB: 'Y', botA: '', botB: 'bot-v0', winner: 'A' },
  { deckA: 'Y', deckB: 'X', botA: '', botB: 'bot-v0', winner: null },
  { deckA: 'Y', deckB: 'X', botA: '', botB: 'bot-v0', winner: 'draw' }
], { ref: 'bot-v0', anchor: 1200 });
assert.deepEqual(Object.keys(r), ['X', 'X@bot-v0', 'Y', 'Y@bot-v0']);
assert.equal(r.X.open, 0); assert.equal(r.Y.open, 1); assert.equal(r.Y.draws, 1);
assert.equal(Math.round((r['X@bot-v0'].bt + r['Y@bot-v0'].bt) / 2), 1200);

console.log('all checks passed');
