#!/usr/bin/env node
// Turnier aller Bot-Varianten unter gleichen Bedingungen: beide Plätze werden gleich gefragt (opts.meHook in js/duel-core.js),
// jede Runde wird doppelt gespielt: gleiche Seeds und Decks, die Varianten tauschen die Plätze. Das nimmt Karten- und Deckglück heraus.
//   node --no-warnings scripts/arena/tournament.mjs --x strategie --y aktiv --from 1 --to 98 --out /tmp/t.jsonl [--decks a,b] [--jobs 4]
// Runde i: Deckpaar Nr. i (alle geordneten Paare reihum, auch Spiegel), Seed = i. 98 Runden = jedes der 49 Paare zweimal, 196 Partien.
// --engine edison: dieselben Runden in der Engine des Edison-Bots (vendor/edison-bot), denn nur dort kann er mitspielen (Variante edison:MS =
// Bedenkzeit je Frage in ms, ein Kern). Karten, die sein Netz nicht kennt, sind dort ergänzt, damit alle Decks der Website antreten können.
// Varianten: strategie | aktiv | lookahead | advisor | live | combo | schueler | passiv, dazu @ORDNER für den Code eines anderen Stands
// (strategie@/pfad/worktree, combo@/pfad), damit sich offene Pull Requests und Vorversionen messen lassen.
import fs from 'node:fs';
import zlib from 'node:zlib';
import { Worker, isMainThread, workerData, parentPort } from 'node:worker_threads';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { newGame, seedWords, seededRandom, autoAnswer, botAnswer } from '../../js/duel-core.js';
import { setup } from '../audit-leak.mjs';
import { edisonEngine, websitePool, nearestDeck } from '../../js/edison-engine.js';
import { loadEngine } from '../../vendor/edison-bot/src/engine/core.js';
import { wilson, signTest } from './stats.mjs';

const ROOT = new URL('../../', import.meta.url);
const STOP_TURN = 60;

/** Umgebung mit der Engine des Edison-Bots: env.lib spielt das Duell, env.probe ist die normale Engine für die Probewelten der anderen. */
export async function setupEdison() {
  const env = await setup(); const json = (f) => JSON.parse(fs.readFileSync(new URL(f, ROOT))); const bot = (f) => json(`vendor/edison-bot/data/${f}`);
  const pool = websitePool(bot('pool.json'), bot('decks.json'), json('data/core-cards.json'), env.scripts);
  return { ...env, probe: env.lib, lib: edisonEngine(env.lib, await loadEngine(pool)) };
}

/**
 * Lädt eine Variante. Rückgabe make({ env, deck, opts, seat, seed }) → { choose(m, ctx, tries), observe? }; ctx ist das Spiel aus Sicht
 * des Platzes (ctx.bot = seat), opts die Optionen von newGame aus derselben Sicht (opts.bot = eigenes Deck).
 */
