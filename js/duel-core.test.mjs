// Run: node --no-warnings js/duel-core.test.mjs  (Bot Duel on the real engine, needs data/core-*.json)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadCore, cardTable, newGame, traceOf, compareCombo, comboChecks, comboFits, M, R, IDLE, BATTLE } from './duel-core.js';
import { features, score, pickSoftmax, WEIGHTS, CHAIN_WHEN, mainCandidates, botPlay } from './decide.js';
import { snapshot, rollout, lookahead } from './lookahead.js';
import { L, P, seededRandom, seedWords, botAnswer } from './duel-core.js';

const json = (f) => JSON.parse(fs.readFileSync(new URL(`../data/${f}`, import.meta.url)));
const table = cardTable(json('core-cards.json'));
const { scripts } = json('core-scripts.json');
const id = new Map(json('cards.json').cards.map((c) => [c.name, c.id]));
const decks = json('decks.json');
const codes = (deck) => ({
  main: deck.main.flatMap((c) => Array(c.count).fill(id.get(c.card))),
  extra: (deck.extra || []).flatMap((c) => Array(c.count).fill(id.get(c.card)))
});
const lib = await loadCore();
const name = (c) => table.name(c.code);
const start = (extra = {}) => newGame({
  lib, table, scripts, me: codes(decks.frogOtk), bot: codes(decks.blackwing),
  hand: [id.get('Swap Frog'), id.get('Scapegoat')], seed: [5n, 6n, 7n, 8n], ...extra
});

// Swap Frog: Normal Summon -> optional trigger -> pick a WATER monster from the deck -> it hits the GY
function summonSwapFrog(g) {
  assert.equal(g.prompt.type, M.SELECT_IDLECMD);
  g.respond({ type: R.SELECT_IDLECMD, action: IDLE.SELECT_SUMMON, index: g.prompt.summons.findIndex((c) => name(c) === 'Swap Frog') });
  assert.equal(g.prompt.type, M.SELECT_EFFECTYN, 'summon trigger is offered');
  g.respond({ type: R.SELECT_EFFECTYN, yes: true });
  assert.equal(g.prompt.type, M.SELECT_CARD);
  assert.equal(g.hint, 'Select the card(s) to send to the GY');
  const pick = g.prompt.selects[0];
  g.respond({ type: R.SELECT_CARD, indicies: [0] });
  assert.deepEqual(g.view()[g.me].gy.map(name), [name(pick)]);
  assert.equal(g.prompt.type, M.SELECT_IDLECMD, 'no pointless chain window in my own Main Phase');
}

// Edison (Master Rule 1): the player going first draws
let g = start();
assert.equal(g.view()[g.me].hand.length, 6);
assert.equal(g.turn, 1);
// an answer the engine rejects is counted (g.rejected) and the same question stays open
assert.equal(g.rejected, 0);
g.respond({ type: R.SELECT_IDLECMD, action: IDLE.SELECT_SUMMON, index: 99 });
assert.equal(g.rejected, 1);
assert.equal(g.prompt.type, M.SELECT_IDLECMD);
summonSwapFrog(g);

// passive bot: draws and passes; then I attack directly and the LP drop automatically
g.respond({ type: R.SELECT_IDLECMD, action: IDLE.TO_EP, index: null });
assert.equal(g.turn, 3);
assert.equal(g.view()[g.bot].hand.length, 6);
g.respond({ type: R.SELECT_IDLECMD, action: IDLE.TO_BP, index: null });
assert.equal(g.prompt.type, M.SELECT_BATTLECMD);
g.respond({ type: R.SELECT_BATTLECMD, action: BATTLE.SELECT_BATTLE, index: 0 });
assert.equal(g.prompt.type, M.SELECT_CHAIN, 'attack declaration opens a chain window (Scapegoat)');
g.respond({ type: R.SELECT_CHAIN, index: null });
assert.deepEqual(g.lp, [8000, 7000]);
assert.deepEqual(g.errors, []);

// the bot activates its set Mirror Force on my attack
g = start({ preset: { spellTraps: [id.get('Mirror Force')] } });
summonSwapFrog(g);
g.respond({ type: R.SELECT_IDLECMD, action: IDLE.TO_EP, index: null });
g.respond({ type: R.SELECT_IDLECMD, action: IDLE.TO_BP, index: null });
g.respond({ type: R.SELECT_BATTLECMD, action: BATTLE.SELECT_BATTLE, index: 0 });
while (g.prompt?.type === M.SELECT_CHAIN) g.respond({ type: R.SELECT_CHAIN, index: null });
assert.ok(g.log.includes('Bot: aktiviert Mirror Force'));
assert.ok(g.view()[g.me].gy.some((c) => name(c) === 'Swap Frog'));
assert.deepEqual(g.lp, [8000, 8000]);

// Giant Trunade: eine verdeckte Karte des Bots kehrt auf die Hand zurück, das Protokoll nennt sie nicht (meine eigene schon)
g = start({ hand: [id.get('Giant Trunade'), id.get('Scapegoat')], preset: { spellTraps: [id.get('Mirror Force')] } });
g.respond({ type: R.SELECT_IDLECMD, action: IDLE.SELECT_SPELL_SET, index: g.prompt.spell_sets.findIndex((c) => name(c) === 'Scapegoat') });
g.respond({ type: R.SELECT_IDLECMD, action: IDLE.SELECT_ACTIVATE, index: g.prompt.activates.findIndex((c) => name(c) === 'Giant Trunade') });
while (g.prompt?.type === M.SELECT_CHAIN) g.respond({ type: R.SELECT_CHAIN, index: null });
assert.ok(g.view()[g.bot].hand.some((c) => name(c) === 'Mirror Force'));
assert.ok(g.log.includes('Verdeckte Karte: Zauber-/Fallenzone → Hand') && g.log.includes('Scapegoat: Zauber-/Fallenzone → Hand'));
assert.ok(!g.log.some((l) => l.includes('Mirror Force')));

