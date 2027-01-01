// Faustregeln: bewertet jede Option der offenen Frage. Einheit = Logit (Abstand 2 = deutlich besser, 6 = praktisch sicher).
// Das ist nur der STARTPUNKT: das gelernte Netz korrigiert diese Werte, die Suche ueberprueft sie.
// Deckmodule (decks/*.js) duerfen einzelne Optionen ueberschreiben: rate(v, o, i) -> Zahl oder undefined (= allgemeine Regel).
import { L, POS, PHASE, TYPE, K, ASK, HINT } from '../engine/const.js';
import { handValue, graveValue, fieldValue } from './values.js';
import * as frogOtk from './decks/frogOtk.js';
import * as blackwing from './decks/blackwing.js';
import * as vayuTurbo from './decks/vayuTurbo.js';
import * as heroFrogs from './decks/heroFrogs.js';
import * as gladiator from './decks/gladiator.js';
export const DECKS = { frogOtk, blackwing, vayuTurbo, heroFrogs, gladiator };

const C = { CAIUS: 9748752, RAIZA: 73125233, DUPE: 46239604, SUBST: 20663556, BTH: 29401950, SOLEMN: 41420027, OPPR: 93016201, FADER: 19665973, GORZ: 44330098, FIEND: 47084486 };

/** Kampfergebnis aus Sicht des Angreifers in Kartenwerten + Schaden (1000 LP ~ 0.35, toedlich = 50) */
export function battleGain(v, a, t) {
  const dmg = (n) => (n >= v.opLp ? 50 : n / 2900);
  if (!t) return dmg(a.atk);
  if (!t.up) return a.atk >= 1900 ? 0.6 : a.atk >= 1500 ? 0.1 : -0.4;
  const mine = fieldValue(a); const its = fieldValue(t);
  const frogWall = v.mon2Subst; const safe = (x) => frogWall && x.c?.sets.includes(18);
  if (t.pos & POS.UP_ATK) {
    if (a.atk > t.atk) return (safe(t) ? 0 : its) + dmg(a.atk - t.atk);
    if (a.atk === t.atk) return a.atk ? (safe(t) ? 0 : its) - (safe(a) ? 0 : mine) : -0.5;
    return -(safe(a) ? 0 : mine) - (t.atk - a.atk) / 2900 - (t.atk - a.atk >= v.myLp ? 50 : 0);
  }
  if (a.atk > t.def) return safe(t) ? -0.1 : its;
  return a.atk === t.def ? -0.2 : -0.2 - (t.def - a.atk) / 2900 - (t.def - a.atk >= v.myLp ? 50 : 0);
}
/** Erlaubte Angriffsziele: ein Dupe Frog lenkt alles auf sich, zwei sperren jeden Angriff (null) */
const targets = (v) => { const d = v.op.mon.filter((t) => t.up && !t.off && t.code === C.DUPE); return d.length > 1 ? null : d.length ? d : v.op.mon; };
export function bestAttack(v, a) {
  const ts = targets(v); if (!ts) return -9; if (!ts.length) return battleGain(v, a, null);
  let b = -9; for (const t of ts) b = Math.max(b, battleGain(v, a, t)); return b;
}
/** Summe der Angriffskraft, die gerade durchkaeme (leeres Gegnerfeld) */
export const openDamage = (v) => (v.op.mon.length ? 0 : v.my.mon.reduce((s, c) => s + (c.pos & POS.UP_ATK ? Math.max(0, c.atk) : 0), 0));

