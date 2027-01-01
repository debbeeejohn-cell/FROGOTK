// Aufruf: node --no-warnings scripts/arena/tournament.test.mjs
import assert from 'node:assert/strict';
import { variant, play, setupEdison, pairing, score } from './tournament.mjs';
import { setup } from '../audit-leak.mjs';

const [aktiv, strategie, edison] = await Promise.all(['aktiv', 'strategie', 'edison'].map(variant));
for (const [env, x] of [[await setup(), aktiv], [await setupEdison(), edison]]) {
  const spec = { deckA: 'blackwing', deckB: 'gigavise', seed: 4, A: x, B: strategie };
  const r = play(env, spec); assert.equal(r.error, null); assert.ok(r.winner); assert.equal(r.rejected, 0);
  const again = play(env, spec); assert.deepEqual([again.winner, again.turns], [r.winner, r.turns], 'gleicher Seed, gleiche Partie');
}
// Reihum kommt jedes geordnete Deckpaar genau einmal dran.
assert.equal(new Set(Array.from({ length: 9 }, (_, i) => pairing(['a', 'b', 'c'], i).join())).size, 9);
// Eine Runde zählt nur, wenn dieselbe Variante auf beiden Plätzen gewinnt.
const s = score([['x', 1], ['x', 1], ['x', 2], ['y', 2], ['y', 3], ['y', 3]].map(([sieger, runde]) => ({ sieger, runde, error: null })));
assert.deepEqual([s.x, s.y, s.roundsX, s.roundsY, s.even], [3, 3, 1, 1, 1]);
console.log('tournament: all checks passed');
