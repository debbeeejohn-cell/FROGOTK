// Combo-Pläne: feste Linien (data/combos/*.json, aus Videos nachgebaut) Schritt für Schritt auf Engine-Fragen abbilden.
// Ein Schritt beantwortet genau eine Frage:
//   summon:X | set:X | sp:X | act:X | act:X#2 (zweiter Eintrag mit dem Namen) | bp | m2 | ep
//   attack:X | pick:A;B (A@gy grenzt den Ort ein, A#2 = zweite Karte mit dem Namen) | chain:X | yes | no | opt:N | pos:atk | pos:def
//   Platzhalter in pick: $gegner = gegnerische Karte mit der höchsten ATK, $frei = eigene Handkarte, die die Combo nicht mehr braucht,
//   $fremd = eigene Karte, die nicht aus der Combo stammt (übernommenes Gegner-Monster; auch in attack:$fremd).
// Genutzt vom Prüfstand (scripts/arena/combos.mjs) und vom Bot (comboHook, Schalter, Standard aus).
import { L, P, M, R, IDLE, BATTLE, ZONE } from './duel-core.js';

const WARRIOR = 0x1n; // RACE_WARRIOR
const where = (c) => ZONE[c.location] ?? String(c.location);

/** Indizes in list für die Namen. ctx: { own, atk(c), need: Set der Namen, die die Combo später noch braucht }. */
function indicesFor(list, names, name, ctx = {}) {
  const used = new Set();
  return names.map((n) => {
    let k = -1;
    if (n === '$gegner') {
      const best = list.map((c, i) => ({ i, c })).filter(({ i, c }) => !used.has(i) && c.controller !== ctx.own)
        .sort((a, b) => (ctx.atk?.(b.c) ?? 0) - (ctx.atk?.(a.c) ?? 0))[0];
      k = best ? best.i : -1;
    } else if (n === '$fremd') {
      k = list.findIndex((c, i) => !used.has(i) && c.controller === ctx.own && !ctx.mine?.has(name(c)));
    } else if (n === '$frei') {
      k = list.findIndex((c, i) => !used.has(i) && c.controller === ctx.own && c.location === L.HAND && !ctx.need?.has(name(c)));
    } else {
      const [base, nth = '1'] = n.split('#');
      const [card, at] = base.split('@');
      let seen = 0;
      k = list.findIndex((c, i) => !used.has(i) && name(c) === card && (!at || where(c) === at) && (seen += 1) === +nth);
    }
    if (k < 0) throw new Error(`nicht wählbar: ${n} (angeboten: ${list.map((c) => `${name(c)}@${where(c)}`).join(', ')})`);
    used.add(k); return k;
  });
}

/** Antwort für einen Schritt auf die offene Frage p, oder null, wenn der Schritt nicht zu dieser Frage passt (wirft, wenn er passt,
 *  aber die Karte nicht angeboten wird). */