// Scapegoat: 4 Sheep Tokens (separate passcodes; tokens have no script and must not error)
g = start();
g.respond({ type: R.SELECT_IDLECMD, action: IDLE.SELECT_ACTIVATE, index: g.prompt.activates.findIndex((c) => name(c) === 'Scapegoat') });
assert.deepEqual(g.view()[g.me].mz.map((c) => c && name(c)), Array(4).fill('Sheep Token').concat(null));
assert.deepEqual(g.errors, []);

// active bot: attacks with the lowest ATK first (Gorz rule), then the stronger monster
g = start({ botPlays: true, hand: Array(3).fill(id.get('Reckless Greed')), preset: { monsters: [id.get('Dark Armed Dragon'), id.get('Cyber Dragon')] } });
g.respond({ type: R.SELECT_IDLECMD, action: IDLE.TO_EP, index: null });
for (let i = 0; i < 20 && g.turn < 3 && g.prompt; i += 1) { // decline everything until my next turn
  const t = g.prompt.type;
  g.respond(t === M.SELECT_CHAIN ? { type: R.SELECT_CHAIN, index: null } : t === M.SELECT_EFFECTYN ? { type: R.SELECT_EFFECTYN, yes: false } : { type: R.SELECT_YESNO, yes: false });
}
const atkOf = new Map(json('cards.json').cards.map((c) => [c.name, c.atk]));
const attacks = g.log.filter((l) => l.includes('greift an')).reverse().map((l) => atkOf.get(l.slice(5, l.indexOf(' greift an'))));
assert.ok(attacks.length >= 2 && attacks.includes(2100) && attacks.includes(2800), `bot attacked with ${attacks}`);
assert.deepEqual(attacks, [...attacks].sort((x, y) => x - y), 'lowest ATK attacks first');
assert.ok(g.lp[g.me] <= 8000 - attacks.reduce((sum, n) => sum + n, 0)); // hand effects like Kalut can add damage
assert.deepEqual(g.errors, []);

// Blackwing bot follows the deck plan: free Special Summons and a Synchro, then wins against a player who only passes
g = start({ botPlays: true, hand: [], seed: [3n, 1n, 4n, 1n] });
for (let i = 0; i < 200 && g.prompt; i += 1) {
  const p = g.prompt;
  g.respond(p.type === M.SELECT_IDLECMD ? { type: R.SELECT_IDLECMD, action: IDLE.TO_EP, index: null }
    : p.type === M.SELECT_CHAIN ? { type: R.SELECT_CHAIN, index: p.forced ? 0 : null }
      : p.type === M.SELECT_CARD ? { type: R.SELECT_CARD, indicies: [0] }
        : p.type === M.SELECT_EFFECTYN ? { type: R.SELECT_EFFECTYN, yes: false } : { type: R.SELECT_YESNO, yes: false });
}
assert.equal(g.winner, g.bot);
assert.ok(g.log.includes('Bot: Spezialbeschwörung Blackwing - Bora the Spear'));
assert.ok(g.log.some((l) => /^Bot: Spezialbeschwörung (Blackwing Armed Wing|Goyo Guardian)$/.test(l)), 'bot Synchro Summons (Goyo is legal in Edison, so the bot may pick it)');
assert.deepEqual(g.errors, []);

// Missing the timing: Dupe Frog ("When ... you can") tributed as Substitoad's cost gets no search,
// because the Special Summon is the last thing to happen. Destroyed by battle, it does trigger.
const pickIdle = (list, action, card) => ({ type: R.SELECT_IDLECMD, action, index: g.prompt[list].findIndex((c) => name(c) === card) });
g = start({ hand: [id.get('Dupe Frog'), id.get('Substitoad')] });
g.respond(pickIdle('summons', IDLE.SELECT_SUMMON, 'Dupe Frog'));
g.respond({ type: R.SELECT_IDLECMD, action: IDLE.TO_EP, index: null });
g.respond(pickIdle('summons', IDLE.SELECT_SUMMON, 'Substitoad'));
if (g.prompt.type === M.SELECT_CHAIN) g.respond({ type: R.SELECT_CHAIN, index: null }); // 2010 ignition priority window
g.respond(pickIdle('activates', IDLE.SELECT_ACTIVATE, 'Substitoad'));
const asked = [];
for (let i = 0; i < 8 && g.prompt.type !== M.SELECT_IDLECMD; i += 1) {
  const p = g.prompt; asked.push(p.type);
  g.respond(p.type === M.SELECT_UNSELECT_CARD ? { type: R.SELECT_UNSELECT_CARD, index: p.select_cards.length ? p.select_cards.findIndex((c) => name(c) === 'Dupe Frog') : null }
    : p.type === M.SELECT_CARD ? { type: R.SELECT_CARD, indicies: [0] } : { type: R.SELECT_POSITION, position: 1 });
}
assert.ok(g.view()[g.me].gy.some((c) => name(c) === 'Dupe Frog'));
assert.ok(!asked.includes(M.SELECT_EFFECTYN), 'tributed for cost: timing missed, no search offered');
const toGrave = () => g.events.filter((e) => e.type === 'move' && e.name === 'Dupe Frog' && e.from.zone === 'mz' && e.to.zone === 'gy');
assert.deepEqual(toGrave().map((e) => !!e.destroyed), [false], 'a tribute is no destruction');

