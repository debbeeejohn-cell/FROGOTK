// Bewertungssystem als eigene Bot-Variante, getrennt vom bisherigen Bot (js/decide.js bleibt unverändert).
//   opts.botHook = advisorHook(opts, weights)        // wie js/lookahead.js; nur eines von beiden gleichzeitig
// Entscheidet nach Kartenvorteil und strategischem Wert (1) die erste Hauptphasen-Aktion jedes Bot-Zuges und (2) Antworten in
// Kettenfenstern, die sich nachspielen lassen (chain.js). Ist die Lage nicht messbar, entscheidet der bisherige Bot
// (Rückfall, im Log vermerkt). Eine Hauptphasen-Aktion braucht Wert >= 0, eine Antwort in der Kette Wert > 0 gegenüber Nichtstun.
// Jede Entscheidung steht in g.advisorLog: Wissensklassen, alle Kandidaten mit allen Dimensionen, Streuung, Teilwerte, Wahl.
// live: true (live.js) entscheidet JEDE Haupt- und Battle-Phase-Frage des Bot-Zuges, zuerst per Gewinnersuche, mit Risiko aus kb,
// am Zuganfang-Anker mit „Was wäre wenn“ (whatIf, Budget weights.whatIfBudget je Zug).
// Ohne live verhält sich alles wie vorher.
import { M, R, botAnswer } from '../duel-core.js';
import { mainCandidates, botPlay } from '../decide.js';
import { graveOption } from './dimensions.js';
import { potentialOf } from './potential.js';
import { evaluateMain, observed, replay, candidates } from './probe.js';
import { evaluateChain } from './chain.js';
import { knowledge } from './resources.js';
import { isLive, evaluateLive, findLethal, record, whatIf } from './live.js';

const MAIN1 = 4;
const MAX_ACTIONS_PER_TURN = 15; // wie js/decide.js (dort nicht exportiert)
const rankKey = (r) => `${r.action}:${r.index}`;

