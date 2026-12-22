// Benchmark der Bot-Varianten mit gepaarten Seeds und getauschten Sitzen (wer beginnt). Gegner ist immer der bisherige Bot.
//   node --no-warnings scripts/combo-benchmark.mjs <variante> [bis=10] [dev|test] [profil=selfplay] [ab=0] > ergebnis.jsonl
//   (Seeds ab … bis ausschließlich bis, nicht Anzahl: `combo 60 test fortgeschritten 50` = test-Seeds 9550–9559)
// Varianten: legacy | advisor | combo | combo-no-search | combo-no-goals | combo-no-patterns | combo-no-lethal | combo-interruptions
// Seeds: dev = 9000 + i (zum Entwickeln), test = 9500 + i (nur zum Bestätigen, nie zum Einstellen). Je Seed alle Deckpaare
// (scripts/bot-eval.mjs PAIRS) und beide Sitze. Eine Zeile je Partie: Sieger, Züge, Zeit je Bot-Antwort (decisionMs, alle
// Antworten) und je Suche (searchMs, nur Combo Engine), Speicher (RSS des Prozesses, wächst über Partien).
// Auswertung (gepaart gegen eine andere Datei, Vorzeichentest und Wilson aus scripts/arena/stats.mjs):
//   node --no-warnings scripts/combo-benchmark.mjs --compare a.jsonl b.jsonl
import fs from 'node:fs';
import { newGame, seedWords, botAnswer } from '../js/duel-core.js';
import { botPlay } from '../js/decide.js';
import { advisorHook } from '../js/advisor/index.js';
import { comboHook } from '../js/combo/index.js';
import { setup } from './audit-leak.mjs';
import { PAIRS } from './bot-eval.mjs';
import { wilson, signTest } from './arena/stats.mjs';

const json = (f) => JSON.parse(fs.readFileSync(new URL(`../data/${f}`, import.meta.url)));
const pct = (xs, q) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(q * xs.length))] : null);

function hookFor(variant, opts, env, botDeck, profile) {
  if (variant === 'legacy') return null;
  if (variant === 'advisor') return advisorHook(opts, env.weights, { worlds: 2 });
  const flags = variant === 'combo-interruptions' ? { interruptions: true } : variant.startsWith('combo-no-') ? { [variant.slice(9)]: false } : {};
  return comboHook(opts, { profiles: json('combo-profiles.json'), patterns: json('combos/patterns.json'), profile, deck: botDeck, flags });
}

export function benchGame(env, variant, meDeck, botDeck, seed, second, profile = 'selfplay') {
  const opts = { lib: env.lib, table: env.table, scripts: env.scripts, me: env.deck(meDeck), bot: env.deck(botDeck), seed: seedWords(seed), second, botPlays: true, stopTurn: 40 };
  const inner = hookFor(variant, opts, env, botDeck, profile);
  const times = [];
  opts.botHook = (m, g) => {
    if (!inner) return undefined;
    const t = performance.now(); const r = inner(m, g); times.push(performance.now() - t);
    return r;
  };
  let g = null;
  try {
    g = newGame(opts);
    const mirror = Object.assign(Object.create(g), { bot: g.me, me: g.bot });
    let turn = 0;
    for (let i = 0; g.prompt && i < 3000; i += 1) {
      if (g.turn !== turn) { turn = g.turn; mirror.botActs = 0; }
      g.respond(botPlay(g.prompt, env.table, mirror) || botAnswer(g.prompt, env.table, mirror));
    }
    const winner = g.winner === null ? null : g.winner === g.bot ? 'bot' : g.winner === g.me ? 'gegner' : 'unentschieden';
    const searches = (g.comboLog ?? []).filter((e) => e.kind === 'search');
    return { variant, meDeck, botDeck, seed, second, winner, turns: g.turn, errors: g.errors.length, searches: searches.length,
      fallbacks: searches.filter((e) => e.fallback).length, nowMode: searches.filter((e) => e.mode === 'now').length,
      decisionMs: { p50: pct(times, 0.5), p95: pct(times, 0.95), p99: pct(times, 0.99), max: times.length ? Math.max(...times) : null },
      searchMs: searches.map((e) => e.ms), rssMb: Math.round(process.memoryUsage().rss / 2 ** 20) };
  } catch (e) {
    return { variant, meDeck, botDeck, seed, second, winner: null, turns: g?.turn ?? 0, errors: 1, exception: e.message };
  } finally { g?.close(); }
}

/** Gepaarter Vergleich zweier Ergebnisdateien (gleiche Seeds, Paare, Sitze). */
export function compare(a, b) {
  const key = (r) => `${r.meDeck}|${r.botDeck}|${r.seed}|${r.second}`;
  const B = new Map(b.map((r) => [key(r), r]));
  let onlyA = 0; let onlyB = 0; let both = 0; let n = 0;
  for (const r of a) {
    const s = B.get(key(r)); if (!s) continue;
    n += 1; const wa = r.winner === 'bot'; const wb = s.winner === 'bot';
    if (wa && wb) both += 1; else if (wa) onlyA += 1; else if (wb) onlyB += 1;
  }
  const winsA = both + onlyA; const winsB = both + onlyB;
  return { n, winsA, winsB, rateA: wilson(winsA, n), rateB: wilson(winsB, n), onlyA, onlyB, p: signTest(onlyA, onlyB) };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  if (process.argv[2] === '--compare') {
    const read = (f) => fs.readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
    console.log(JSON.stringify(compare(read(process.argv[3]), read(process.argv[4])), null, 1));
  } else {
    const [variant, seeds = 10, set = 'dev', profile = 'selfplay', from = 0] = process.argv.slice(2);
    const env = await setup();
    const base = set === 'test' ? 9500 : 9000;
    for (let i = Number(from); i < Number(seeds); i += 1) for (const [meDeck, botDeck] of PAIRS) for (const second of [false, true]) {
      console.log(JSON.stringify(benchGame(env, variant, meDeck, botDeck, base + i, second, profile)));
    }
  }
}