g = start({ botPlays: true, hand: [id.get('Dupe Frog')], preset: { monsters: [id.get('Cyber Dragon')] } });
g.respond(pickIdle('summons', IDLE.SELECT_SUMMON, 'Dupe Frog'));
g.respond({ type: R.SELECT_IDLECMD, action: IDLE.TO_EP, index: null });
while (g.prompt?.type === M.SELECT_CHAIN) g.respond({ type: R.SELECT_CHAIN, index: null });
assert.equal(g.prompt.type, M.SELECT_EFFECTYN, 'destroyed by battle: search is offered');
assert.deepEqual(toGrave().map((e) => !!e.destroyed), [true], 'the move event says so, for the animation');
const attacker = g.events.find((e) => e.type === 'attack').name;
assert.ok(attacker && g.log.some((l) => l.startsWith(`Bot: ${attacker} greift an`)), 'the attack event names the attacker');
assert.equal(table.name(g.prompt.code), 'Dupe Frog');

// What a resolving card removes from the field names that card (by, source), for its own staging; a cost, a tribute and the used spell itself do not
{
  const put = (side, card, location, sequence, position) => ({ side, code: id.get(card), location, sequence, position });
  const d = start({ hand: [], start: { lp: { me: 8000, bot: 8000 }, cards: [
    put('me', 'Heavy Storm', L.HAND, 0, P.FACEDOWN), put('me', 'Mystical Space Typhoon', L.HAND, 1, P.FACEDOWN),
    put('me', 'Dark Armed Dragon', L.MZONE, 2, P.FACEUP_ATTACK), put('me', 'Jinzo', L.GRAVE, 0, P.FACEUP_ATTACK),
    put('bot', 'Cyber Dragon', L.MZONE, 1, P.FACEUP_ATTACK),
    put('bot', 'Mirror Force', L.SZONE, 0, P.FACEDOWN), put('bot', 'Bottomless Trap Hole', L.SZONE, 1, P.FACEDOWN), put('bot', 'Icarus Attack', L.SZONE, 3, P.FACEDOWN),
    ...['me', 'bot'].flatMap((side) => [0, 1, 2].map(() => put(side, 'Cyber Dragon', L.DECK, 0, P.FACEDOWN_DEFENSE))) // sonst verliert man beim Ziehen
  ] } });
  const use = (card) => {
    const n = d.events.length;
    d.respond({ type: R.SELECT_IDLECMD, action: IDLE.SELECT_ACTIVATE, index: d.prompt.activates.findIndex((c) => name(c) === card) });
    for (let i = 0; i < 9 && d.prompt.type !== M.SELECT_IDLECMD; i += 1) {
      const foe = d.prompt.selects?.findIndex((c) => c.controller === d.bot);
      d.respond(d.prompt.type === M.SELECT_CARD ? { type: R.SELECT_CARD, indicies: [Math.max(0, foe)] } : { type: R.SELECT_CHAIN, index: null });
    }
    const moves = d.events.slice(n).filter((e) => e.type === 'move');
    assert.ok(moves.length > moves.filter((e) => e.by).length, `${card}: the cost or the spell itself has no "by"`);
    return moves.filter((e) => e.by).map((e) => [e.by, e.source.zone, e.from.side, e.from.zone, e.from.index, !!e.destroyed]);
  };
  assert.deepEqual(use('Dark Armed Dragon'), [['Dark Armed Dragon', 'mz', 'bot', 'mz', 1, true]]);
  assert.deepEqual(use('Mystical Space Typhoon').map((e) => [e[0], ...e.slice(2)]), [['Mystical Space Typhoon', 'bot', 'st', 0, true]]);
  assert.deepEqual(use('Heavy Storm').map((e) => [e[0], ...e.slice(2)]), [1, 3].map((i) => ['Heavy Storm', 'bot', 'st', i, true]));
  assert.deepEqual(d.errors, []);
  d.close();
}

// Teacher: reviews my turn when it ends
const endTurn = { type: R.SELECT_IDLECMD, action: IDLE.TO_EP, index: null };
g = start();
g.respond(endTurn); // turn 1: Swap Frog in hand, never summoned
assert.equal(g.review.turn, 1);
assert.ok(g.review.notes.some((n) => n.startsWith('Normalbeschwörung nicht genutzt') && n.includes('Swap Frog')));
g = start();
summonSwapFrog(g);
g.respond(endTurn);
assert.deepEqual(g.review.notes, [], 'nothing to criticise: summoned, and no attack is allowed on turn 1');
g.respond(endTurn); // turn 3: Swap Frog could attack directly
assert.ok(g.review.notes.some((n) => n.startsWith('Battle Phase übersprungen') && n.includes('Swap Frog')));
g = start();
summonSwapFrog(g);
g.respond(endTurn);
g.lp[g.bot] = 1000; // Swap Frog (1000 ATK) is exactly lethal
g.respond({ type: R.SELECT_IDLECMD, action: IDLE.TO_BP, index: null });
g.respond({ type: R.SELECT_BATTLECMD, action: BATTLE.TO_EP, index: null });
assert.ok(g.review.notes.some((n) => n.startsWith('Tödlicher Schaden lag auf dem Feld: 1000')));

