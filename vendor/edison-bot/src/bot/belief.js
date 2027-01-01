// Was koennte der Gegner haben? Aus oeffentlichem Wissen (gesehene Karten, bekannte Handkarten, stumm gebliebene Fallen) werden
// moegliche Welten gezogen. apply() baut das Duell in so eine Welt um: der echte verdeckte Zustand wird dabei vollstaendig ersetzt.
import { L, TYPE } from '../engine/const.js';
import GELERNT from './gelernt.js';

const count = (list) => { const m = new Map(); for (const c of list) m.set(c, (m.get(c) ?? 0) + 1); return m; };
/** Grundgewichte, falls eine Karte im Selbstspiel nicht vorkam: wie gern liegt sie dort verdeckt? */
export const BASIS = {
  set: (c) => (c.type & TYPE.MONSTER ? 0 : c.type & TYPE.TRAP ? 1 : c.type & TYPE.QUICK ? 0.35 : c.type & TYPE.CONTINUOUS ? 0.1 : 0.04),
  down: (c) => (!(c.type & TYPE.MONSTER) ? 0 : c.type & TYPE.FLIP ? 3 : c.level > 4 || [44330098, 19665973].includes(c.code) ? 0.02 : c.def >= 1500 ? 1.5 : 0.35),
  hand: () => 1
};
const isExtra = (c) => c.type & (TYPE.SYNCHRO | TYPE.FUSION);
const CAP = 3; // mehr als so oft stumm geblieben zaehlt nicht weiter
/**
 * Gewicht einer Karte c auf einem verdeckten Platz (zone: set, down, hand) nach den Beobachtungen q an diesem Platz (duel._quiet).
 * GELERNT[zone][code] = [Aufschlag, je Beobachtung ein Faktor], alles logarithmisch, gemessen im Selbstspiel (train/belief.mjs).
 */
export function weight(zone, c, q) {
  const b = BASIS[zone](c); const g = GELERNT[zone]?.[c.code]; if (!b || !g) return b;
  let x = g[0]; if (q) for (let k = 0; k < 5; k++) x += g[k + 1] * Math.min(CAP, q[k]);
  return b * Math.exp(x);
}

const cands = new WeakMap(); // Deckliste -> [{ name, d, have }], je Deck auch bekannte Abwandlungen (builds)
/** Was spielt der Gegner? -> [{ name, d, have: Map(code -> Anzahl), p }], p = Wahrscheinlichkeit nach allen Karten, die ich von ihm sehe */
export function posterior(v, decks) {
  let list = cands.get(decks); if (!list) cands.set(decks, (list = Object.entries(decks).flatMap(([name, d]) => [d, ...(d.builds ?? [])].map((d) => ({ name, d, have: count([...d.main, ...d.extra]) })))));
  const sc = new Map(); let size = v.deckN[v.opp];
  for (const c of v.byCid.values()) if (c.own === v.opp && !(c.type & TYPE.TOKEN)) { if (c.code) sc.set(c.code, (sc.get(c.code) ?? 0) + 1); if (!isExtra(c)) size++; }
  let m = -Infinity; const out = list.map((src) => {
    const { name, d, have } = src; let p = d.main.length === size ? 0 : -8; let n = d.main.length; let ex = d.extra.length; // die Zahl der Karten ist oeffentlich
    for (const [c, k] of sc) { const h = have.get(c) ?? 0; for (let i = 0; i < k; i++) p += h - i <= 0 ? -12 : Math.log((h - i) / (isExtra(v.pool.get(c)) ? ex-- : n--)); }
    m = Math.max(m, p); return { name, d, have, src, p };
  });
  let s = 0; for (const x of out) s += x.p = Math.exp(x.p - m); for (const x of out) x.p /= s;
  return { cand: out, seen: sc };
}
// Karten, die einen Angriff oder eine Beschwoerung bestrafen: Gorz, Kalut, Kampffallen, Beschwoerungsfallen
const GEFAHR = { hand: [[44330098], [85215458]], set: [[44095762, 70342110, 14087893], [29401950, 53582587, 41420027]] };
/** Karten einer Deckliste, die in zone verdeckt liegen koennen: { code, k, w, g, i }, i = welche Gefahr (oder -1) */
const rows = (v, have, zone) => [...have].map(([code, k]) => ({ code, k, c: v.pool.get(code), g: GELERNT[zone]?.[code], i: GEFAHR[zone].findIndex((l) => l.includes(code)) })).filter((r) => !isExtra(r.c) && BASIS[zone](r.c)).map((r) => ({ ...r, w: weight(zone, r.c) }));
/** Wahrscheinlichkeit, dass der Gegner mindestens eine dieser Karten verdeckt hat: [Gorz, Kalut, Kampffalle, Beschwoerungsfalle] */
export function threats(v, { cand, seen }) {
  const out = [0, 0, 0, 0];
  for (const x of cand) if (x.p > 0.03) for (const [zone, slots, o] of [['hand', v.op.hand, 0], ['set', v.op.st, 2]]) {
    const list = (x.src[zone] ??= rows(v, x.have, zone)); let m0 = 1; let m1 = 1; // Wahrscheinlichkeit, dass es NICHT da ist
    for (const s of slots) {
      if (s.code) { if (s.down || zone === 'hand') { if (GEFAHR[zone][0].includes(s.code)) m0 = 0; else if (GEFAHR[zone][1].includes(s.code)) m1 = 0; } continue; }
      const q = v.js.quiet[s.cid]; let sum = 0; let h0 = 0; let h1 = 0;
      for (const r of list) {
        const left = r.k - (seen.get(r.code) ?? 0); if (left <= 0) continue;
        const w = left * (q && r.g ? weight(zone, r.c, q) : r.w); sum += w; if (r.i === 0) h0 += w; else if (r.i === 1) h1 += w;
      }
      if (sum) { m0 *= 1 - h0 / sum; m1 *= 1 - h1 / sum; }
    }
    out[o] += x.p * (1 - m0); out[o + 1] += x.p * (1 - m1);
  }
  return out;
}