export function answer(p, step, name, ctx) {
  const [verb, arg = ''] = step.split(/:(.*)/s);
  const [card, nth = '1'] = arg.split('#');
  const nthIndex = (list) => {
    let seen = 0;
    const k = card === '$fremd' ? list.findIndex((c) => !ctx?.mine?.has(name(c))) : list.findIndex((c) => name(c) === card && (seen += 1) === +nth);
    if (k < 0) throw new Error(`${step}: nicht angeboten`);
    return k;
  };
  if (p.type === M.SELECT_IDLECMD) {
    const mset = p.monster_sets.some((c) => name(c) === card);
    const list = { summon: ['summons', IDLE.SELECT_SUMMON], sp: ['special_summons', IDLE.SELECT_SPECIAL_SUMMON], act: ['activates', IDLE.SELECT_ACTIVATE],
      set: mset ? ['monster_sets', IDLE.SELECT_MSET] : ['spell_sets', IDLE.SELECT_SPELL_SET] }[verb];
    if (list) return { type: R.SELECT_IDLECMD, action: list[1], index: nthIndex(p[list[0]]) };
    if (verb === 'bp') return { type: R.SELECT_IDLECMD, action: IDLE.TO_BP, index: null };
    if (verb === 'ep') return { type: R.SELECT_IDLECMD, action: IDLE.TO_EP, index: null };
    return null;
  }
  if (p.type === M.SELECT_BATTLECMD) {
    if (verb === 'attack') return { type: R.SELECT_BATTLECMD, action: BATTLE.SELECT_BATTLE, index: nthIndex(p.attacks) };
    if (verb === 'm2') return { type: R.SELECT_BATTLECMD, action: BATTLE.TO_M2, index: null };
    if (verb === 'ep') return { type: R.SELECT_BATTLECMD, action: BATTLE.TO_EP, index: null };
    if (verb === 'act') return { type: R.SELECT_BATTLECMD, action: BATTLE.SELECT_CHAIN, index: nthIndex(p.chains) };
    return null;
  }
  const names = arg.split(';').map((s) => s.trim()).filter(Boolean);
  if (verb === 'pick') {
    if (p.type === M.SELECT_CARD) return { type: R.SELECT_CARD, indicies: indicesFor(p.selects, names, name, ctx) };
    if (p.type === M.SELECT_TRIBUTE) return { type: R.SELECT_TRIBUTE, indicies: indicesFor(p.selects, names, name, ctx) };
    if (p.type === M.SELECT_SUM) return { type: R.SELECT_SUM, indicies: indicesFor(p.selects, names, name, ctx) };
    if (p.type === M.SELECT_UNSELECT_CARD) return { type: R.SELECT_UNSELECT_CARD, index: names[0] === '-' ? null : indicesFor(p.select_cards, names.slice(0, 1), name, ctx)[0] };
    return null;
  }
  if (verb === 'chain' && p.type === M.SELECT_CHAIN) return { type: R.SELECT_CHAIN, index: nthIndex(p.selects) };
  if ((verb === 'yes' || verb === 'no') && p.type === M.SELECT_EFFECTYN) return { type: R.SELECT_EFFECTYN, yes: verb === 'yes' };
  if ((verb === 'yes' || verb === 'no') && p.type === M.SELECT_YESNO) return { type: R.SELECT_YESNO, yes: verb === 'yes' };
  if (verb === 'opt' && p.type === M.SELECT_OPTION) return { type: R.SELECT_OPTION, index: +arg };
  if (verb === 'pos' && p.type === M.SELECT_POSITION) return { type: R.SELECT_POSITION, position: arg === 'def' ? P.FACEUP_DEFENSE : P.FACEUP_ATTACK };
  return null;
}