// Teacher: compare my plays with a saved combo that fits my opening hand
g = start();
summonSwapFrog(g);
const combo = { name: 'Swap Start', hand: ['Swap Frog'], trace: traceOf(g.log) };
assert.deepEqual(combo.trace, ['Normalbeschwörung Swap Frog', 'aktiviert Swap Frog']);
assert.match(compareCombo(combo, ['Swap Frog', 'Scapegoat'], combo.trace), /vollständig gespielt \(2 Schritte\)/);
assert.match(compareCombo(combo, ['Swap Frog'], ['Normalbeschwörung Swap Frog']), /Schritt 2 von 2: erwartet „aktiviert Swap Frog“, du hast nichts mehr gespielt/);
assert.match(compareCombo(combo, ['Swap Frog'], ['setzt Scapegoat']), /Schritt 1 von 2: .*du hast „setzt Scapegoat“ gespielt/);
assert.equal(compareCombo(combo, ['Scapegoat'], []), null, 'combo needs Swap Frog in the opening hand');
assert.equal(compareCombo({ ...combo, hand: ['Swap Frog', 'Swap Frog'] }, ['Swap Frog'], []), null, 'needs two copies');

// Gespeicherte Combo: unverändert passt sie ganz, nach einer Änderung (hier: andere Reihenfolge in der Deckdatei) stoppt sie vor der falschen Antwort
{
  const game = { lib, table, scripts, me: codes(decks.frogOtk), bot: codes(decks.blackwing), hand: [id.get('Swap Frog')], seed: [5n, 6n, 7n, 8n] };
  const other = { ...game, me: { ...game.me, main: [...game.me.main].reverse() } };
  const play = newGame(game); const first = name(play.view()[play.me].hand[1]);
  const answers = [
    { type: R.SELECT_IDLECMD, action: IDLE.SELECT_SUMMON, index: play.prompt.summons.findIndex((c) => name(c) === 'Swap Frog') },
    { type: R.SELECT_EFFECTYN, yes: true }, { type: R.SELECT_CARD, indicies: [0] }, { type: R.SELECT_IDLECMD, action: IDLE.TO_EP, index: null }
  ];
  answers.forEach((a) => play.respond(a));
  const line = { trace: traceOf(play.log), checks: comboChecks(game, answers) };
  assert.equal(line.checks.length, answers.length + 1);
  assert.deepEqual(comboFits(line, game, answers), { steps: 4, ok: true });
  const changed = newGame(other); assert.notEqual(name(changed.view()[changed.me].hand[1]), first, 'Gegenprobe: andere Starthand');
  assert.deepEqual(comboFits(line, other, answers), { steps: 0, ok: false }, 'andere Starthand: gar nicht erst anfangen');
  // dieselbe Starthand, aber der Bot spielt jetzt: stoppt genau nach meinem letzten gleichen Schritt
  assert.deepEqual(comboFits(line, { ...game, botPlays: true }, answers), { steps: 4, ok: false });
  // ältere Combos ohne checks: nur meine Züge; eine abweichende Aufnahme stoppt vor dem falschen Zug
  assert.deepEqual(comboFits({ trace: line.trace }, game, answers), { steps: 4, ok: true });
  assert.deepEqual(comboFits({ trace: ['Normalbeschwörung Swap Frog', 'aktiviert Dupe Frog'] }, game, answers), { steps: 1, ok: false });
  assert.deepEqual(comboFits({ trace: line.trace }, game, [answers[0], answers[1], { type: R.SELECT_CARD, indicies: [99] }]), { steps: 2, ok: false }, 'Engine lehnt ab');
}

// Phase 2: features of my own legal actions (summon costs a hand card and adds its ATK to the field)
g = start({ hand: [id.get('Swap Frog')] });
const feats = features(g.prompt, table, g, g.me);
const summonSwap = feats.find((f) => f.kind === 'summons' && f.index === g.prompt.summons.findIndex((c) => name(c) === 'Swap Frog'));
assert.deepEqual({ boardGain: summonSwap.boardGain, handCost: summonSwap.handCost }, { boardGain: 1000, handCost: 1 });
assert.equal(g.prompt.summons.length > 0, true);
assert.equal(features(g.prompt, table, g, g.me).length > 0, true);

// Phase 3: the category order holds (spell > summon > special > effect > set > phase), softmax at 0 picks the best
const noRisk = { boardGain: 0, handCost: 0, damage: 0, risk: 0 };
assert.ok(score('spell', { ...noRisk, handCost: 1 }) > score('summon', { ...noRisk, boardGain: 2800, risk: 3 }));
assert.ok(score('summon', { ...noRisk, boardGain: 2800 }) > score('special', { ...noRisk, boardGain: 2800 }));
assert.ok(score('special', { ...noRisk, boardGain: 0 }) > score('effect', { ...noRisk, boardGain: 2800 }));
assert.ok(score('effect', noRisk) > score('set', { ...noRisk, handCost: 1 }));
assert.ok(score('set', noRisk) > score('phase', noRisk));
const scored = [{ id: 'a', score: 10 }, { id: 'b', score: 30 }, { id: 'c', score: 20 }];
assert.equal(pickSoftmax(scored, 0).id, 'b');
assert.ok(WEIGHTS.kind.spell > WEIGHTS.kind.summon);
assert.equal(pickSoftmax(scored, 5, () => 0.999).id !== undefined, true, 'a warm softmax still returns one of the options');

