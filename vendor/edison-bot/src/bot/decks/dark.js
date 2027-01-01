// Gemeinsames Wissen der beiden DARK-Decks (Blackwing, Vayu Turbo): Kampfplan, Vayu, DAD, Synchros, Fallen.
// Einheit der Rueckgaben: Logit, 0 = "Zug beenden" / "passen". Deckmodule legen eigene Regeln davor (siehe blackwing.js).
import { L, POS, PHASE, TYPE, ATTR, STATUS, K, ASK, HINT } from '../../engine/const.js';
import { handValue, graveValue, fieldValue } from '../values.js';

export const N = {
  // Blackwing
  SIROCCO: 75498415, SHURA: 58820853, BORA: 49003716, KALUT: 85215458, GALE: 2009101, BLIZZARD: 22835145, VAYU: 72714392, WHIRLWIND: 91351370,
  // Vayu Turbo
  KNIGHT: 28985331, GREPHER: 14536035, TROOPER: 85087012, RYKO: 21502796, HAMSTER: 5220687, PLAGUE: 33420078, CAIUS: 9748752, SORCERER: 9596126, GORZ: 44330098, GARDNA: 4906301, DAD: 65192027,
  // Zauber
  ALLURE: 1475311, BRAIN: 87910978, HEAVY: 19613556, MST: 5318639, BOOK: 14087893, BURIAL: 48976825, CHARGE: 94886282, ROTA: 32807846,
  // Fallen
  BTH: 29401950, PRISON: 70342110, ICARUS: 53567095, YATA: 30461781, OPPR: 93016201, SOLEMN: 41420027, TORRENTIAL: 53582587, DUSTSHOOT: 64697231, DDV: 35027493, MIRROR: 44095762, RETURN: 27174286,
  // Extra-Deck
  BRIONAC: 50321796, GOYO: 7391448, STARDUST: 44508094, COLOSSAL: 23693634, BRD: 73580471, CATASTOR: 26593852, ANDROID: 43385557, SILVERWIND: 33236860, ARMED: 76913983, ARMOR: 69031175,
  THOUGHT: 70780151, DARKEND: 88643579, WURM: 27315304, FORTRESS: 79229522, ARMORY: 29071332,
  // Gegner
  SUBST: 20663556, ZERO: 40854197, DUPE: 46239604
};
const BW_SET = 0x33; const FROG_SET = 18; const WINGED = 0x200; const MACHINE = 0x20;
const NEVER = -12; // auch fuer CANCEL: Abbrechen fuehrt zur selben Frage zurueck (Endlosschleife)
const KALUT_ATK = 1400;

const PERMANENT = TYPE.CONTINUOUS | TYPE.EQUIP | TYPE.FIELD;
/** Feldwert; offene Einmalkarten loesen gerade auf und sind ohnehin weg */
export const worth = (c) => (c.loc === L.SZONE && c.up && !(c.type & PERMANENT) ? 0 : fieldValue(c));
export const isBW = (c) => !!c.c?.sets.includes(BW_SET);
export const isDark = (c) => !!c.c && c.c.attr === ATTR.DARK;
const sum = (list, f) => { let s = 0; for (const x of list) s += f(x); return s; };
const most = (list, f, start = 0) => { let b = start; for (const x of list) { const y = f(x); if (y > b) b = y; } return b; };
const least = (list, f) => { let b = null; let y = Infinity; for (const x of list) { const z = f(x); if (z < y) { y = z; b = x; } } return b; };

// ---- Kampfplan -------------------------------------------------------------------------------------------------------
const sturdy = (v, t) => v.dk.subst && t.c?.sets.includes(FROG_SET); // Substitoad: Froesche ueberleben Kaempfe
/** Absolute Zero raeumt beim Verlassen des Feldes alle Monster seines Gegners ab: so viel verlieren wir */
const zeroCost = (v, t) => (t.code === N.ZERO && t.up && !t.off && t.con !== v.me ? 0.9 * sum(v.my.mon, worth) : 0);
/** Was bringt der Angriff von a (mit ATK atk) auf Monster t? Kartenwert + Schaden (1000 LP = 0.4) */
const clash = (v, a, atk, t) => fight(v, a, atk, t) - (t.code === N.ZERO && atk >= (t.pos & POS.ATK ? t.atk : t.def) ? zeroCost(v, t) : 0);
function fight(v, a, atk, t) {
  const prize = sturdy(v, t) ? 0 : t.code === N.DUPE ? 0.5 : worth(t); // Dupe Frog ersetzt sich selbst
  if (!t.up) return atk >= 2000 ? 0.7 : atk >= 1700 ? 0.45 : atk >= 1300 ? 0.1 : -0.5;
  if (t.pos & POS.UP_ATK) {
    const d = (atk - t.atk) / 2500;
    if (atk > t.atk) return prize + d;
    return atk === t.atk && atk ? prize - worth(a) : -worth(a) + d;
  }
  if (atk > t.def) return (prize || -0.1) + (a.code === N.BORA && !a.off ? (atk - t.def) / 2500 : 0);
  return -0.3;
}
/** Damit trifft er: Durchschlag von Bora zaehlt auch gegen Verteidigung */
const harm = (a, atk, t) => (!t ? atk : t.pos & POS.UP_ATK ? Math.max(0, atk - t.atk) : a.code === N.BORA && !a.off && t.up ? Math.max(0, atk - t.def) : 0);

