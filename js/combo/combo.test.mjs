// Run: node --no-warnings js/combo/combo.test.mjs   (Combo Engine: Bausteine und Bot-Haken auf der echten Engine)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadCore, cardTable, newGame, seedWords, botAnswer, L, P, M } from '../duel-core.js';
import { botPlay } from '../decide.js';
import { softmaxPick, stream } from './rng.js';
import { lethalPrefilter, activeGoals, observation, GOAL_IDS } from './goals.js';
import { score, DIMS } from './evaluate.js';
import { wilsonLow } from './lethal.js';
import { loadPatterns, analyze, ownState, backward } from './patterns.js';
import { holdChance } from './interruptions.js';
import { comboHook, resolveProfile } from './index.js';
import { game } from '../../scripts/combo-cases.mjs';

const json = (f) => JSON.parse(fs.readFileSync(new URL(`../../data/${f}`, import.meta.url)));
const table = cardTable(json('core-cards.json'));
const { scripts } = json('core-scripts.json');
const id = new Map(json('cards.json').cards.map((c) => [c.name, c.id]));
const decks = json('decks.json'); const profiles = json('combo-profiles.json'); const patternJson = json('combos/patterns.json');
const codes = (d) => ({ main: d.main.flatMap((c) => Array(c.count).fill(id.get(c.card))), extra: (d.extra || []).flatMap((c) => Array(c.count).fill(id.get(c.card))) });
const n = (x) => id.get(x);
const empty = () => ({ hand: [], mz: [null, null, null, null, null], st: [null, null, null, null, null], field: null, gy: [], banished: [], extra: [], deck: 20 });

// 1. Softmax: stabil bei großen Abständen, negativen Werten, Gleichstand, NaN; floor schließt schlechte Züge aus; forced gewinnt.
{
  const c = [{ score: 1e6 }, { score: 1e6 - 1 }, { score: -1e9 }, { score: NaN }];
  const r = softmaxPick(c, { temperature: 1, rand: () => 0.99 });
  assert.ok(r.probs.every(Number.isFinite), 'keine NaN/Infinity');
  assert.ok(Math.abs(r.probs.reduce((a, b) => a + b, 0) - 1) < 1e-9, 'Summe 1');
  assert.equal(r.probs[3], 0, 'NaN fällt heraus');
  const tie = [{ score: 2 }, { score: 2 }];
  assert.equal(softmaxPick(tie, { temperature: 0 }).pick, tie[0], 'Gleichstand: frühester');
  assert.equal(softmaxPick(c, { temperature: 100, floor: 5, rand: () => 0.999 }).probs[2], 0, 'floor: weit unter dem besten nie');
  assert.equal(softmaxPick(c, { forced: c[2] }).pick, c[2]);
  assert.equal(softmaxPick([{ score: NaN }]).pick.score, NaN, 'nichts endlich: erster Kandidat (immer eine Antwort)');
  assert.throws(() => softmaxPick([]));
  const a = stream('decide', 1, 2); const b = stream('decide', 1, 2); const w = stream('worlds', 1, 2);
  const xs = [a(), a(), a()];
  assert.deepEqual(xs, [b(), b(), b()], 'gleicher Zweck und Teile: gleiche Folge');
  assert.notDeepEqual(xs, [w(), w(), w()], 'anderer Zweck: andere Folge');
}

// 2. Lethal-Vorfilter: IMPOSSIBLE_PROVEN nur mit Beweis, POSSIBLE bei leerem Gegnerfeld und genug ATK, sonst UNKNOWN.
{
  const m = { summons: [], special_summons: [], activates: [], spell_sets: [], monster_sets: [], pos_changes: [], to_bp: true };
  const v = [empty(), empty()];
  v[1].mz[0] = { code: 1, position: P.FACEUP_ATTACK, attack: 1000 };
  assert.equal(lethalPrefilter(m, v, 1, [8000, 8000]).status, 'IMPOSSIBLE_PROVEN', '2 × 1000 < 8000, keine Hand, keine Aktion');
  assert.equal(lethalPrefilter(m, v, 1, [1000, 8000]).status, 'POSSIBLE');
  assert.equal(lethalPrefilter(m, v, 1, [1500, 8000]).status, 'UNKNOWN', '1000 < 1500 ≤ 2000: kein Beweis');
  v[1].hand.push({ code: 1 });
  assert.equal(lethalPrefilter(m, v, 1, [8000, 8000]).status, 'UNKNOWN', 'Handkarte: kein Beweis');
}

