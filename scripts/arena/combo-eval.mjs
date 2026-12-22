#!/usr/bin/env node
// Misst, ob die Combo-Pläne (data/combos/<deck>.json, js/combo-plan.js) den aktiven Bot mit diesem Deck besser machen.
// Gepaart wie rules-eval: dieselbe Partie (Decks, Seed, Seite) einmal ohne, einmal mit Plänen auf der Seite des Decks.
// Zählt nur Partien, deren Ergebnis sich ändert (Vorzeichentest, scripts/arena/stats.mjs), dazu wie oft ein Plan anfing und fertig wurde.
//   node --no-warnings scripts/arena/combo-eval.mjs [--deck gigavise] [--seeds 10] [--base 5001] [--out /tmp/combo-eval.json] [--what plans|extenders|supervise]
// --what extenders: beide Seiten mit Plänen, verglichen werden die Extender-Regeln (js/decide.js EXTENDERS) aus und an.
// --what supervise: beide Seiten mit Plänen und Extendern, verglichen wird die Supervise-Wahl aus dem Video (VIDEO.supervise) aus und an.
import fs from 'node:fs';
import { parseArgs } from 'node:util';
import { botAnswer } from '../../js/duel-core.js';
import { botPlay, EXTENDERS, VIDEO } from '../../js/decide.js';
import { comboHook } from '../../js/combo-plan.js';
import { setup } from '../audit-leak.mjs';
import { play } from './ladder.mjs';
import { signTest } from './stats.mjs';

const plain = (m, table, g) => botPlay(m, table, g) || botAnswer(m, table, g);
/** Entscheider mit Plänen; neu je Partie, weil der Haken den laufenden Plan hält. */
export const withPlans = (env, deck, combos, log, extenders = EXTENDERS.on, supervise = VIDEO.supervise) => {
  const hook = comboHook({ table: env.table, deck, combos, log });
  return (m, table, g) => { const was = [EXTENDERS.on, VIDEO.supervise]; EXTENDERS.on = extenders; VIDEO.supervise = supervise;
    try { return hook(m, g) || plain(m, table, g); } finally { [EXTENDERS.on, VIDEO.supervise] = was; }
  };
};

if (process.argv[1]?.replaceAll('\\', '/').endsWith('scripts/arena/combo-eval.mjs')) {
  const { values: a } = parseArgs({ options: {
    deck: { type: 'string', default: 'gigavise' }, seeds: { type: 'string', default: '10' }, base: { type: 'string', default: '5001' },
    out: { type: 'string', default: '/tmp/combo-eval.json' }, what: { type: 'string', default: 'plans' }
  } });
  const env = await setup();
  const combos = JSON.parse(fs.readFileSync(new URL(`../../data/combos/${a.deck.startsWith('gigavise') ? 'gigavise' : a.deck}.json`, import.meta.url))).combos;
  const others = Object.keys(JSON.parse(fs.readFileSync(new URL('../../data/decks.json', import.meta.url)))).filter((d) => d !== a.deck);
  const res = { better: 0, worse: 0, same: 0, open: 0, games: 0, byOpp: {}, plans: {} };
  const t0 = Date.now();
  for (const opp of others) {
    for (let i = 0; i < +a.seeds; i += 1) {
      const seed = +a.base + i;
      for (const side of ['A', 'B']) {
        const [deckA, deckB] = side === 'A' ? [a.deck, opp] : [opp, a.deck];
        const ext = a.what === 'extenders'; const sv = a.what === 'supervise';
        // Seite ohne Messgröße: wie bisher (plans: normaler Bot; extenders: Pläne mit Extendern aus)
        const off = () => (sv ? withPlans(env, env.deck(a.deck), combos, [], true, false) : ext ? withPlans(env, env.deck(a.deck), combos, [], false) : plain);
        const baseOwn = off();
        const base = play(env, deckA, deckB, seed, side === 'A' ? { playA: baseOwn, playB: plain } : { playA: plain, playB: baseOwn });
        const log = [];
        const cand = withPlans(env, env.deck(a.deck), combos, log, true);
        const x = play(env, deckA, deckB, seed, side === 'A' ? { playA: cand, playB: plain } : { playA: plain, playB: cand });
        for (const l of log) { const [, id, what] = l.match(/Plan (\S+)(?: (fertig|abgebrochen))?/) ?? []; if (id) { const p = (res.plans[id] ??= { start: 0, fertig: 0, abgebrochen: 0 }); p[what ?? 'start'] += 1; } }
        res.games += 1; const d = (res.byOpp[opp] ??= { better: 0, worse: 0 });
        if (base.winner === null || x.winner === null) { res.open += 1; continue; }
        const was = base.winner === side; const now = x.winner === side;
        if (now && !was) { res.better += 1; d.better += 1; } else if (was && !now) { res.worse += 1; d.worse += 1; } else res.same += 1;
      }
    }
    process.stderr.write(`${a.deck} gegen ${opp} fertig, ${Math.round((Date.now() - t0) / 1000)} s\n`);
  }
  res.p = +signTest(res.better, res.worse).toFixed(4);
  const meta = { date: new Date().toISOString().slice(0, 10), what: a.what, deck: a.deck, seeds: +a.seeds, base: +a.base, others, seconds: Math.round((Date.now() - t0) / 1000) };
  fs.writeFileSync(a.out, JSON.stringify({ meta, res }, null, 2) + '\n');
  console.log({ besser: res.better, schlechter: res.worse, gleich: res.same, offen: res.open, p: res.p });
  console.table(res.plans); console.table(res.byOpp);
}