export class Belief {
  /** decks: { name: {main, extra} } = Decks, mit denen der Gegner rechnen laesst */
  constructor(view, decks) {
    this.v = view; const v = view; this.decks = decks; const pool = v.pool; this.pool = pool;
    const { cand, seen } = posterior(v, decks); this.cand = cand; this.sc = seen;
    this.post = {}; for (const x of cand) this.post[x.name] = (this.post[x.name] ?? 0) + x.p;
    this.slots = { set: [], down: [], hand: [] };
    for (const c of v.op.st) if (c.down && !c.code && c.own === v.opp) this.slots.set.push(c.cid);
    for (const c of v.op.mon) if (c.down && !c.code && c.own === v.opp) this.slots.down.push(c.cid);
    for (const c of v.my.mon.concat(v.my.st)) if (c.own === v.opp && !c.code) this.slots.set.push(c.cid);
    for (const c of v.op.hand) if (!c.code) this.slots.hand.push(c.cid);
    // Karten, die ich kannte und von denen ich nur noch weiss "Hand oder verdeckt": als Passcodes, nicht als ids (welcher Platz es ist, bleibt offen)
    const st = v.duel.state(); this.loose = v.js.loose[v.me].map((id) => st.byId(id)).filter((i) => i >= 0 && !this.v.byCid.get(st.a[i])?.code).map((i) => st.a[i + 1]);
  }

  /** Zieht eine Welt: { deck, set: [codes], down: [codes], hand: [codes], rest: [codes], extra: [codes] } passend zu slots */
  sample(rng) {
    let r = rng.float(); const { name: deck, d } = this.cand.find((x) => (r -= x.p) <= 0) ?? this.cand[0]; const left = new Map(this.sc); const pile = []; const extra = [];
    const take = (list, out) => { for (const c of list) { const k = left.get(c); if (k) left.set(c, k - 1); else out.push(c); } };
    take(d.main, pile); take(d.extra, extra); rng.shuffle(pile);
    const { set, down, hand } = this.slots; const quiet = this.v.js.quiet; const P = (c) => this.pool.get(c);
    const draw = (w) => { // gewichtet ziehen
      let s = 0; const ws = pile.map((c) => { const x = w(P(c)); s += x; return x; }); if (s <= 0) return pile.pop() ?? 9126351;
      let q = rng.float() * s; let i = 0; while (i < pile.length - 1 && (q -= ws[i]) > 0) i++; return pile.splice(i, 1)[0];
    };
    const force = [...this.loose]; // bekannte Karten zuerst unterbringen
    const pull = (ok) => { const i = force.findIndex((c) => ok(P(c)) && pile.includes(c)); if (i < 0) return 0; const c = force.splice(i, 1)[0]; pile.splice(pile.indexOf(c), 1); return c; };
    const nFree = set.length + down.length + hand.length;
    const maybe = (ok) => (force.length && rng.float() < (force.length / nFree) * 1.5 ? pull(ok) : 0);
    const S = set.map((cid) => maybe((c) => c.type & (TYPE.TRAP | TYPE.QUICK)) || draw((c) => weight('set', c, quiet[cid])));
    const M = down.map((cid) => maybe((c) => c.type & TYPE.MONSTER) || draw((c) => weight('down', c, quiet[cid])));
    const H = hand.map((cid) => pull(() => true) || draw((c) => weight('hand', c, quiet[cid])));
    return { deck, set: S, down: M, hand: H, rest: pile, extra };
  }