// same seed + same answers = same duel (this is how undo works)
const a = start(); const b = start();
for (const x of [a, b]) x.respond({ type: R.SELECT_IDLECMD, action: IDLE.TO_EP, index: null });
assert.deepEqual(a.view(), b.view());
assert.deepEqual(a.log, b.log);

// A whole starting position: LP, field, hand and deck order are placed, nobody draws an opening hand.
// The last deck card is on top: the bot draws Kalut in turn 2, Bora pierces with it and Shura finishes.
{
  const n = (x) => id.get(x);
  const cards = [
    { side: 'bot', code: n('Blackwing - Shura the Blue Flame'), location: L.MZONE, sequence: 0, position: P.FACEUP_ATTACK },
    { side: 'bot', code: n('Blackwing - Bora the Spear'), location: L.HAND, sequence: 0, position: P.FACEDOWN },
    { side: 'bot', code: n('Black Whirlwind'), location: L.DECK }, { side: 'bot', code: n('Blackwing - Kalut the Moon Shadow'), location: L.DECK },
    { side: 'me', code: n('Swap Frog'), location: L.MZONE, sequence: 2, position: P.FACEDOWN_DEFENSE },
    ...Array(4).fill({ side: 'me', code: n('Des Frog'), location: L.DECK })
  ];
  g = newGame({ lib, table, scripts, me: codes(decks.frogOtk), bot: codes(decks.blackwing), start: { lp: { me: 3000, bot: 6000 }, cards }, botPlays: true, stopTurn: 4, seed: [1n, 1n, 1n, 1n] });
  assert.deepEqual([g.lp[g.me], g.lp[g.bot]], [3000, 6000]);
  assert.deepEqual(g.view()[g.me].hand.map(name), ['Des Frog'], 'only the turn draw');
  g.respond({ type: R.SELECT_IDLECMD, action: IDLE.TO_EP, index: null });
  assert.equal(g.winner, g.bot);
  assert.ok(g.log.some((l) => l.includes('aktiviert Blackwing - Kalut the Moon Shadow')), 'the top deck card was drawn and used');
  g.close();
}

// Lookahead: the bot's sampled world must not depend on my hidden cards, only on public ones.
{
  g = start({ botPlays: true, hand: [id.get('Dupe Frog'), id.get('Swap Frog')], seed: [3n, 1n, 4n, 1n] });
  g.respond({ type: R.SELECT_IDLECMD, action: IDLE.SELECT_MONSTER_SET, index: g.prompt.monster_sets.findIndex((c) => name(c) === 'Dupe Frog') });
  const view = g.view(); const mine = view[g.me];
  const at = mine.mz.findIndex(Boolean);
  assert.ok(mine.mz[at].position & P.FACEDOWN);
  const info = { bot: g.bot, me: g.me, lp: g.lp, botMain: codes(decks.blackwing).main, meMain: codes(decks.frogOtk).main, table };
  const world = () => snapshot(view, info, seededRandom([9n, 9n, 9n, 9n]));
  const before = world();
  mine.mz[at].code = id.get('Des Frog'); mine.hand.forEach((c) => { c.code = id.get('Unifrog'); }); // other hidden cards, same public board
  assert.deepEqual(world(), before, 'hidden cards do not leak into the sampled world');
  const mySide = before.cards.filter((c) => c.side === 'me' && c.location !== L.EXTRA);
  assert.equal(mySide.length, 40, 'my 40 cards are all somewhere');
  assert.equal(mySide.filter((c) => c.location === L.MZONE).length, 1);
  assert.ok(table.data.get(mySide.find((c) => c.location === L.MZONE).code).type & 1, 'a set monster is guessed as a monster');
  // a sampled world plays to its end without an engine error, and fast enough for a few per turn
  const t0 = performance.now();
  const v = rollout({ lib, table, scripts, me: codes(decks.frogOtk), bot: codes(decks.blackwing) }, before, { action: IDLE.TO_BP });
  console.log(`  eine Probewelt: ${(performance.now() - t0).toFixed(0)} ms`);
  assert.equal(typeof v, 'number');
  g.close();
}

// Lookahead is reproducible: the same duel twice gives the same game (needed for undo and combo replay).
{
  const play = () => {
    const opts = { lib, table, scripts, me: codes(decks.frogOtk), bot: codes(decks.blackwing), hand: [], seed: [3n, 1n, 4n, 1n], botPlays: true };
    opts.botHook = lookahead(opts);
    const game = newGame(opts);
    for (let i = 0; i < 6 && game.prompt; i += 1) {
      const m = game.prompt;
      game.respond(m.type === M.SELECT_IDLECMD ? { type: R.SELECT_IDLECMD, action: IDLE.TO_EP, index: null }
        : m.type === M.SELECT_BATTLECMD ? { type: R.SELECT_BATTLECMD, action: BATTLE.TO_EP, index: null }
          : m.type === M.SELECT_CHAIN ? { type: R.SELECT_CHAIN, index: null } : { type: R.SELECT_EFFECTYN, yes: false });
    }
    const out = { log: [...game.log], look: game.lookLog };
    game.close();
    return out;
  };
  const a = play();
  assert.ok(a.look?.length > 0, 'the bot looked ahead at least once');
  assert.deepEqual(play(), a);
}

