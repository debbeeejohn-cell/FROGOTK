// Kleines Netz: bewertet Optionen (Politik) und die Stellung (Siegchance). Gelernt durch Selbstspiel (train/), hier nur Rechnen (SIMD-Kern: engine/net.c).
//   h = relu(Summe E[t] + N n + b)        Zustand
//   s = relu(A h + Summe O[t] + M n + c)  je Option;   Logit = alpha * Faustregel + s . u
//   g = relu(G h + d);                    Siegchance = sigmoid(g . w + e)
import kernel from './kernel.js';
import { S_TOK, S_NUM, O_TOK, O_NUM, stateFeatures, optionFeatures } from './features.js';
import { heuristic } from './heuristics.js';
export const H = 256; export const Q = 64;
/** Reihenfolge der Gewichte in data/net.bin (Float32, hintereinander) */
export const SHAPES = [['E', S_TOK, H], ['N', S_NUM, H], ['b', 1, H], ['A', H, Q], ['O', O_TOK, Q], ['M', O_NUM, Q], ['c', 1, Q], ['u', 1, Q], ['G', H, Q], ['d', 1, Q], ['w', 1, Q], ['e', 1, 1], ['alpha', 1, 1]];

const KERNEL = new WebAssembly.Module(Uint8Array.from(atob(kernel), (c) => c.charCodeAt(0)));
const BASE = 65536; const IO = 1 << 18; // unter BASE liegen die statischen Daten des Kerns, hinter den Gewichten Ein- und Ausgabe

export class Net {
  constructor(buf) {
    let o = 0; this.p = {}; for (const [n, r, c] of SHAPES) { this.p[n] = BASE + o * 4; o += r * c; }
    this.n = o; this.io = BASE + ((o * 4 + 15) & ~15); const memory = new WebAssembly.Memory({ initial: Math.ceil((this.io + IO) / 65536) });
    this.f = new Float32Array(memory.buffer); this.i = new Int32Array(memory.buffer); this.k = new WebAssembly.Instance(KERNEL, { env: { memory } }).exports; this.load(buf);
  }
  /** Andere Gewichte in denselben Speicher (neue WebAssembly-Speicher gibt Node nur zoegerlich wieder frei) */
  load(buf) {
    const f = new Float32Array(buf.buffer ? buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) : buf); if (f.length !== this.n) throw new Error(`Netzdatei passt nicht: ${f.length} statt ${this.n} Zahlen`);
    this.f.set(f, BASE >> 2); this.alpha = f[this.n - 1]; this.e = f[this.n - 2]; return this;
  }
  state({ t, n }) {
    const { p, io } = this; const q = io >> 2; this.i.set(t, q); this.f.set(n, q + t.length);
    this.k.state(p.E, p.N, p.b, io, t.length, io + t.length * 4, S_NUM);
  }
  /** Siegchance nach state() */
  win() { const { p } = this; return 1 / (1 + Math.exp(-this.e - this.k.win(p.G, p.d, p.w))); }
  /** Logits nach state() */
  logits(of, heur) {
    const { p, io, f, i } = this; const n = of.length; let q = (io >> 2) + n; // erst n Ergebnisse, dann die Optionen
    for (const o of of) { i[q++] = o.t.length; for (const t of o.t) i[q++] = t; for (const x of o.n) f[q++] = x; }
    if (q * 4 > io + IO) throw new Error(`Zu viele Optionen: ${n}`);
    this.k.options(p.A, p.O, p.M, p.c, p.u, io + n * 4, n, O_NUM, io);
    return heur.map((x, j) => this.alpha * Math.max(-8, Math.min(8, x)) + f[(io >> 2) + j]);
  }
  policy(v, deck) { this.state(stateFeatures(v, deck)); return this.logits(optionFeatures(v), heuristic(v, deck)); }
  value(v, deck) { this.state(stateFeatures(v, deck)); return this.win(); }
}
