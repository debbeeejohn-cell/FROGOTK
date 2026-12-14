// Run: node --no-warnings js/advisor/live.test.mjs  (Live-Evaluation: Trail-Nachspiel, Risiko aus der Kontext-DB, Gewinnersuche)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadCore, cardTable, newGame, L, P, M, R, IDLE, BATTLE } from '../duel-core.js';
import { advisorHook } from './index.js';
import { branch } from './probe.js';
import { makeContext } from './context.js';
import { playOut, riskOf, bound, plant, chooseRisk } from './live.js';

const json = (f) => JSON.parse(fs.readFileSync(new URL(`../../data/${f}`, import.meta.url)));
const table = cardTable(json('core-cards.json'));
const { scripts } = json('core-scripts.json');
const id = new Map(json('cards.json').cards.map((c) => [c.name, c.id]));
const weights = json('advisor-weights.json');
const kb = makeContext(json('card-context.json'), table);
const lib = await loadCore();
const n = (x) => id.get(x) ?? assert.fail(`unbekannt: ${x}`);
const many = (name, k) => Array(k).fill(n(name));

const hand = (side, card, seq = 0) => ({ side, code: n(card), location: L.HAND, sequence: seq, position: P.FACEDOWN });
const set = (side, card, seq = 0) => ({ side, code: n(card), location: L.SZONE, sequence: seq, position: P.FACEDOWN });
const mon = (side, card, seq = 0) => ({ side, code: n(card), location: L.MZONE, sequence: seq, position: P.FACEUP_ATTACK });
const deck = (side, codes) => codes.map((code) => ({ side, code, location: L.DECK }));

// Ich passe immer (wie index.test.mjs), der Bot spielt mit dem Live-Advisor. Ergebnis: Log, Sieger, Fehler der Engine.
function play({ cards, me, bot, lp = { me: 8000, bot: 8000 }, perfectInfo = false, untilTurn = 3 }) {
  const opts = { lib, table, scripts, me, bot, start: { lp, cards }, botPlays: true, seed: [1n, 2n, 3n, 4n], perfectInfo };
  opts.botHook = advisorHook(opts, weights, { worlds: 2, chain: false, live: true, kb });
  const g = newGame(opts);
  for (let i = 0; i < 200 && g.prompt && g.turn < untilTurn; i += 1) {
    const m = g.prompt;
    g.respond(m.type === M.SELECT_IDLECMD ? { type: R.SELECT_IDLECMD, action: IDLE.TO_EP, index: null }
      : m.type === M.SELECT_BATTLECMD ? { type: R.SELECT_BATTLECMD, action: BATTLE.TO_EP, index: null }
        : m.type === M.SELECT_CHAIN ? { type: R.SELECT_CHAIN, index: m.forced ? 0 : null }
          : m.type === M.SELECT_EFFECTYN ? { type: R.SELECT_EFFECTYN, yes: false } : { type: R.SELECT_YESNO, yes: false });
  }
  const out = { log: structuredClone(g.advisorLog ?? []), winner: g.winner === g.bot ? 'bot' : g.winner === g.me ? 'me' : null, errors: [...g.errors], spent: g.whatIfSpent ?? 0 };
  g.close();
  return out;
}

// (a) Trail: Die zweite Aktion im Zug wird gemessen, die Probewelt spielt die erste nach. Bora lässt sich nur spezialbeschwören,
// wenn schon ein anderer Blackwing liegt; eine zweite Normalbeschwörung gibt es nicht.
const bw = { main: [n('Blackwing - Gale the Whirlwind'), n('Blackwing - Bora the Spear'), n('Blackwing - Kalut the Moon Shadow'), ...many('Dark Armed Dragon', 20)], extra: [] };
const frogs = { main: [...many('Des Frog', 20), ...many('Pot of Avarice', 3)], extra: [] };
const trailCards = [hand('bot', 'Blackwing - Gale the Whirlwind', 0), hand('bot', 'Blackwing - Bora the Spear', 1), hand('bot', 'Blackwing - Kalut the Moon Shadow', 2),
  ...deck('bot', many('Dark Armed Dragon', 10)), ...deck('me', many('Des Frog', 10))];
const a = play({ cards: trailCards, me: frogs, bot: bw });
assert.deepEqual(a.errors, [], 'every live decision was legal');
const mains = a.log.filter((e) => e.kind === 'main' && e.turn === 2);
assert.ok(mains.length >= 2, `more than one decision in the turn: ${mains.length}`);
const later = mains.find((e) => e.trail >= 1 && e.anchor === 'zuganfang' && e.candidates.length);
assert.ok(later, 'a later decision was measured from the turn start with the trail replayed');
assert.ok(!later.candidates.some((c) => c.label.startsWith('Normalbeschwören')), 'the Normal Summon is used up');

