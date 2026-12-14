// Run: node --no-warnings scripts/arena/indicators.test.mjs  (Indikatoren an gebauten Prompts, ohne Engine-Partie)
import assert from 'node:assert/strict';
import { L, P, M, IDLE, BATTLE } from '../../js/duel-core.js';
import { indicatorHook, gameIndicators, bestDamage } from './indicators.mjs';

const NAMES = { 1: 'Jinzo', 2: 'Cyber Dragon', 3: 'Scapegoat Token', 4: 'Big Foe', 5: 'Book of Moon', 6: 'Brain Control' };
const table = { name: (c) => NAMES[c] ?? `#${c}`, data: new Map([[3, { type: 0x4000 | 0x1 }], [4, { type: 0x1 }]]) };
const side = (o = {}) => ({ hand: [], mz: [null, null, null, null, null], st: [null, null, null, null, null], field: null, gy: [], banished: [], extra: [], deck: 30, ...o });
// Spiel aus Sicht des Bots (Spieler 1). board(): [ich, Bot]
const game = (board, o = {}) => ({ me: 0, bot: 1, active: 1, turn: 2, phase: 4, lp: [8000, 8000], winner: null, events: [], view: () => board(), ...o });
const idle = (o = {}) => ({ type: M.SELECT_IDLECMD, summons: [], special_summons: [], repositions: [], monster_sets: [], spell_sets: [], activates: [], to_bp: false, to_ep: true, ...o });
const toEp = { action: IDLE.TO_EP, index: null };
const inHand = (code) => ({ code, controller: 1, location: L.HAND, sequence: 0 });

// bestDamage: 2000 räumt den 1000er (1000 Schaden), 1500 geht direkt = 2500; ohne Gegner einfach die Summe
assert.equal(bestDamage([2000, 1500], [{ v: 1000, atk: true }]), 2500);
assert.equal(bestDamage([1000, 1000], []), 2000);
assert.equal(bestDamage([1000], [{ v: 1500, atk: false }]), 0, 'kommt nicht durch die Verteidigung');

// missedLethal: 2500 direkt gegen 1000 LP und die Battle Phase verlassen = Treffer; gegen 4000 LP nicht
{
  const board = () => [side(), side({ mz: [{ code: 2, attack: 2500, position: P.FACEUP_ATTACK }, null, null, null, null] })];
  const battle = { type: M.SELECT_BATTLECMD, attacks: [{ code: 2, can_direct: true, sequence: 0, location: L.MZONE }], chains: [] };
  for (const [lp, want] of [[1000, 1], [4000, 0]]) {
    const g = game(board, { lp: [lp, 8000] }); const rec = indicatorHook(table, {});
    rec.observe(battle, g, { action: BATTLE.TO_EP, index: null });
    const r = gameIndicators(g, rec);
    assert.equal(r.ind.missedLethal.hit, want, `missedLethal bei ${lp} LP`);
    assert.equal(r.ind.lethalNotConverted.hit, want, `Feld-Lethal bei ${lp} LP`);
  }
  // angegriffen statt verlassen: kein harter Fund
  const g = game(board, { lp: [1000, 8000] }); const rec = indicatorHook(table, {});
  rec.observe(battle, g, { action: BATTLE.SELECT_BATTLE, index: 0 });
  assert.equal(gameIndicators(g, rec).ind.missedLethal.hit, 0);
}

// keyCardDead: Jinzo angeboten und am Zugende noch in der Hand, in 2 eigenen Zügen = Treffer; in 1 Zug nicht; holdCards nie
{
  const run = (turns, plan) => {
    const board = () => [side(), side({ hand: [{ code: 1 }] })];
    const g = game(board); const rec = indicatorHook(table, plan);
    for (const t of turns) { g.turn = t; rec.observe(idle({ summons: [inHand(1)] }), g, toEp); }
    return gameIndicators(g, rec).ind.keyCardDead;
  };
  assert.equal(run([2, 4], { keyCards: ['Jinzo'] }).hit, 1);
  assert.equal(run([2], { keyCards: ['Jinzo'] }).hit, 0);
  assert.equal(run([2, 4], { keyCards: ['Jinzo'], holdCards: ['Jinzo'] }).opp, 0, 'gehaltene Karte zählt nicht');
  assert.equal(run([2, 4], {}), undefined, 'ohne Plan kein Indikator');
}

// normalSummonUnused: angeboten, Zug beendet = Treffer; beschworen = kein Treffer
{
  const board = () => [side(), side({ hand: [{ code: 2 }] })];
  const g = game(board); const rec = indicatorHook(table, {});
  rec.observe(idle({ summons: [inHand(2)] }), g, toEp);
  const r = gameIndicators(g, rec).ind.normalSummonUnused;
  assert.equal(r.hit, 1); assert.deepEqual(r.rate, [1, 1]); assert.deepEqual(r.names, ['Cyber Dragon']);
  const g2 = game(board); const rec2 = indicatorHook(table, {});
  rec2.observe(idle({ summons: [inHand(2)] }), g2, { action: IDLE.SELECT_SUMMON, index: 0 });
  g2.turn = 3; g2.active = 0; rec2.observe(idle(), g2, toEp); // Gegnerzug schließt den Zug ab
  assert.deepEqual(gameIndicators(g2, rec2).ind.normalSummonUnused.rate, [0, 1]);
}

// removalWaste: Brain Control nimmt den Spielstein, obwohl ein 2500er wählbar war
{
  const foe = side({ mz: [{ code: 3, attack: 0, position: P.FACEUP_DEFENSE }, { code: 4, attack: 2500, position: P.FACEUP_ATTACK }, null, null, null] });
  const g = game(() => [foe, side()]); const rec = indicatorHook(table, {});
  rec.observe(idle({ activates: [inHand(6)] }), g, { action: IDLE.SELECT_ACTIVATE, index: 0 });
  const pick = { type: M.SELECT_CARD, min: 1, max: 1, selects: [0, 1].map((s) => ({ code: foe.mz[s].code, controller: 0, location: L.MZONE, sequence: s })) };
  rec.observe(pick, g, { indicies: [0] });
  assert.deepEqual(gameIndicators(g, rec).ind.removalWaste.rate, [1, 1]);
  const ok = indicatorHook(table, {});
  ok.observe(idle({ activates: [inHand(6)] }), g, { action: IDLE.SELECT_ACTIVATE, index: 0 });
  ok.observe(pick, g, { indicies: [1] });
  assert.deepEqual(gameIndicators(g, ok).ind.removalWaste.rate, [0, 1]);
}

console.log('indicators: all checks passed');
