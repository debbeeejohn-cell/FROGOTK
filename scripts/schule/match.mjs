// Eine Partie zwischen zwei Entscheidern im selben Prozess, mit Aufzeichnung jeder Antwort. Gleicher Seed + gleiche Antworten
// = gleiche Partie; darauf baut der Richter (judge.mjs): er spielt eine Partie bis zu einer Frage nach und probiert dort die andere Antwort.
// Entscheider: (m, ctx, seat, trace) → { resp, ... } (trace = bisherige Antworten). ctx ist der Spielzustand aus Sicht von seat (ctx.bot = seat, wie js/decide.js es erwartet).
import { newGame, seedWords } from '../../js/duel-core.js';

export const STOP_TURN = 40; // wie scripts/arena/ladder.mjs: Zug 40 erreicht = offen

/**
 * opts: { deckA, deckB, seed, A, B (Entscheider; A sitzt auf Platz g.me und beginnt), prefix: [resp] (erst diese Antworten
 * nachspielen), force: resp (Antwort an Stelle prefix.length statt des Entscheiders), onDecision(i, m, ctx, seat, out),
 * onTurn(g) (bei jedem neuen Zug) }. Rückgabe { winner: 'A'|'B'|'draw'|null, turns, trace: [{ seat, resp }], errors,
 * forceRejected (die Engine hat force abgelehnt) }.
 */
export function play(env, { deckA, deckB = deckA, seed, A, B, prefix = [], force, onDecision, onTurn }) {
  const opts = { lib: env.lib, table: env.table, scripts: env.scripts, me: env.deck(deckA), bot: env.deck(deckB), seed: seedWords(BigInt(seed)), botPlays: true, stopTurn: STOP_TURN };
  const trace = [];
  let g = null; let mirror = null; let turn = 0; let forceRejected = false; let rejectedBefore = 0;
  const decide = (m, ctx, seat, who) => {
    // Hat die Engine die erzwungene Antwort abgelehnt (g.rejected gestiegen), wäre sonst still der Entscheider eingesprungen.
    if (force !== undefined && trace.length === prefix.length) rejectedBefore = ctx.rejected;
    if (force !== undefined && trace.length === prefix.length + 1 && ctx.rejected > rejectedBefore) forceRejected = true;
    if (ctx.turn !== turn) { turn = ctx.turn; if (mirror) mirror.botActs = 0; onTurn?.(ctx); }
    const i = trace.length;
    let out;
    if (i < prefix.length) out = { resp: prefix[i], replay: true };
    else if (i === prefix.length && force !== undefined) out = { resp: force, forced: true };
    else out = who(m, ctx, seat, trace);
    onDecision?.(i, m, ctx, seat, out);
    trace.push({ seat, resp: out.resp });
    return out.resp;
  };
  // deckName: das eigene Deck je Platz (eigenes Wissen), für die Combo-Pläne des Lehrers (teacher.mjs)
  opts.botHook = (m, gg) => { gg.deckName ??= deckB; return decide(m, gg, gg.bot, B); };
  let errors = 0; let failure = null;
  try {
    g = newGame(opts);
    mirror = Object.assign(Object.create(g), { bot: g.me, me: g.bot, deckName: deckA });
    for (let i = 0; g.prompt && g.winner === null && i < 3000; i += 1) g.respond(decide(g.prompt, mirror, g.me, A));
    errors = g.errors.length;
  } catch (e) { errors += 1; failure = e; }
  const winner = !g || g.winner === null ? null : g.winner === g.me ? 'A' : g.winner === g.bot ? 'B' : 'draw';
  const result = { winner, turns: g?.turn ?? 0, trace, errors, failure, forceRejected, g };
  return result;
}