/** Namen, die in den restlichen Schritten vorkommen (für $frei: diese Karten nicht abwerfen). */
export const needed = (steps) => new Set(steps.flatMap((s) => (s.split(/:(.*)/s)[1] ?? '').split(';')).map((n) => n.split(/[#@]/)[0].trim()).filter((n) => n && n[0] !== '$' && n !== '-'));

/** Kontext für answer() aus Sicht des Spielers own; spec liefert die eigenen Combo-Karten für $fremd. */
export const context = (g, own, steps, spec) => ({ own, need: needed(steps), mine: new Set((spec?.karten ?? []).filter((k) => k.seite === 'me').map((k) => k.karte).concat('Fluff Token')), atk: (c) => { const x = c.location === L.MZONE && g.view()[c.controller].mz[c.sequence]; return x && !(x.position & P.FACEDOWN) ? x.attack : 0; } }); // verdeckte Monster: ATK unbekannt

/** Passt die Stellung zum Plan? deck = eigene Decklist ({ main: [codes] }), table = cardTable. Nur eigenes Wissen und offenes Brett. */
export function ready(spec, g, own, deck, table) {
  const name = (c) => table.name(c.code ?? c);
  const v = g.view(); const mine = v[own]; const foe = v[1 - own];
  if (mine.mz.some(Boolean)) return false; // alle Pläne beginnen mit leerem eigenen Monsterfeld
  if (g.turn === 1 && spec.schritte.includes('bp')) return false; // im ersten Zug keine Battle Phase
  const count = (cards) => cards.reduce((m, c) => m.set(name(c), (m.get(name(c)) ?? 0) + 1), new Map());
  const hand = count(mine.hand); const gy = count(mine.gy); const extra = count(mine.extra);
  const inDeck = new Map(); for (const c of deck.main) inDeck.set(name(c), (inDeck.get(name(c)) ?? 0) + 1);
  for (const c of [...mine.hand, ...mine.mz, ...mine.st, ...mine.gy, ...mine.banished].filter(Boolean)) inDeck.set(name(c.code), (inDeck.get(name(c.code)) ?? 0) - 1);
  const want = { hand: new Map(), deck: new Map(), gy: new Map(), extra: new Map() }; let free = 0;
  for (const k of spec.karten) {
    if (k.seite !== 'me') continue;
    if (k.frei) { free += 1; continue; }
    if (want[k.ort]) want[k.ort].set(k.karte, (want[k.ort].get(k.karte) ?? 0) + 1);
  }
  const has = (pool, w) => [...w].every(([n, k]) => (pool.get(n) ?? 0) >= k);
  if (!has(hand, want.hand) || !has(inDeck, want.deck) || !has(gy, want.gy) || !has(extra, want.extra)) return false;
  if (mine.hand.length < [...want.hand.values()].reduce((s, k) => s + k, 0) + free) return false;
  const gc = spec.gegner ?? {};
  const mons = foe.mz.filter(Boolean); const up = mons.filter((c) => !(c.position & P.FACEDOWN));
  if (gc.monsterMin != null && mons.length < gc.monsterMin) return false;
  if (gc.monsterMax != null && mons.length > gc.monsterMax) return false;
  if (gc.offenAtkMin != null && !up.some((c) => c.attack >= gc.offenAtkMin)) return false;
  // Colossal Fighter bekommt 100 ATK je Krieger in beiden Friedhöfen; das Ziel muss mit Armory Arm (+1000) darüber liegen.
  const warriors = [...mine.gy, ...foe.gy].filter((c) => (table.data.get(c.code)?.race ?? 0n) & WARRIOR).length;
  if (gc.ueberColossal && !up.some((c) => c.attack + 1000 > 2800 + 100 * warriors)) return false;
  if (gc.offenStufe != null && !up.some((c) => table.data.get(c.code)?.level === gc.offenStufe)) return false;
  if (gc.lpMax != null && g.lp[1 - own] > gc.lpMax) return false;
  return true;
}

/** Bot-Haken: prüft zu Beginn der eigenen Main Phase 1 die Pläne der Reihe nach und spielt den ersten passenden.
 *  Passt ein Schritt nicht zur Frage: Kettenfenster passen, Position Angriff, andere Fragen dem normalen Bot lassen;
 *  ein Hauptphasen- oder Kampfmenü, das nicht passt, beendet den Plan (normaler Bot übernimmt). Rückgabe undefined = normaler Bot.
 *  opts: { table, deck, combos, log? } */
export function comboHook({ table, deck, combos, log }) {
  const name = (c) => table.name(c.code ?? c);
  let run = null; let checkedTurn = -1;
  return (m, g) => {
    const own = g.bot;
    if (g.active !== own) { run = null; return undefined; }
    if (!run && m.type === M.SELECT_IDLECMD && g.phase === 4 && checkedTurn !== g.turn) {
      checkedTurn = g.turn;
      const spec = combos.find((s) => ready(s, g, own, deck, table));
      if (spec) { run = { spec, steps: [...spec.schritte], turn: g.turn }; log?.push(`Zug ${g.turn}: Plan ${spec.id}`); }
    }
    if (!run || run.turn !== g.turn) { run = null; return undefined; }
    const step = run.steps[0];
    let resp = null;
    try { resp = step ? answer(m, step, name, context(g, own, run.steps.slice(1), run.spec)) : null; } catch (err) { log?.push(`Plan ${run.spec.id} abgebrochen: ${err.message} | zuletzt: ${g.log.slice(0, 4).join(' / ')}`); run = null; return undefined; }
    if (resp) { run.steps.shift(); if (!run.steps.length) { log?.push(`Plan ${run.spec.id} fertig`); run = null; } return resp; }
    if (m.type === M.SELECT_CHAIN) return { type: R.SELECT_CHAIN, index: m.forced ? 0 : null };
    if (m.type === M.SELECT_POSITION) return { type: R.SELECT_POSITION, position: P.FACEUP_ATTACK };
    if (m.type === M.SELECT_IDLECMD || m.type === M.SELECT_BATTLECMD) { log?.push(`Plan ${run.spec.id} abgebrochen bei „${step}“ | zuletzt: ${g.log.slice(0, 4).join(' / ')}`); run = null; }
    return undefined;
  };
}
