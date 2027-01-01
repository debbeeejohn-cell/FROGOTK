// Der ganze Bot hinter einer Funktion. think(duel, {deck, ms, signal, onProgress}) -> Analyse aus Sicht von duel.prompt.player,
// nur mit dessen Wissen; das Duell bleibt unveraendert:
//   { choice, win, options: [{ i, win, share, prior, visits }], sims, ms, belief: { decks: { name: p }, cards: [{ code, p, where }] } }
// win = Siegchance 0..1 des Fragenden, share = Anteil der gemischten Strategie, prior = Bauchgefuehl vor dem Rechnen,
// belief.cards = Karten, die der Gegner vermutlich verdeckt haelt (where: 'hand' | 'set').
// Gerechnet wird in mehreren Workern (denker.js). Jeder zieht eigene moegliche Welten, die Ergebnisse werden addiert.
import { Rng } from '../engine/core.js';
import { View } from './view.js';
import { Belief } from './belief.js';
import { decide, rank } from './search.js';
import { cores, startWorker } from './assets.js';

export class Brain {
  constructor({ decks, threads }) { this.decks = decks; this.threads = threads; this.rng = new Rng((Math.random() * 2 ** 31) | 0); this.id = 0; }
  async start() {
    const n = this.threads ?? Math.max(1, Math.min(6, (await cores()) - 1)); const shared = typeof SharedArrayBuffer !== 'undefined';
    this.flag = new Int32Array(shared ? new SharedArrayBuffer(4) : 4); // Nummer der laufenden Rechnung; andere brechen ab
    this.workers = await Promise.all(Array.from({ length: n }, () => startWorker(new URL('./denker.js', import.meta.url))));
    for (const w of this.workers) w.on((m) => this.got?.(m, w), (e) => this.fail?.(e));
  }
  async think(duel, { deck, ms = 1000, signal, onProgress, mix } = {}) {
    await (this.ready ??= this.start());
    const id = ++this.id; Atomics.store(this.flag, 0, id); const v = new View(duel); const belief = new Belief(v, this.decks).summary(this.rng); const t0 = performance.now();
    duel.gc(2); const s = duel.snapshot(); const top = s.mem.subarray(0, s.len); let mem = top;
    if (this.flag.buffer instanceof ArrayBuffer === false) { mem = new Uint8Array(new SharedArrayBuffer(s.top)); mem.set(top); }
    const part = new Map(); let left = this.workers.length;
    const merged = () => {
      const all = [...part.values()]; const n = v.prompt.options.length; const sum = (k) => Array.from({ length: n }, (_, i) => all.reduce((x, r) => x + r[k][i], 0)); const r = { n: sum('n'), w: sum('w'), prior: all[0]?.prior ?? Array(n).fill(1 / n) }; r.sims = r.n.reduce((x, y) => x + y, 0);
      r.score = rank(r); const c = decide(r, this.rng, { mix });
      return { choice: c.choice, win: c.win, options: c.wins.map((w, i) => ({ i, win: w, share: c.share[i], prior: r.prior[i], visits: r.n[i] })), sims: r.sims, ms: performance.now() - t0, belief };
    };
    return new Promise((ok, no) => {
      const stop = () => Atomics.store(this.flag, 0, 0); if (signal?.aborted) stop(); signal?.addEventListener('abort', stop, { once: true });
      let lastP = 0; this.fail = no;
      this.got = (m, w) => {
        if (m.id !== id) return; if (m.error) { no(new Error(m.error)); return; }
        part.set(w, m); if (!m.done) { if (onProgress && performance.now() - lastP > 200 && part.size === this.workers.length) { lastP = performance.now(); onProgress(merged()); } return; }
        if (--left === 0) { signal?.removeEventListener('abort', stop); ok(merged()); }
      };
      for (const w of this.workers) w.post({ id, flag: this.flag, snap: { mem, top: s.top, len: s.len, js: s.js, nev: 0, state: null }, deck, ms, seed: this.rng.next() });
    });
  }
  stop() { this.workers?.forEach((w) => w.stop()); }
}
