// Edison-Bot im Bot-Duell (js/edison-engine.js): feste Starthand, Rückgängig und gespeicherte Combos spielen genau dasselbe nach.
// Aufruf: node --no-warnings js/edison-engine.test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadCore, newGame, comboChecks, comboFits, botAnswer, M, R, IDLE } from './duel-core.js';
import { botPlay } from './decide.js';
import { loadEdison } from './edison-engine.js';
import { setup } from '../scripts/audit-leak.mjs';

const env = await setup(); const core = JSON.parse(fs.readFileSync(new URL('../data/core-cards.json', import.meta.url)));
const fresh = async () => loadEdison(await loadCore(), core, env.scripts);
const bot = await fresh(); const seed = [3n, 5n, 7n, 11n];
const me = env.deck('gigavise'); const hand = [...new Set(me.main)].slice(0, 3); // Gigavise: viele Karten, die der Edison-Bot von sich aus nicht kennt
const options = (b, second) => ({ lib: b.lib, table: env.table, scripts: env.scripts, me, bot: env.deck('blackwing'), hand, second, seed, botPlays: true, frames: true, botHook: b.hook('blackwing', seed) });

for (const second of [false, true]) {
  const opts = options(bot, second); const answers = []; const g = newGame(opts);
  assert.ok(g.log.includes(`— Zug 1: ${second ? 'Bot' : 'Du'} —`));
  if (!second) { // der Startspieler zieht: fünf Karten plus eine
    const mine = g.view()[g.me].hand.map((c) => c.code); assert.equal(mine.length, 6);
    for (const c of hand) assert.ok(mine.includes(c), `Starthand fehlt: ${env.table.name(c)}`);
  }
  while (g.winner === null && answers.length < 30) {
    const mirror = Object.assign(Object.create(g), { bot: g.me, me: g.bot });
    const r = botPlay(g.prompt, env.table, mirror) || botAnswer(g.prompt, env.table, mirror); answers.push(r); g.respond(r);
    assert.equal(g.error, '', 'Antwort abgelehnt');
  }
  assert.ok(g.turn > 2); assert.deepEqual([g.rejected, g.errors], [0, []]);
  const t0 = performance.now(); const checks = comboChecks(opts, answers); // noch einmal, mit gemerkten Entscheidungen
  assert.ok(performance.now() - t0 < 3000, 'Rückgängig muss ohne neues Rechnen auskommen');
  const other = options(await fresh(), second); // neue Seite, leerer Speicher: dieselbe Partie
  assert.deepEqual(comboFits({ checks }, other, answers), { steps: answers.length, ok: true });
}

// Passt eine Antwort nicht, bleibt die Frage offen und das Duell heil.
const g = newGame(options(bot, false)); assert.equal(g.prompt.type, M.SELECT_IDLECMD);
g.respond({ type: R.SELECT_IDLECMD, action: IDLE.SELECT_SUMMON, index: 99 }); assert.ok(g.error);
g.respond({ type: R.SELECT_IDLECMD, action: IDLE.TO_EP, index: null }); assert.equal(g.error, '');
console.log('edison-engine: all checks passed');