/** Gierige Zuordnung: jedes Ziel bekommt den schwaechsten Angreifer, der es lohnend besiegt; der Rest greift direkt an. */
export function battlePlan(v, attackers = v.my.mon.filter((a) => a.pos & POS.UP_ATK && !a.attacked && a.atk > 0)) {
  const free = [...attackers].sort((x, y) => x.atk - y.atk); const hits = []; let gain = 0; let dmg = 0; let open = true;
  const dupes = v.op.mon.filter((t) => t.code === N.DUPE && t.up && !t.off); // Dupe Frog: nur er darf angegriffen werden; zwei sperren sich gegenseitig
  if (dupes.length > 1) return { hits, gain, dmg, open: false, lethal: false };
  let kalut = v.dk.kalut; const targets = [...v.op.mon].sort((x, y) => (y.up ? y.atk : 0) - (x.up ? x.atk : 0));
  if (dupes.length) targets.sort((x, y) => (y === dupes[0]) - (x === dupes[0]));
  for (const t of targets) {
    let a = null; let g = 0.05; let up = 0;
    for (const x of free) { const y = clash(v, x, x.atk, t); if (y > (a ? g + 0.25 : g)) { g = y; a = x; } }
    if (!a && kalut) for (const x of free) { const y = isBW(x) ? clash(v, x, x.atk + KALUT_ATK, t) - 0.9 : -9; if (y > g) { g = y; a = x; up = KALUT_ATK; } }
    if (!a) { open = false; if (t === dupes[0]) break; continue; }
    if (up) kalut--;
    free.splice(free.indexOf(a), 1); hits.push({ a, t, g }); gain += g; dmg += harm(a, a.atk + up, t);
    if (sturdy(v, t)) open = false;
  }
  if (open) for (const a of free) { hits.push({ a, t: null, g: a.atk / 2500 }); gain += a.atk / 2500; dmg += a.atk; }
  const boost = kalut && hits.some((h) => isBW(h.a) && (!h.t || h.t.pos & POS.UP_ATK)) ? kalut * KALUT_ATK : 0;
  return { hits, gain, dmg: dmg + boost, open, lethal: dmg + boost >= v.opLp };
}

// ---- Vorbereitung ----------------------------------------------------------------------------------------------------
const DARK_BODY = new Set([N.SIROCCO, N.ARMED, N.ARMOR]); // daraus macht Vayu im Friedhof einen Synchro
export const isBody = (c) => DARK_BODY.has(c.code);
export function prepare(v) {
  const my = v.my; const op = v.op; const dk = v.dk = {};
  dk.subst = v.mon2Subst; dk.kalut = v.count(my.hand, N.KALUT);
  dk.dark = sum(my.grave, (c) => +isDark(c)); dk.vayu = v.count(my.grave, N.VAYU); dk.body = sum(my.grave, (c) => +isBody(c));
  dk.dad = v.has(my.hand, N.DAD); dk.opCards = op.mon.length + op.st.length; dk.set = sum(my.st, (c) => +!c.up);
  dk.threat = most(op.mon, (t) => (t.up ? Math.max(0, t.atk) : 0)); // staerkster offener Gegner
  dk.oppr = v.has(my.st.concat(op.st).filter((c) => c.up), N.OPPR);
  const p = v.prompt; dk.fight = v.myTurn && v.turn > 1 && v.phase <= PHASE.BATTLE; // Kampf ist diesen Zug noch moeglich
  if (p.type === ASK.IDLECMD) dk.fight &&= p.options.some((o) => o.k === K.BATTLE);
  if (v.myTurn || v.battle) dk.plan = battlePlan(v);
  dk.reach = false; dk.lethal = !!dk.plan?.lethal && dk.fight;
  if (p.type === ASK.IDLECMD) {
    // Reichweite: was kaeme mit Bora/Gale von der Hand und Vayu aus dem Friedhof noch dazu?
    const bw = my.mon.some((c) => c.up && isBW(c)); let extra = 0; let room = 5 - my.mon.length;
    if (dk.vayu && dk.body && room-- > 0) extra += 2300;
    if (bw && v.has(my.hand, N.BORA) && room-- > 0) extra += 1700;
    if (bw && v.has(my.hand, N.GALE) && room-- > 0) extra += 1300;
    dk.reach = dk.fight && dk.plan.open && dk.plan.dmg + extra >= v.opLp;
  }
}

