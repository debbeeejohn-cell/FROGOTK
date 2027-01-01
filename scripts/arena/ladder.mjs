#!/usr/bin/env node
// Rundenliga Bot gegen Bot im selben Prozess: alle geordneten Deckpaare (A beginnt, also beide Seiten), N Seeds je Paar,
// dieselben Seeds für alle Paare (seedWords(BigInt(base + i)), wie watch.mjs). Schreibt Partien als JSONL und
// data/deck-ratings.json mit allen Modi nebeneinander (leope, elo, bt = empfohlen; Verfahren in scripts/arena/rating.mjs).
//   node --no-warnings scripts/arena/ladder.mjs --seeds 20 --out /tmp/ladder.jsonl [--base 1] [--botA ''] [--botB '']
//        [--decks frogOtk,blackwing] [--ratings data/deck-ratings.json] [--ref bot-v0]
//   Mehrere Läufe zusammen bewerten (spielt nichts): --from a.jsonl,b.jsonl (z. B. beide Richtungen gegen bot-v0).
// Varianten: '' = aktueller botPlay, 'passiv' = botAnswer (tut nichts), 'bot-v0' = eingefroren (watch.mjs frozen(), braucht
// den git worktree unter .arena/), 'advisor' nur für B (advisorHook kennt nur die Bot-Seite).
// 'strategie' = Deckstratege (js/strategy.js), 'strategie:/pfad/strategy.js' = eine andere Fassung davon (neu gegen alt).
// Hook für spätere Indikatoren: play(env, ..., { onDecision(m, g, resp, side) }), side 'A' | 'B'.
import fs from 'node:fs';
import { parseArgs } from 'node:util';
import { newGame, seedWords, autoAnswer, botAnswer } from '../../js/duel-core.js';
import { botPlay } from '../../js/decide.js';
import { advisorHook } from '../../js/advisor/index.js';
import { setup } from '../audit-leak.mjs';
import { VERSIONS, frozen } from './watch.mjs';
import { wilson } from './stats.mjs';
import { rateGames } from './rating.mjs';

const COMBOS = { gigavise: JSON.parse(fs.readFileSync(new URL('../../data/combos/gigavise.json', import.meta.url))).combos }; // wie im Spiel (js/duel.js)

/** Entscheider einer Variante: (m, table, g) → Antwort. g ist für A der gespiegelte Zustand. */
export async function player(variant) {
  if (variant.startsWith('strategie')) {
    const { createStrategist } = await import(variant.slice(10) || '../../js/strategy.js');
    return { strategist: (env, deck, seat) => createStrategist(env.table, env.deck(deck), seat, COMBOS[deck]) };
  }
  if (variant === 'passiv') return (m, table, g) => botAnswer(m, table, g);
  if (VERSIONS[variant]) return frozen(variant);
  if (variant && variant !== 'advisor') throw new Error(`Variante: '' | passiv | strategie | advisor | ${Object.keys(VERSIONS).join(' | ')}`);
  return (m, table, g) => botPlay(m, table, g) || botAnswer(m, table, g);
}

/** Eine Partie; A = me (beginnt), B = bot. Rückgabe im Partienformat von rating.mjs plus seed, turns, ms, errors. */
export function play(env, deckA, deckB, seed, { botA = '', botB = '', playA, playB, onDecision } = {}) {
  const t0 = performance.now();
  const opts = { lib: env.lib, table: env.table, scripts: env.scripts, me: env.deck(deckA), bot: env.deck(deckB), seed: seedWords(BigInt(seed)), botPlays: true, stopTurn: 40, askAllChains: !!playA.strategist };
  const adv = botB === 'advisor' ? advisorHook(opts, env.weights, { worlds: 2 }) : null;
  const stratA = playA.strategist?.(env, deckA, 0); const stratB = playB.strategist?.(env, deckB, 1);
  opts.observe = (m) => { stratA?.observe(m); stratB?.observe(m); };
  let tries = 0; let asked = null; // wie oft die Engine die Antwort auf dieselbe Frage abgelehnt hat
  const ask = (strat, m, g) => { tries = asked === m ? tries + 1 : 0; asked = m; return autoAnswer(m) ?? strat.choose(m, g, tries) ?? botAnswer(m, env.table, g); };
  opts.botHook = (m, g) => { const resp = adv?.(m, g) || (stratB ? ask(stratB, m, g) : playB(m, env.table, g)); onDecision?.(m, g, resp, 'B'); return resp; };
  let g = null; let winner = null; let errors = 0; let turns = 0;
  try {
    g = newGame(opts);
    const mirror = Object.assign(Object.create(g), { bot: g.me, me: g.bot });
    let turn = 0;
    for (let i = 0; g.prompt && g.winner === null && i < 3000; i += 1) {
      if (g.turn !== turn) { turn = g.turn; mirror.botActs = 0; }
      const resp = stratA ? ask(stratA, g.prompt, g) : playA(g.prompt, env.table, mirror); onDecision?.(g.prompt, g, resp, 'A');
      g.respond(resp);
    }
    winner = g.winner === null ? null : g.winner === g.me ? 'A' : g.winner === g.bot ? 'B' : 'draw';
    errors = g.errors.length; turns = g.turn;
  } catch (e) { errors += 1; if (process.env.ZEIGE) console.error(deckA, deckB, seed, e); } finally { g?.close(); }
  return { deckA, deckB, botA, botB, seed, winner, turns, ms: Math.round(performance.now() - t0), errors };
}

