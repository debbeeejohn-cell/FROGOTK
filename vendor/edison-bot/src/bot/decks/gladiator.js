// Deckwissen Gladiatorbestien. Die beiden Hauptlinien (Vorgabe von Leope):
//   1. Prisma legt Bestiari in den Friedhof und heisst dann selbst so. Test Tiger tauscht Prisma gegen Darius, Darius holt Bestiari zurueck,
//      Kontaktfusion zu Gyzarus: zwei Karten des Gegners weg.
//   2. Gegnerfeld leer und Angriff moeglich: Test Tiger holt Secutor, der nach seinem Angriff zwei Bestien aus dem Deck ruft, danach Heraklinos.
// Rueckgabe undefined = allgemeine Regel aus heuristics.js gilt.
import { L, POS, PHASE, TYPE, K, ASK, HINT } from '../../engine/const.js';
import { fieldValue, handValue } from '../values.js';
import { Counts, isPriority } from './frogs.js';
export const G = {
  PRISMA: 89312388, STRATOS: 40044918, TIGER: 92373006, CAT: 14878871, GORZ: 44330098,
  BESTIARI: 41470137, DARIUS: 25924653, EQUESTE: 57731460, LAQUARI: 78868776, MURMILLO: 5975022, RETIARI: 612115, SAMNITE: 2619149, SECUTOR: 77642288,
  GYZARUS: 48156348, HERAKLINOS: 27346636, CHARIOT: 96216229, STUN: 59616123, COMPULSORY: 94192409, CALL: 97077563, SMASHING: 97169186, ROTA: 32807846
};
const BEASTS = new Set([G.BESTIARI, G.DARIUS, G.EQUESTE, G.LAQUARI, G.MURMILLO, G.RETIARI, G.SAMNITE, G.SECUTOR]);
const NEVER = -6;