// 3. Ziele: Multiplikatoren nur bei aktiven Zielen; abgeschaltet alle 1. Alle 13 Ziele vorhanden.
{
  assert.equal(GOAL_IDS.length, 13);
  const v = [empty(), empty()];
  const obs = observation(v, 1, [8000, 1000], [], { status: 'POSSIBLE' });
  const on = activeGoals(obs); const off = activeGoals(obs, { enabled: false });
  assert.equal(on.goals[0].id, 'LETHAL');
  assert.ok(on.mult.damage > 1, 'LETHAL hebt Schaden an');
  assert.deepEqual(off.mult, {}, 'aus: keine Multiplikatoren');
  const f = Object.fromEntries(DIMS.map((k) => [k, 0])); f.damage = 1; f.resources = 1; f.terminal = 0;
  const w = resolveProfile(profiles, 'erfahren').weights;
  assert.ok(score(f, w, on.mult).total > score(f, w, off.mult).total, 'Ziel ändert die Bewertung');
  assert.equal(score({ ...f, terminal: 1 }, w).total, 100); assert.equal(score({ ...f, terminal: -1 }, w).total, -100);
  assert.ok(score({ ...f, risk: 2 }, w).total < score(f, w).total, 'Risiko zieht ab');
}

// 4. Muster: Dark Armed Dragon braucht GENAU 3 FINSTERNIS im Friedhof; Rückwärtsplanung meldet den Fortschritt.
{
  const pats = loadPatterns(patternJson, 'blackwing');
  const v = (gy) => { const s = [empty(), empty()]; s[1].hand = [{ code: n('Dark Armed Dragon') }]; s[1].gy = gy.map((c) => ({ code: n(c) })); return s; };
  const at = (gy) => analyze(pats, ownState(v(gy), 1, {}), table).find((a) => a.id === 'dad-drei-finsternis');
  const two = ['Blackwing - Kalut the Moon Shadow', 'Blackwing - Gale the Whirlwind'];
  assert.equal(at([...two, 'Blackwing - Bora the Spear']).readiness, 1);
  assert.equal(at([...two, 'Blackwing - Bora the Spear', 'Blackwing - Shura the Blue Flame']).readiness, 0, 'vier sind zu viele');
  assert.ok(at(two).readiness > 0 && at(two).readiness < 1);
  const before = analyze(pats, ownState(v(two), 1, {}), table); const after = analyze(pats, ownState(v([...two, 'Blackwing - Bora the Spear']), 1, {}), table);
  assert.ok(backward(before, after).completes.includes('dad-drei-finsternis'));
}

// 5. Statistik-Helfer.
assert.equal(wilsonLow(0, 0), 0);
assert.ok(Math.abs(wilsonLow(8, 8) - 0.6756) < 1e-3, 'Wilson 8/8');
assert.ok(Math.abs(holdChance({ total: 40, copies: new Map([[7, 3]]) }, 7, 5) - (1 - (37 * 36 * 35 * 34 * 33) / (40 * 39 * 38 * 37 * 36))) < 1e-12);

// --- Bot-Haken auf der echten Engine ------------------------------------------------------------------------------------
const lib = await loadCore();
const quick = { nodes: 4, worlds: 2, maxWorlds: 2 }; // kleines Budget: der Test prüft Legalität und Determinismus, nicht Stärke

function play(meDeck, botDeck, seed, extra = {}) {
  const opts = { lib, table, scripts, me: codes(decks[meDeck]), bot: codes(decks[botDeck]), seed: seedWords(seed), botPlays: true, stopTurn: extra.stopTurn ?? 12, start: extra.start };
  const hook = comboHook(opts, { profiles, patterns: patternJson, profile: 'selfplay', deck: botDeck, budget: quick, flags: extra.flags });
  let seen = null;
  opts.botHook = (m, g) => { if (!seen && g.comboLog?.length) seen = g.view()[g.me].hand.map((c) => c.code).join(','); return hook(m, g); };
  const g = newGame(opts);
  const mirror = Object.assign(Object.create(g), { bot: g.me, me: g.bot });
  let turn = 0;
  for (let i = 0; g.prompt && i < 3000; i += 1) {
    if (g.turn !== turn) { turn = g.turn; mirror.botActs = 0; }
    const m = g.prompt;
    g.respond(extra.passive ? (m.type === M.SELECT_CHAIN && !m.forced ? { type: 1, index: null } : botAnswer(m, table, mirror)) : botPlay(m, table, mirror) || botAnswer(m, table, mirror));
  }
  const out = { winner: g.winner, turn: g.turn, errors: [...g.errors], log: g.comboLog ?? [], foeHandAtFirst: seen };
  g.close();
  return out;
}