// ---- Synchros --------------------------------------------------------------------------------------------------------
const junk = (v) => { const c = least(v.my.hand, (x) => handValue(x) - graveValue(x)); return c ? Math.max(0, handValue(c) - graveValue(c)) : 9; };
const top = (list) => most(list, worth);
/** Ist der eigene Extra-Deck-Koerper jetzt sein Material wert? Aufschlag je nach Lage. */
function synchroBonus(v, code) {
  const { opCards, threat } = v.dk; const foe = v.op.mon;
  switch (code) {
    case N.BRIONAC: return opCards && v.my.hand.length ? 0.6 + 0.5 * top(foe.concat(v.op.st)) - 0.8 * junk(v) : -0.3;
    case N.GOYO: return threat && threat < 2800 ? 1.4 : 0.6;
    case N.CATASTOR: return foe.some((t) => t.up && t.c?.attr !== ATTR.DARK) ? 1.5 : 0.3;
    case N.BRD: return 1.1 * (sum(foe, worth) + v.op.st.length - 1 - sum(v.my.mon, worth) * 0.6 - v.my.st.length); // Material ist schon weg
    case N.DARKEND: return top(foe) > 1.5 && threat >= 2000 ? 1.4 : 0.2;
    case N.WURM: return 0.5 * Math.min(3, opCards);
    case N.SILVERWIND: return 0.6 + foe.filter((t) => t.up && t.def < 2800).length;
    case N.THOUGHT: return threat && threat < 2700 ? 0.8 : 0.4;
    case N.COLOSSAL: return 0.4; case N.STARDUST: return v.phase === PHASE.MAIN2 ? 0.9 : 0.5;
    case N.ARMOR: return threat >= 2400 ? 1 : 0.4;
    case N.ARMORY: return -2.5;
    case N.FORTRESS: return foe.some((t) => t.up && t.c?.race === MACHINE) ? 2 : -3;
    default: return 0;
  }
}
function rateSynchro(v, o) {
  const d = v.dk; const c = v.pool.get(o.code); if (d.lethal) return -1;
  // billigstes Material: ein Empfaenger + ein (oder zwei) andere mit passender Stufe
  let mats = null; let cost = Infinity; const mon = v.my.mon.filter((x) => x.up);
  for (const t of mon) if (t.type & TYPE.TUNER) for (const a of mon) if (a !== t && !(a.type & TYPE.TUNER)) {
    const need = c.level - t.lvl - a.lvl; const b = need > 0 ? mon.find((x) => x !== t && x !== a && !(x.type & TYPE.TUNER) && x.lvl === need) : null;
    if (need && !b) continue;
    const list = b ? [t, a, b] : [t, a]; const s = sum(list, worth); if (s < cost) { cost = s; mats = list; }
  }
  if (!mats) return o.code === N.FORTRESS ? 1 + synchroBonus(v, o.code) : 0.5;
  // erst mit den Einzelteilen angreifen, wenn der Weg frei ist, dann in Main Phase 2 verschmelzen
  if (d.fight && d.plan.open) { const now = sum(mats, (x) => (x.pos & POS.UP_ATK && !x.attacked ? x.atk : 0)); if (now > c.atk) return -1; }
  const gain = worth({ code: o.code, c, type: c.type, atk: c.atk, loc: L.MZONE }) + synchroBonus(v, o.code) - 0.85 * cost;
  return gain > 0 ? 2 + gain : -1 + gain;
}

// ---- Hauptphase ------------------------------------------------------------------------------------------------------
export const TRAPS = new Set([N.BTH, N.PRISON, N.ICARUS, N.YATA, N.OPPR, N.SOLEMN, N.TORRENTIAL, N.DUSTSHOOT, N.DDV, N.MIRROR, N.RETURN]);
/** Einen Koerper dazustellen: lohnt sich fuer Schaden oder um ein Monster zu besiegen, nicht im Leerlauf */
export function rateBody(v, atk, code = 0) {
  const d = v.dk; if (d.lethal) return -2; if (d.reach) return 5;
  if (!d.fight) return -1.5;
  if (d.plan.open) return 2.6 + atk / 2500;
  return v.op.mon.some((t) => clash(v, { atk, code, c: v.pool.get(code), type: 1 }, atk, t) > 0.3 && !d.plan.hits.some((h) => h.t === t)) ? 3.2 : -1.2;
}
/** Vayu im Friedhof: verbannt sich und einen Blackwing -> Synchro von der naechsten Stufe */
function rateVayu(v) {
  const d = v.dk; const free = 5 - v.my.mon.length; if (!free) return NEVER;
  if (d.dad && d.dark === 3) return -1; // Dark Armed zuerst
  if (d.dad && d.dark === 5) return 5.5; // danach genau 3
  if (d.lethal) return -2; if (d.reach) return 5.2;
  if (v.my.mon.length >= 3) return -0.8; // nicht in Torrential / Mirror Force hineinbauen
  if (!d.fight) return v.turn === 1 || d.threat < 2300 ? 1 : 0.3;
  return d.threat < 2300 || d.body > 1 || d.plan.open ? 3.6 : 0.3;
}
/** Beutewert fuer Brain Control / Verbannung / Zerstoerung */
export const loot = (v, c) => (c.con === v.me ? -2.2 - 1.5 * worth(c) : worth(c) + (c.up && c.type & TYPE.SYNCHRO ? 0.2 : 0) - 0.8 * zeroCost(v, c));
const darkFodder = (v, not) => v.my.hand.some((c) => isDark(c) && c.code !== not);

