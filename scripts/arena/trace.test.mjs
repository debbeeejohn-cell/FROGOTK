// Run: node --no-warnings scripts/arena/trace.test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadCore, cardTable, newGame, botAnswer } from '../../js/duel-core.js';
import { traceHook } from './trace.mjs';
import { gameMetrics } from './metrics.mjs';

const json = (f) => JSON.parse(fs.readFileSync(new URL(`../../data/${f}`, import.meta.url)));
const table = cardTable(json('core-cards.json'));
const { scripts } = json('core-scripts.json');
const id = new Map(json('cards.json').cards.map((c) => [c.name, c.id]));
const decks = json('decks.json');
const codes = (d) => ({ main: d.main.flatMap((c) => Array(c.count).fill(id.get(c.card))), extra: (d.extra || []).flatMap((c) => Array(c.count).fill(id.get(c.card))) });
const lib = await loadCore();

const log = [];
const g = newGame({ lib, table, scripts, me: codes(decks.frogOtk), bot: codes(decks.blackwing), seed: [1n, 2n, 3n, 4n], botPlays: true, stopTurn: 8,
  botHook: traceHook(undefined, log) });
// ich passe nur (die passive Antwort des alten Bots passt für jede Frage)
for (let i = 0; i < 400 && g.prompt && g.winner === null; i += 1) g.respond(botAnswer(g.prompt, table, g));
assert.ok(log.length > 0, 'log not empty');
for (const l of log) {
  for (const k of ['turn', 'phase', 'prompt', 'options', 'by', 'response', 'handBot', 'evFrom']) assert.ok(k in l, `field ${k}`);
  assert.ok(l.by === 'hook' || l.by === 'fallback');
  assert.equal(typeof l.prompt, 'string');
}
assert.ok(log.every((l) => l.by === 'fallback'), 'inner returns undefined -> all fallback');
// nur Zahlen/Typnamen: kein Passcode eines Kartennamens im Log
const text = JSON.stringify(log, (_, v) => (typeof v === 'bigint' ? String(v) : v));
const oppHand = g.view()[g.me].hand.map((c) => String(c.code));
assert.ok(oppHand.every((c) => !text.includes(c)), 'no opponent hand codes in log');
const mt = gameMetrics(g, log, 'bot');
assert.ok(mt.turns >= 4 && mt.turns <= 9, `turns ${mt.turns}`);
assert.ok(mt.handMean > 0 && mt.handMean < 12);
assert.ok(mt.summons + mt.sets >= 0 && mt.hookShare === 0 && mt.decisions === log.length);
console.log(JSON.stringify(mt));
console.log('arena-trace: all checks passed');