export async function variant(spec) {
  const [name, dir] = spec.split('@');
  if (name.startsWith('edison')) {
    const { makePlayer } = await import('../../vendor/edison-bot/src/bot/players.js'); const { Rng } = await import('../../vendor/edison-bot/src/engine/core.js');
    const ms = name.slice(7); const player = await makePlayer(ms ? `search:${ms}` : 'net');
    return ({ env, deck, seat, seed }) => { const rng = new Rng(seed * 2 + seat); return { choose: () => ({ choice: env.lib.probe((duel) => player.decide(duel, nearestDeck(deck), rng)) }) }; };
  }
  const root = dir ? pathToFileURL(dir.replace(/\/?$/, '/')) : ROOT;
  const load = (f) => import(new URL(f, root));
  const json = (f) => JSON.parse(fs.readFileSync(new URL(`data/${f}`, root)));
  const { botPlay } = await load('js/decide.js');
  const rules = (table) => (m, g) => botPlay(m, table, g) || botAnswer(m, table, g);
  const ids = new Map(json('cards.json').cards.map((c) => [c.name, c.id]));
  const tendencies = Object.fromEntries(Object.entries(json('set-tendencies.json').weights).map(([n, w]) => [ids.get(n), w]));
  const { comboHook: planHook } = await load('js/combo-plan.js');
  const PLANS = { gigavise: json('combos/gigavise.json').combos }; // wie auf der Seite (js/duel.js)
  // Combo-Pläne zuerst, dann der Haken der Variante, dann ihre Regeln: dieselbe Reihenfolge wie in newGame.
  const hooked = (make) => ({ env, deck, opts, ...rest }) => {
    const plan = PLANS[deck] && planHook({ table: env.table, deck: opts.bot, combos: PLANS[deck] });
    const hook = make?.({ env, deck, opts, ...rest }); const rule = rules(env.table);
    return { choose: (m, g) => plan?.(m, g) || hook?.(m, g) || rule(m, g) };
  };
  if (name === 'aktiv') return hooked();
  if (name === 'passiv') return ({ env }) => ({ choose: (m, g) => botAnswer(m, env.table, g) });
  if (name === 'strategie') {
    const { createStrategist } = await load('js/strategy.js');
    return ({ env, deck, opts, seat }) => {
      const plan = PLANS[deck] && planHook({ table: env.table, deck: opts.bot, combos: PLANS[deck] });
      const s = createStrategist(env.table, opts.bot, seat);
      return { observe: s.observe, choose: (m, g, tries) => plan?.(m, g) || (autoAnswer(m) ?? s.choose(m, g, tries)) || botAnswer(m, env.table, g) };
    };
  }
  if (name === 'lookahead') { const { lookahead } = await load('js/lookahead.js'); return hooked(({ opts }) => lookahead(opts, tendencies)); }
  if (name === 'advisor' || name === 'live') {
    const { advisorHook } = await load('js/advisor/index.js'); const weights = json('advisor-weights.json');
    const context = name === 'live' ? (await load('js/advisor/context.js')).makeContext : null;
    return hooked(({ env, opts }) => advisorHook({ ...opts, tendencies }, weights, context ? { live: true, kb: context(json('card-context.json'), env.table) } : {}));
  }
  if (name === 'combo') {
    const { comboHook } = await load('js/combo/index.js'); const profiles = json('combo-profiles.json'); const patterns = json('combos/patterns.json');
    return hooked(({ opts, deck }) => comboHook({ ...opts, tendencies }, { profiles, patterns, profile: 'fortgeschritten', deck }));
  }
  if (name === 'schueler') {
    const { Student, observe, choices } = await load('scripts/schule/student.mjs');
    const student = Student.from(JSON.parse(zlib.gunzipSync(fs.readFileSync(new URL('data/schule/schueler.json.gz', root)))));
    return ({ env, seat, seed }) => {
      const rand = seededRandom(seedWords(seed, seat)); // gemischte Reihenfolge wie in scripts/schule/train.mjs (studentPlayer)
      return { choose: (m, g, tries) => {
        const ch = tries ? null : choices(m, seat, env.table);
        if (!ch || !ch.list.length) return botAnswer(m, env.table, g);
        const scored = student.look(observe(g, seat), ch.list.map((x) => [rand(), x]).sort((a, b) => a[0] - b[0]).map(([, x]) => x));
        if (!ch.multi) return student.pick(scored, rand, 0).resp;
        return { type: ch.type, indicies: [...scored].sort((a, b) => b.p - a.p).slice(0, ch.count).map((x) => x.resp).sort((a, b) => a - b) };
      } };
    };
  }
  throw new Error(`Unbekannte Variante: ${spec}`);
}

/** Eine Partie. A beginnt. Rückgabe { winner: 'A'|'B'|'draw'|null, turns, rejected, error, ms: [A, B] } (ms = längste Entscheidung). */
export function play(env, { deckA, deckB, seed, A, B, onDecision }) {
  const words = seedWords(BigInt(seed)); const base = { lib: env.probe ?? env.lib, table: env.table, scripts: env.scripts, seed: words, botPlays: true };
  const [a, b] = [env.deck(deckA), env.deck(deckB)];
  const seats = [A({ env, deck: deckA, seat: 0, seed, opts: { ...base, me: b, bot: a } }), B({ env, deck: deckB, seat: 1, seed, opts: { ...base, me: a, bot: b } })];
  const ms = [0, 0]; let mirror = null; let turn = 0; let asked = null; let tries = 0;
  const ask = (seat) => (m, g) => {
    mirror ??= Object.assign(Object.create(g), { bot: g.me, me: g.bot });
    if (g.turn !== turn) { turn = g.turn; mirror.botActs = 0; }
    tries = asked === m ? tries + 1 : 0; asked = m;
    const ctx = seat ? g : mirror; const t0 = performance.now();
    const r = (tries > 3 ? null : seats[seat].choose(m, ctx, tries)) || botAnswer(m, env.table, ctx);
    ms[seat] = Math.max(ms[seat], performance.now() - t0);
    onDecision?.(m, g, r, seat ? 'B' : 'A');
    return r;
  };
  let g = null; let error = null;
  try {
    g = newGame({ ...base, lib: env.lib, me: a, bot: b, stopTurn: STOP_TURN, meHook: ask(0), botHook: ask(1), observe: (m) => seats.forEach((s) => s.observe?.(m)) });
  } catch (e) { error = String(e?.stack ?? e).slice(0, 400); }
  const winner = !g || g.winner === null ? null : g.winner === 0 ? 'A' : g.winner === 1 ? 'B' : 'draw';
  const out = { winner, turns: g?.turn ?? 0, rejected: g?.rejected ?? 0, error: error ?? g?.errors[0] ?? null, ms: ms.map(Math.round) };
  g?.close(); return out;
}