export function idle(v, o, c) {
  const d = v.dk; const foe = v.op.mon; const m1 = v.phase === PHASE.MAIN1;
  switch (o.k) {
    case K.BATTLE: {
      if (d.lethal) return 9;
      return d.plan.hits.length && d.plan.gain > 0.05 ? 0.9 : -3;
    }
    case K.SPSUMMON:
      if (o.loc === L.EXTRA) return rateSynchro(v, o) - (d.oppr && !d.reach ? 4 : 0);
      if (d.oppr && v.opLp > 800) return -3;
      if (o.code === N.DAD) return 5.6;
      if (o.code === N.BORA) return rateBody(v, 1700, N.BORA);
      if (o.code === N.GALE) { // halbieren, toeten oder als Empfaenger; sonst auf der Hand behalten
        const room = v.my.mon.some((x) => x.up && (x.lvl === 4 || x.lvl === 5) && !(x.type & TYPE.TUNER));
        return d.lethal ? -2 : d.reach ? 4.9 : d.threat >= 1700 && d.fight && !d.plan.open ? 4.2 : foe.length && d.threat >= 2300 && room ? 3 : -1;
      }
      return undefined;
    case K.SSET: return rateSet(v, o, m1);
    case K.REPOS: return !c.up && !(c.type & TYPE.FLIP) && d.fight ? rateBody(v, c.atk, c.code) : undefined; // verdeckte Kaempfer vor dem Kampf aufdecken
    case K.ACTIVATE: break;
    default: return undefined;
  }
  switch (o.code) { // Aktivierungen
    case N.VAYU: return rateVayu(v);
    case N.GALE: return d.threat >= 1000 ? 4.8 : 0.5;
    case N.SIROCCO: return ratePump(v);
    case N.DAD: return d.dark ? 3.4 + Math.max(0, top(foe.concat(v.op.st))) * 0.5 - (d.opCards ? 0 : 9) : -5;
    case N.BRIONAC: { // eine Handkarte gegen die beste Karte des Gegners
      const best = most(foe, (t) => worth(t) * (t.type & (TYPE.SYNCHRO | TYPE.FUSION) ? 1.5 : 0.8), v.op.st.length ? 0.7 : 0);
      const clear = d.fight && foe.length === 1 && sum(v.my.mon, (x) => (x.pos & POS.UP_ATK ? x.atk : 0)) >= v.opLp;
      return d.lethal ? -1 : clear ? 6 : d.opCards ? 1.5 + (best - junk(v) - 0.35) * 2 : -5;
    }
    case N.DARKEND: return top(foe) >= 1.2 ? 3.3 + top(foe) * 0.4 : -2;
    case N.ARMOR: return 3; // Keilmarken aufloesen
    case N.SORCERER: { const t = top(foe.filter((x) => x.up)); return t > 1.2 && !d.lethal ? 2 + t : -3; }
    case N.HEAVY: {
      const net = v.op.st.length - 1.1 * sum(v.my.st, worth); if (!v.op.st.length) return -6;
      return d.lethal || d.reach ? (net > -2 ? 9.5 : -1) : net >= 1.7 ? 6.5 : net >= 1 && v.op.st.some((s) => s.up && worth(s) > 1.5) ? 5 : net >= 1 && d.fight && d.plan.gain > 0.5 ? 1.5 : -2;
    }
    case N.MST: {
      if (!v.op.st.length) return -6; const up = v.op.st.some((s) => s.up && worth(s) > 1.5);
      return d.lethal || d.reach ? 9.4 : up ? 5 : d.fight && (d.plan.gain > 0.7 || v.my.mon.length) ? 1.6 : -0.6;
    }
    case N.BRAIN: { // bestes Monster leihen: angreifen, dann als Material oder Tribut verbrauchen
      const t = most(foe, (x) => (x.up ? worth(x) + x.atk / 5000 : 0)); if (!t) return -6; if (d.lethal) return -2;
      const steal = least(foe.filter((x) => x.up), (x) => -x.atk); const open = foe.length === 1; const eat = v.has(v.my.hand, N.CAIUS) && !v.summons[v.me] ? 1.5 : 0; const now = sum(v.my.mon, (x) => (x.pos & POS.UP_ATK ? x.atk : 0));
      if (d.fight && open && now + steal.atk >= v.opLp) return 8;
      if (d.plan.open && d.fight && !eat) return -1.5; // wir raeumen das Feld ohnehin
      return eat + (d.fight && open ? 0.6 + 1.6 * (t - 1.2) : 1.8 * (t - 2));
    }
    case N.ALLURE: return v.deckN[v.me] < 4 ? -4 : darkFodder(v, N.ALLURE) ? 6.2 : v.deckN[v.me] > 6 && v.my.hand.length <= 2 ? 1.5 : -1.5;
    case N.BOOK: { // grosses Monster mit kleiner VERT umdrehen und besiegen
      if (!d.fight || d.plan.open) return -2; const atk = most(v.my.mon, (x) => (x.pos & POS.UP_ATK ? x.atk : 0));
      return foe.some((t) => t.up && t.atk >= atk && t.def < atk && worth(t) > 1.2) ? 2.4 : -2;
    }
    default: return TRAPS.has(o.code) ? idleTrap(v, o) : undefined;
  }
}
/** Sirocco: alles in einen Angreifer nur, wenn damit mehr faellt als mit Einzelangriffen */
function ratePump(v) {
  const d = v.dk; if (!d.fight || d.lethal) return -4;
  const bw = v.my.mon.filter((x) => x.up && isBW(x)); const all = sum(bw, (x) => x.atk) + sum(v.op.mon, (x) => (x.up && isBW(x) ? x.atk : 0));
  if (bw.length < 2) return -4; let best = -9;
  for (const a of bw) if (a.pos & POS.UP_ATK && !a.attacked) for (const t of v.op.mon) { const h = harm(a, all, t); best = Math.max(best, h >= v.opLp ? 50 : clash(v, a, all, t)); }
  return best > 40 ? 8 : best > d.plan.gain + 0.4 ? 2.6 : -4;
}
const SET_WORTH = { [N.DUSTSHOOT]: 2, [N.BTH]: 1.8, [N.PRISON]: 1.7, [N.MIRROR]: 1.7, [N.DDV]: 1.6, [N.TORRENTIAL]: 1.3, [N.SOLEMN]: 1.6, [N.ICARUS]: 1.5, [N.YATA]: 1.3, [N.OPPR]: 1.2, [N.RETURN]: 0.3, [N.BOOK]: 0.7, [N.MST]: 0.4 };
const CHAINS = new Set([N.YATA, N.ICARUS, N.MST, N.BOOK, N.DDV]); // verlieren nichts an Heavy Storm
function rateSet(v, o, m1) {
  const d = v.dk; const w = SET_WORTH[o.code]; if (w === undefined) return -4;
  if (m1 && d.fight && d.plan.gain > 0.05) return 0.2 + w / 10; // erst kaempfen, dann setzen
  const heavy = v.has(v.op.grave, N.HEAVY) || v.has(v.op.ban, N.HEAVY); // dann droht nichts mehr
  const risk = sum(v.my.st, (s) => (s.up || CHAINS.has(s.code) ? 0.4 : 0.8)) * (heavy ? 0.5 : 1);
  if (o.code === N.DUSTSHOOT && v.op.hand.length < 3) return -1;
  if (o.code === N.TORRENTIAL && sum(v.my.mon, worth) > sum(v.op.mon, worth) + 2) return 0.2;
  if (o.code === N.ICARUS && !v.my.mon.some((x) => x.c?.race === WINGED)) return w - 0.5 - risk;
  return w - risk;
}
/** Fallen im eigenen Zug: fast immer warten */
function idleTrap(v, o) {
  switch (o.code) {
    case N.DUSTSHOOT: return 7;
    case N.ICARUS: return rateIcarus(v) - 0.7 + (v.dk.reach && v.op.mon.length ? 1 : 0);
    case N.DDV: return rateDDV(v) - 0.3;
    case N.RETURN: return rateReturn(v);
    default: return -3;
  }
}
function rateReturn(v) {
  const d = v.dk; const back = v.my.ban.filter((c) => c.type & TYPE.MONSTER && c.code !== N.DAD && c.code !== N.SORCERER && !(c.type & TYPE.SYNCHRO)).map((c) => c.c.atk).sort((a, b) => b - a).slice(0, 5 - v.my.mon.length);
  const atk = sum(back, (x) => x); if (!v.myTurn || !d.fight || d.lethal || v.phase !== PHASE.MAIN1) return -6;
  if (d.plan.open && d.plan.dmg + atk >= v.opLp) return 8.5;
  return back.length >= 3 && atk >= 4500 && v.op.mon.length <= 1 ? 2 : -4;
}