// Direkt in der Probewelt: nach „Normalbeschwören Gale“ ist Bora spezialbeschwörbar, eine zweite Normalbeschwörung nicht.
const opts = { lib, table, scripts, me: frogs, bot: bw };
const start = { lp: { me: 8000, bot: 8000 }, cards: trailCards };
const live = { trail: [{ action: IDLE.SELECT_SUMMON, code: n('Blackwing - Gale the Whirlwind') }], check: () => true };
assert.ok(branch(opts, start, { action: IDLE.SELECT_SPECIAL_SUMMON, code: n('Blackwing - Bora the Spear') }, live), 'Bora after Gale');
assert.equal(branch(opts, start, { action: IDLE.SELECT_SUMMON, code: n('Blackwing - Kalut the Moon Shadow') }, live), null, 'no second Normal Summon');
assert.equal(branch(opts, start, { action: IDLE.SELECT_SPECIAL_SUMMON, code: n('Blackwing - Bora the Spear') }, { trail: [], check: () => true }), null, 'without the trail Bora cannot come out');

// (b) Risiko: Der Gegner hat ein Monster und 1 gesetzte Karte, in seiner Liste ist Bottomless Trap Hole häufig.
// Sirocco (2000 ATK) löst BTH aus, Armageddon Knight (1400) nicht. AK schickt Jinzo aus dem Deck; oben liegt DAD.
const bthList = { main: [...many('Des Frog', 20), ...many('Bottomless Trap Hole', 3), n('Mirror Force')], extra: [] };
const riskBot = { main: [n('Blackwing - Sirocco the Dawn'), n('Armageddon Knight'), n('Return from the Different Dimension'), ...many('Jinzo', 20)], extra: [] };
const riskCards = (setCard, extra = []) => [hand('bot', 'Blackwing - Sirocco the Dawn', 0), hand('bot', 'Armageddon Knight', 1), ...extra,
  mon('me', 'Des Frog', 0), set('me', setCard, 0), ...deck('bot', [...many('Jinzo', 9), n('Dark Armed Dragon')]), ...deck('me', many('Des Frog', 10))];
const first = (r) => r.log.find((e) => e.kind === 'main' && e.turn === 2);
const cand = (e, label) => e.candidates.find((c) => c.label === label) ?? assert.fail(`kein Kandidat ${label}: ${e.candidates.map((c) => c.label).join(' | ')}`);
const SIR = 'Normalbeschwören Blackwing - Sirocco the Dawn'; // ohne Tribut, weil nur der Gegner ein Monster hat
const AK = 'Normalbeschwören Armageddon Knight';

const plain = first(play({ cards: riskCards('Bottomless Trap Hole'), me: bthList, bot: riskBot }));
assert.equal(plain.chosen, AK, 'live plays Armageddon Knight into a likely Bottomless Trap Hole');
const sir = cand(plain, SIR);
assert.ok(sir.parts.risk < 0 && sir.risk.threats[0].card === 'Bottomless Trap Hole', 'the threat is named');
near(sir.risk.threats[0].p, 0.75, 'P(BTH) from the decklist');
assert.equal(cand(plain, AK).parts.risk, 0, '1400 ATK does not trigger it');

// Der Belief liest die echte verdeckte Karte nicht: eine harmlose echte Karte ändert nichts (auch nicht „Was wäre wenn“)
const harmlessReal = first(play({ cards: riskCards('Pot of Avarice'), me: bthList, bot: riskBot }));
assert.deepEqual(harmlessReal.candidates.map((c) => c.total), plain.candidates.map((c) => c.total));
assert.deepEqual(harmlessReal.whatif, plain.whatif, 'what-if reads only the belief');

// (d) Was wäre wenn. plant: die vermutete Karte in den verdeckten Platz, Menge gleich (Tausch mit einer Kopie aus dem Deck)
const pstart = { lp: { me: 8000, bot: 8000 }, cards: [set('me', 'Pot of Avarice', 2), ...deck('me', [n('Des Frog'), n('Bottomless Trap Hole')])] };
const planted = plant(pstart, 2, n('Bottomless Trap Hole'));
const codesOf = (st) => st.cards.map((c) => c.code).sort();
assert.equal(planted.cards[0].code, n('Bottomless Trap Hole'), 'planted in slot 2');
assert.deepEqual(codesOf(planted), codesOf(pstart), 'same cards, only swapped');
assert.equal(pstart.cards[0].code, n('Pot of Avarice'), 'the start stays untouched (copy)');
assert.equal(plant(pstart, 0, n('Bottomless Trap Hole')), null, 'no face-down card in slot 0');