// Icarus Attack is a real trap: it answers my activation or my attack, never a bare Summon.
{
  const n = (x) => id.get(x);
  const base = [
    { side: 'bot', code: n('Blackwing - Shura the Blue Flame'), location: L.MZONE, sequence: 0, position: P.FACEUP_ATTACK },
    { side: 'bot', code: n('Icarus Attack'), location: L.SZONE, sequence: 0, position: P.FACEDOWN },
    ...Array(3).fill({ side: 'bot', code: n('Black Whirlwind'), location: L.DECK }),
    ...Array(4).fill({ side: 'me', code: n('Des Frog'), location: L.DECK })
  ];
  const play = (mine, act) => {
    const game = newGame({ lib, table, scripts, me: codes(decks.frogOtk), bot: codes(decks.blackwing), start: { lp: { me: 8000, bot: 8000 }, cards: [...base, ...mine] }, botPlays: true, seed: [1n, 1n, 1n, 1n] });
    game.respond(act(game));
    const used = game.log.some((l) => l.includes('aktiviert Icarus Attack'));
    game.close();
    return used;
  };
  const summon = (game) => ({ type: R.SELECT_IDLECMD, action: IDLE.SELECT_SUMMON, index: game.prompt.summons.findIndex((c) => name(c) === 'Dupe Frog') });
  const activate = (card) => (game) => ({ type: R.SELECT_IDLECMD, action: IDLE.SELECT_ACTIVATE, index: game.prompt.activates.findIndex((c) => name(c) === card) });
  const hand = (card) => ({ side: 'me', code: n(card), location: L.HAND, sequence: 0, position: P.FACEDOWN });
  const two = [hand('Dupe Frog'), { side: 'me', code: n('Scapegoat'), location: L.SZONE, sequence: 0, position: P.FACEDOWN }];
  assert.equal(play(two, summon), false, 'a bare Summon is no reason: Icarus Attack stays set even with two cards of mine');
  const field = { side: 'me', code: n('Dupe Frog'), location: L.MZONE, sequence: 0, position: P.FACEUP_ATTACK };
  assert.equal(play([field, hand('Scapegoat')], activate('Scapegoat')), true, 'my activation with two cards of mine: Icarus Attack answers');
}

// The condition itself: needs 2 of my cards, a valuable target, and my chain or my attack.
{
  const when = CHAIN_WHEN['Icarus Attack'];
  const me = 0; const asks = (foe, g) => when({ cards: 0 }, foe, { me, chainBy: null, attackBy: null, ...g });
  assert.equal(asks({ cards: 2, strong: 0, backrow: 1 }, { chainBy: me }), true, 'my chain, a set card to hit');
  assert.equal(asks({ cards: 2, strong: 1, backrow: 0 }, { attackBy: me }), true, 'my attack, a strong monster to hit');
  assert.equal(asks({ cards: 2, strong: 0, backrow: 0 }, { chainBy: me }), false, 'two weak monsters are not worth it');
  assert.equal(asks({ cards: 1, strong: 1, backrow: 0 }, { chainBy: me }), false, 'only one target');
  assert.equal(asks({ cards: 2, strong: 1, backrow: 1 }, {}), false, 'neither chain nor attack');
}


// Stellung aus Karten (ich bin am Zug); der Bot entscheidet für meine Seite über den Spiegel wie in scripts/arena/ladder.mjs.
const n = (x) => id.get(x);
const posGame = (cards) => newGame({ lib, table, scripts, me: codes(decks.jinzoOtk), bot: codes(decks.blackwing), seed: [1n, 1n, 1n, 1n],
  start: { lp: { me: 8000, bot: 8000 }, cards: [...Array(4).fill({ side: 'me', code: n('Pot of Avarice'), location: L.DECK }), ...Array(4).fill({ side: 'bot', code: n('Pot of Avarice'), location: L.DECK }), ...cards] } });
const mirrorOf = (game) => Object.assign(Object.create(game), { bot: game.me, me: game.bot });
const inHand = (card, side = 'me') => ({ side, code: n(card), location: L.HAND, sequence: 0, position: P.FACEDOWN });
const onField = (card, sequence, side = 'me', position = P.FACEUP_ATTACK) => ({ side, code: n(card), location: L.MZONE, sequence, position });
const topName = (game) => {
  const best = mainCandidates(game.prompt, table, mirrorOf(game))[0]?.response;
  const list = { [IDLE.SELECT_SUMMON]: 'summons', [IDLE.SELECT_ACTIVATE]: 'activates', [IDLE.SELECT_SPECIAL_SUMMON]: 'special_summons' }[best?.action];
  return list ? `${list}:${name(game.prompt[list][best.index])}` : String(best?.action);
};

// Tributbeschwörung: Jinzo (2400) für das billigste Monster, wenn das Ergebnis mehr ATK bringt als der Tribut kostet.
{
  const game = posGame([inHand('Jinzo'), onField('Machina Fortress', 0), onField('Dekoichi the Battlechanted Locomotive', 1)]);
  assert.equal(topName(game), 'summons:Jinzo', 'Jinzo is worth more than the cheapest tribute');
  game.respond(botPlay(game.prompt, table, mirrorOf(game)));
  assert.equal(game.prompt.type, M.SELECT_TRIBUTE);
  game.respond(botPlay(game.prompt, table, mirrorOf(game)));
  assert.deepEqual(game.view()[game.me].gy.map(name), ['Dekoichi the Battlechanted Locomotive'], 'the cheapest monster is tributed');
  game.close();
  const bad = posGame([inHand('Jinzo'), onField('Machina Fortress', 0)]);
  assert.notEqual(topName(bad), 'summons:Jinzo', 'no tribute of a 2500 monster for a 2400 one');
  bad.close();
}