// 6. Legal und reproduzierbar: ganze Partien ohne Engine-Fehler; derselbe Seed ergibt dieselben Entscheidungen.
for (const [a, b, s] of [['frogOtk', 'blackwing', 11], ['blackwing', 'frogOtk', 12]]) {
  const x = play(a, b, s); const y = play(a, b, s);
  assert.deepEqual(x.errors, [], `${b}: Engine-Fehler`);
  assert.ok(x.log.some((e) => e.kind === 'search'), `${b}: die Combo Engine hat entschieden`);
  assert.deepEqual(x.log.map((e) => e.chosen), y.log.map((e) => e.chosen), `${b}: gleiche Entscheidungen bei gleichem Seed`);
  assert.equal(x.winner, y.winner);
  for (const e of x.log.filter((z) => z.kind === 'search')) {
    assert.ok(e.explanation.includes('Beste gefundene Kombination'), 'Erklärung aus Daten');
    assert.ok(e.candidates.length >= 1 && e.stats.nodes <= quick.nodes, 'Budget eingehalten');
  }
}

// 7. Keine verdeckten Informationen: Zwei Stellungen, die sich nur in verdeckten Gegnerkarten unterscheiden (Hand, gesetzte Karte),
//    ergeben dieselbe erste Entscheidung mit denselben Werten. Gegenprobe: die verdeckten Karten unterscheiden sich wirklich.
{
  const cards = (hand, set) => [
    ...hand.map((c, i) => ({ side: 'me', code: n(c), location: L.HAND, sequence: i, position: P.FACEDOWN })),
    { side: 'me', code: n(set), location: L.SZONE, sequence: 0, position: P.FACEDOWN },
    ...Array(10).fill(0).map(() => ({ side: 'me', code: n('Des Frog'), location: L.DECK, sequence: 0, position: P.FACEDOWN })),
    ...['Blackwing - Shura the Blue Flame', 'Blackwing - Bora the Spear', 'Black Whirlwind', 'Allure of Darkness'].map((c, i) => ({ side: 'bot', code: n(c), location: L.HAND, sequence: i, position: P.FACEDOWN })),
    ...Array(10).fill(0).map(() => ({ side: 'bot', code: n('Blackwing - Kalut the Moon Shadow'), location: L.DECK, sequence: 0, position: P.FACEDOWN }))
  ];
  const start = (hand, set) => ({ lp: { me: 8000, bot: 8000 }, cards: cards(hand, set) });
  const A = play('frogOtk', 'blackwing', 21, { start: start(['Dupe Frog', 'Dupe Frog', 'Treeborn Frog'], 'Mirror Force'), stopTurn: 3, passive: true });
  const B = play('frogOtk', 'blackwing', 21, { start: start(['Swap Frog', 'Des Frog', 'Substitoad'], 'Torrential Tribute'), stopTurn: 3, passive: true });
  const first = (r) => { const e = r.log.find((x) => x.kind === 'search'); return { chosen: e.chosen, candidates: e.candidates.map((c) => [c.plan, c.score]), goals: e.goals, lethal: e.lethal.status, prefilter: e.prefilter.status }; };
  assert.notEqual(A.foeHandAtFirst, B.foeHandAtFirst, 'Gegenprobe: verdeckte Gegnerhand ist verschieden');
  assert.deepEqual(first(A), first(B), 'gleiche Beobachtung, gleiche Entscheidung');
}

