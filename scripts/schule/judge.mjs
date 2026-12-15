// Der Richter: prüft eine Frage „a oder b?“, indem er die echte Partie bis zu dieser Stelle nachspielt (gleicher Seed, gleiche
// Antworten), dort einmal a und einmal b spielt und beide Welten mit dem Lehrer auf beiden Seiten zu Ende laufen lässt.
// Er sieht dabei alles (wie ein Schiedsrichter am Tisch: beide Hände, die Stapel). Das ist erlaubt, weil er nur während des
// Trainings urteilt; der Schüler sieht beim Spielen nie mehr als ein Spieler (student.mjs observe).
// Eine einzelne Fortsetzung ist chaotisch (eine kleine Änderung kippt das Ende). Darum spielt er jede Antwort in WORLDS Welten:
// gleiche Karten, aber der Lehrer weicht in jeder Welt anders zufällig ab (NOISE). Urteil über den Mittelwert.
// ponytail: wenige Welten, grobe Kurzbewertung; mehr Welten, wenn Urteile beim Nachmessen kippen.
import { OcgPosition as P } from '../../vendor/ocgcore/index.js';
import { seededRandom } from '../../js/duel-core.js';
import { play } from './match.mjs';
import { choices } from './student.mjs';

export const MARGIN = 1500; // so viel Vorsprung (LP + Karten) nach dem nächsten Gegnerzug gilt als klar besser
export const WORLDS = 3;     // Fortsetzungen je Antwort
const NOISE = 0.1;           // Anteil zufälliger legaler Antworten in einer Fortsetzung
const WIN_GAP = 0.6;         // so viel mehr Siege (Anteil) gilt als klar besser
const HORIZON = 2;           // Züge nach der Frage, nach denen die Kurzbewertung genommen wird

/** Kurzbewertung aus Sicht von seat: LP-Abstand, ATK auf dem Feld, 300 je Karte mehr (wie js/lookahead.js). */
function score(g, seat) {
  const v = g.view(); const atk = (s) => s.mz.filter(Boolean).reduce((sum, c) => sum + (c.position & P.DEFENSE ? 0 : c.attack), 0);
  const count = (s) => s.hand.length + [...s.mz, ...s.st].filter(Boolean).length;
  return g.lp[seat] - g.lp[1 - seat] + atk(v[seat]) - atk(v[1 - seat]) + 300 * (count(v[seat]) - count(v[1 - seat]));
}

/** Lehrer, der mit Wahrscheinlichkeit NOISE eine zufällige legale Antwort gibt. */
function noisy(env, rollout, rand) {
  return (m, ctx, seat) => {
    const ch = rand() < NOISE && choices(m, seat, env.table);
    return ch && !ch.multi && ch.list.length > 1 ? { resp: ch.list[Math.floor(rand() * ch.list.length)].resp } : rollout(m, ctx, seat);
  };
}

/** Eine Welt: nachspielen bis i, dort resp, dann Lehrer gegen Lehrer. Rückgabe { outcome: 1|0|-1 (aus Sicht seat), short, ok }.
 *  ok = false: die Engine hat resp abgelehnt, einen Fehler gemeldet oder die Partie brach ab; die Welt zählt dann nicht. */
function world(env, game, i, seat, resp, rollout, w) {
  let short = null; let stop = null;
  const who = noisy(env, rollout, seededRandom([BigInt(game.seed), BigInt(i), BigInt(w), 5n])); // gleiche Welt für a und b
  const r = play(env, { ...game, A: who, B: who, prefix: game.trace.slice(0, i).map((x) => x.resp), force: resp,
    onDecision: (k, m, ctx) => { if (k === i) stop = ctx.turn + HORIZON; },
    onTurn: (ctx) => { if (stop !== null && short === null && ctx.turn >= stop) short = score(ctx, seat); } });
  const ok = !r.failure && !r.errors && !r.forceRejected && !!r.g;
  const mine = seat === r.g?.me ? 'A' : 'B';
  if (ok && short === null) short = score(r.g, seat);
  r.g?.close();
  const outcome = r.winner === null || r.winner === 'draw' ? 0 : r.winner === mine ? 1 : -1;
  return { outcome, short, turns: r.turns, ok };
}

/**
 * Urteil über die Frage an Stelle i der Partie game ({ deckA, deckB, seed, trace }): a gegen b für den Spieler seat.
 * Rückgabe { klar, besser: 'a'|'b'|null, a, b, text, ungueltig }. Welten mit Engine-Fehler werden verworfen; bleibt für a oder b
 * keine übrig, ist das Urteil ungültig (ungueltig: true, klar: false) und die Frage darf nicht als Unklarheit gelten.
 */
export function judge(env, game, i, seat, a, b, rollout) {
  const mean = (resp) => {
    const ws = Array.from({ length: WORLDS }, (_, w) => world(env, game, i, seat, resp, rollout, w)).filter((x) => x.ok);
    const n = ws.length;
    return { n, wins: ws.filter((x) => x.outcome > 0).length, outcome: n && ws.reduce((s, x) => s + x.outcome, 0) / n, short: n && Math.round(ws.reduce((s, x) => s + x.short, 0) / n) };
  };
  const wa = mean(a); const wb = mean(b);
  if (!wa.n || !wb.n) return { klar: false, besser: null, a: wa, b: wb, ungueltig: true, text: `Ungültig: Probepartien mit ${!wa.n ? 'a' : 'b'} brachen mit Engine-Fehler ab oder die Engine lehnte die Antwort ab.` };
  let besser = null;
  if (Math.abs(wa.outcome - wb.outcome) >= 2 * WIN_GAP) besser = wa.outcome > wb.outcome ? 'a' : 'b';
  else if (wa.outcome === wb.outcome && Math.abs(wa.short - wb.short) >= MARGIN) besser = wa.short > wb.short ? 'a' : 'b';
  const text = `Mit a: ${wa.wins} von ${wa.n} Welten gewonnen, Stand nach ${HORIZON} Zügen im Mittel ${wa.short}. `
    + `Mit b: ${wb.wins} von ${wb.n} gewonnen, Stand ${wb.short}.${besser ? ` Besser ist ${besser}.` : ' Kein klarer Unterschied.'}`;
  return { klar: besser !== null, besser, a: wa, b: wb, text, ungueltig: false };
}