// playOut mit foe: Der Gegner aktiviert nur die genannte Karte. Sirocco wird verbannt, der Knight (1400) löst BTH nicht aus.
const wopts = { lib, table, scripts, me: bthList, bot: riskBot };
const wstart = { lp: { me: 8000, bot: 8000 }, cards: riskCards('Bottomless Trap Hole') };
const nsum = (name) => [{ action: IDLE.SELECT_SUMMON, code: n(name) }];
const onField = (st, name) => st.own.mz.some((c) => c?.code === n(name));
const sBth = playOut(wopts, wstart, [], nsum('Blackwing - Sirocco the Dawn'), () => true, { code: n('Bottomless Trap Hole') });
assert.ok(sBth.before && sBth.end && sBth.end.own.banished.some((c) => c.code === n('Blackwing - Sirocco the Dawn')), 'Sirocco banished by BTH');
const sNone = playOut(wopts, wstart, [], nsum('Blackwing - Sirocco the Dawn'), () => true, { code: 0 });
assert.ok(onField(sNone.end, 'Blackwing - Sirocco the Dawn'), 'scenario "nothing": the foe passes, Sirocco stays');
assert.ok(sNone.end.lp[1] < sNone.before.lp[1], 'and attacks until the end of the turn (Battle Phase included)');
assert.ok(onField(playOut(wopts, wstart, [], nsum('Armageddon Knight'), () => true, { code: n('Bottomless Trap Hole') }).end, 'Armageddon Knight'), 'the Knight does not trigger BTH');
assert.equal(playOut(wopts, wstart, [], nsum('Armageddon Knight'), () => true).before, undefined, 'without foe nothing extra (lethal search unchanged)');

// whatIf auf der BTH-Stellung: Matrix Sirocco × Knight × {nichts, BTH}; die Knight-BTH-Zelle wird nicht gespielt (BTH trifft ihn nicht).
const wi = plain.whatif;
assert.ok(wi, 'what-if ran at the turn-start anchor');
const row = (label) => wi.rows.find((r) => r.label === label) ?? assert.fail(`keine Zeile ${label}: ${wi.rows.map((r) => r.label)}`);
const bthCell = (label) => row(label).cells.find((c) => c.scenario === 'Bottomless Trap Hole');
assert.equal(bthCell('Armageddon Knight').sim, false, 'Knight-BTH cell not simulated');
assert.equal(bthCell('Armageddon Knight').value, row('Armageddon Knight').cells[0].value, 'it has the value of "nothing"');
assert.equal(bthCell('Sirocco').sim, true);
assert.ok(bthCell('Sirocco').value < row('Sirocco').cells[0].value, 'BTH costs Sirocco');
assert.equal(plain.chosen, AK);
assert.ok(wi.why.startsWith('Armageddon Knight statt Sirocco'), wi.why);
assert.ok(wi.cost > 0 && wi.cost <= weights.whatIfBudget, `budget: ${wi.cost}`);
console.log(`  Was wäre wenn: ${wi.why}`);

// Harmlose Liste (keine Falle, die eine Beschwörung trifft): kein whatIf, keine Kosten
const calm = play({ cards: riskCards('Pot of Avarice'), me: { main: [...many('Des Frog', 20), ...many('Pot of Avarice', 3)], extra: [] }, bot: riskBot });
assert.ok(!calm.log.some((e) => e.whatif), 'no what-if without threats');
assert.equal(calm.spent, 0, 'and no cost');

// chooseRisk, rein: λ = 0 Erwartung, λ = 1 schlimmster Fall, hinten liegend (lead −3) halbiert sich die Vorsicht
const rows = () => [{ label: 'mutig', E: 1, W: 0 }, { label: 'sicher', E: 0.7, W: 0.5 }];
assert.equal(chooseRisk(rows(), 0, 0).best.label, 'mutig');
assert.equal(chooseRisk(rows(), 1, 0).best.label, 'sicher');
assert.equal(chooseRisk(rows(), 0.5, 0).best.label, 'sicher', '0.5 vs 0.6');
const behind = chooseRisk(rows(), 0.5, -3);
assert.equal(behind.lambda, 0.25);
assert.equal(behind.best.label, 'mutig', 'whoever is behind must dare something: 0.75 vs 0.65');
assert.equal(chooseRisk(rows(), 0.5, 3).lambda, 0.75, 'ahead: more caution');