// ---- Fallen und Ketten -----------------------------------------------------------------------------------------------
const FRESH = STATUS.SUMMON_TURN | STATUS.SPSUMMON_TURN | STATUS.FLIP_TURN;
const newest = (v) => most(v.op.mon, (m) => (m.up && m.st & FRESH ? worth(m) : 0));
/** Will der Gegner mit seinem letzten Kettenglied unsere Karten beseitigen? */
const REMOVAL = new Set([N.BTH, N.PRISON, N.ICARUS, N.TORRENTIAL, N.MIRROR, N.BRAIN, N.CAIUS, N.BRIONAC, N.DAD, N.RYKO, 73125233, 71413901, 53129443, 68005187, 98045062]);
const STORM = new Set([N.HEAVY, N.MST, N.ICARUS, N.RYKO, N.DAD, N.BRD, N.TORRENTIAL, 60082869, 73125233, N.CAIUS]);
const lastFoe = (v) => { const l = v.chain[v.chain.length - 1]; return l && l.player !== v.me ? l.code : 0; };

function rateIcarus(v) {
  const vals = v.op.mon.concat(v.op.st).map((c) => (sturdy(v, c) ? 0.8 : 1) * worth(c)).filter((x) => x > 0).sort((a, b) => b - a); if (vals.length < 2) return -6;
  const birds = v.my.mon.filter((x) => x.c?.race === WINGED); const cheap = least(birds, worth); if (!cheap) return -6;
  const doomed = REMOVAL.has(lastFoe(v)); // Tribut waere ohnehin weg
  return (vals[0] + vals[1] - (doomed ? 0.2 : 0.8) * worth(cheap) - 1) * 1.7 + (v.phase === PHASE.END && !v.myTurn ? 0.5 : 0);
}
function rateDDV(v) {
  const fodder = v.my.mon.filter((x) => isDark(x) && x.atk >= 2000); if (!fodder.length) return -6;
  const hit = sum(v.op.mon, (m) => (m.up && m.atk <= 1500 ? worth(m) : 0)) + 0.5 * v.op.hand.length + 0.5; // +0.5: drei Zuege lang jede gezogene Karte
  return (hit - (REMOVAL.has(lastFoe(v)) ? 0.2 : 0.9) * worth(least(fodder, worth))) * 1.6;
}
/** Kalut: nur wenn er einen Kampf dreht oder toetet */
function rateKalut(v) {
  const a = v.card(v.attacker); const t = v.card(v.attackTarget); if (!a) return -6;
  const atk = a.con === v.me; const mine = atk ? a : t; const foe = atk ? t : a; if (!mine) return -6;
  if (!foe) return mine.atk < v.opLp && mine.atk + KALUT_ATK >= v.opLp ? 8 : -4;
  if (!atk && !(mine.pos & POS.ATK)) return -6; // Angriffsverstaerkung hilft in Verteidigung nicht
  const wall = foe.pos & POS.ATK ? foe.atk : foe.def; const d = mine.atk - wall; const kill = foe.pos & POS.ATK && !sturdy(v, foe);
  if (foe.pos & POS.ATK && atk && d < v.opLp && d + KALUT_ATK >= v.opLp) return 8;
  if (d > 0) return -5; if (d + KALUT_ATK < 0) return !atk && -d >= v.myLp ? 6 : -4;
  if (!(foe.pos & POS.ATK)) return d + KALUT_ATK > 0 ? ((foe.code === N.DUPE ? 0.5 : worth(foe)) - 0.6) * 2 : -4;
  return (kill ? worth(foe) : 0) * 1.5 + (d < 0 ? worth(mine) : 0) - 0.8 + (mine.code === N.SHURA && atk && !mine.off ? 1 : 0) + (-d >= v.myLp ? 6 : 0);
}
/** Was kostet mich der laufende Angriff des Gegners? (0 = harmlos) */
function attackCost(v) {
  const a = v.card(v.attacker); if (!a || a.con === v.me) return 0; const t = v.card(v.attackTarget);
  if (!t) return a.atk >= v.myLp ? 9 : a.atk / 1800;
  if (!(t.pos & POS.ATK)) return a.atk > t.def ? Math.max(0.1, worth(t) - (t.down ? 0.5 : 0)) : 0;
  return a.atk < t.atk ? 0 : a.atk - t.atk >= v.myLp ? 9 : worth(t) + (a.atk - t.atk) / 2500;
}

