// Gemeinsames Wissen der beiden Froschdecks: Passcodes, Zaehlhilfen, Kampfrechnung.
import { L, POS, K, ASK, PHASE } from '../../engine/const.js';
export const F = {
  SUBST: 20663556, SWAP: 9126351, DUPE: 46239604, DES: 84451804, FISH: 93369354, TREE: 12538374, UNI: 56052205, FLIP: 81278754, DANDY: 15341821,
  FADER: 19665973, GORZ: 44330098, SALVAGE: 96947648, AVARICE: 67169062, MORAY: 22123627, OFO: 2295440, FOOLISH: 81439173, RECKLESS: 37576645,
  STORM: 19613556, TRUNADE: 42703248, BRAIN: 87910978, SCAPE: 73915051,
  GOYO: 7391448, GAIA: 97204936, BRIO: 50321796, URUQ: 53714009, COLOSSAL: 23693634, STARDUST: 44508094, RULER: 70780151, ROSE: 73580471,
  ARM: 29071332, CATASTOR: 26593852, ANDROID: 43385557, WURM: 27315304, OPPRESSION: 93016201,
  CAIUS: 9748752, RAIZA: 73125233, STRATOS: 40044918, ALIUS: 69884162, OCEAN: 37195861, JUNK: 63977008, ZERO: 40854197, MIRACLE: 45906428, CALL: 213326, ROTA: 32807846,
  ECON: 98045062, SOULEX: 68005187, BREAK: 4178474, AOI: 6540606, DUSTSHOOT: 64697231
};
export const FROGS = new Set([F.SWAP, F.DUPE, F.DES, F.TREE, F.UNI, F.FLIP]); // Substitoad ist selbst KEIN "Frog"
/** Anzahl je Passcode */
function tally(list) { const n = {}; for (const c of list) n[c.code] = (n[c.code] ?? 0) + 1; return n; }
/** Zaehlungen fuer Hand h, Friedhof g, Deck d und Extra Deck x, erst bei Bedarf */
export class Counts {
  constructor(my) { this.my = my; }
  get h() { return (this._h ??= tally(this.my.hand)); }
  get g() { return (this._g ??= tally(this.my.grave)); }
  get d() { return (this._d ??= tally(this.my.deck)); }
  get x() { return (this._x ??= tally(this.my.extra)); }
}
export const isIdle = (v) => v.prompt.type === ASK.IDLECMD;
/** Zuendeffekte darf man auch in der Prioritaetsfrage nach einer Beschwoerung nutzen (Kettenfrage ohne Kette im eigenen Zug) */
export const isPriority = (v) => v.prompt.type === ASK.CHAIN && v.myTurn && v.main && !v.chain.length;
/** Wert, den ein Angreifer schlagen muss. Verdeckt: Schaetzung. */
export const wall = (t) => (!t.up ? 1900 : t.pos & POS.UP_ATK ? t.atk : t.def);
/** So dringend soll ein Gegnermonster weg: Dupe Frog sperrt Angriffe, sonst zaehlt die Mauer */
export const threat = (t) => (t.up && !t.off && t.code === F.DUPE ? 9000 : wall(t));
/**
 * Kampfschaden der Angreifer atks (absteigend) gegen die Monster foes. Jedes Monster bekommt den schwaechsten Angreifer, der es
 * schlaegt, der Rest greift direkt an. Klappt das Raeumen nicht: nur die Monster in Angriffsposition ueberrennen.
 */
export function damage(atks, foes) {
  let sum = 0; for (const a of atks) sum += a;
  if (!foes.length) return sum;
  let dupes = 0; let dupe = null; let toad = false;
  for (const t of foes) if (t.up && !t.off) { if (t.code === F.DUPE) { dupes++; dupe = t; } else if (t.code === F.SUBST) toad = true; }
  if (dupes > 1) return 0;
  if (dupes && toad) return dupe.pos & POS.UP_ATK ? atks.reduce((s, a) => s + Math.max(0, a - dupe.atk), 0) : 0;
  if (foes.length <= atks.length) {
    let used = 0; let left = sum; let ok = true;
    for (const t of foes) {
      const need = wall(t); let j = -1;
      for (let i = atks.length - 1; i >= 0; i--) if (!(used >> i & 1) && atks[i] > need) { j = i; break; }
      if (j < 0) { ok = false; break; }
      used |= 1 << j; left -= t.up && t.pos & POS.UP_ATK ? need : atks[j];
    }
    if (ok) return left;
  }
  const open = []; for (const t of foes) if (t.up && t.pos & POS.UP_ATK) open.push(t.atk);
  open.sort((a, b) => a - b); let s = 0;
  for (let i = 0; i < open.length && i < atks.length; i++) if (atks[i] > open[i]) s += atks[i] - open[i];
  return s;
}
export { L, POS, K, ASK, PHASE };