function rateIdle(v, o) {
  const c = v.card(o.cid); const code = o.code; const m1 = v.phase === PHASE.MAIN1;
  switch (o.k) {
    case K.SUMMON: {
      const lv = c.lvl; const trib = lv >= 7 ? 2 : lv >= 5 ? 1 : 0;
      if (code === C.FADER || code === C.GORZ || code === C.FIEND && !v.op.mon.length && !v.my.mon.length) return -4;
      if (trib && code !== 75498415) {
        const cheap = v.my.mon.map(fieldValue).sort((x, y) => x - y).slice(0, trib).reduce((s, x) => s + x, 0);
        return (code === C.CAIUS || code === C.RAIZA ? (v.op.mon.length + v.op.st.length ? 2.5 : -2.5) : 0.5) - cheap;
      }
      const wall = v.op.mon.some((t) => t.up && Math.max(t.atk, 0) > c.atk);
      return 1 + fieldValue(c) * 0.6 - (wall ? 0.7 : 0);
    }
    case K.SPSUMMON: return o.loc === L.EXTRA ? 1.6 + fieldValue(c) * 0.4 : 1.8;
    case K.MSET: {
      if (code === C.FADER || code === C.GORZ) return -4;
      if (c.type & TYPE.FLIP) return 2.2;
      return c.def >= 1600 ? 1.2 : v.my.mon.length ? -1.5 : 0.3;
    }
    case K.SSET: {
      const set = v.my.st.filter((s) => !s.up).length;
      if (c.type & TYPE.TRAP) return m1 && !v.op.mon.length && v.my.mon.length ? 0.3 : 1.5 - set * 0.8;
      return c.type & TYPE.QUICK ? -0.5 - set * 0.5 : -4;
    }
    case K.REPOS: {
      if (!c.up) return c.type & TYPE.FLIP ? 1.8 : bestAttack(v, { ...c, atk: c.c.atk, pos: POS.UP_ATK }) > 0.3 ? 0.6 : -1.5;
      const threat = Math.max(0, ...v.op.mon.map((t) => (t.up ? t.atk : 0)));
      if (c.pos & POS.ATK) return c.attacked || v.phase === PHASE.MAIN2 || v.turn === 1 ? (threat > c.atk && c.def > c.atk ? 1.3 : -2) : (threat > c.atk && bestAttack(v, c) <= 0 ? 0.5 : -2.5);
      return m1 && (bestAttack(v, c) > 0.2) ? 1.5 : -2;
    }
    case K.ACTIVATE: return code === 19613556 ? (v.op.st.length - v.my.st.length > 1 ? 2.5 : -2) : c.type & TYPE.TRAP ? -3 : 1.7;
    case K.BATTLE: {
      const g = Math.max(-1, ...v.my.mon.filter((x) => x.pos & POS.UP_ATK).map((x) => bestAttack(v, x)));
      return openDamage(v) >= v.opLp ? 6 : g > 0 ? 0.9 : -3;
    }
    case K.END: return 0;
    default: return 0;
  }
}
function rateBattle(v, o) {
  if (o.k === K.ATTACK) { const g = bestAttack(v, v.card(o.cid)); return g > 0 ? 1 + Math.min(4, g) : -4 + g; }
  if (o.k === K.ACTIVATE) return 0.5;
  return o.k === K.MAIN2 ? 0.2 : -0.5;
}
/** Kettenantworten: allgemeine Regel fuer Fallen und Schnellzauber */
function rateChain(v, o) {
  if (o.k === K.PASS) return 0;
  const last = v.chain[v.chain.length - 1]; if ((o.code === C.OPPR || o.code === C.SOLEMN || o.code === 44508094) && (last ? last.player === v.me : v.myTurn)) return -9; // nie sich selbst negieren
  const foeMon = v.op.mon.filter((m) => m.up); const big = foeMon.reduce((b, m) => Math.max(b, fieldValue(m)), 0);
  switch (o.code) {
    case C.BTH: return 1 + big; // trifft die gerade beschworenen
    case 70342110: { const a = v.card(v.attacker); return a && a.con !== v.me ? fieldValue(a) * 1.6 - 0.8 : -3; } // D-Prison
    case 44095762: return -0.5 + foeMon.filter((m) => m.pos & POS.UP_ATK).reduce((s, m) => s + fieldValue(m), 0);
    case 53582587: return foeMon.reduce((s, m) => s + fieldValue(m), 0) + v.op.mon.filter((m) => !m.up).length * 0.8 - 1.2 * v.my.mon.reduce((s, m) => s + fieldValue(m), 0) - 0.4; // Torrential
    case C.SOLEMN: return last && last.player !== v.me ? (handValue(v.pool.get(last.code)) - 1.3) * 3 - 0.5 : big * 1.2 - 2.4;
    case C.OPPR: return last && last.player === v.me ? -6 : 1.2;
    case 5318639: case 60082869: return v.op.st.length ? (v.myTurn ? -0.5 : v.phase === PHASE.END ? 1.5 : -0.7) : -5;
    case 14087893: { const a = v.card(v.attacker); return a && a.con !== v.me ? 1.2 : -1.5; }
    case 64697231: return 2.5; // Dustshoot
    case 53567095: return last && last.player !== v.me ? 1 : v.phase === PHASE.END ? 0.4 : -1; // Icarus
    case 30461781: return v.phase === PHASE.END && !v.myTurn || last && last.player !== v.me ? 1.5 : -1;
    case 35027493: return 1 + (v.op.hand.length - 2) * 0.4;
    case 4178474: return v.myTurn ? -1.5 : v.phase === PHASE.END ? 1.5 : big > 1.8 ? 0.8 : -0.8;
    case 85215458: return rateKalut(v);
    case C.GORZ: return 3.5; case C.FADER: return 1.8;
    case 34717238: case 58120309: return 2.5;
    default: return o.k === K.CHAIN && (v.pool.get(o.code)?.type & TYPE.MONSTER) ? 2 : -0.5;
  }
}
function rateKalut(v) {
  const a = v.card(v.attacker); const t = v.card(v.attackTarget); if (!a) return -5;
  const mine = a.con === v.me ? a : t; const foe = a.con === v.me ? t : a; if (!mine || !(mine.pos & POS.ATK)) return -5;
  if (!foe) return mine.atk + 1400 >= v.opLp && mine.atk < v.opLp ? 6 : -3;
  if (!foe.up || !(foe.pos & POS.ATK)) { const d = foe.up ? foe.def : 1000; return a.con === v.me && mine.atk <= d && mine.atk + 1400 > d ? 1.5 : -4; }
  if (mine.atk > foe.atk) return -5;
  return mine.atk + 1400 > foe.atk ? 3 : -4;
}
/** Auswahl einer Karte. Vorzeichen haengt davon ab, was mit ihr geschieht (Hinweistext der Skripte). */
function ratePick(v, o) {
  if (o.k === K.DONE) return 0; if (o.k === K.CANCEL) return -4;
  const h = v.prompt.hint.dc === 0 ? v.prompt.hint.di : -1; const c = v.card(o.cid) ?? { code: v.code(o), c: v.pool.get(v.code(o)) ?? null, loc: o.loc, con: o.con, up: true, type: 0, atk: 0 };
  const mine = o.con === v.me; const onField = o.loc & L.FIELD; const worth = onField ? fieldValue(c) : o.loc === L.GRAVE ? graveValue(c) + 0.3 : handValue(c);
  const scale = 1.8;
  switch (h) {
    case HINT.RELEASE: case HINT.TRIBUTE: return -scale * worth + (mine ? 0 : 3);
    case HINT.DISCARD: return -scale * (handValue(c) - graveValue(c));
    case HINT.TOGRAVE: return o.loc === L.HAND ? -scale * (handValue(c) - graveValue(c)) : o.loc === L.DECK ? scale * (graveValue(c) - 0.3 * handValue(c)) : mine ? -scale * worth : scale * worth;
    case HINT.DESTROY: case HINT.REMOVE: case HINT.CONTROL: case HINT.FACEDOWN: return mine && h !== HINT.CONTROL ? -scale * worth - (onField ? 2 : 0) : scale * worth;
    case HINT.RTOHAND: return mine ? (onField ? 0.5 - worth : handValue(c)) : scale * worth + (c.type & (TYPE.SYNCHRO | TYPE.FUSION) ? 1.5 : 0);
    case HINT.TODECK: return mine ? -scale * (handValue(c) + graveValue(c) * (o.loc === L.GRAVE ? 1 : 0)) : scale * worth + (c.type & (TYPE.SYNCHRO | TYPE.FUSION) ? 1 : 0);
    case HINT.ATOHAND: case HINT.SUMMON: case HINT.SPSUMMON: case HINT.EQUIP: return scale * (h === HINT.ATOHAND ? handValue(c) : c.c ? fieldValue({ ...c, off: false, up: true, atk: c.c.atk }) : 1);
    case HINT.SMATERIAL: case HINT.FMATERIAL: return -worth;
    case HINT.ATTACKTARGET: { const a = v.card(v.attacker); return a ? 2 * Math.max(-5, Math.min(5, battleGain(v, a, c))) : 0; }
    default: return mine ? -0.5 * worth : worth;
  }
}

