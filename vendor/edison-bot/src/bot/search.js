// Vorausrechnen: Suchbaum ueber beide Spieler, wie bei modernen Schachprogrammen (Bauchgefuehl des Netzes + Nachrechnen),
// aber fuer ein Spiel mit verdeckten Karten: jede Simulation spielt in einer moeglichen Welt (belief.js). Zuege werden an dem
// erkannt, was der Ziehende SIEHT; darum lernt der Baum nur Zuege, die ueber die moeglichen Welten hinweg gut sind.
import { L, K } from '../engine/const.js';
import { View } from './view.js';
import { plan, softmaxPick } from './heuristics.js';
import { Belief } from './belief.js';

export const PARAMS = { c: 1.6, worlds: 24, fpu: 0.12, horizon: 1, maxRoll: 60, prior: 1.4, rollTemp: 0.7, top: 10, trust: 0.15 };

const score = (n, w, prior, i, trust = PARAMS.trust) => (n[i] ? w[i] / n[i] + (trust / Math.sqrt(n[i])) * Math.log(Math.max(prior[i], 1e-4)) : -9 + prior[i]);
export const rank = ({ n, w, prior }) => n.map((_, i) => score(n, w, prior, i));
/** Unterschrift einer Option aus Sicht des Fragenden: gleich in allen Welten, die er nicht unterscheiden kann */
export function sig(v, o) {
  const field = o.loc & L.FIELD;
  return `${o.k}:${v.code(o)}:${o.con ?? ''}:${o.loc ?? ''}:${field ? o.seq : ''}:${o.di ?? ''}:${o.v ?? ''}${o.cards ? o.cards.map((c) => `/${c.code}.${c.loc}.${c.loc & L.FIELD ? c.seq : ''}`).join('') : ''}`;
}
class Node { constructor() { this.n = 0; this.kids = new Map(); this.at = new Map(); } } // at: Welt -> {p, sigs, prior}

export class Search {
  /** engine, net, decks; params ueberschreibt PARAMS */
  constructor({ engine, net, decks, params }) { this.net = net; this.decks = decks; this.p = { ...PARAMS, ...params }; this.engine = engine; this.pool = []; this.snapPool = []; this.names = Object.keys(decks); }

  /**
   * Rechnet auf duel (Zustand bleibt am Ende unveraendert). deck = eigenes Deck.
   * stop: { ms, sims }. Liefert { n: [Besuche je Option], w: [Summe Siegchance je Option], prior, sims, belief }
   */
  run(duel, deck, { ms = 1000, sims = 1e9, rng, onTick, halt } = {}) {
    const t0 = performance.now(); const { net, p } = this; const root = duel.prompt; const me = root.player; const v = new View(duel); const nOpt = root.options.length;
    duel.gc(2); duel.gc(0); const home = duel.snapshot(this.home); this.home = home; // Ausgangsstellung
    v.duel = { state: () => home.state ?? duel.state() }; const belief = new Belief(v, this.decks); const must = plan(v, deck);
    const keys = root.options.map((o) => sig(v, o)); const tree = new Node(); const worlds = []; let done = 0; let bad = 0; const depth = [0, 0];
    this.duel = duel; this.t = { me, deck };
    const wr = new Float64Array(nOpt); const nr = new Int32Array(nOpt); let prior = null;
    // Wurzel: K.o.-Runden. Alle Kandidaten bekommen gleich viele Simulationen in DENSELBEN Welten, danach fliegt die schwaechere Haelfte raus.
    let live = null; let rounds = 1; let round = 0; let turnOf = 0; let mark = 0; const total = () => Math.max((performance.now() - t0) / ms, done / sims);
    while (total() < 1 || done < 2) {
      if (halt?.() || (must?.length === 1 && done > 32)) break;
      if (live && turnOf >= live.length) {
        turnOf = 0;
        if (live.length > 1 && total() >= mark) { live.sort((x, y) => this.score(nr, wr, prior, y) - this.score(nr, wr, prior, x)); if (this.clear(nr, wr, prior, live)) break; live = live.slice(0, Math.max(1, Math.ceil(live.length / 2))); round++; mark = (round + 1) / rounds; if (live.length === 1) break; }
      }
      const want = live ? live[turnOf++] : 0; const wi = (live ? nr[want] : 0) % p.worlds; let w = worlds[wi];
      if (!w) { duel.restore(home); const s = belief.sample(rng); Belief.apply(duel, me, belief.slots, s, rng); duel.state(); this.snapPool[wi] = duel.snapshot(this.snapPool[wi]); w = worlds[wi] = { snap: this.snapPool[wi], names: me === 0 ? [deck, s.deck] : [s.deck, deck], id: wi }; } else duel.restore(w.snap);
      try {
        if (!prior) {
          this.duel = duel; const a = this.ask(duel, w); tree.at.set(w.id, a); prior = a.prior; // Kandidaten: die besten nach Bauchgefuehl
          live = (must ?? prior.map((_, i) => i)).sort((x, y) => prior[y] - prior[x]).slice(0, p.top); rounds = Math.max(1, Math.ceil(Math.log2(live.length))); mark = 1 / rounds; done++; if (nOpt === 1) break; continue;
        }
        const val = this.simulate(tree, w, me, rng, depth, want); // Siegchance fuer Spieler 0
        const i = this.first; nr[i]++; wr[i] += me === 0 ? val : 1 - val;
      } catch (e) { if (++bad > 50) { duel.restore(home); throw e; } this.lastError = e; }
      done++;
      if (onTick && done % 32 === 0) onTick({ n: nr, w: wr, prior, sims: done });
    }
    duel.restore(home); duel.gc(1);
    return { n: [...nr], w: [...wr], score: root.options.map((_, i) => (prior ? this.score(nr, wr, prior, i) : 0)), prior: prior ?? root.options.map(() => 1 / nOpt), sims: done, bad, depth: depth[0] / Math.max(1, done), belief, ms: performance.now() - t0, keys };
  }