/** Bericht: alle Modi je Deck (bzw. deck@bot) mit Wilson-Intervall der Siegquote. */
export function report(games, opts = {}) {
  const rows = rateGames(games, opts);
  for (const o of Object.values(rows)) {
    const ci = wilson(o.wins + o.draws / 2, o.games);
    Object.assign(o, { winRate: ci.p && +ci.p.toFixed(3), winLo: ci.lo && +ci.lo.toFixed(3), winHi: ci.hi && +ci.hi.toFixed(3) });
  }
  return rows;
}

if (process.argv[1]?.replaceAll('\\', '/').endsWith('scripts/arena/ladder.mjs')) {
  const { values: a } = parseArgs({ options: {
    seeds: { type: 'string', default: '20' }, base: { type: 'string', default: '1' }, out: { type: 'string', default: '/tmp/ladder.jsonl' },
    botA: { type: 'string', default: '' }, botB: { type: 'string', default: '' }, decks: { type: 'string' },
    ratings: { type: 'string', default: '/tmp/deck-ratings.json' } /* data/deck-ratings.json nur bewusst per --ratings überschreiben */, ref: { type: 'string' }, from: { type: 'string' }
  } });
  const env = await setup();
  const decks = a.decks?.split(',') ?? Object.keys(JSON.parse(fs.readFileSync(new URL('../../data/decks.json', import.meta.url))));
  const [playA, playB] = await Promise.all([player(a.botA), player(a.botB)]);
  const games = a.from ? a.from.split(',').flatMap((f) => fs.readFileSync(f, 'utf8').trim().split('\n').map((l) => JSON.parse(l))) : []; const t0 = Date.now();
  if (!a.from) fs.writeFileSync(a.out, '');
  if (!a.from) for (const deckA of decks) for (const deckB of decks) {
    if (deckA === deckB) continue; // Spiegel: sagt nichts über Decks
    for (let i = 0; i < +a.seeds; i += 1) {
      const x = play(env, deckA, deckB, +a.base + i, { botA: a.botA, botB: a.botB, playA, playB });
      games.push(x); fs.appendFileSync(a.out, JSON.stringify(x) + '\n');
    }
    process.stderr.write(`${deckA} → ${deckB}: ${games.filter((x) => x.deckA === deckA && x.deckB === deckB && x.winner === 'A').length}/${a.seeds} A\n`);
  }
  const ms = games.map((x) => x.ms).sort((p, q) => p - q);
  const decksOut = report(games, { ref: a.ref ?? null });
  const meta = { date: new Date().toISOString().slice(0, 10), games: games.length, seeds: a.from ? new Set(games.map((x) => x.seed)).size : +a.seeds,
    base: a.from ? Math.min(...games.map((x) => x.seed)) : +a.base, seedRule: 'seedWords(BigInt(base + i))',
    botA: a.from ? [...new Set(games.map((x) => x.botA || 'aktuell'))].join(',') : a.botA, botB: a.from ? [...new Set(games.map((x) => x.botB || 'aktuell'))].join(',') : a.botB, ref: a.ref ?? null, stopTurn: 40, open: games.filter((x) => x.winner === null).length,
    msMean: Math.round(ms.reduce((s, x) => s + x, 0) / ms.length), msMedian: ms[ms.length >> 1], msP95: ms[Math.floor(ms.length * 0.95)], seconds: Math.round((Date.now() - t0) / 1000),
    modes: { leope: 'Start 100, Sieg +2, Niederlage −1', elo: 'Start 1500, K 16, Mittel aus 50 Reihenfolgen',
      bt: a.ref ? `EMPFOHLEN: Bradley-Terry-ML, Mittel von deck@${a.ref} = 1500 (Anker), btSe = Standardfehler` : 'EMPFOHLEN: Bradley-Terry-ML, bestes Deck = 1500, Rating = 1500 − Bot-Lücke; btSe = Standardfehler' } };
  fs.writeFileSync(a.ratings, JSON.stringify({ meta, decks: decksOut }, null, 2) + '\n');
  console.table(Object.fromEntries(Object.entries(decksOut).map(([k, o]) => [k, { leope: o.leope, elo: o.elo, bt: o.bt, '±': o.btSe, sieg: o.winRate, lo: o.winLo, hi: o.winHi, n: o.games }])));
  console.log(meta);
}
