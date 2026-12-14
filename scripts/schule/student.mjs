// Der Schüler: ein Bot ohne Yu-Gi-Oh!-Wissen. Er sieht nur, was ein Spieler sehen darf (eigene Hand, offene Karten, Anzahlen,
// LP, Phase), als undurchsichtige Merkmale (Kartennummern, Zahlen in Stufen), und die legalen Antworten der Engine.
// Er kennt keine Kartennamen, keine Regeln und keine Faustregeln. Alles, was er weiß, steht in seinen Gewichten.
// Modell: lineare Bewertung jeder legalen Antwort über gehashte Merkmalspaare (Antwort × Lage), Softmax, Adagrad.
// ponytail: linear mit Feature-Hashing; ein kleines Netz erst, wenn das Lineare messbar sättigt.
import { OcgLocation as L, OcgPosition as P, OcgMessageType as M, OcgResponseType as R, SelectIdleCMDAction as IDLE, SelectBattleCMDAction as BATTLE } from '../../vendor/ocgcore/index.js';

export const BITS = 18; const SIZE = 1 << BITS;
const LOC = { [L.HAND]: 'hand', [L.MZONE]: 'mz', [L.SZONE]: 'st', [L.GRAVE]: 'gy', [L.REMOVED]: 'ban', [L.DECK]: 'deck', [L.EXTRA]: 'extra' };
const step = (x, by, max) => Math.min(max, Math.max(0, Math.floor(x / by)));

/** FNV-1a über einen String → Index ins Gewichtsfeld. */
function hash(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i += 1) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0) & (SIZE - 1);
}

/**
 * Lage-Merkmale aus Sicht von `seat`. Sichtgrenze: vom Gegner nur offene Karten und Anzahlen.
 * Verdeckte Gegnerkarten sind nur „verdeckt“, die Gegnerhand nur eine Zahl.
 */
export function observe(g, seat) {
  const v = g.view(); const me = v[seat]; const foe = v[1 - seat];
  const up = (c) => c && !(c.position & P.FACEDOWN);
  const atkMax = (side) => Math.max(0, ...side.mz.filter(up).map((c) => c.attack));
  const tok = [
    'b', `ph:${g.phase}`, `zug:${g.active === seat ? 'mein' : 'fremd'}`, `t:${Math.min(g.turn, 8)}`,
    `lp:${step(g.lp[seat], 1000, 8)}`, `olp:${step(g.lp[1 - seat], 1000, 8)}`, `lpd:${step(g.lp[seat] - g.lp[1 - seat] + 8000, 2000, 8)}`,
    `h:${Math.min(me.hand.length, 7)}`, `oh:${Math.min(foe.hand.length, 7)}`,
    `m:${me.mz.filter(Boolean).length}`, `om:${foe.mz.filter(Boolean).length}`, `ov:${foe.mz.filter((c) => c && !up(c)).length}`,
    `s:${me.st.filter(Boolean).length}`, `os:${foe.st.filter(Boolean).length}`,
    `ma:${step(atkMax(me), 500, 7)}`, `oa:${step(atkMax(foe), 500, 7)}`,
    `k:${g.chainBy == null ? '-' : g.chainBy === seat ? 'ich' : 'er'}`
  ];
  me.hand.forEach((c) => tok.push(`hc:${c.code}`));
  me.mz.forEach((c) => c && tok.push(`fc:${c.code}`));
  foe.mz.forEach((c) => up(c) && tok.push(`oc:${c.code}`));
  return tok;
}

/** Merkmale einer Karte in einer Antwort: Besitzer, Ort, Nummer, ATK-Stufe (fremde verdeckte Karten nur mit Ort). */
function cardTok(c, seat, table) {
  if (!c) return [];
  const mine = c.controller === seat;
  const where = `${mine ? 'mein' : 'fremd'}:${LOC[c.location] ?? c.location}`;
  const hidden = !mine && (c.location & (L.HAND | L.DECK) || (c.location & (L.MZONE | L.SZONE) && c.position !== undefined && c.position & P.FACEDOWN));
  if (hidden) return [where];
  const atk = table.data.get(c.code)?.attack ?? 0;
  return [where, `${where}:${c.code}`, `c:${c.code}`, `a:${step(atk, 500, 7)}`];
}

/**
 * Alle legalen Antworten auf eine Engine-Frage: { multi, list: [{ resp, tok }] }. multi = mehrere Karten wählen (count Stück).
 * null = Fragetyp, den der Schüler nicht selbst beantwortet (Summen, Ansagen): dann die mechanische Standardantwort.
 */
