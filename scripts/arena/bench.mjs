#!/usr/bin/env node
// Gepaarte Arena-Messung: A spielt immer den aktuellen aktiven Bot, B die Variante; gleiche Seeds und Decks für jede Variante.
//   node --no-warnings scripts/arena/bench.mjs <von> <bis> <deckA~deckB,...> <variante,...> > out.jsonl
//   Beispiel: node --no-warnings scripts/arena/bench.mjs 2001 2020 blackwing~frogOtk,frogOtk~blackwing bot-v0,advisor,live
// Eine JSON-Zeile je Partie: Ergebnis aus Sicht von B, Zeit, Entscheidungen der Live-Variante (live/lethal/Rückfall), Gewinnersuche.
// Seed der Partie = seedWords(seed) wie in watch.mjs. Auswertung: scripts/arena/bench-report.mjs.
import fs from 'node:fs';
import { loadCore, cardTable, newGame, seedWords, botAnswer } from '../../js/duel-core.js';
import { botPlay } from '../../js/decide.js';
import { advisorHook } from '../../js/advisor/index.js';
import { isLive } from '../../js/advisor/live.js';
import { makeContext } from '../../js/advisor/context.js';
import { frozen, VERSIONS } from './watch.mjs';

const json = (f) => JSON.parse(fs.readFileSync(new URL(`../../data/${f}`, import.meta.url)));
const decks = json('decks.json');
const table = cardTable(json('core-cards.json'));
const { scripts } = json('core-scripts.json');
const weights = json('advisor-weights.json');
const kb = makeContext(json('card-context.json'), table);
const byName = new Map(json('cards.json').cards.map((c) => [c.name, c.id]));
const setWeights = Object.fromEntries(Object.entries(json('set-tendencies.json').weights).map(([n, w]) => [byName.get(n), w]));
const deckCodes = (d) => {
  const codes = (list = []) => list.flatMap((c) => Array(c.count).fill(byName.get(c.card))).filter((c) => table.data.has(c));
  return { main: codes(d.main), extra: codes(d.extra) };
};
const lib = await loadCore();
const old = {};

async function game(deckA, deckB, seed, variant) {
  const opts = { lib, table, scripts, me: deckCodes(decks[deckA]), bot: deckCodes(decks[deckB]), seed: seedWords(BigInt(seed)), botPlays: true };
  const dec = { live: 0, lethal: 0, fallback: 0 };
  if (variant === 'advisor' || variant === 'live') {
    opts.tendencies = setWeights;
    const hook = advisorHook(opts, weights, { chain: true, live: variant === 'live', kb });
    opts.botHook = (m, g) => {
      const counted = variant === 'live' && isLive(m, g);
      const before = g.advisorLog?.length ?? 0;
      const r = hook(m, g);
      if (counted) {
        const fresh = (g.advisorLog ?? []).slice(before);
        if (fresh.some((e) => e.kind === 'lethal' && e.chosen)) dec.lethal += 1;
        else if (fresh.some((e) => e.kind === 'main' && e.chosen)) dec.live += 1;
        else dec.fallback += 1;
      }
      return r;
    };
  } else if (VERSIONS[variant]) { const f = (old[variant] ??= await frozen(variant)); opts.botHook = (m, g) => f(m, table, g); }
  else if (variant !== 'aktiv') throw new Error(`Variante: aktiv | advisor | live | ${Object.keys(VERSIONS).join(' | ')}`);
  const t0 = performance.now();
  const g = newGame(opts);
  const mirror = Object.assign(Object.create(g), { bot: g.me, me: g.bot });
  let turn = 0; let i = 0;
  for (; g.prompt && g.winner === null && i < 2000; i += 1) {
    if (g.turn !== turn) { turn = g.turn; mirror.botActs = 0; }
    g.respond(botPlay(g.prompt, table, mirror) || botAnswer(g.prompt, table, mirror));
  }
  const ms = performance.now() - t0;
  const log = g.advisorLog ?? [];
  const lethalFound = log.filter((e) => e.kind === 'lethal');
  const lethalTurns = [...new Set(lethalFound.filter((e) => e.chosen).map((e) => e.turn))];
  const won = g.winner === g.bot;
  const row = {
    seed, deckA, deckB, variant, ms: Math.round(ms), turns: g.turn, steps: i,
    result: g.winner === null ? 'open' : won ? 'win' : g.winner === g.me ? 'loss' : 'draw',
    errors: g.errors.length,
    decisions: variant === 'live' ? dec : undefined,
    lethalSearches: lethalFound.length, // Einträge = Suche lief über den Vorfilter hinaus und fand mindestens eine Line
    lethalPlayedTurns: lethalTurns.length,
    lethalWonTurns: lethalTurns.filter((t) => won && g.turn === t).length
  };
  g.close();
  return row;
}

if (process.argv[1]?.replaceAll('\\', '/').endsWith('scripts/arena/bench.mjs')) {
  const [from, to, pairs, variants] = process.argv.slice(2);
  for (let s = +from; s <= +to; s += 1) {
    for (const pair of pairs.split(',')) {
      const [a, b] = pair.split('~');
      for (const v of variants.split(',')) process.stdout.write(JSON.stringify(await game(a, b, s, v)) + '\n');
    }
  }
}