export function chain(v, o, own) {
  if (o.k === K.PASS) return 0;
  const l = v.chain[v.chain.length - 1]; const self = l ? l.player === v.me : v.myTurn; const foe = lastFoe(v); const end = v.phase === PHASE.END && !v.myTurn;
  const a = v.card(v.attacker); const hit = a && a.con !== v.me && !v.myTurn;
  switch (o.code) {
    case N.OPPR: case N.STARDUST: case N.SOLEMN: {
      if (self) return -9; // nicht gegen uns selbst
      if (o.code === N.STARDUST) return 3;
      if (o.code === N.OPPR && !o.dc) return !v.myTurn && v.phase <= PHASE.STANDBY && sum(v.my.mon, worth) >= sum(v.op.mon, worth) + 1 ? 1.5 : -3; // nur aufdecken: bei Vorsprung, vor den Zuegen des Gegners
      if (o.code === N.OPPR && foe === N.VAYU) return -3; // bliebe im Friedhof und kaeme sofort wieder
      const src = foe || v.prompt.src; const c = v.pool.get(src); const w = c ? (c.type & TYPE.MONSTER ? worth({ code: src, c, type: c.type, atk: c.atk, loc: L.MZONE }) : handValue(c)) : 1;
      if (o.code === N.OPPR) return v.myLp <= 800 ? -9 : 1 + w;
      return (w - 1.55) * 4 + (foe && v.my.mon.length + v.my.st.length < 2 && STORM.has(foe) ? -2 : 0) + (v.myLp < 2000 ? 1 : 0);
    }
    case N.BTH: return 0.6 + newest(v) * 1.2;
    case N.PRISON: return hit ? worth(a) * 1.3 - 1.4 + Math.min(4, attackCost(v)) : -4;
    case N.MIRROR: return hit ? sum(v.op.mon, (m) => (m.pos & POS.UP_ATK ? worth(m) : 0)) * 1.3 - 1.8 + Math.min(4, attackCost(v)) : -4;
    case N.TORRENTIAL: return (sum(v.op.mon, (m) => (m.up ? worth(m) : 0.8)) - 0.95 * sum(v.my.mon, worth) - 1.1) * 2;
    case N.ICARUS: {
      const r = rateIcarus(v); if (STORM.has(foe)) return r + 2; // Falle waere sonst verloren
      return r + (hit ? Math.min(2, attackCost(v)) * 0.5 : 0) + (v.myTurn ? -1.5 : v.phase <= PHASE.STANDBY ? -1.2 : 0);
    }
    case N.YATA: return STORM.has(foe) ? 4 : end ? 2 : -2.5;
    case N.DUSTSHOOT: return 5;
    case N.DDV: return rateDDV(v) + (v.myTurn ? -0.5 : 0) + (foe === N.SUBST ? 2 : 0);
    case N.MST: {
      if (!v.op.st.some(worth)) return -6; if (foe === N.WHIRLWIND || foe === N.OPPR) return 4;
      if (STORM.has(foe)) return 3; return end ? 1.6 : -1.5;
    }
    case N.BOOK: {
      if (foe && REMOVAL.has(foe) && (foe === N.BTH || foe === N.PRISON)) return 3;
      return hit ? attackCost(v) * 1.6 - 1.2 : -2;
    }
    case N.KALUT: return rateKalut(v);
    case N.GARDNA: { const c = attackCost(v); return c > 0.9 ? c * 2 - 1.2 : -2; }
    case N.RETURN: return -6; case N.BURIAL: return -4;
    case N.WHIRLWIND: case N.BLIZZARD: case N.SHURA: case N.KNIGHT: return 5; // eigene Ausloeser nie verpassen
    case N.SIROCCO: case N.VAYU: return -1;
    default: { // Zuendeffekt per Prioritaet direkt nach der Beschwoerung: vor Bottomless / Torrential nutzen
      const c = v.card(o.cid); return v.myTurn && v.main && !v.chain.length && c && (c.loc === L.MZONE || o.code === N.PLAGUE) ? own.idle(v, { ...o, k: K.ACTIVATE }, c) ?? idle(v, { ...o, k: K.ACTIVATE }, c) : undefined;
    }
  }
}

