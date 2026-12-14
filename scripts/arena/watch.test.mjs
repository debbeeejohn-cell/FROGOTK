// node --no-warnings scripts/arena/watch.test.mjs
import assert from 'node:assert/strict';
import { watch, render } from './watch.mjs';

const run = async () => { const g = await watch({ deckA: 'frogOtk', deckB: 'blackwing', seed: 7 }); const r = { winner: g.winner, turn: g.turn, lp: [...g.lp] }; const text = render(g, { 0: 'a', 1: 'b' }); g.close(); return { r, text }; };
const one = await run(); const two = await run();
assert.notEqual(one.r.winner, null, 'Partie endet');
assert.deepEqual(one.r, two.r, 'gleicher Seed, gleiche Partie');
assert.match(one.text, /LP \d+/); assert.match(one.text, /Mon \|/);
const frozen = await watch({ deckA: 'frogOtk', deckB: 'blackwing', seed: 7, variant: 'bot-v0' });
assert.notEqual(frozen.winner, null, 'eingefrorener Bot spielt zu Ende'); frozen.close();
await assert.rejects(() => watch({ variant: 'quatsch' }), /Variante/);
console.log('arena-watch: all checks passed');
