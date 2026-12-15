#!/usr/bin/env node
// Misst, ob Regeln aus RULES (js/decide.js) den aktiven Bot besser machen. Gepaart: dieselbe Partie (Decks, Seed, Seite)
// einmal mit beiden Bots ohne Regel, einmal mit der Regel auf einer Seite. Zählt nur Partien, deren Ergebnis sich ändert
// (Vorzeichentest, scripts/arena/stats.mjs).
//   node --no-warnings scripts/arena/rules-eval.mjs [--seeds 10] [--base 5001] [--rules battleFirst,backrow2,heavyFollowUp,all]
//        [--decks frogOtk,blackwing,...] [--out /tmp/rules-eval.json]
import fs from 'node:fs';
import { parseArgs } from 'node:util';
import { botAnswer } from '../../js/duel-core.js';
import { botPlay, RULES } from '../../js/decide.js';
import { setup } from '../audit-leak.mjs';
import { play } from './ladder.mjs';
import { signTest } from './stats.mjs';

const ALL = Object.keys(RULES);
/** Entscheider mit den gegebenen Regeln an; schaltet sie für jede Entscheidung ein und danach wieder aus (play ist synchron). */
export const withRules = (on) => (m, table, g) => {
  for (const k of ALL) RULES[k] = on.includes(k);
  try { return botPlay(m, table, g) || botAnswer(m, table, g); } finally { for (const k of ALL) RULES[k] = false; }
};

if (process.argv[1]?.replaceAll('\\', '/').endsWith('scripts/arena/rules-eval.mjs')) {
  const { values: a } = parseArgs({ options: {
    seeds: { type: 'string', default: '10' }, base: { type: 'string', default: '5001' }, rules: { type: 'string', default: [...ALL, 'all'].join(',') },
    decks: { type: 'string' }, out: { type: 'string', default: '/tmp/rules-eval.json' }
  } });
  const env = await setup();
  const decks = a.decks?.split(',') ?? Object.keys(JSON.parse(fs.readFileSync(new URL('../../data/decks.json', import.meta.url))));
  const variants = a.rules.split(',').map((r) => [r, r === 'all' ? ALL : r.split('+')]);
  const off = withRules([]);
  const res = Object.fromEntries(variants.map(([r]) => [r, { better: 0, worse: 0, same: 0, open: 0, games: 0, byDeck: {} }]));
  const t0 = Date.now();
  for (const deckA of decks) for (const deckB of decks) {
    if (deckA === deckB) continue;
    for (let i = 0; i < +a.seeds; i += 1) {
      const seed = +a.base + i;
      const base = play(env, deckA, deckB, seed, { playA: off, playB: off });
      for (const [r, on] of variants) {
        const cand = withRules(on);
        // Regel einmal auf Seite B (zieht als Zweiter), einmal auf Seite A (beginnt).
        const runs = [['B', deckB, play(env, deckA, deckB, seed, { playA: off, playB: cand })], ['A', deckA, play(env, deckA, deckB, seed, { playA: cand, playB: off })]];
        for (const [side, deck, x] of runs) {
          const o = res[r]; o.games += 1; const d = (o.byDeck[deck] ??= { better: 0, worse: 0 });
          if (base.winner === null || x.winner === null) { o.open += 1; continue; }
          const was = base.winner === side; const now = x.winner === side;
          if (now && !was) { o.better += 1; d.better += 1; } else if (was && !now) { o.worse += 1; d.worse += 1; } else o.same += 1;
        }
      }
    }
    process.stderr.write(`${deckA} → ${deckB} fertig, ${Math.round((Date.now() - t0) / 1000)} s\n`);
  }
  for (const o of Object.values(res)) o.p = +signTest(o.better, o.worse).toFixed(4);
  const meta = { date: new Date().toISOString().slice(0, 10), seeds: +a.seeds, base: +a.base, decks, seconds: Math.round((Date.now() - t0) / 1000) };
  fs.writeFileSync(a.out, JSON.stringify({ meta, res }, null, 2) + '\n');
  console.table(Object.fromEntries(Object.entries(res).map(([r, o]) => [r, { besser: o.better, schlechter: o.worse, gleich: o.same, offen: o.open, p: o.p }])));
  console.log(meta);
}