  /** Rang eines Kandidaten: gemessene Siegchance + Bauchgefuehl, das mit jeder Simulation an Gewicht verliert */
  score(n, w, prior, i) { return score(n, w, prior, i, this.p.trust); }
  /** Vorsprung so gross, dass weiteres Rechnen nichts mehr aendert? */
  clear(n, w, prior, live) { const [a, b] = live; return n[a] >= 24 && this.score(n, w, prior, a) - this.score(n, w, prior, b) > 0.6 / Math.sqrt(n[a]) + 0.03; }

  /** Netz an der aktuellen Stellung fragen: { p: Spieler, sigs, prior } */
  ask(duel, w) {
    const v = new View(duel); const logits = this.net.policy(v, w.names[v.me]); const m = Math.max(...logits); const e = logits.map((x) => Math.exp((x - m) / this.p.prior)); const s = e.reduce((x, y) => x + y);
    return { p: v.me, sigs: v.prompt.options.map((o) => sig(v, o)), prior: e.map((x) => x / s), logits };
  }

  simulate(tree, w, me, rng, depth, want) {
    const { duel, p } = this; let node = tree; const path = []; let val = -1; const startTurn = duel.turn;
    for (let d = 0; ; d++) {
      if (duel.over) { val = duel.winner === 0 ? 1 : duel.winner === 1 ? 0 : 0.5; break; }
      let a = node.at.get(w.id); const fresh = !a; if (!a) { a = this.ask(duel, w); node.at.set(w.id, a); }
      if (fresh && d > 0) { val = this.leaf(w, a, startTurn, rng); break; }
      // PUCT-Auswahl unter den in dieser Welt moeglichen Zuegen
      let best = -1; let bs = -Infinity; let sumN = 0; let sumW = 0; const ks = a.sigs.map((s) => { const k = node.kids.get(s); if (k) { sumN += k.n; sumW += k.w; } return k; });
      const root = Math.sqrt(sumN + 1) * p.c; const par = sumN ? sumW / sumN : 0.5; const q0 = a.p === 0 ? par : 1 - par;
      if (d === 0) best = want; else for (let i = 0; i < a.sigs.length; i++) {
        const k = ks[i]; const q = k?.n ? (a.p === 0 ? k.w / k.n : 1 - k.w / k.n) : q0 - p.fpu; const s = q + (root * a.prior[i]) / (1 + (k?.n ?? 0));
        if (s > bs) { bs = s; best = i; }
      }
      let kid = ks[best]; if (!kid) { kid = new Node(); kid.w = 0; node.kids.set(a.sigs[best], kid); }
      if (d === 0) this.first = best;
      path.push(kid); node.n++; duel.choose(best); node = kid; depth[0]++;
    }
    for (const k of path) { k.n++; k.w += val; }
    return val;
  }

  /** Blattbewertung: mit dem Netz weiterspielen bis zum Zugende (+ horizon - 1 weitere Zuege), dann Siegchance schaetzen */
  leaf(w, a, startTurn, rng) {
    const { duel, p, net } = this; const until = Math.max(duel.turn, startTurn) + p.horizon; const names = w.names; let { logits } = a;
    for (let i = 0; i < p.maxRoll && !duel.over && duel.turn < until; i++) {
      if (i) { const v = new View(duel); logits = net.policy(v, names[v.me]); }
      duel.choose(softmaxPick(logits, rng, p.rollTemp));
    }
    if (duel.over) return duel.winner === 0 ? 1 : duel.winner === 1 ? 0 : 0.5;
    const v = new View(duel); const x = net.value(v, names[v.me]); return v.me === 0 ? x : 1 - x;
  }
}

/** Messwerte -> Entscheidung. Fast gleich gute Zuege werden gemischt gespielt, damit der Bot nicht durchschaubar ist (Bluff). */
export function decide(res, rng, { mix = 0.01 } = {}) {
  const { n, w, score } = res; const wins = n.map((k, i) => (k ? w[i] / k : 0)); const N = n.reduce((a, b) => a + b, 0) || 1; let b = 0; score.forEach((x, i) => { if (x > score[b]) b = i; });
  const share = score.map((x, i) => (i === b ? 1 : mix && n[i] >= 0.4 * n[b] && x > score[b] - mix ? 1 - (score[b] - x) / mix : 0)); const s = share.reduce((x, y) => x + y, 0);
  let r = rng.float() * s; let choice = b; for (let i = 0; i < share.length; i++) if ((r -= share[i]) <= 0 && share[i]) { choice = i; break; }
  return { choice, best: b, win: wins[b], wins, share: share.map((x) => x / s), visits: n.map((k) => k / N) };
}