function general(v, o) {
  const p = v.prompt;
  switch (p.type) {
    case ASK.IDLECMD: return rateIdle(v, o);
    case ASK.BATTLECMD: return rateBattle(v, o);
    case ASK.CHAIN: return rateChain(v, o);
    case ASK.EFFECTYN: case ASK.YESNO: return o.k === K.YES ? 2 : 0;
    case ASK.POSITION: {
      const c = v.pool.get(o.code); const threat = Math.max(0, ...v.op.mon.map((t) => (t.up ? t.atk : 0)));
      if (o.v === POS.UP_ATK) return c.atk >= 1700 || (v.myTurn && v.phase === PHASE.MAIN1 && v.turn > 1 && c.atk > threat && c.atk >= 1000) ? 2 : 0;
      return o.v === POS.UP_DEF ? 1 : 0.5;
    }
    case ASK.CARD: case ASK.TRIBUTE: case ASK.UNSELECT: return ratePick(v, o);
    case ASK.SUM: return -(o.cards ?? []).reduce((s, c) => s + fieldValue(v.card(c.cid) ?? c), 0);
    case ASK.NUMBER: return o.v;
    default: return 0;
  }
}

/** Logits aller Optionen. deck = Name des eigenen Decks (Schluessel in DECKS). */
export function heuristic(v, deck) {
  const mod = DECKS[deck]; v.mon2Subst ??= v.my.mon.concat(v.op.mon).some((c) => c.code === C.SUBST && c.up && !c.off);
  mod?.prepare?.(v);
  const must = mod?.plan?.(v); // vorgeschriebene Zuege gelten auch im Bauchgefuehl, also in Training und Vorausrechnen
  return v.prompt.options.map((o, i) => { const r = mod?.rate(v, o, i) ?? general(v, o); return must && !must.includes(i) ? r - 30 : r; });
}
/** Vom Deck vorgeschriebene Zuege: erlaubte Optionsnummern oder null (freie Wahl) */
export function plan(v, deck) { const m = DECKS[deck]; if (!m?.plan) return null; m.prepare(v); return m.plan(v); }
export function softmaxPick(logits, rng, temp = 1) {
  let m = -Infinity; for (const x of logits) if (x > m) m = x;
  if (temp <= 0) return logits.indexOf(m);
  let s = 0; const e = logits.map((x) => { const w = Math.exp((x - m) / temp); s += w; return w; });
  let r = rng.float() * s; for (let i = 0; i < e.length; i++) if ((r -= e[i]) <= 0) return i;
  return e.length - 1;
}
export const argmax = (a) => { let b = 0; for (let i = 1; i < a.length; i++) if (a[i] > a[b]) b = i; return b; };
