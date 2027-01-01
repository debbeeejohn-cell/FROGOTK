// Uebersetzt eine View in Zahlen fuers Netz. Kein Zugriff auf verdeckte Daten: alles kommt aus der View.
// Zustand = Menge von Merkmalsnummern (Karte x Zone x Seite) + einige Zahlen. Option = Menge von Merkmalsnummern + Zahlen.
import { L, POS, PHASE, TYPE, K, ASK } from '../engine/const.js';
import { fieldValue, handValue } from './values.js';
import { bestAttack, battleGain, openDamage } from './heuristics.js';
import { posterior, threats } from './belief.js';
import { DECK_NAMES } from './decknames.js';

export const NC = 128; // Platz fuer Karten (Index 0 = unbekannt)
const ZONES = 20;
export const S_TOK = ZONES * NC + 4 * NC + 64 + 128; // Karten in Zonen, Kettenkarten, Decks/Phase/Fragen, LP-Stufen
export const S_NUM = 33;
export const O_TOK = 24 + 24 * NC + 512 + 512 + 8192;
export const O_NUM = 10;
const idx = new WeakMap(); // Pool -> Map(code -> 1..)
export function cardIndex(pool) {
  let m = idx.get(pool); if (!m) { m = new Map([...pool.cards.values()].filter((c) => !c.neu).map((c, i) => [c.code, i + 1])); /* neu = Karte, die das Netz nie gesehen hat (js/edison-engine.js) */ idx.set(pool, m); if (m.size >= NC) throw new Error(`Zu viele Karten fuers Netz: ${m.size}`); }
  return m;
}
const h2 = (a, b, c = 0, d = 0) => { let x = Math.imul(a + 1, 0x9e3779b1) ^ Math.imul(b + 7, 0x85ebca6b) ^ Math.imul(c + 13, 0xc2b2ae35) ^ Math.imul(d + 29, 0x27d4eb2f); x ^= x >>> 15; x = Math.imul(x, 0x2c1b3c6d); x ^= x >>> 12; return x >>> 0; };
const PH = { [PHASE.DRAW]: 0, [PHASE.STANDBY]: 1, [PHASE.MAIN1]: 2, [PHASE.BATTLE_START]: 3, [PHASE.BATTLE_STEP]: 4, [PHASE.DAMAGE]: 5, [PHASE.DAMAGE_CAL]: 6, [PHASE.BATTLE]: 7, [PHASE.MAIN2]: 8, [PHASE.END]: 9 };