// Such- und Friedhofszauber: Salvage erst ab zwei Zielen.
{
  const gy = (card) => ({ side: 'me', code: n(card), location: L.GRAVE });
  const one = posGame([inHand('Salvage'), gy('Fishborg Blaster')]);
  assert.notEqual(topName(one), 'activates:Salvage', 'one target is not enough for Salvage');
  one.close();
  const two = posGame([inHand('Salvage'), gy('Fishborg Blaster'), gy('Dupe Frog')]);
  assert.equal(topName(two), 'activates:Salvage', 'two WATER targets: Salvage');
  two.close();
}

// Kontrolle übernehmen: Brain Control nimmt das wertvollste offene Gegnermonster, nicht das erste angebotene.
{
  const game = posGame([inHand('Brain Control'), onField('Blackwing - Kalut the Moon Shadow', 0, 'bot'), onField('Blackwing - Shura the Blue Flame', 1, 'bot')]);
  assert.equal(topName(game), 'activates:Brain Control');
  game.respond(botPlay(game.prompt, table, mirrorOf(game)));
  for (let i = 0; i < 5 && game.prompt.type !== M.SELECT_CARD; i += 1) game.respond(botPlay(game.prompt, table, mirrorOf(game)) ?? botAnswer(game.prompt, table, mirrorOf(game)));
  assert.equal(game.prompt.type, M.SELECT_CARD);
  const pick = botPlay(game.prompt, table, mirrorOf(game));
  assert.equal(name(game.prompt.selects[pick.indicies[0]]), 'Blackwing - Shura the Blue Flame', 'the 1800 monster, not the 1400 one');
  game.close();
}

// Effekte offener Dauerzauber: Miracle Fertilizer. Gesetzte Fallen bleiben liegen.
{
  const fert = posGame([{ side: 'me', code: n('Miracle Fertilizer'), location: L.SZONE, sequence: 0, position: P.FACEUP }, { side: 'me', code: n('Gigaplant'), location: L.GRAVE }]);
  assert.equal(topName(fert), 'activates:Miracle Fertilizer', 'Miracle Fertilizer revives Gigaplant');
  fert.close();
  const trap = posGame([{ side: 'me', code: n('Call of the Haunted'), location: L.SZONE, sequence: 0, position: P.FACEDOWN }, { side: 'me', code: n('Jinzo'), location: L.GRAVE }]);
  assert.notEqual(topName(trap), 'activates:Call of the Haunted', 'a set trap is no Main Phase effect');
  trap.close();
}

// frames: true hält an jeder Entscheidung des Bots den echten Zwischenstand fest (für die Anzeige Schritt für Schritt); sonst kostet es nichts
{
  const play = (extra) => {
    const duel = start({ botPlays: true, ...extra });
    duel.respond({ type: R.SELECT_IDLECMD, action: IDLE.TO_EP, index: null }); // ich passe, der Bot spielt seinen Zug
    return duel;
  };
  const plain = play({});
  assert.deepEqual(plain.frames, [], 'off by default: no snapshots');
  const framed = play({ frames: true });
  assert.ok(framed.frames.length >= 2, `the bot decided several times: ${framed.frames.length}`);
  assert.ok(framed.frames.every((f, i) => i === 0 || f.n >= framed.frames[i - 1].n), 'event counts only grow');
  assert.ok(framed.frames.every((f) => f.n <= framed.events.length && f.view.length === 2 && f.lp && Number.isInteger(f.turn)));
  assert.deepEqual(framed.log, plain.log, 'the snapshots change nothing about the duel');
  plain.close(); framed.close();
}

// Seeds für Messpartien: seededRandom verknüpft die 4 Teile per XOR, [s, s+1, s+2, s+3] ergibt nur wenige verschiedene Mischungen (gerades s: immer dieselbe).
// seedWords(n) macht daraus vier gut gemischte Teile: 100 aufeinanderfolgende Zahlen geben 100 verschiedene Mischungen.
{
  const deal = (seed) => { const r = seededRandom(seed); return Array.from({ length: 8 }, () => r()).join(); }; // gleiche Folge = gleich gemischtes Deck
  const run = (n, make) => new Set(Array.from({ length: 100 }, (_, i) => deal(make(n + i)))).size;
  assert.ok(run(1000, (s) => [s, s + 1, s + 2, s + 3].map(BigInt)) <= 10, 'the old pattern gives only a handful of different shuffles for 100 numbers');
  assert.equal(run(1000, (s) => seedWords(s)), 100, '100 consecutive numbers: 100 different shuffles');
  assert.equal(new Set(Array.from({ length: 100 }, (_, i) => deal(seedWords(1000 + i * 7)))).size, 100, 'the measuring seeds 1000 + 7i too');
  assert.deepEqual(seedWords(5), seedWords(5), 'same input, same seed');
  assert.ok(seedWords(5).length === 4 && seedWords(5).every((x) => typeof x === 'bigint' && x > 0n && x < 2n ** 32n), 'four BigInt words, 32 bit, never 0');
  // Probewelt: alle vier Seedteile, Zug und Weltnummer gehen ein
  const base = [3n, 1n, 4n, 1n];
  const worlds = new Set();
  for (const seed of [base, [3n, 1n, 4n, 2n], [3n, 1n, 5n, 1n], [4n, 1n, 4n, 1n]]) for (let turn = 2; turn < 6; turn += 2) for (let w = 0; w < 4; w += 1) worlds.add(deal(seedWords(...seed, turn, w)));
  assert.equal(worlds.size, 4 * 2 * 4, 'every seed part, turn and world number changes the world seed');
}