export function choices(m, seat, table) {
  const out = [];
  const add = (resp, kind, card) => out.push({ resp, tok: [kind, ...cardTok(card, seat, table).map((t) => `${kind}|${t}`)] });
  switch (m.type) {
    case M.SELECT_IDLECMD:
      [['summons', IDLE.SELECT_SUMMON], ['special_summons', IDLE.SELECT_SPECIAL_SUMMON], ['pos_changes', IDLE.SELECT_POS_CHANGE],
        ['monster_sets', IDLE.SELECT_MONSTER_SET], ['spell_sets', IDLE.SELECT_SPELL_SET], ['activates', IDLE.SELECT_ACTIVATE]]
        .forEach(([field, action]) => m[field].forEach((c, index) => add({ type: R.SELECT_IDLECMD, action, index }, `idle:${field}`, c)));
      if (m.to_bp) add({ type: R.SELECT_IDLECMD, action: IDLE.TO_BP, index: null }, 'idle:bp');
      if (m.to_ep) add({ type: R.SELECT_IDLECMD, action: IDLE.TO_EP, index: null }, 'idle:ep');
      return { multi: false, list: out };
    case M.SELECT_BATTLECMD:
      m.attacks.forEach((c, index) => add({ type: R.SELECT_BATTLECMD, action: BATTLE.SELECT_BATTLE, index }, c.can_direct ? 'bat:direkt' : 'bat:angriff', c));
      m.chains.forEach((c, index) => add({ type: R.SELECT_BATTLECMD, action: BATTLE.SELECT_CHAIN, index }, 'bat:effekt', c));
      if (m.to_m2) add({ type: R.SELECT_BATTLECMD, action: BATTLE.TO_M2, index: null }, 'bat:m2');
      if (m.to_ep) add({ type: R.SELECT_BATTLECMD, action: BATTLE.TO_EP, index: null }, 'bat:ep');
      return { multi: false, list: out };
    case M.SELECT_CHAIN:
      m.selects.forEach((c, index) => add({ type: R.SELECT_CHAIN, index }, 'kette:ja', c));
      if (!m.forced) add({ type: R.SELECT_CHAIN, index: null }, 'kette:nein');
      return { multi: false, list: out };
    case M.SELECT_EFFECTYN: case M.SELECT_YESNO: {
      const type = m.type === M.SELECT_EFFECTYN ? R.SELECT_EFFECTYN : R.SELECT_YESNO;
      const what = `jn:${m.code ?? m.description}`;
      add({ type, yes: true }, `${what}:ja`); add({ type, yes: false }, `${what}:nein`);
      return { multi: false, list: out };
    }
    case M.SELECT_OPTION:
      m.options.forEach((o, index) => add({ type: R.SELECT_OPTION, index }, `opt:${o}`));
      return { multi: false, list: out };
    case M.SELECT_POSITION:
      for (const b of [1, 2, 4, 8]) if (m.positions & b) add({ type: R.SELECT_POSITION, position: b }, `pos:${b}`);
      return { multi: false, list: out };
    case M.SELECT_CARD: case M.SELECT_TRIBUTE: {
      const type = m.type === M.SELECT_CARD ? R.SELECT_CARD : R.SELECT_TRIBUTE;
      m.selects.forEach((c, index) => add(index, type === R.SELECT_CARD ? 'wahl' : 'tribut', c));
      const count = Math.min(Math.max(m.min, 1), m.selects.length);
      if (count === 1) return { multi: false, list: out.map((x) => ({ ...x, resp: { type, indicies: [x.resp] } })) };
      return { multi: true, type, count, list: out };
    }
    default: return null;
  }
}

/** Gleiche Antwort? (Engine-Antworten sind kleine Objekte; BigInt als Text.) */
const text = (x) => JSON.stringify(x, (k, v) => (typeof v === 'bigint' ? String(v) : v));
export const same = (a, b) => text(a) === text(b);

export class Student {
  constructor() { this.w = new Float32Array(SIZE); this.g2 = new Float32Array(SIZE); this.lr = 0.1; this.seen = 0; }

  /** Merkmalsindizes einer Antwort in einer Lage: jedes Antwort-Merkmal mal jedes Lage-Merkmal. */
  feats(ctx, tok) { const out = []; for (const a of tok) for (const c of ctx) out.push(hash(`${a}#${c}`)); return out; }

  /** Bewertet alle Antworten einer Frage: list mit f (Merkmale) und p (Wahrscheinlichkeit, Softmax). */
  look(ctx, list) {
    const scored = list.map((x) => ({ ...x, f: this.feats(ctx, x.tok) }));
    const s = scored.map((x) => x.f.reduce((sum, i) => sum + this.w[i], 0));
    const top = Math.max(...s); const e = s.map((x) => Math.exp(x - top)); const z = e.reduce((a, b) => a + b, 0);
    return scored.map((x, i) => ({ ...x, p: e[i] / z }));
  }

  /** Lernschritt: Kreuzentropie gegen eine Zielverteilung target[i] (Summe 1), Adagrad. weight = Gewicht der Lektion. */
  learn(scored, target, weight = 1) {
    this.seen += 1;
    scored.forEach((x, i) => {
      const grad = (x.p - target[i]) * weight;
      if (!grad) return;
      for (const k of x.f) { this.g2[k] += grad * grad; this.w[k] -= (this.lr * grad) / Math.sqrt(this.g2[k] + 1e-8); }
    });
  }

  /** Antwort wählen: temp 0 = wahrscheinlichste, sonst Zufall nach Wahrscheinlichkeit (zum Ausprobieren). */
  pick(scored, rand = Math.random, temp = 0) {
    if (!temp) return scored.reduce((a, b) => (b.p > a.p ? b : a));
    let r = rand();
    return scored.find((x) => (r -= x.p) <= 0) ?? scored.at(-1);
  }

  /** Gespeichert werden nur Gewichte ab 0,001 (gerundet) samt Adagrad-Summe, als [Index, Gewicht, Summe]. */
  toJSON() {
    const w = [];
    this.w.forEach((x, i) => { if (Math.abs(x) >= 1e-3) w.push([i, Math.round(x * 1e3) / 1e3, Number(this.g2[i].toPrecision(3))]); });
    return { bits: BITS, seen: this.seen, w };
  }

  static from(json) {
    const s = new Student(); if (!json) return s;
    if (json.bits !== BITS) throw new Error('Schüler-Gewichte passen nicht zu BITS');
    for (const [i, x, g2] of json.w) { s.w[i] = x; s.g2[i] = g2; }
    s.seen = json.seen ?? 0; return s;
  }
}