// Mit gesetzter Return from the Different Dimension ist das Verbannen beantwortet: Sirocco wird kaum noch bestraft.
// Auf der Hand zählt sie nicht (eine Falle aus der Hand lässt sich nicht aktivieren).
const inHand = first(play({ cards: riskCards('Bottomless Trap Hole', [hand('bot', 'Return from the Different Dimension', 2)]), me: bthList, bot: riskBot }));
near(cand(inHand, SIR).parts.risk, sir.parts.risk, 'a trap in hand is no answer');
const back = first(play({ cards: riskCards('Bottomless Trap Hole', [set('bot', 'Return from the Different Dimension', 0)]), me: bthList, bot: riskBot }));
near(cand(back, SIR).parts.risk, sir.parts.risk * weights.riskMitigated, 'risk scaled by riskMitigated');

// Perfekte Information (nur Debug): echte BTH -> AK, echte harmlose Karte -> Sirocco
assert.equal(first(play({ cards: riskCards('Bottomless Trap Hole'), me: bthList, bot: riskBot, perfectInfo: true })).chosen, AK);
const safe = first(play({ cards: riskCards('Pot of Avarice'), me: bthList, bot: riskBot, perfectInfo: true }));
assert.equal(cand(safe, SIR).parts.risk, 0);
assert.equal(safe.chosen, SIR, 'without the trap Sirocco is the better play');

// (c) Gewinnersuche, sichere Line: Gegner 2300 LP, kein Monster, 1 gesetzte Karte; seine Liste hat nur Mirror Force als Falle.
// Direkt angreifen oder Goyo Guardian (2800) laufen in Mirror Force. Brionac (2300) schickt die gesetzte Karte auf die Hand
// (Kosten: 1 Handkarte) und greift dann direkt an: genau tödlich.
const mfList = { main: [...many('Des Frog', 20), ...many('Mirror Force', 3)], extra: [] };
const synBot = { main: [n('Blackwing - Gale the Whirlwind'), n('Blackwing - Kalut the Moon Shadow'), ...many('Dark Armed Dragon', 20)],
  extra: [n('Brionac, Dragon of the Ice Barrier'), n('Goyo Guardian'), n('Blackwing Armed Wing')] };
const lethalCards = [mon('bot', 'Blackwing - Gale the Whirlwind', 0), mon('bot', 'Blackwing - Kalut the Moon Shadow', 1), hand('bot', 'Dark Armed Dragon', 0),
  set('me', 'Mirror Force', 0), ...deck('bot', many('Dark Armed Dragon', 10)), ...deck('me', many('Des Frog', 10)),
  ...synBot.extra.map((code) => ({ side: 'bot', code, location: L.EXTRA }))];
const t0 = performance.now();
const c = play({ cards: lethalCards, me: mfList, bot: synBot, lp: { me: 2300, bot: 8000 } });
const ms = performance.now() - t0;
assert.deepEqual(c.errors, []);
assert.equal(c.winner, 'bot', 'the bot wins this turn');
const lethal = c.log.find((e) => e.kind === 'lethal' && e.chosen);
assert.ok(lethal, 'a lethal line was found');
assert.equal(lethal.rate, 1, `safe line: ${lethal.chosen}`);
assert.deepEqual(lethal.plan[0], { action: IDLE.SELECT_SPECIAL_SUMMON, code: n('Brionac, Dragon of the Ice Barrier') }, 'Brionac, not Goyo Guardian');
// Gegenprobe in derselben Stellung (die echte gesetzte Karte ist Mirror Force, der Gegner aktiviert sie): nur Brionac gewinnt
const lopts = { lib, table, scripts, me: mfList, bot: synBot };
const lstart = { lp: { me: 2300, bot: 8000 }, cards: lethalCards };
const ss = (name) => [{ action: IDLE.SELECT_SPECIAL_SUMMON, code: n(name) }];
assert.equal(playOut(lopts, lstart, [], [...ss('Brionac, Dragon of the Ice Barrier'), { action: IDLE.TO_BP, code: null }], () => true).won, true);
assert.equal(playOut(lopts, lstart, [], [...ss('Goyo Guardian'), { action: IDLE.TO_BP, code: null }], () => true).won, false);
assert.equal(playOut(lopts, lstart, [], ss('Goyo Guardian'), () => true).won, false, 'Goyo Guardian runs into Mirror Force');
assert.equal(playOut(lopts, lstart, [], [{ action: IDLE.TO_BP, code: null }], () => true).won, false, 'attacking right away too');
console.log(`  Gewinnersuche: ${lethal.chosen}, ${lethal.starts} Starts, ganze Partie ${(ms / 1000).toFixed(1)} s`);