// ---- Kampf -----------------------------------------------------------------------------------------------------------
export function battle(v, o, own) {
  const d = v.dk; if (o.k === K.MAIN2) return 0.2; if (o.k !== K.ATTACK) return o.k === K.ACTIVATE ? chain(v, { ...o, k: K.CHAIN }, own) : undefined;
  const h = d.plan.hits.find((x) => x.a.cid === o.cid); if (!h) return -3;
  if (h.t) return 3 + Math.min(2, h.g) + (h.a.code === N.SHURA && !h.a.off ? 1 : 0); // Shura zuerst: ihr Fund greift noch an
  return d.lethal ? 2 + h.a.atk / 5000 : 2 - h.a.atk / 5000; // direkt: kleinster zuerst (Gorz, Gardna, Dimensional Prison)
}

// ---- Auswahl ---------------------------------------------------------------------------------------------------------
/** Was fehlt im Friedhof? Fuer Knight, Grepher und Abwuerfe */
export function sendValue(v, code) {
  const { vayu, body, dark, dad } = v.dk; const three = dad ? (dark < 3 ? 0.5 : -1) : 0;
  switch (code) {
    case N.VAYU: return (vayu < body || !vayu ? 3 : 1.4) + three;
    case N.SIROCCO: return (body < vayu ? 3.2 : 1.2) + three;
    case N.GARDNA: return (v.has(v.my.grave, N.GARDNA) ? 0.5 : 2) + three;
    case N.PLAGUE: return 1.1 + three;
    default: return -handValue(v.pool.get(code)) + three;
  }
}
/** Wie gern werfen wir diese Handkarte ab? */
export const pitch = (v, c) => 1.8 * (0.5 * Math.max(0, sendValue(v, c.code)) * (isDark(c) ? 1 : 0) + graveValue(c) * 0.5 - handValue(c));

