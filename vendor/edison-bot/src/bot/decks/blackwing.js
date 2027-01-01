// Deckwissen Blackwing. Rueckgabe undefined = allgemeine Regel aus heuristics.js gilt.
import { L, PHASE, TYPE, K } from '../../engine/const.js';
import { fieldValue } from '../values.js';
import { N, isBW, prepare, route } from './dark.js';
export { prepare };

/** Kleiner Blackwing im Friedhof, den Blizzard zurueckholen kann */
const revive = (v) => v.my.grave.some((c) => isBW(c) && c.c.level <= 4 && c.code !== N.BLIZZARD);

function idle(v, o, c) {
  const d = v.dk; const hand = v.my.hand; const alone = !v.my.mon.length;
  if (o.k === K.ACTIVATE && o.code === N.WHIRLWIND) // immer VOR der Normalbeschwoerung, sonst sicher auf der Hand lassen
    return v.prompt.options.some((x) => x.k === K.SUMMON && x.code !== N.VAYU) ? 8 : -1;
  if (o.k === K.MSET) return !alone || d.threat < 1900 ? -1.5 : c.type & TYPE.MONSTER && c.code !== N.SIROCCO && c.code !== N.SHURA ? 0.3 : -1;
  if (o.k !== K.SUMMON) return undefined;
  const wind = v.my.st.some((s) => s.code === N.WHIRLWIND && s.up) ? 0.8 : 0; const calm = d.lethal ? -4 : 0;
  switch (o.code) {
    case N.SIROCCO: { // ohne Tribut, wenn nur der Gegner Monster hat
      if (alone) return 5 + wind + calm;
      const cheap = Math.min(...v.my.mon.map(fieldValue)); return 0.4 + wind - 1.3 * cheap + calm;
    }
    case N.SHURA: return 4.2 + wind + (d.threat && d.threat < 1800 ? 0.5 : 0) + calm;
    case N.BORA: return (v.count(hand, N.SHURA) || !alone && d.fight ? 2.5 : 3.8) + wind + calm;
    case N.BLIZZARD: return (revive(v) ? 4.4 : wind && d.fight && !v.op.mon.length ? 1 : -1) + calm;
    case N.GALE: return (d.threat >= 1300 && d.threat < 2600 && d.fight ? 2.6 : 0.6) + wind / 2 + calm;
    case N.KALUT: return (v.op.mon.length ? -0.6 : 1) + 2 * wind + calm;
    case N.VAYU: return alone && !v.op.mon.length && v.my.hand.length < 3 && d.fight ? 0.5 : -4;
    case N.DAD: return -4;
    default: return undefined;
  }
}

/** Suche von Black Whirlwind */
function search(v, code) {
  const d = v.dk; const have = v.count(v.my.hand, code); const fight = v.turn > 1 && v.phase === PHASE.MAIN1; const big = Math.max(0, ...v.my.mon.map((x) => (x.up ? x.atk : 0)));
  switch (code) {
    case N.BORA: return fight && !have ? 4 : 2.4 - have;
    case N.GALE: return fight && d.threat >= big ? 4.6 : 2.9;
    case N.KALUT: return 3.3 - 1.1 * have;
    case N.SHURA: return 3.5 - 1.6 * have;
    case N.BLIZZARD: return (revive(v) || v.turn > 3 ? 3 : 1.8) - 1.5 * have;
    default: return 0.5;
  }
}
function pick(v, o, c) {
  if (o.k !== K.PICK) return undefined; const d = v.dk;
  switch (v.prompt.src) {
    case N.WHIRLWIND: return search(v, o.code);
    case N.SHURA: { // Folgemonster aus dem Deck (annulliert): Angriff und danach Synchro
      if (o.loc !== L.DECK) return undefined; const atk = c?.c.atk ?? 0; if (!v.op.mon.length && atk >= v.opLp) return 6;
      return { [N.VAYU]: 3, [N.GALE]: 2.6, [N.KALUT]: 2 }[o.code] ?? 1;
    }
    case N.BLIZZARD: return o.loc === L.GRAVE ? { [N.SHURA]: 3.2, [N.BORA]: 3, [N.KALUT]: 2, [N.GALE]: 1.5 }[o.code] ?? 0.5 : undefined;
    default: return undefined;
  }
}
const own = { idle, pick };
export const rate = (v, o) => route(v, o, own);
