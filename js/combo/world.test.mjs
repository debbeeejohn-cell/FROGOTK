// Run: node --no-warnings js/combo/world.test.mjs   (Probewelten mit Nachspielen des laufenden Zuges, echte Engine)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadCore, cardTable, newGame, seedWords, seededRandom, botAnswer, L, P, M, R, IDLE } from '../duel-core.js';
import { botPlay } from '../decide.js';
import { snapshot } from '../lookahead.js';
import { sanitize } from '../advisor/probe.js';
import { TurnTrace, anchorStart, playWorld, fingerprint, visible, inertTable, macros, encode, decode, MAIN1 } from './world.js';

const json = (f) => JSON.parse(fs.readFileSync(new URL(`../../data/${f}`, import.meta.url)));
const table = cardTable(json('core-cards.json'));
const { scripts } = json('core-scripts.json');
const id = new Map(json('cards.json').cards.map((c) => [c.name, c.id]));
const decks = json('decks.json');
const codes = (d) => ({ main: d.main.flatMap((c) => Array(c.count).fill(id.get(c.card))), extra: (d.extra || []).flatMap((c) => Array(c.count).fill(id.get(c.card))) });
const lib = await loadCore();
const n = (x) => id.get(x);
const env = { lib, table, scripts, me: codes(decks.frogOtk), bot: codes(decks.blackwing) };
const offered = (m) => ['summons', 'special_summons', 'activates', 'spell_sets', 'monster_sets'].map((k) => m[k].map((c) => c.code).sort().join(',')).join('|');

// 1. Mitten im Zug: Die Probewelt spielt die Antworten seit dem Anker nach und bietet danach genau das an, was die echte Engine
//    anbietet (Normalbeschwörung verbraucht, Effekte einmal pro Zug). Geprüft über viele Seeds an der zweiten Hauptphasen-Frage.
let checked = 0; let sameOffer = 0;
for (let s = 0; s < 12; s += 1) {
  const trace = new TurnTrace(); let probe = null;
  const opts = { ...env, seed: seedWords(500 + s), botPlays: true, stopTurn: 8 };
  opts.botHook = (m, g) => {
    trace.observe(m, g);
    if (!probe && trace.anchor && trace.steps.length >= 1 && m.type === M.SELECT_IDLECMD && g.phase === MAIN1 && g.turn > 1) {
      const view = sanitize(trace.anchor.view, g.me, { foeMain: env.me.main, foeExtra: env.me.extra });
      const start = anchorStart(snapshot(view, { bot: g.bot, me: g.me, lp: trace.anchor.lp, botMain: env.bot.main, meMain: env.me.main, table }, seededRandom(seedWords(s, 9))), trace.deckTop(g.view(), g.bot, env.bot.main));
      const w = playWorld(env, start, { prefix: trace.steps, plan: [], expectAnchor: fingerprint(view, g.bot, trace.anchor.lp) });
      probe = { real: offered(m), w };
    }
    const r = botPlay(m, table, g) || botAnswer(m, table, g);
    trace.record(m, r, g);
    return r;
  };
  const g = newGame(opts);
  const mirror = Object.assign(Object.create(g), { bot: g.me, me: g.bot });
  for (let i = 0; g.prompt && !probe && i < 600; i += 1) g.respond(botPlay(g.prompt, table, mirror) || botAnswer(g.prompt, table, mirror));
  g.close();
  if (!probe) continue;
  checked += 1;
  if (probe.w.valid && probe.w.next && offered(probe.w.next) === probe.real) sameOffer += 1;
  else console.log('  abweichend:', probe.w.reason ?? 'Angebot anders', probe.real, probe.w.next && offered(probe.w.next));
}
console.log(`  Nachspielen: ${sameOffer}/${checked} Probewelten bieten dasselbe an wie die echte Engine`);
assert.ok(checked >= 6, `zu wenige Stellungen (${checked})`);
assert.ok(sameOffer >= Math.ceil(checked * 0.75), `Nachspielen trifft zu selten: ${sameOffer}/${checked}`);

// 2. Identität statt Index: eine Antwort findet in einer Welt mit anderer Reihenfolge dieselbe Karte wieder.
{
  const g = { bot: 1 };
  const m = { type: M.SELECT_IDLECMD, summons: [{ code: 10, controller: 1, location: L.HAND, sequence: 0 }, { code: 20, controller: 1, location: L.HAND, sequence: 1 }], special_summons: [], pos_changes: [], monster_sets: [], spell_sets: [], activates: [], to_bp: true, to_ep: true };
  const idn = encode(m, { type: R.SELECT_IDLECMD, action: IDLE.SELECT_SUMMON, index: 1 }, g);
  const m2 = { ...m, summons: [m.summons[1], m.summons[0]] };
  assert.deepEqual(decode(m2, idn, g), { type: R.SELECT_IDLECMD, action: IDLE.SELECT_SUMMON, index: 0 });
  assert.equal(decode({ ...m, summons: [m.summons[0]] }, idn, g), null, 'fehlt die Karte, ist die Welt abweichend');
}

// 3. Sichtbare Welt: verdeckte Gegnerkarten sind wirkungslos. Der Bot greift mit Shura direkt an, die gesetzte Karte antwortet nie.
{
  const view = [
    { hand: [], mz: [null, null, null, null, null], st: [{ code: n('Dupe Frog'), position: P.FACEDOWN }, null, null, null, null], field: null, gy: [], banished: [], extra: [], deck: 10 },
    { hand: [{ code: n('Black Whirlwind'), position: P.FACEDOWN }], mz: [{ code: n('Blackwing - Shura the Blue Flame'), position: P.FACEUP_ATTACK, attack: 1800, defense: 1200 }, null, null, null, null], st: [null, null, null, null, null], field: null, gy: [], banished: [], extra: [], deck: 10 }
  ];
  const start = visible(snapshot(view, { bot: 1, me: 0, lp: [1800, 8000], botMain: env.bot.main, meMain: env.me.main, table }, seededRandom(seedWords(3))));
  assert.ok(start.cards.filter((c) => c.side === 'me' && c.location !== L.GRAVE).every((c) => c.code <= 2), 'verdeckte Gegnerkarten sind wirkungslos');
  assert.ok(start.cards.some((c) => c.side === 'bot' && c.location === L.DECK && c.code > 2), 'das eigene Deck bleibt echt');
  const w = playWorld({ ...env, table: inertTable(table) }, start, { plan: [] });
  assert.ok(w.valid, w.reason);
  assert.equal(w.end.winner, w.bot, 'Shura gewinnt gegen das sichtbare Feld');
  const mf = visible(start, [{ code: n('Mirror Force'), where: 'st' }]);
  const w2 = playWorld({ ...env, table: inertTable(table) }, mf, { plan: [] });
  assert.notEqual(w2.end.winner, w2.bot, 'mit gesetzter Mirror Force scheitert der Angriff');
}

// 4. Makros einer echten Frage: Identitäten tragen Liste, Karte und Ort.
{
  const g = { bot: 1 };
  const m = { summons: [{ code: 5, controller: 1, location: L.HAND, sequence: 0 }], special_summons: [], pos_changes: [], monster_sets: [], spell_sets: [], activates: [{ code: 6, controller: 1, location: L.MZONE, sequence: 2, description: 96n }] };
  const xs = macros(m, g);
  assert.deepEqual(xs.map((x) => x.list), ['summons', 'activates']);
  assert.equal(xs[1].card.desc, '96');
}
console.log('combo world: all checks passed');