export function pick(v, o) {
  if (o.k === K.CANCEL) return NEVER; if (o.k === K.DONE) return 0;
  const p = v.prompt; const h = p.hint.dc === 0 ? p.hint.di : -1; const src = p.src; const mine = o.con === v.me; const c = v.card(o.cid);
  const n = p.multi?.picked.length ?? 0;
  switch (src) {
    case N.VAYU: if (o.loc === L.GRAVE) return { [N.ARMOR]: 2.6, [N.ARMED]: 2.2, [N.SIROCCO]: 2 }[o.code] ?? 0; break; // beste Stufe zuerst
    case N.DAD: if (h === HINT.REMOVE) return o.loc === L.MZONE ? -6 : -graveValue(c) - (o.code === N.VAYU && v.dk.vayu < 2 || isBody(c) && v.dk.body < 2 ? 0.8 : 0); break;
    case N.BRIONAC:
      if (h === HINT.DISCARD) return n ? (n < v.dk.opCards && v.dk.reach ? 1 : -4) : pitch(v, c);
      if (h === HINT.RTOHAND) return mine ? -4 : worth(c) * (c.type & (TYPE.SYNCHRO | TYPE.FUSION) ? 2.5 : 1.5) + (v.dk.fight && o.loc === L.MZONE ? 0.8 : 0);
      break;
    case N.ALLURE: return -1.8 * handValue(c) - (o.code === N.VAYU && !v.dk.vayu ? 0.6 : 0) + (o.code === N.VAYU && v.dk.vayu ? 1 : 0) - (o.code === N.SIROCCO && !v.dk.body ? 0.6 : 0);
    case N.BOOK: {
      const a = v.card(v.attacker); const foe = lastFoe(v);
      if (mine && foe === N.BTH) return c.st & FRESH ? 5 : 0; if (mine && foe === N.PRISON) return o.cid === v.attacker ? 5 : 0; // Ziel der Falle verdecken
      if (!v.myTurn && a && a.con !== v.me) return o.cid === a.cid ? 4 : 0;
      return mine ? (foe ? worth(c) : -3) : c.up ? (c.atk - Math.max(0, c.def)) / 800 : -4;
    }
    case N.GALE: if (!mine) return Math.max(0, c.atk) / 600; break;
    case N.SIROCCO: if (h === HINT.FACEUP) return (c.pos & POS.UP_ATK && !c.attacked ? 2 : -6) + (o.code === N.BORA ? 1 : 0) + c.atk / 3000; break;
    case N.DUSTSHOOT: return 2 * handValue(v.pool.get(v.code(o)));
    default:
  }
  if (h === HINT.ATTACKTARGET) {
    const a = v.card(v.attacker) ?? v.my.mon.find((x) => x.code === src); if (!a) return undefined;
    const hit = v.dk.plan?.hits.find((x) => x.a.cid === a.cid);
    return hit ? (hit.t?.cid === o.cid ? 5 : 0) : Math.max(-5, 2 * clash(v, a, a.atk, c));
  }
  if (h === HINT.SMATERIAL && c) return -worth(c) + (c.pos & POS.UP_ATK && !c.attacked && v.dk.fight ? -0.4 : 0.2) + (c.off ? 0.3 : 0) - 0.5;
  if ((h === HINT.DESTROY || h === HINT.REMOVE || h === HINT.CONTROL) && o.loc & L.FIELD && c) return 1.8 * loot(v, c);
  if (h === HINT.DISCARD && o.loc === L.HAND) return pitch(v, c);
  if ((h === HINT.RELEASE || p.type === ASK.TRIBUTE) && c) return -1.8 * worth(c) - (c.pos & POS.UP_ATK && !c.attacked && v.dk.fight ? 0.3 : 0);
  return undefined;
}

export function position(v, o) {
  const atk = v.pool.get(o.code).atk; const d = v.dk;
  if (!(v.myTurn && d.fight)) return o.v === POS.UP_ATK ? (atk >= 1700 && atk >= d.threat ? 2 : 0) : o.v === POS.UP_DEF ? 1 : 0.5;
  const use = !v.op.mon.length || v.op.mon.some((t) => (t.up ? (t.pos & POS.ATK ? t.atk : t.def) : 1500) < atk) || atk >= 1700;
  return o.v === POS.UP_ATK ? (use ? 3 : 0) : 1;
}
/** Ja/Nein und freiwillige Ausloeser */
export function yesno(v, o) {
  if (o.k !== K.YES) return 0;
  if (o.code === N.RYKO) return v.dk.opCards ? 4 : -4;
  if (o.code === N.BRD) return sum(v.op.mon, worth) + v.op.st.length > sum(v.my.mon, (c) => (c.code === N.BRD ? 1.6 : worth(c))) + v.my.st.length + 0.3 ? 4 : -4;
  if (o.code === N.CAIUS || o.code === N.WURM) return v.dk.opCards ? 4 : -4;
  return 3;
}

/** Allgemeiner Verteiler; das Deck darf jede Frageart zuerst beantworten: own = { idle, pick } */
export function route(v, o, own) {
  const c = v.card(o.cid);
  switch (v.prompt.type) {
    case ASK.IDLECMD: return own.idle(v, o, c) ?? idle(v, o, c);
    case ASK.BATTLECMD: return battle(v, o, own);
    case ASK.CHAIN: return chain(v, o, own);
    case ASK.CARD: case ASK.TRIBUTE: case ASK.UNSELECT: return own.pick(v, o, c) ?? pick(v, o);
    case ASK.POSITION: return position(v, o);
    case ASK.EFFECTYN: case ASK.YESNO: return yesno(v, o);
    case ASK.NUMBER: return o.v; // Card Trooper: moeglichst viel
    default: return undefined;
  }
}