/** Zustand: { t: Merkmalsnummern[], n: Float32Array(S_NUM) } */
export function stateFeatures(v, deck) {
  const ix = cardIndex(v.pool); const t = []; const add = (z, c) => { if (t.length < 90) t.push(z * NC + (ix.get(c.code) ?? 0)); };
  let myAtk = 0; let opAtk = 0; let myMax = 0; let opMax = 0; let mySet = 0; let opSet = 0; let opSetM = 0; let myV = 0; let opV = 0; let oldSet = 0;
  for (const c of v.my.hand) add(0, c);
  for (const c of v.my.mon) { add(c.down ? 3 : c.pos & POS.ATK ? 1 : 2, c); if (c.off) add(17, c); if (c.attacked) add(18, c); myV += fieldValue(c); if (c.pos & POS.UP_ATK) { myAtk += c.atk; myMax = Math.max(myMax, c.atk); } }
  for (const c of v.my.st) { add(c.up ? 5 : 4, c); if (!c.up) mySet++; }
  for (const c of v.my.grave) add(6, c);
  for (const c of v.my.ban) add(7, c);
  for (const c of v.op.hand) if (c.code) add(8, c);
  for (const c of v.op.mon) { add(c.down ? 11 : c.pos & POS.ATK ? 9 : 10, c); if (c.off) add(19, c); opV += fieldValue(c); if (c.down) opSetM++; else if (c.pos & POS.ATK) { opAtk += c.atk; opMax = Math.max(opMax, c.atk); } }
  for (const c of v.op.st) { add(c.up ? 13 : 12, c); if (!c.up) { opSet++; if (c.turn && c.turn < v.turn) oldSet++; } }
  for (const c of v.op.grave) add(14, c);
  for (const c of v.op.ban) add(15, c);
  let o = ZONES * NC;
  const ch = v.chain; for (let i = Math.max(0, ch.length - 2); i < ch.length; i++) t.push(o + ((ch[i].player === v.me ? 0 : 1) + (i === ch.length - 1 ? 0 : 2)) * NC + (ix.get(ch[i].code) ?? 0));
  o += 4 * NC;
  const di = DECK_NAMES.indexOf(deck); t.push(o + (di < 4 ? di : 58 + di), o + 4 + (PH[v.phase] ?? 0) + (v.myTurn ? 0 : 10), o + 24 + Math.min(4, v.turn >> 1), o + 30 + (v.prompt.type & 31));
  o += 64;
  for (let i = 0; i < 16; i++) { if (v.myLp > i * 500) t.push(o + i); if (v.opLp > i * 500) t.push(o + 32 + i); }
  for (let i = 0; i < 8; i++) { if (v.op.hand.length > i) t.push(o + 64 + i); if (v.my.hand.length > i) t.push(o + 72 + i); }
  for (let i = 0; i < 5; i++) { if (v.op.mon.length > i) t.push(o + 80 + i); if (v.my.mon.length > i) t.push(o + 85 + i); if (opSet > i) t.push(o + 90 + i); if (mySet > i) t.push(o + 95 + i); }
  const a = v.card(v.attacker); const at = v.card(v.attackTarget);
  const n = [v.myLp / 8000, v.opLp / 8000, v.my.hand.length / 6, v.op.hand.length / 6, myAtk / 5000, opAtk / 5000, myMax / 3000, opMax / 3000, mySet / 3, opSet / 3, opSetM / 3, v.my.grave.length / 20, v.op.grave.length / 20,
    v.deckN[v.me] / 40, v.deckN[v.opp] / 40, v.summons[v.me], (myV - opV) / 4, openDamage(v) >= v.opLp ? 1 : 0, !v.my.mon.length && opAtk >= v.myLp ? 1 : 0, a ? (a.con === v.me ? 1 : -1) : 0, a ? a.atk / 3000 : 0, at ? Math.max(0, at.pos & POS.ATK ? at.atk : at.def) / 3000 : 0, oldSet / 3, v.js.known[v.opp].size / 5];
  const po = posterior(v, v.pool.decks); const p = DECK_NAMES.map((name) => po.cand.reduce((x, c) => x + (c.name === name ? c.p : 0), 0)); // was spielt der Gegner, was droht mir?
  return { t, n: n.concat(p.slice(0, 4), threats(v, po), p.slice(4)) };
}
/** Optionen: je Option { t, n }. heur = Faustregel-Logits (fliessen als eigener Summand ein, siehe net.js) */
export function optionFeatures(v) {
  const ix = cardIndex(v.pool); const p = v.prompt; const hint = p.hint.dc === 0 ? p.hint.di & 63 : 63; const src = ix.get(p.src) ?? 0; const last = v.chain[v.chain.length - 1];
  const lastI = last ? (ix.get(last.code) ?? 0) + (last.player === v.me ? 200 : 400) : 0; const ph = PH[v.phase] ?? 0; const mt = v.myTurn ? 1 : 0; const picked = p.multi?.picked.length ?? p.chosen?.length ?? 0;
  const a = v.card(v.attacker); const base = 24 + 24 * NC;
  return p.options.map((o) => {
    const code = v.code(o); const ci = ix.get(code) ?? 0; const c = o.cid === undefined ? null : v.card(o.cid); const pick = o.k === K.PICK || o.k === K.SUM; const mine = o.con === v.me ? 1 : 0;
    const t = [o.k, 24 + o.k * NC + ci, base + (h2(ph, o.k, mt) & 511), base + 512 + (h2(hint, mine, o.loc ?? 0, pick ? 1 : 0) & 511)];
    const x = (q) => t.push(base + 1024 + (q & 8191));
    x(h2(o.k, ci, src, hint)); // wofuer wird die Karte gewaehlt
    if (o.di !== undefined) x(h2(o.k, ci, o.di + 100, 1));
    if (o.v !== undefined) x(h2(o.k, src || ci, o.v + 1000, 2));
    if (p.type === ASK.CHAIN || p.type === ASK.EFFECTYN) x(h2(lastI, ci, o.k, 3)); // Antwort worauf
    if (pick || o.k === K.DONE) x(h2(src, picked, o.k, 4));
    if (o.k === K.SUM) for (const m of o.cards) t.push(24 + K.SUM * NC + (ix.get(m.code) ?? 0));
    if (c && c.loc & L.FIELD) x(h2(o.k, ci, c.pos, 5 + mine));
    const mon = c && c.type & TYPE.MONSTER && c.loc === L.MZONE;
    const n = [c ? Math.max(0, c.atk) / 3000 : 0, c ? Math.max(0, c.def) / 3000 : 0, c ? (c.loc & L.FIELD ? fieldValue(c) : handValue(c)) / 2 : 0, mine,
      o.k === K.ATTACK ? Math.max(-3, Math.min(3, bestAttack(v, c))) : 0, a && pick && c && !mine && mon ? Math.max(-3, Math.min(3, battleGain(v, a, c))) : 0,
      c?.up ? 0 : 1, o.k === K.SUM ? o.cards.length / 3 : 0, picked / 3, c?.off ? 1 : 0];
    return { t, n };
  });
}