{ // Edison-Skripte (data/edison-scripts.json): Armory Arm nach DP08-Text, Brionac ohne Zuglimit und auf beliebige Karten.
  // Geprüft über die Gigavise-Combos aus dem Video (data/combos/gigavise.json), die genau das brauchen.
  const { runCombo, check } = await import('../scripts/arena/combos.mjs');
  const combos = json('combos/gigavise.json').combos;
  for (const cid of ['GC5', 'GC6', 'GC7', 'GC8b']) {
    const spec = combos.find((c) => c.id === cid);
    const r = await runCombo(spec);
    assert.equal(r.fehler, null, `${cid}: ${r.fehler}`);
    assert.deepEqual(check(spec, r), [], `${cid} erfüllt seine Prüfung`);
  }
  // ready(): Plan passt nur zur eigenen Stellung (GC5 braucht ein offenes Gegner-Monster, GC1 hat keins)
  const { ready } = await import('./combo-plan.js');
  const { load, position } = await import('../scripts/arena/combos.mjs');
  const e = await load();
  const at = (spec) => newGame({ lib: e.lib, table: e.table, scripts: e.scripts, me: { main: [], extra: [] }, bot: { main: [], extra: [] }, start: position(spec, e), seed: [1n, 2n, 3n, 4n], second: true, stopTurn: 3 });
  const deckOf = (spec) => ({ main: spec.karten.filter((k) => k.seite === 'me' && k.ort !== 'extra').map((k) => e.id.get(k.karte)) });
  const [gc1, gc5] = ['GC1', 'GC5'].map((cid) => combos.find((c) => c.id === cid));
  for (const [spec, pos, want] of [[gc5, gc5, true], [gc5, gc1, false], [gc1, gc1, true]]) {
    const g = at(pos); assert.equal(ready(spec, g, g.me, deckOf(spec), e.table), want, `ready ${spec.id} in Stellung ${pos.id}`); g.close();
  }
  // opts.plans: der Bot (Gigavise) spielt im echten Duell einen Plan, frisch je Partie (Seed 5008: GC2 gegen Blackwing, aus combo-eval)
  const { comboHook } = await import('./combo-plan.js');
  const decks = json('decks.json'); const deckCodes = (d) => ({ main: d.main.flatMap((c) => Array(c.count).fill(id.get(c.card))), extra: d.extra.flatMap((c) => Array(c.count).fill(id.get(c.card))) });
  for (let i = 0; i < 2; i += 1) { // zweimal: Rückgängig spielt mit denselben opts neu ab
    const planLog = []; const bot = deckCodes(decks.gigavise);
    const opts = { lib: e.lib, table, scripts, me: deckCodes(decks.blackwing), bot, seed: seedWords(5008), botPlays: true, stopTurn: 3, plans: () => comboHook({ table, deck: bot, combos, log: planLog }) };
    const g = newGame(opts);
    for (let k = 0; k < 500 && g.prompt && g.winner === null; k += 1) g.respond(botAnswer(g.prompt, table, Object.assign(Object.create(g), { bot: g.me, me: g.bot })));
    assert.ok(planLog.some((l) => /Plan GC\d/.test(l)), `Plan startet im echten Duell (Lauf ${i + 1}): ${planLog.join(' / ') || 'kein Plan'}`);
    g.close();
  }
  // Colossal Fighter belebt sich selbst wieder, Armory Arm macht trotzdem 2800 je Crash (heute: kein Schaden, Monster nicht mehr im Friedhof)
  const r5 = await runCombo(combos.find((c) => c.id === 'GC5'));
  assert.equal(r5.lp.bot, 0, 'drei Colossal-Crashes = 8400 Schaden');
}

{ // Kettenschalter je Antwort: 'an' fragt öfter als 'auto', 'aus' fragt nur bei Pflicht und eigenen Auslösern; dieselben Antworten ergeben dasselbe Duell
  const play = (mode) => {
    const g = newGame({ lib, table, scripts, me: codes(decks.blackwing), bot: codes(decks.gigavise), seed: seedWords(11), botPlays: true, stopTurn: 12 });
    const asked = []; const answers = [];
    for (let i = 0; i < 400 && g.prompt && g.winner === null; i += 1) {
      if (g.prompt.type === M.SELECT_CHAIN && i) asked.push(g.prompt);
      const response = { ...(g.prompt.type === M.SELECT_CHAIN && !g.prompt.forced ? { type: R.SELECT_CHAIN, index: null } : botPlay(g.prompt, table, Object.assign(Object.create(g), { bot: g.me, me: g.bot })) || botAnswer(g.prompt, table, Object.assign(Object.create(g), { bot: g.me, me: g.bot }))), ...(mode && { chains: mode }) };
      answers.push(response); g.respond(response);
    }
    const log = g.log.join('|'); g.close();
    return { asked, answers, log };
  };
  const [auto, an, aus, old] = ['auto', 'an', 'aus', null].map(play);
  assert.ok(an.asked.length > auto.asked.length && auto.asked.length > aus.asked.length, `an ${an.asked.length} > auto ${auto.asked.length} > aus ${aus.asked.length}`);
  assert.ok(aus.asked.every((p) => p.forced || p.spe_count === 127));
  assert.equal(old.log, auto.log, 'answers saved before the switch existed behave like auto');
}

console.log('duel-core: all checks passed');
