// Deckstratege des Bots (js/strategy.js) auf der echten Engine: feste Stellungen, in denen er sich früher selbst geschadet hat.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadCore, cardTable, newGame, L, P, M, R, IDLE, BATTLE } from './duel-core.js';
import { createStrategist } from './strategy.js';

const json = (f) => JSON.parse(fs.readFileSync(new URL(`../data/${f}.json`, import.meta.url)));
const core = json('core-cards'); const table = cardTable(core); const { scripts } = json('core-scripts'); const lib = await loadCore();
const ids = new Map(core.cards.map((r) => [r[9], r[0]]));
const code = (n) => { assert.ok(ids.has(n), n); return ids.get(n); };
const name = (c) => table.name(c.code);
const GOYO = 'Goyo Guardian'; const DUPE = 'Dupe Frog'; const DAD = 'Dark Armed Dragon'; const SHURA = 'Blackwing - Shura the Blue Flame';
const DEAD = Array(8).fill('Heavy Storm'); // Zugkarten, die der Bot ohne meine Zauber und Fallen nicht spielt
const pass = { type: R.SELECT_CHAIN, index: null };
const endTurn = { type: R.SELECT_IDLECMD, action: IDLE.TO_EP, index: null };

/** Stellung: je Seite { hand, atk, def, set, gy, deck, extra } als Kartennamen, lp = [ich, Bot]. Ich bin in Zug 1 am Zug. */
function board(me, bot, run, { lp = [8000, 8000] } = {}) {
  const cards = [];
  for (const [side, z] of [['me', me], ['bot', bot]]) {
    const put = (list = [], location, position, from = 0) => list.forEach((n, i) => cards.push({ side, code: code(n), location, sequence: from + i, position }));
    put(z.deck ?? DEAD, L.DECK, P.FACEDOWN_DEFENSE); put(z.hand, L.HAND, P.FACEDOWN_DEFENSE); put(z.atk, L.MZONE, P.FACEUP_ATTACK);
    put(z.def, L.MZONE, P.FACEUP_DEFENSE, z.atk?.length); put(z.set, L.SZONE, P.FACEDOWN_DEFENSE); put(z.gy, L.GRAVE, P.FACEUP_ATTACK); put(z.extra, L.EXTRA, P.FACEDOWN_DEFENSE);
  }
  const botDeck = { main: cards.filter((c) => c.side === 'bot' && c.location !== L.EXTRA).map((c) => c.code), extra: [] };
  const g = newGame({ lib, table, scripts, me: { main: [], extra: [] }, bot: botDeck, seed: [5n, 6n, 7n, 8n], botPlays: true,
    strategist: (seat) => createStrategist(table, botDeck, seat), start: { lp: { me: lp[0], bot: lp[1] }, cards } });
  try { run(g); assert.deepEqual(g.errors, []); } finally { g.close(); }
}
const play = (g, field, action, n) => {
  const index = g.prompt[field].findIndex((c) => name(c) === n); assert.ok(index >= 0, `${n} nicht in ${field}`);
  g.respond({ type: R.SELECT_IDLECMD, action, index });
};
const summon = (g, n) => play(g, 'summons', IDLE.SELECT_SUMMON, n);
const used = (g, n) => g.log.some((l) => l.startsWith(`Bot: aktiviert ${n}`));
/** Ich beende den Zug und passe, bis ich wieder am Zug bin. */
function botTurn(g) {
  const turn = g.turn; g.respond(endTurn);
  for (let i = 0; i < 60 && g.prompt && !(g.active === g.me && g.turn > turn); i += 1) {
    const p = g.prompt;
    g.respond(p.type === M.SELECT_CARD ? { type: R.SELECT_CARD, indicies: [...Array(p.min).keys()] } : p.type === M.SELECT_IDLECMD ? endTurn : p.forced ? { type: R.SELECT_CHAIN, index: 0 } : pass);
  }
}
const field = (g) => g.view()[g.bot].mz.filter(Boolean);

// Torrential Tribute räumt nicht das eigene Feld ab und geht nicht für ein 100-ATK-Monster weg, aber für ein starkes Feld.
board({ hand: [DUPE] }, { atk: [GOYO, 'Stardust Dragon'], set: ['Torrential Tribute'] }, (g) => { summon(g, DUPE); assert.ok(!used(g, 'Torrential')); assert.equal(field(g).length, 2); });
board({ hand: [DUPE] }, { set: ['Torrential Tribute'] }, (g) => { summon(g, DUPE); assert.ok(!used(g, 'Torrential')); });
board({ hand: [SHURA], atk: [GOYO] }, { set: ['Torrential Tribute'] }, (g) => { summon(g, SHURA); assert.ok(used(g, 'Torrential')); });

// Solemn Judgment: keine 4000 LP für Dupe Frog, aber für ein Monster, auf dem das Deck aufbaut.
board({ hand: [DUPE] }, { set: ['Solemn Judgment'] }, (g) => { summon(g, DUPE); assert.ok(!used(g, 'Solemn')); assert.equal(g.lp[g.bot], 8000); });
board({ hand: ['Lonefire Blossom'] }, { set: ['Solemn Judgment'] }, (g) => { summon(g, 'Lonefire Blossom'); assert.ok(used(g, 'Solemn')); });

// Allure of Darkness gibt die billigste FINSTERNIS-Karte ab, nicht Dark Armed Dragon.
board({}, { hand: ['Allure of Darkness', DAD, 'Necro Gardna'] }, (g) => { botTurn(g); assert.deepEqual(g.view()[g.bot].banished.map(name), ['Necro Gardna']); });

// Schwache Monster: gesetzt statt offen, und ein unterlegenes Monster geht in Verteidigung.
board({ atk: [GOYO] }, { hand: [DUPE] }, (g) => { botTurn(g); assert.deepEqual(field(g).map((c) => c.position), [P.FACEDOWN_DEFENSE]); });
board({ atk: [GOYO] }, { atk: [DUPE] }, (g) => { botTurn(g); assert.deepEqual(field(g).map((c) => c.position), [P.FACEUP_DEFENSE]); });
board({ atk: [DUPE] }, { atk: [GOYO] }, (g) => { botTurn(g); assert.ok(g.lp[g.me] < 8000, 'ein überlegenes Monster greift weiter an'); });

// Mirror Force geht nicht für einen 100-ATK-Angriff weg, aber für Goyo Guardian. Zug 3 ist mein erster mit Battle Phase.
for (const [n, yes] of [[DUPE, false], [GOYO, true]]) board({ atk: [n] }, { set: ['Mirror Force'] }, (g) => {
  botTurn(g);
  g.respond({ type: R.SELECT_IDLECMD, action: IDLE.TO_BP, index: null });
  g.respond({ type: R.SELECT_BATTLECMD, action: BATTLE.SELECT_BATTLE, index: 0 });
  assert.equal(used(g, 'Mirror Force'), yes, n);
});

console.log('strategy: all checks passed');