export function prepare(v) {
  const f = v.gl = new Counts(v.my); const mon = v.my.mon.filter((c) => c.up);
  f.foes = v.op.mon.length + v.op.st.length; // Karten, die Gyzarus treffen koennte
  f.fight = v.myTurn && v.turn > 1 && v.phase === PHASE.MAIN1;
  f.beasts = mon.filter((c) => BEASTS.has(c.code) || c.code === G.GYZARUS || c.code === G.HERAKLINOS);
  f.tiger = !!f.h[G.TIGER] || mon.some((c) => c.code === G.TIGER);
  f.gyz = !!f.x[G.GYZARUS] && f.foes > 0;
  f.secutor = f.fight && !f.foes && !!f.d[G.SECUTOR]; // Linie 2
  f.secutorHere = f.fight && !f.foes && mon.some((c) => c.code === G.SECUTOR && c.pos & POS.ATK);
  f.darius = f.gyz && !!f.g[G.BESTIARI] && !!f.d[G.DARIUS]; // Linie 1
}
/** Nutzen einer Bestie, die jetzt durch die Wirkung einer anderen aus dem Deck kommt (Test Tiger oder Einwechseln nach dem Kampf) */
function tag(v, f, code) {
  const partner = f.beasts.length > (v.prompt.src === G.TIGER ? 1 : 0); const foe = v.op.mon.filter((c) => c.up).reduce((m, c) => Math.max(m, fieldValue(c)), 0); const grave = v.my.grave.some((c) => BEASTS.has(c.code) || c.code === G.CHARIOT);
  switch (code) {
    case G.SECUTOR: return f.secutor ? 9 : 0.5;
    case G.DARIUS: return f.darius ? 8 : v.my.grave.some((c) => BEASTS.has(c.code)) ? 3 : 1.5;
    case G.BESTIARI: return v.op.st.length ? 4 + (partner && f.gyz ? 2 : 0) : v.my.st.length ? NEVER : 0; // Pflichtwirkung: traefe sonst die eigene Karte
    case G.MURMILLO: return foe ? 1.5 + 2 * foe : NEVER;
    case G.EQUESTE: return grave ? 2.8 : 0.8;
    case G.LAQUARI: return 2.4;
    case G.RETIARI: return v.op.grave.length ? 1.2 : 0;
    case G.SAMNITE: return 1;
    default: return undefined;
  }
}
/** Lohnt es sich, Test Tiger jetzt einzusetzen? (Angeboten wird er nur mit offener Bestie; ein umbenannter Prisma steht in der View als Prisma) */
function tiger(v, f) {
  if (f.darius || f.secutor) return 8;
  if (!v.main) return NEVER;
  const best = Math.max(...Object.keys(f.d).map((c) => tag(v, f, +c) ?? 0));
  return best > 3.5 ? 2.5 : -2; // sonst fuer eine der beiden Linien aufheben
}
/** Kontaktfusionen, Beschwoerungen und Zuendeffekte (auch in der Prioritaetsfrage) */
function act(v, o, f) {
  switch (o.code) {
    case G.PRISMA: return f.d[G.BESTIARI] || f.d[G.LAQUARI] && !f.g[G.BESTIARI] ? 8 : -1;
    case G.TIGER: return tiger(v, f);
    case G.CAT: return f.d[G.SAMNITE] && f.d[G.TIGER] ? 7 : -2;
    default: return undefined;
  }
}
function idle(v, o, f) {
  const c = v.card(o.cid);
  if (o.k === K.ACTIVATE) {
    if (o.code === G.ROTA) return f.d[G.STRATOS] || f.d[G.PRISMA] ? 6 : -1;
    if (o.code === G.SMASHING) return v.op.mon.some((m) => m.up) ? 2.2 : NEVER;
    return act(v, o, f);
  }
  if (o.k === K.SPSUMMON) {
    if (o.code === G.GYZARUS) return f.foes ? 8 : -2;
    if (o.code === G.HERAKLINOS) return f.foes > 1 && f.gyz && f.beasts.some((b) => b.code === G.BESTIARI) ? 3 : 5;
    return o.code === G.TIGER ? tiger(v, f) : undefined;
  }
  if (o.k === K.SUMMON) {
    const beast = f.beasts.length > 0;
    if (o.code === G.PRISMA) return f.d[G.BESTIARI] ? 6 : 2;
    if (o.code === G.STRATOS) return f.h[G.PRISMA] ? 4.5 : f.d[G.PRISMA] ? 5.5 : 3;
    if (o.code === G.CAT) return f.d[G.SAMNITE] && f.d[G.TIGER] ? 5 : -2;
    if (o.code === G.TIGER || o.code === G.GORZ) return NEVER;
    if (BEASTS.has(o.code)) return f.tiger && !beast ? 3.6 : o.code === G.SECUTOR ? -1 : undefined;
  }
  if (o.k === K.BATTLE && f.beasts.some((b) => b.code === G.SECUTOR && b.pos & POS.UP_ATK) && !v.op.mon.length) return 5;
  if (o.k === K.REPOS && c?.code === G.SECUTOR && c.pos & POS.ATK && f.fight) return -4;
  return undefined;
}
function pick(v, o, f) {
  if (o.k !== K.PICK) return undefined;
  const { src } = v.prompt; const h = v.prompt.hint.dc === 0 ? v.prompt.hint.di : -1; const c = v.card(o.cid); const mine = o.con === v.me;
  if (h === HINT.SPSUMMON && o.loc === L.DECK) {
    if (src === G.CAT) return o.code === G.SAMNITE ? (v.prompt.options.some((x) => x.code === G.TIGER) && !v.prompt.multi?.picked.length ? 5 : 1) : o.code === G.TIGER ? 4 : 0;
    if (src === G.SECUTOR) return o.code === G.LAQUARI && f.x[G.HERAKLINOS] ? 7 : tag(v, f, o.code); // Laquari macht Heraklinos moeglich
    return tag(v, f, o.code);
  }
  if (h === HINT.SPSUMMON && o.loc === L.GRAVE) return o.code === G.BESTIARI ? (f.gyz ? 9 : 3) : o.code === G.LAQUARI ? 2.5 : o.code === G.GYZARUS || o.code === G.HERAKLINOS ? 6 : 1;
  switch (src) {
    case G.PRISMA: return o.loc === L.EXTRA ? (o.code === G.GYZARUS ? (f.d[G.BESTIARI] ? 8 : 0) : o.code === G.HERAKLINOS ? 4 : -2) : o.code === G.BESTIARI ? 8 : 2;
    case G.TIGER: return !mine ? undefined : c?.c?.code === G.PRISMA ? 8 : c?.off ? 5 : c?.type & TYPE.FUSION ? -3 : 3 - fieldValue(c);
    case G.STRATOS: return o.code === G.PRISMA ? 8 : undefined;
    case G.ROTA: return o.code === G.STRATOS ? 8 : o.code === G.PRISMA ? 6 : undefined;
    case G.EQUESTE: return o.code === G.CHARIOT ? 4 : o.code === G.BESTIARI ? 3 : o.code === G.DARIUS ? 2 : 1;
    default: return undefined;
  }
}
function chain(v, o, f) {
  if (o.k === K.PASS) return 0;
  if (isPriority(v)) { const r = act(v, o, f); if (r !== undefined) return r; }
  const last = v.chain[v.chain.length - 1]; const foe = last && last.player !== v.me; const a = v.card(v.attacker); const hit = a && a.con !== v.me;
  switch (o.code) {
    case G.GYZARUS: return v.battle ? (f.foes ? 1.5 : 1) : f.foes ? 7 : NEVER;
    case G.DARIUS: return v.battle ? 2 : 5;
    case G.STRATOS: return 5;
    case G.CHARIOT: return foe ? 3 : -9;
    case G.HERAKLINOS: return foe ? 2 + 1.5 * (handValue(v.pool.get(last.code)) - 1.2) : -9;
    case G.STUN: return foe && v.pool.get(last.code)?.type & TYPE.TRAP ? 2.5 : v.myTurn && v.main && !last && v.op.st.length > 1 && f.tiger && f.beasts.length ? 1.5 : -2.5;
    case G.COMPULSORY: return !v.op.mon.length ? NEVER : v.op.mon.some((m) => m.type & (TYPE.FUSION | TYPE.SYNCHRO)) ? 2 : hit ? 1 : v.myTurn ? -0.5 : -1;
    case G.CALL: return v.myTurn && f.gyz && f.g[G.BESTIARI] && f.beasts.length ? 3 : v.phase === PHASE.END && !v.myTurn && v.my.grave.some((c) => c.type & TYPE.MONSTER) ? 1.5 : -1.5;
    default: return undefined;
  }
}
export function rate(v, o) {
  const f = v.gl; const p = v.prompt;
  switch (p.type) {
    case ASK.IDLECMD: return idle(v, o, f);
    case ASK.CARD: case ASK.TRIBUTE: case ASK.UNSELECT: return pick(v, o, f);
    case ASK.CHAIN: return chain(v, o, f);
    case ASK.EFFECTYN: return o.k === K.YES ? chain(v, { ...o, k: K.CHAIN, code: p.src || o.code }, f) : 0;
    case ASK.OPTION: return p.src === G.STRATOS ? (o.v === 0 && f.beasts.length && v.op.st.length > 1 ? 2 : 0) : undefined;
    case ASK.POSITION: return o.code === G.SECUTOR ? (o.v === POS.UP_ATK) === f.fight ? 3 : 0 : undefined;
    default: return undefined;
  }
}
/**
 * Leopes Linien sind Pflicht, nicht nur Neigung: Nummern der Optionen, unter denen die Suche waehlen darf, null = freie Wahl. Braucht prepare(v).
 * Vor Prismas Beschwoerung darf der Bot noch Zauber und Fallen spielen, aber keine andere Normalbeschwoerung machen und den Zug nicht beenden.
 */