// 9. Gewinnprüfung und Plan-Cache: Shura (1800) gegen 1800 LP und leeres Gegnerfeld. Die Gewinnlinie wird als VS_VISIBLE erkannt und
//    erzwingt die Wahl; der Bot gewinnt. Solange das Duell wie Welt 0 verläuft, wird nicht neu gesucht (weniger Suchen als Fragen).
{
  const start = { lp: { me: 1800, bot: 8000 }, cards: [
    ...['Dupe Frog', 'Treeborn Frog'].map((c, i) => ({ side: 'me', code: n(c), location: L.HAND, sequence: i, position: P.FACEDOWN })),
    ...Array(10).fill(0).map(() => ({ side: 'me', code: n('Des Frog'), location: L.DECK, sequence: 0, position: P.FACEDOWN })),
    ...['Black Whirlwind', 'Allure of Darkness'].map((c, i) => ({ side: 'bot', code: n(c), location: L.HAND, sequence: i, position: P.FACEDOWN })),
    ...Array(9).fill(0).map(() => ({ side: 'bot', code: n('Blackwing - Kalut the Moon Shadow'), location: L.DECK, sequence: 0, position: P.FACEDOWN })),
    { side: 'bot', code: n('Blackwing - Shura the Blue Flame'), location: L.DECK, sequence: 0, position: P.FACEDOWN }
  ] };
  const opts = { lib, table, scripts, me: codes(decks.frogOtk), bot: codes(decks.blackwing), seed: seedWords(31), botPlays: true, stopTurn: 3, start };
  const hook = comboHook(opts, { profiles, patterns: patternJson, profile: 'selfplay', deck: 'blackwing' });
  let idles = 0;
  opts.botHook = (m, g) => { if (m.type === M.SELECT_IDLECMD && g.active === g.bot) idles += 1; return hook(m, g); };
  const g = newGame(opts);
  const mirror = Object.assign(Object.create(g), { bot: g.me, me: g.bot });
  for (let i = 0; g.prompt && i < 400; i += 1) { const m = g.prompt; g.respond(m.type === M.SELECT_CHAIN && !m.forced ? { type: 1, index: null } : botAnswer(m, table, mirror)); }
  const first = g.comboLog.find((e) => e.kind === 'search');
  assert.ok(['CERTAIN', 'VS_VISIBLE'].includes(first.lethal.status), `Gewinnklasse ${first.lethal.status}`);
  assert.ok(first.forced, 'Gewinnlinie erzwingt die Wahl');
  assert.equal(g.winner, g.bot);
  assert.ok(g.comboLog.filter((e) => e.kind === 'search').length < idles, 'Plan-Cache: nicht jede Frage löst eine Suche aus');
  g.close();
}

// 8. Dokumentierter Fall (scripts/combo-cases.mjs, docs/ai/COMBO_ENGINE_PROGRESS.md „Fall A“): Blackwing als Bot gegen Frog OTK,
//    Seed 7008, Zug 4. Der bisherige Bot normalbeschwört Gale, die Combo Engine beschwört Gale als Spezialbeschwörung. Ohne
//    Muster-Modul würde sie Gale setzen. Im echten Duell mit demselben Seed steht der Bot nach dem Zug besser.
//    Bricht dieser Test nach einer Gewichtsänderung, ist der Fall im Fortschrittsdokument neu zu messen, nicht der Test anzupassen.
{
  const pair = ['frogOtk', 'blackwing']; let at = null;
  const base = game(pair, 'selfplay', 7008, null, (m, g, opts) => {
    if (g.turn !== 4) return;
    const decide = (flags) => { const w = Object.create(g); comboHook(opts, { profiles, patterns: patternJson, profile: 'selfplay', deck: pair[1], flags })(m, w); return w.comboLog.find((e) => e.kind === 'search'); };
    at = { full: decide({}), noPatterns: decide({ patterns: false }) };
  });
  assert.equal(at.full.legacy, 'Normalbeschwörung Blackwing - Gale the Whirlwind');
  assert.equal(at.full.chosen, 'Spezialbeschwörung Blackwing - Gale the Whirlwind');
  assert.notEqual(at.noPatterns.chosen, at.full.chosen, 'das Muster-Modul verursacht die Wahl');
  const alt = game(pair, 'selfplay', 7008, 4);
  assert.ok(alt.lpAfter(4) > base.lpAfter(4), `LP-Differenz nach Zug 4: Combo ${alt.lpAfter(4)}, bisher ${base.lpAfter(4)}`);
}
console.log('combo engine: all checks passed');