/** Runde i: [deckA, deckB], alle geordneten Paare reihum. */
export const pairing = (decks, i) => [decks[i % decks.length], decks[Math.floor(i / decks.length) % decks.length]];

/** Zeilen → Siege von X. Eine Runde zählt für den, der beide Partien (oder eine bei einem Remis) gewinnt; 1:1 sagt nichts. */
export function score(rows) {
  const s = { games: 0, x: 0, y: 0, open: 0, errors: 0, roundsX: 0, roundsY: 0, even: 0 }; const rounds = new Map();
  for (const r of rows) {
    s.games += 1; if (r.error) s.errors += 1;
    const d = r.sieger === 'x' ? 1 : r.sieger === 'y' ? -1 : 0;
    if (d > 0) s.x += 1; else if (d < 0) s.y += 1; else s.open += 1;
    rounds.set(r.runde, (rounds.get(r.runde) ?? 0) + d);
  }
  for (const d of rounds.values()) if (d > 0) s.roundsX += 1; else if (d < 0) s.roundsY += 1; else s.even += 1;
  const ci = wilson(s.x + s.open / 2, s.games); // Näherung: die zwei Partien einer Runde gelten als unabhängig
  return { ...s, quote: ci.p, lo: ci.lo, hi: ci.hi, p: signTest(s.roundsX, s.roundsY) };
}

async function rounds({ x, y, decks, list, engine, emit }) {
  const env = await (engine === 'edison' ? setupEdison() : setup()); const [X, Y] = await Promise.all([variant(x), variant(y)]);
  for (const i of list) for (const swap of [false, true]) {
    const [deckA, deckB] = pairing(decks, i);
    const r = play(env, { deckA, deckB, seed: i, A: swap ? Y : X, B: swap ? X : Y });
    const { winner, ms, ...rest } = r; const side = swap ? { A: 'y', B: 'x' } : { A: 'x', B: 'y' };
    emit({ x, y, runde: i, deckA, deckB, beginnt: side.A, sieger: side[winner] ?? null, msX: ms[swap ? 1 : 0], msY: ms[swap ? 0 : 1], ...rest });
  }
}

if (!isMainThread && workerData?.turnier) {
  const { turnier } = workerData; // die nächste Runde holt sich jeder Worker selbst über den gemeinsamen Zähler
  const next = new Int32Array(turnier.counter);
  const list = (function* () { for (;;) { const i = turnier.from + Atomics.add(next, 0, 1); if (i > turnier.to) return; yield i; } }());
  await rounds({ ...turnier, list, emit: (row) => parentPort.postMessage(row) });
} else if (isMainThread && process.argv[1]?.replaceAll('\\', '/').endsWith('scripts/arena/tournament.mjs')) {
  const { values: a } = parseArgs({ options: { x: { type: 'string' }, y: { type: 'string' }, from: { type: 'string', default: '1' }, to: { type: 'string', default: '98' },
    out: { type: 'string' }, decks: { type: 'string' }, jobs: { type: 'string', default: '4' }, engine: { type: 'string' } } });
  const decks = a.decks?.split(',') ?? Object.keys(JSON.parse(fs.readFileSync(new URL('data/decks.json', ROOT))));
  const counter = new SharedArrayBuffer(4); const rows = []; const t0 = Date.now();
  const turnier = { x: a.x, y: a.y, decks, from: +a.from, to: +a.to, counter, engine: a.engine };
  await Promise.all(Array.from({ length: +a.jobs }, () => new Promise((done, fail) => {
    new Worker(new URL(import.meta.url), { workerData: { turnier } })
      .on('message', (row) => { rows.push(row); if (a.out) fs.appendFileSync(a.out, `${JSON.stringify(row)}\n`); }).on('error', fail).on('exit', done);
  })));
  const s = score(rows); const pc = (v) => `${(100 * v).toFixed(1)} %`;
  console.log(`${a.x} gegen ${a.y}: ${s.x}:${s.y} (offen ${s.open}) = ${pc(s.quote)} [${pc(s.lo)}–${pc(s.hi)}], Runden ${s.roundsX}:${s.roundsY} (${s.even} geteilt), p = ${s.p.toPrecision(2)}, Fehler ${s.errors}, längste Entscheidung ${Math.max(...rows.map((r) => r.msX))}/${Math.max(...rows.map((r) => r.msY))} ms, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
}
