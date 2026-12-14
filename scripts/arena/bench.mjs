#!/usr/bin/env node
// Gepaarte Arena-Messung: A spielt immer den aktuellen aktiven Bot, B die Variante; gleiche Seeds und Decks für jede Variante.
//   node --no-warnings scripts/arena/bench.mjs <von> <bis> <deckA~deckB,...> <variante,...> > out.jsonl
//   Beispiel: node --no-warnings scripts/arena/bench.mjs 2001 2020 blackwing~frogOtk,frogOtk~blackwing bot-v0,advisor,live
// Eine JSON-Zeile je Partie: Ergebnis aus Sicht von B, Zeit, Entscheidungen der Live-Variante (live/lethal/Rückfall), Gewinnersuche,
// „Was wäre wenn“ (Variante live-wi; live = dieselbe ohne, whatIfBudget 0).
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
  const live = variant === 'live' || variant === 'live-wi';
  if (variant === 'advisor' || live) {
    opts.tendencies = setWeights;
    // live = ohne „Was wäre wenn“ (whatIfBudget 0), live-wi = mit whatIfBudget aus den Gewichten
    const hook = advisorHook(opts, variant === 'live' ? { ...weights, whatIfBudget: 0 } : weights, { chain: true, live, kb });
    opts.botHook = (m, g) => {
      const counted = live && isLive(m, g);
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
  else if (variant !== 'aktiv') throw new Error(`Variante: aktiv | advisor | live | live-wi | ${Object.keys(VERSIONS).join(' | ')}`);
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
    decisions: live ? dec : undefined,
    whatIf: live ? log.filter((e) => e.whatif).map((e) => ({ turn: e.turn, chosen: e.chosen, without: e.whatif.without, flipped: e.whatif.flipped, cost: e.whatif.cost, why: e.whatif.why })) : undefined,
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
