// Laufzeitprofil einer Live-Partie: Zeit je Engine-Aufruf und Zahl der Probewelten.
//   node --no-warnings scripts/arena/profile.mjs [seed] [deckA] [deckB] [variante]   (live = ohne „Was wäre wenn“, live-wi = mit)
import fs from 'node:fs';
import { loadCore, cardTable, newGame, seedWords, botAnswer } from '../../js/duel-core.js';
import { botPlay } from '../../js/decide.js';
import { advisorHook } from '../../js/advisor/index.js';
import { makeContext } from '../../js/advisor/context.js';

const [seed = '5001', deckA = 'blackwing', deckB = 'frogOtk', variant = 'live'] = process.argv.slice(2);
const json = (f) => JSON.parse(fs.readFileSync(new URL(`../../data/${f}`, import.meta.url)));
const decks = json('decks.json'); const table = cardTable(json('core-cards.json')); const { scripts: all } = json('core-scripts.json'); const DROP = (process.env.DROP ?? '').split(',').filter(Boolean); const scripts = { ...all }; for (const f of DROP) scripts[f] = '';
const byName = new Map(json('cards.json').cards.map((c) => [c.name, c.id]));
const codes = (d) => { const f = (l = []) => l.flatMap((c) => Array(c.count).fill(byName.get(c.card))).filter((c) => table.data.has(c)); return { main: f(d.main), extra: f(d.extra) }; };
const lib = await loadCore();
const time = {}; const calls = {};
for (const k of ['createDuel', 'loadScript', 'duelNewCard', 'duelProcess', 'duelGetMessage', 'duelSetResponse', 'duelQueryLocation', 'duelQueryCount', 'destroyDuel', 'startDuel']) {
  const f = lib[k].bind(lib);
  lib[k] = (...a) => { const t = performance.now(); try { return f(...a); } finally { time[k] = (time[k] ?? 0) + performance.now() - t; calls[k] = (calls[k] ?? 0) + 1; } };
}
const opts = { lib, table, scripts, me: codes(decks[deckA]), bot: codes(decks[deckB]), seed: seedWords(BigInt(seed)), botPlays: true,
  tendencies: Object.fromEntries(Object.entries(json('set-tendencies.json').weights).map(([n, w]) => [byName.get(n), w])) };
const W = json('advisor-weights.json'); if (variant === 'live') W.whatIfBudget = 0; Object.assign(W, JSON.parse(process.env.W ?? '{}')); // live-wi = mit „Was wäre wenn“
opts.botHook = advisorHook(opts, W, { chain: true, live: variant.startsWith('live'), kb: makeContext(json('card-context.json'), table) });
const t0 = performance.now();
const g = newGame(opts); const mirror = Object.assign(Object.create(g), { bot: g.me, me: g.bot }); let turn = 0;
for (let i = 0; g.prompt && g.winner === null && i < 2000; i += 1) { if (g.turn !== turn) { turn = g.turn; mirror.botActs = 0; } g.respond(botPlay(g.prompt, table, mirror) || botAnswer(g.prompt, table, mirror)); }
const total = performance.now() - t0;
const hash = (await import('node:crypto')).createHash('sha1').update(JSON.stringify([g.advisorLog, g.lp, g.winner, g.turn])).digest('hex').slice(0, 10);
const kinds = {}; for (const e of g.advisorLog ?? []) { const k = e.kind + (e.anchor ? ':' + e.anchor : '') + (e.chosen ? '' : ':leer'); kinds[k] = (kinds[k] ?? 0) + 1; }
console.log(JSON.stringify({ seed, variant, ms: Math.round(total), turns: g.turn, duels: calls.createDuel, hash, errors: g.errors.length, firstError: g.errors[0], log: kinds,
  engine: Object.fromEntries(Object.entries(time).map(([k, v]) => [k, `${Math.round(v)} ms / ${calls[k]}`])) }, null, 1));
g.close();
