// Deckwissen Hero Frogs: Treeborn Frog als Dauertribut fuer Caius/Raiza, Dupe Frog als Mauer, Miracle Fusion -> Absolute Zero.
// rate() ueberschreibt nur, was die allgemeinen Regeln falsch einschaetzen.
import { F, FROGS, L, POS, K, ASK, PHASE, Counts, threat, isPriority } from './frogs.js';
import { HINT, TYPE, ATTR } from '../../engine/const.js';
import { fieldValue } from '../values.js';

const NO = -4; const MONARCH = new Set([F.CAIUS, F.RAIZA]); const HERO = new Set([F.STRATOS, F.ALIUS, F.OCEAN, F.ZERO]);
const isWater = (c) => c.c?.attr === ATTR.WATER;
/** Wie gern opfern wir dieses eigene Monster (Tribut, Kosten)? */
function tribute(v, c) {
  if (c.own !== v.me) return 9; // geliehen: geht sonst zurueck
  switch (c.code) {
    case F.TREE: return 8; case F.UNI: return 6; case F.SWAP: return 5; case F.SUBST: return 2; case F.DUPE: return 2.5;
    case F.ZERO: return v.op.mon.length > 1 ? 7 : -3; // raeumt beim Verlassen das Gegnerfeld
    default: return c.type & TYPE.TOKEN ? 9 : 3 - 1.5 * fieldValue(c);
  }
}
/** Abwerfen oder aus dem Deck senden: je hoeher, desto lieber */
function junk(f, code) {
  switch (code) {
    case F.TREE: return f.g[F.TREE] ? 5 : 9; case F.UNI: return 6; case F.OCEAN: return 4; case F.ALIUS: return 3.2; case F.DUPE: return 3; case F.MIRACLE: return f.h[F.MIRACLE] > 1 ? 3.5 : 1;
    case F.SUBST: return f.h[F.SUBST] > 1 ? 4 : 2.2; case F.SWAP: return f.h[F.SWAP] > 1 ? 3.6 : 2; case F.SALVAGE: return 1.5; case F.JUNK: return 2.5;
    case F.CAIUS: case F.RAIZA: return (f.h[F.CAIUS] ?? 0) + (f.h[F.RAIZA] ?? 0) > 1 ? 2.4 : 0.2; case F.STRATOS: return 0.5; case F.GORZ: return 0.8;
    default: return 1.8;
  }
}
export function prepare(v) {
  const { my, op } = v; const f = (v.f = Object.assign(new Counts(my), { normal: v.summons[v.me] === 0 }));
  f.late = v.phase === PHASE.MAIN2 || v.turn === 1; f.stolen = my.mon.find((c) => c.own !== v.me && !(c.type & TYPE.TOKEN));
  f.monarch = f.normal && (f.h[F.CAIUS] || f.h[F.RAIZA]) ? 1 : 0; f.aims = op.mon.length + op.st.length;
  let best = -9; for (const c of my.mon) best = Math.max(best, tribute(v, c)); f.tribute = best; // bestes Tributmonster
  f.up = (code) => my.mon.some((c) => c.code === code && c.up); f.big = op.mon.reduce((m, c) => Math.max(m, c.up ? c.atk : 0), 0);
  const sub = my.mon.find((c) => c.code === F.SUBST && c.up && !c.off);
  // Substitoad: nur fuer die Mauer aus zwei Dupe Frogs, Tributmonster fuer den Monarchen aber behalten
  if (sub && f.d[F.DUPE]) f.toad = my.mon.find((c) => c !== sub && c.code !== F.DUPE && tribute(v, c) >= 5 && (c.own === v.me || f.late));
}
function rateIdle(v, o, f) {
  const c = v.card(o.cid); const n = v.op.mon.length;
  switch (o.k) {
    case K.SUMMON:
      if (MONARCH.has(o.code)) { // der Effekt ist Pflicht: ohne Ziel traefe er uns selbst
        if (!f.aims) return NO;
        return 0.6 + 0.35 * f.tribute + (n ? 0.8 : 0) - (o.code === F.RAIZA && f.h[F.CAIUS] && v.op.mon.some((t) => t.type & TYPE.SYNCHRO) ? -0.3 : 0);
      }
      if (o.code === F.STRATOS) return 2.8;
      if (o.code === F.JUNK) return v.my.grave.some((x) => x.lvl <= 2 && x.type & TYPE.MONSTER) ? 2.6 : 0.2;
      if (o.code === F.SUBST) return f.tribute >= 5 && f.d[F.DUPE] ? 1.6 : -1;
      if (FROGS.has(o.code) || o.code === F.GORZ) return v.op.mon.length || o.code !== F.SWAP ? -2 : 0.3;
      return undefined;
    case K.MSET: return MONARCH.has(o.code) || o.code === F.GORZ ? NO : o.code === F.DUPE ? 1.5 : o.code === F.SUBST ? 1 : v.my.mon.length ? -2 : o.code === F.UNI || o.code === F.SWAP ? 0.4 : HERO.has(o.code) ? 0.1 : -1;
    case K.SPSUMMON:
      if (o.code !== F.SWAP) return undefined;
      if (f.h[F.TREE] || f.d[F.TREE] && !f.g[F.TREE]) return 3.4;
      return f.monarch && f.aims && f.tribute < 5 ? 2.6 : v.my.mon.length ? -1 : 0.4;
    case K.SSET:
      if (o.code === F.BREAK) return v.my.hand.length > 1 ? 1.2 : -0.5;
      if (o.code === F.AOI) return f.tribute >= 5 || f.g[F.TREE] ? 0.8 : -0.5;
      if (o.code === F.DUSTSHOOT) return 2.5;
      if (o.code === F.ECON) return f.g[F.TREE] ? -1.5 : 0.4;
      return undefined;
    case K.ACTIVATE:
      switch (o.code) {
        case F.SWAP: // nimmt ein geliehenes Monster mit oder rettet sich selbst auf die Hand
          return f.stolen && f.late && !f.monarch ? 3 : f.late && !f.monarch && f.g[F.TREE] ? 0.8 : NO;
        case F.SUBST: return f.toad && !(f.monarch && f.aims) ? 2.4 : NO;
        case F.STORM: return v.op.st.length - v.my.st.length > 1 ? 3 : v.op.st.length > v.my.st.length && (f.monarch || f.up(F.ZERO) || f.h[F.MIRACLE]) ? 1.5 : -3;
        case F.CALL: case F.ROTA: return f.d[F.STRATOS] ? 3.5 : 1.6;
        case F.OFO: return f.h[F.TREE] || f.monarch && f.tribute < 5 ? 2.2 : f.h[F.UNI] ? 0.8 : -1;
        case F.SALVAGE: return f.h[F.SWAP] && v.my.hand.length > 4 ? -0.5 : 1.8;
        case F.BRAIN: return n && (f.monarch || f.up(F.SWAP) || f.up(F.SUBST) || n === 1 && f.big >= 1500 && v.turn > 1) ? 3.2 : -2;
        case F.SOULEX: return n && f.monarch ? 3.3 : NO;
        case F.ECON: return n && f.tribute >= 5 && f.monarch ? 3.1 : -2;
        case F.MIRACLE: return miracle(v, f);
        case F.BREAK: case F.AOI: return -2;
        default: return undefined;
      }
    case K.REPOS: if (c?.up && (FROGS.has(c.code) || c.code === F.SUBST) && !c.atkPos && !(v.opLp <= c.atk && !n)) return c.code === F.SWAP && !n && v.phase === PHASE.MAIN1 ? 1.2 : -3; return undefined;
    default: return undefined;
  }
}
/** Miracle Fusion lohnt, wenn Absolute Zero Schaden macht oder ein liegender Zero das Gegnerfeld mitnimmt */
function miracle(v, f) {
  const { grave } = v.my; const hero = grave.some((c) => HERO.has(c.code)); const water = grave.some((c) => isWater(c) && c.code !== F.TREE);
  if (f.up(F.ZERO)) return v.op.mon.length > 1 || v.op.mon.some((t) => t.up && t.atk > 2500) ? 3.4 : -1;
  if (!hero || !water) return f.late ? 0.6 : 0.4;
  return v.phase === PHASE.MAIN1 && v.turn > 1 ? 2.3 : 0.2;
}
function ratePick(v, o, f) {
  if (o.k === K.DONE) return 0; if (o.k === K.CANCEL) return v.prompt.hint.di === HINT.ATTACKTARGET ? -50 : NO;
  const { src } = v.prompt; const h = v.prompt.hint.dc === 0 ? v.prompt.hint.di : -1; const c = v.card(o.cid); const mine = o.con === v.me;
  switch (h) {
    case HINT.RELEASE: case HINT.TRIBUTE:
      if (!mine) return 10;
      return src === F.SUBST && f.toad ? (o.cid === f.toad.cid ? 9 : 0) : c ? tribute(v, c) : 0;
    case HINT.DISCARD: return junk(f, o.code);
    case HINT.TOGRAVE:
      if (o.loc === L.DECK) return o.code === F.TREE ? (f.g[F.TREE] ? 1 : 9) : o.code === F.SUBST && f.h[F.SALVAGE] ? 6 : o.code === F.UNI ? 5 : o.code === F.DUPE ? 2.5 : o.code === F.SUBST ? 4 : 1;
      return src === F.OFO ? junk(f, o.code) : mine ? -2 : undefined;
    case HINT.ATOHAND:
      if (src === F.SALVAGE) return o.code === F.SWAP ? 6 : o.code === F.SUBST ? 5 : o.code === F.DUPE ? 3 : o.code === F.UNI ? 3.5 : 1;
      if (src === F.DUPE) return o.code === F.SWAP ? 5 : o.code === F.TREE ? 3 : 2;
      if (src === F.STRATOS) return o.code === F.OCEAN ? (f.h[F.MIRACLE] || f.h[F.SWAP] ? 5 : 3) : 4;
      return o.code === F.STRATOS ? 8 : o.code === F.JUNK ? 4 : o.code === F.ALIUS ? 3.5 : undefined;
    case HINT.SPSUMMON:
      if (src === F.SUBST) return o.code === F.DUPE ? 9 : o.code === F.SWAP ? 4 : 1;
      if (src === F.OFO) return o.code === F.SUBST ? (f.monarch ? 3 : 5) : 4;
      if (src === F.JUNK) return o.code === F.DUPE ? 3.5 : o.code === F.SWAP ? 4 : o.code === F.UNI ? 3.8 : o.code === F.TREE ? (v.my.mon.some((x) => x.lvl === 2) ? 5 : 1) : 1.5;
      return undefined;
    case HINT.FMATERIAL: { // Friedhof vor Feld; Treeborn Frog zuletzt
      if (o.loc === L.MZONE) return o.code === F.ZERO ? (v.op.mon.length > 1 || f.big > 2500 ? 8 : -6) : c?.attacked ? 0 : -2;
      return o.code === F.ZERO ? 6 : o.code === F.UNI ? 5 : o.code === F.OCEAN ? 4.5 : o.code === F.ALIUS ? 4 : o.code === F.SWAP ? 3.5 : o.code === F.SUBST ? 3 : o.code === F.STRATOS ? 2.5 : o.code === F.DUPE ? 2 : 0;
    }
    case HINT.RTOHAND:
      if (src === F.SWAP) return f.stolen ? (o.cid === f.stolen.cid ? 9 : 0) : o.code === F.SWAP ? 4 : -1;
      if (src === F.OCEAN) return o.code === F.STRATOS ? 6 : o.code === F.ALIUS ? 3 : 1;
      return undefined;
    case HINT.CONTROL: case HINT.TARGET: return mine ? NO : 3 + threat(c ?? { up: false }) / 1000;
    default: return undefined;
  }
}
function rateChain(v, o, f) {
  if (o.k === K.PASS) return 0;
  const last = v.chain[v.chain.length - 1]; const foe = last && last.player !== v.me; const end = v.phase === PHASE.END && !v.myTurn;
  const big = v.op.mon.reduce((m, c) => Math.max(m, c.up ? fieldValue(c) : 0.6), 0); const fodder = v.my.hand.some((c) => junk(f, c.code) >= 3);
  switch (o.code) {
    case F.BREAK: return v.myTurn || !f.aims ? -3 : end ? 2.5 : big >= 1.6 ? (fodder ? 2 : 1) : -1.5;
    case F.AOI: return !v.op.hand.length || f.tribute < 5 ? -4 : v.myTurn ? -1 : 2;
    case F.ECON: { const a = v.card(v.attacker); return a && a.con !== v.me && v.op.mon.length ? 1.5 : foe && last.code === F.STORM ? 1 : -2; }
    default: return undefined;
  }
}
export function rate(v, o) {
  const { f, prompt } = v;
  switch (prompt.type) {
    case ASK.IDLECMD: return rateIdle(v, o, f);
    case ASK.CARD: case ASK.TRIBUTE: case ASK.UNSELECT: return ratePick(v, o, f);
    case ASK.CHAIN: return isPriority(v) && o.code === F.SUBST ? (f.toad && !(f.monarch && f.aims) ? 2.4 : -3) : isPriority(v) && o.code === F.SWAP ? -3 : rateChain(v, o, f);
    case ASK.OPTION: return prompt.src === F.ECON ? (v.myTurn ? o.v : -o.v) : prompt.src === F.STRATOS ? (o.v === 0 && prompt.options.length > 1 && v.op.st.length ? 2 : 0) : undefined;
    case ASK.POSITION: if (FROGS.has(o.code) || o.code === F.SUBST) return o.v === POS.UP_ATK ? (o.code === F.SWAP && !v.op.mon.length && f && !f.late && v.myTurn ? 2 : 0) : 1; return undefined;
    default: return undefined;
  }
}
