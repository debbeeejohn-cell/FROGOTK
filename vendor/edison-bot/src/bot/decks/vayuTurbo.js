// Deckwissen Vayu Turbo. Rueckgabe undefined = allgemeine Regel aus heuristics.js gilt.
import { L, K, HINT, TYPE } from '../../engine/const.js';
import { fieldValue, handValue } from '../values.js';
import { N, isDark, isBody, loot, pitch, prepare, route, sendValue } from './dark.js';
export { prepare };

/** Beste Karte, die Knight/Grepher noch senden kann */
const bestSend = (v) => Math.max(0, ...[N.VAYU, N.SIROCCO, N.GARDNA].filter((x) => v.has(v.my.deck, x)).map((x) => sendValue(v, x)));
const cheapest = (v) => Math.min(9, ...v.my.mon.map(fieldValue));
const target = (v) => Math.max(0, ...v.op.mon.concat(v.op.st).map((c) => loot(v, c)));

function idle(v, o, c) {
  const d = v.dk; const alone = !v.my.mon.length; const calm = d.lethal ? -4 : 0; const deck = v.deckN[v.me]; const mill = deck > 12 || deck > 6 && deck > v.deckN[v.opp] + 3; // nicht leermuehlen
  switch (o.k) {
    case K.SUMMON: switch (o.code) {
      case N.TROOPER: return (d.threat > 1900 ? 1.5 : 4.3) + calm;
      case N.SIROCCO: return alone ? 4.6 + calm : 0.2 - 1.3 * cheapest(v) + calm;
      case N.KNIGHT: return 2.8 + 0.5 * bestSend(v) + calm;
      case N.GREPHER: return 2.6 + 0.5 * bestSend(v) + (v.my.hand.some((x) => x !== c && isDark(x) && pitch(v, x) > -1) ? 0.4 : -0.8) + calm;
      case N.CAIUS: return d.opCards ? 3.2 + 1.2 * target(v) - 1.3 * cheapest(v) : -3;
      case N.GALE: return d.threat >= 1300 && d.threat < 2600 && d.fight ? 2.4 : -0.5;
      case N.PLAGUE: return -1; case N.RYKO: case N.VAYU: return -4;
      case N.HAMSTER: return -1.5; case N.GARDNA: return -2; default: return -4;
    }
    case K.MSET: switch (o.code) {
      case N.RYKO: return (mill ? 3.9 : 0.5) + calm; case N.HAMSTER: return (mill ? 4 : 0.8) + calm;
      case N.GARDNA: return alone ? 0.4 : -1.5; case N.PLAGUE: return alone ? 0 : -1.5; case N.VAYU: return alone && d.threat ? 0.2 : -2;
      default: return -2;
    }
    case K.SPSUMMON:
      if (o.code === N.GREPHER) return (v.has(v.my.hand, N.SIROCCO) || v.has(v.my.hand, N.GORZ) || d.reach ? 4.5 : 2) + calm - (d.oppr ? 6 : 0);
      if (o.code === N.SORCERER) return 3 + 0.8 * Math.max(0, ...v.op.mon.map((x) => (x.up ? fieldValue(x) : 0))) + calm - (d.oppr ? 6 : 0);
      return undefined;
    case K.REPOS: return !c.up && deck > 6 && (o.code === N.RYKO && d.opCards || o.code === N.HAMSTER && mill) ? 5 : !c.up && c.type & TYPE.FLIP ? -1 : undefined;
    case K.ACTIVATE: switch (o.code) {
      case N.CHARGE: return mill ? 7 : -2;
      case N.TROOPER: return mill && !c.attacked ? 7 : -2;
      case N.ROTA: return 5;
      case N.GREPHER: return v.my.hand.some((x) => isDark(x) && pitch(v, x) + 0.9 * bestSend(v) > 0) ? 4.6 : -1;
      case N.PLAGUE: { // Empfaenger fuer Armed Wing/Caius (Stufe 8) oder Sirocco (Stufe 7)
        const body = v.my.mon.some((x) => x.up && (x.lvl === 5 || x.lvl === 6) && fieldValue(x) < 2.2); const junk = Math.min(9, ...v.my.hand.map(handValue));
        return body && junk < 1.5 && d.opCards && !d.lethal ? 2.5 : -2;
      }
      case N.BURIAL: { const vayu = v.count(v.my.ban, N.VAYU); const body = v.my.ban.filter(isBody).length; return vayu && body ? (vayu + body >= 3 ? 4 : d.vayu + d.body ? 2 : d.fight && d.plan.open ? 1 : -2) : -3; }
      default: return undefined;
    }
    default: return undefined;
  }
}

function pick(v, o, c) {
  if (o.k !== K.PICK) return undefined; const d = v.dk; const h = v.prompt.hint.dc === 0 ? v.prompt.hint.di : -1;
  switch (v.prompt.src) {
    case N.KNIGHT: case N.GREPHER:
      if (o.loc === L.DECK) return 1.5 * sendValue(v, o.code);
      if (o.loc === L.HAND) return pitch(v, c); // beide Abwuerfe von Grepher
      return undefined;
    case N.ROTA: return { [N.KNIGHT]: 3, [N.GREPHER]: v.has(v.my.hand, N.SIROCCO) || v.has(v.my.hand, N.VAYU) ? 3.4 : 2 }[o.code] ?? 0;
    case N.CAIUS: if (o.loc & L.FIELD && h === HINT.REMOVE) return 1.8 * loot(v, c) + (isDark(c) && !c.down ? 0.5 : 0); return undefined;
    case N.SORCERER: if (o.loc === L.GRAVE) return -(o.code === N.VAYU && d.vayu < 2 || isBody(c) && d.body < 2 ? 2 : o.code === N.GARDNA ? 1.2 : 0.3); return undefined;
    case N.PLAGUE: if (o.loc === L.HAND) return -1.5 * handValue(c) - (o.code === N.VAYU ? 1 : 0); return undefined;
    case N.BURIAL: return o.con !== v.me ? -3 : { [N.VAYU]: 3, [N.ARMOR]: 2.6, [N.ARMED]: 2.8, [N.SIROCCO]: 2.7, [N.GARDNA]: 1.5 }[o.code] ?? 0.3;
    case N.RETURN: return 0.002 * (c?.c?.atk ?? 0);
    default: return undefined;
  }
}
const own = { idle, pick };
export const rate = (v, o) => route(v, o, own);