export function advisorHook(opts, weights, { worlds = 4, chain = true, live = false, kb = null } = {}) {
  const ctx = { table: opts.table, weights, gyOption: graveOption(opts.scripts, opts.table), tendencies: opts.tendencies };
  ctx.potential = potentialOf(opts, ctx); // Timing und Future: was die Karte im besten Fall bringt (gemessen, gemerkt)
  const entry = (g, kind, extra) => ({ turn: g.turn, kind, worlds, weights: weights.weights, knowledge: knowledge(observed(g, opts.table).foe), ...extra });
  const shown = (r) => ({ key: r.key, label: r.label, dims: r.dims, spread: r.spread, samples: r.samples, potential: r.potential, timing: r.timing, waste: r.waste, parts: r.parts, total: r.total, ...(r.risk ? { risk: r.risk } : {}) });
  /** Beste Hauptphasen-Aktion (Wert >= min) oder undefined; schreibt den Log-Eintrag. */
  const pickMain = (g, m, results, extra = {}, min = 0, prefer = null) => {
    const old = mainCandidates(m, opts.table, g).map((c) => rankKey(c.response)); // Reihenfolge des bisherigen Bots entscheidet bei Gleichstand
    const rank = (r) => { const at = old.indexOf(rankKey(r.response)); return at < 0 ? old.length : at; };
    const best = results.length ? results.reduce((a, b) => (b.total > a.total + 1e-9 || (Math.abs(b.total - a.total) <= 1e-9 && rank(b) < rank(a)) ? b : a)) : null;
    const plain = best && best.total >= min ? best : null;
    const chosen = prefer ?? plain; // prefer: Wahl aus „Was wäre wenn“
    if (extra.whatif) Object.assign(extra.whatif, { without: plain ? plain.label : null, flipped: !!prefer && prefer.response !== plain?.response });
    (g.advisorLog ??= []).push(entry(g, 'main', {
      ...extra, candidates: results.map(shown), chosen: chosen ? chosen.label : null, fallback: chosen ? null : (results.length ? min > 0 ? 'kein Wert > 0' : 'kein Wert >= 0' : 'nicht messbar')
    }));
    return chosen ? chosen.response : undefined;
  };
  // live: nur bei echtem Plus (> 0). Was die Messung nicht unterscheidet (z. B. Setzen = 0), entscheiden die Faustregeln mit ihren
  // Grenzen (MAX_BACKROW). Ohne Kandidaten (nur Battle Phase/Zugende) wird nichts gemessen.
  const mainLive = (g, m) => {
    if (!candidates(m, opts.table).some((c) => !c.pass)) return undefined;
    const { results, anchor } = evaluateLive(opts, g, m, ctx, { worlds, kb });
    // Was wäre wenn (live.js whatIf): nur am Zuganfang-Anker und mit Budget (playOuts je Zug, weights.whatIfBudget, 0 = aus)
    const left = (weights.whatIfBudget ?? 0) - g.whatIfSpent;
    const wi = anchor === 'zuganfang' && left > 0 ? whatIf(opts, g, m, ctx, results, kb, left) : null;
    return pickMain(g, m, results, { phase: g.phase, trail: g.liveTrail.length, anchor, ...(wi ? { whatif: wi.log } : {}) }, 1e-9, wi?.chosen);
  };
  return (m, g) => {
    if (chain && m.type === M.SELECT_CHAIN && !m.forced) {
      const r = evaluateChain(opts, g, m, ctx, { worlds });
      if (!r) return undefined; // nicht messbar: der bisherige Bot entscheidet
      const best = r.candidates.reduce((a, b) => (b.total > a.total + 1e-9 ? b : a));
      const chosen = best.total > 1e-9 ? best : null;
      (g.advisorLog ??= []).push(entry(g, 'chain', { stimulus: r.stimulus, candidates: r.candidates.map(shown), chosen: chosen ? chosen.label : null, fallback: chosen ? null : 'keine Antwort lohnt sich' }));
      return chosen ? chosen.response : { type: R.SELECT_CHAIN, index: null };
    }
    if (live && isLive(m, g)) {
      // Der Hook antwortet selbst (auch im Rückfall), damit jede Antwort im Trail steht. Zuerst die Gewinnersuche: Ein gefundener
      // Gewinnerzug mit Quote >= lethalMin wird gespielt, keine andere Bewertung (auch nicht decide.js) überstimmt ihn.
      // Aktionslimit wie in decide.js (Effekt-Schleifen): darüber nur noch Faustregeln, ohne Suche und Messung.
      if (g.liveTurn !== g.turn) { g.liveTurn = g.turn; g.liveActs = 0; g.lethalSpent = 0; g.whatIfSpent = 0; }
      if (m.type === M.SELECT_IDLECMD) g.liveActs += 1;
      if (g.liveActs > MAX_ACTIONS_PER_TURN) {
        const r = botPlay(m, opts.table, g) ?? botAnswer(m, opts.table, g);
        record(g, m, r);
        return r;
      }
      const left = (weights.lethalBudget ?? 100) - g.lethalSpent; // Budget je Zug: eine erfolglose Suche wiederholt sich sonst an jeder Frage
      const lethal = left > 0 ? findLethal(opts, g, m, ctx, { worlds, budget: left, kb }) : null;
      const win = lethal && lethal.rate >= (weights.lethalMin ?? 0.75) ? replay(m, lethal.first, g) : null;
      if (lethal) (g.advisorLog ??= []).push(entry(g, 'lethal', { phase: g.phase, plan: lethal.plan, wins: lethal.wins, of: lethal.worlds, rate: lethal.rate, starts: lethal.starts, chosen: win ? `tödlich in ${lethal.wins} von ${lethal.worlds} Welten` : null }));
      const r = win ?? (m.type === M.SELECT_IDLECMD ? mainLive(g, m) : undefined)
        ?? botPlay(m, opts.table, g) ?? botAnswer(m, opts.table, g);
      record(g, m, r);
      return r;
    }
    if (m.type !== M.SELECT_IDLECMD || g.active !== g.bot || g.phase !== MAIN1 || g.turn === 1 || g.advisorTurn === g.turn) return undefined;
    g.advisorTurn = g.turn; // eine Entscheidung je Zug: später fehlen der Probewelt die Merker dieses Zuges
    return pickMain(g, m, evaluateMain(opts, g, m, ctx, { worlds }));
  };
}