  /** Baut das Duell in die Welt w um und mischt beide Decks. Danach steht nirgends mehr die Wahrheit ueber Verdecktes. */
  static apply(duel, me, slots, w, rng) {
    const opp = 1 - me; let st = duel.state(); const a = st.a;
    const need = []; for (const k of ['set', 'down', 'hand']) slots[k].forEach((cid, i) => need.push([cid, w[k][i]])); // [Karten-id am Platz, gezogener Passcode]
    const deckIds = st.list(opp, L.DECK).filter((i) => a[i + 2] === opp).map((i) => a[i]); const rest = [...w.rest]; const spare = new Map();
    // An jeden Platz die gezogene Karte legen: tauschen, wenn eine passende noch frei liegt, sonst umschreiben
    const where = need.map((x) => x[0]); const free = new Map([...where, ...deckIds].map((id) => [id, a[st.byId(id) + 1]])); // Karten-id -> Passcode, noch nicht festgelegt
    need.forEach(([, want], k) => {
      const id = where[k]; if (free.get(id) === want) { free.delete(id); return; }
      let other = -1; for (const [x, c] of free) if (c === want && x !== id) { other = x; break; }
      if (other >= 0 && duel.swap(id, other)) { const j = where.indexOf(other); if (j >= 0) where[j] = id; where[k] = other; free.delete(other); return; }
      duel.recode(id, want); free.delete(id);
    });
    // Rest des Decks: nur noetig, wenn sich die Zusammensetzung unterscheidet (anderes Deck angenommen)
    st = duel.state(); const now = st.list(opp, L.DECK).filter((i) => st.a[i + 2] === opp); const have = now.map((i) => [st.a[i], st.a[i + 1]]);
    for (const c of rest) spare.set(c, (spare.get(c) ?? 0) + 1);
    const wrong = have.filter(([, c]) => { const k = spare.get(c); if (k) { spare.set(c, k - 1); return false; } return true; });
    const miss = [...spare].flatMap(([c, k]) => Array(k).fill(c)); for (const [id] of wrong) duel.recode(id, miss.pop() ?? rest[0] ?? 9126351);
    const ex = st.list(opp, L.EXTRA).map((i) => [st.a[i], st.a[i + 1]]); const xs = count(w.extra);
    const xw = ex.filter(([, c]) => { const k = xs.get(c); if (k) { xs.set(c, k - 1); return false; } return true; }); const xm = [...xs].flatMap(([c, k]) => Array(k).fill(c));
    for (const [id] of xw) { const c = xm.pop() ?? w.extra[0]; if (c) duel.recode(id, c); }
    duel.reseed(rng.next(), rng.next()); duel.shuffleDeck(0); duel.shuffleDeck(1);
  }

  /** Vermutung fuer die Anzeige: Wahrscheinlichkeit je Karte, dass der Gegner sie auf der Hand hat oder verdeckt liegen hat */
  summary(rng, n = 400) {
    const hand = new Map(); const set = new Map();
    for (let i = 0; i < n; i++) { const w = this.sample(rng); for (const c of new Set(w.hand)) hand.set(c, (hand.get(c) ?? 0) + 1); for (const c of new Set([...w.set, ...w.down])) set.set(c, (set.get(c) ?? 0) + 1); }
    const out = (m, where) => [...m].map(([code, k]) => ({ code, p: k / n, where })); const byP = (x, y) => y.p - x.p;
    return { decks: this.post, cards: [...out(set, 'set').sort(byP).slice(0, 8), ...out(hand, 'hand').sort(byP).slice(0, 10)] };
  }
}