// Plan zerbricht in einer passenden Welt (der zweite Angriff fehlt, Goyo ist zerstört): Niederlage der Line, kein Ausfall
assert.deepEqual(playOut(lopts, lstart, [], [...ss('Goyo Guardian'), { action: IDLE.TO_BP, code: null }, { action: BATTLE.SELECT_BATTLE, code: n('Goyo Guardian'), battle: true }, { action: BATTLE.SELECT_BATTLE, code: n('Goyo Guardian'), battle: true }], () => true)?.won, false);
assert.equal(playOut(lopts, lstart, [], [], () => false), null, 'a world that does not fit stays out');

// Risiko ohne Engine, an gebauten Ansichten: Royal Oppression wirkt erst offen (dann sicher), Beschwörungseffekte zählen als Beschwörung
const side = (o = {}) => ({ hand: [], mz: [null, null, null, null, null], st: [null, null, null, null, null], field: null, gy: [], banished: [], extra: [], deck: 30, ...o });
const fake = (foeSt) => ({ me: 0, bot: 1, phase: 4, lp: [8000, 8000], view: () => [side({ st: [foeSt, null, null, null, null] }), side()] });
const ropts = { table, me: { main: many('Royal Oppression', 3) }, perfectInfo: true };
const rctx = { weights, tendencies: {} };
const spSirocco = { action: IDLE.SELECT_SPECIAL_SUMMON, code: n('Blackwing - Sirocco the Dawn') };
assert.equal(riskOf(spSirocco, fake({ code: n('Royal Oppression'), position: P.FACEDOWN }), ropts, rctx, kb).value, 0, 'set Royal Oppression is not active yet');
const ro = riskOf(spSirocco, fake({ code: n('Royal Oppression'), position: P.FACEUP }), { ...ropts, perfectInfo: false }, rctx, kb);
assert.ok(ro.value > 0 && ro.p === 1, `active Royal Oppression negates for sure: ${JSON.stringify(ro)}`);
const bthDown = fake({ code: n('Bottomless Trap Hole'), position: P.FACEDOWN });
const toad = riskOf({ action: IDLE.SELECT_ACTIVATE, code: n('Substitoad') }, bthDown, ropts, rctx, kb);
assert.ok(toad.value > 0 && toad.threats[0].card === 'Bottomless Trap Hole', 'Substitoad summons: BTH may hit the summoned frog');

// Vorfilter: Monster aus der eigenen Decklist zählen mit (Frösche kommen aus dem Deck aufs Feld)
const empty = { me: 0, bot: 1, phase: 4, lp: [8000, 8000], view: () => [side(), side()] };
assert.ok(bound(empty, { type: M.SELECT_IDLECMD }, { table, bot: { main: many('Des Frog', 3) } }) >= 3 * 1900, 'deck monsters are in the bound');
assert.equal(bound(empty, { type: M.SELECT_IDLECMD }, { table, bot: { main: many('Des Frog', 3) } }, kb), 0, 'without a searcher in hand or field no deck monster counts');
const withHand = (codes) => ({ ...empty, view: () => [side(), side({ hand: codes.map((code) => ({ code })) })] });
assert.equal(bound(withHand([n('Blackwing - Shura the Blue Flame')]), { type: M.SELECT_IDLECMD }, { table, bot: { main: [] } }, kb), 1800, 'one body from the hand');
assert.equal(bound(withHand([n('Limiter Removal')]), { type: M.SELECT_IDLECMD }, { table, bot: { main: [] } }, kb), Infinity, 'an OTK enabler in hand always searches');
assert.equal(bound(withHand([n('Dark Armed Dragon')]), { type: M.SELECT_IDLECMD }, { table, bot: { main: [] } }, kb), 2800, 'DAD is one body (its removal does not raise the bound)');

function near(x, y, msg) { assert.ok(Math.abs(x - y) < 1e-9, `${msg}: ${x} !~ ${y}`); }

console.log('advisor live: all checks passed');