export function plan(v) {
  const f = v.gl; const { type, src, options } = v.prompt; const line = f.darius || f.secutor;
  const only = (t) => { const r = options.flatMap((o, i) => (t(o) ? [i] : [])); return r.length ? r : null; };
  const dump = f.d[G.BESTIARI] && f.x[G.GYZARUS]; const has = (c) => f.beasts.some((b) => b.code === c);
  if (type === ASK.CHAIN) return isPriority(v) ? (dump && only((o) => o.code === G.PRISMA)) || (line && only((o) => o.code === G.TIGER)) || null : null;
  if (type !== ASK.IDLECMD) {
    if (!(src === G.PRISMA || src === G.TIGER && line || src === G.DARIUS && f.gyz && f.g[G.BESTIARI])) return null;
    const x = options.map((o) => rate(v, o) ?? 0); return [x.indexOf(Math.max(...x))];
  }
  const hit = f.fight && !v.op.mon.length ? v.my.mon.reduce((s, c) => s + (c.pos & POS.UP_ATK ? c.atk : 0), 0) : 0;
  if (hit >= v.opLp) return null; // Angreifen gewinnt sofort
  return (dump && only((o) => o.k === K.ACTIVATE && o.code === G.PRISMA))
    || (f.foes && has(G.DARIUS) && has(G.BESTIARI) && only((o) => o.k === K.SPSUMMON && o.code === G.GYZARUS))
    || (line && only((o) => (o.k === K.SPSUMMON || o.k === K.ACTIVATE) && o.code === G.TIGER))
    || (f.secutorHere && only((o) => o.k === K.BATTLE))
    || (dump && options.some((o) => o.k === K.SUMMON && o.code === G.PRISMA) && only((o) => ![K.MSET, K.BATTLE, K.END].includes(o.k) && (o.k !== K.SUMMON || o.code === G.PRISMA)))
    || null;
}
