// Edison-Regeln: ein Fall je Karte aus data/edison-scripts.json und die Zündeffekt-Priorität (Quellen: docs/EDISON.md).
// Aufruf: node --no-warnings js/edison-rules.test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadCore, cardTable, newGame, M, R, IDLE, BATTLE, L, P } from './duel-core.js';

const json = (f) => JSON.parse(fs.readFileSync(new URL(`../data/${f}`, import.meta.url)));
const core = json('core-cards.json');
// Im Kartenpool gibt es keinen Feldzauber: einer ohne Wirkung für Ancient Fairy Dragon.
const FIELD = 'Test-Feldzauber';
core.cards.push([99999001, 0, '0', 0x80002, 0, 0, 0, 0, 0, FIELD]);
const table = cardTable(core);
const scripts = { ...json('core-scripts.json').scripts, 'c99999001.lua': `local s,id=GetID()
function s.initial_effect(c)
  local e1=Effect.CreateEffect(c) e1:SetType(EFFECT_TYPE_ACTIVATE) e1:SetCode(EVENT_FREE_CHAIN) c:RegisterEffect(e1)
end` };
const lib = await loadCore();
const id = new Map(core.cards.map((r) => [r[9], r[0]]));
const code = (n) => { assert.ok(id.has(n), `Karte fehlt: ${n}`); return id.get(n); };
const name = (c) => table.name(c.code);
const FILL = Array(10).fill('Des Frog');
const PILE = { deck: [L.DECK, P.FACEDOWN_DEFENSE], hand: [L.HAND, P.FACEDOWN_DEFENSE], atk: [L.MZONE, P.FACEUP_ATTACK], down: [L.MZONE, P.FACEDOWN_DEFENSE],
  set: [L.SZONE, P.FACEDOWN_DEFENSE], field: [L.SZONE, P.FACEUP_ATTACK], gy: [L.GRAVE, P.FACEUP_ATTACK], extra: [L.EXTRA, P.FACEDOWN_DEFENSE] };

/** Feste Stellung: me/bot = { deck, hand, atk, down, set, field, gy, extra } mit Kartennamen. */
function board(me, bot = {}, opts = {}) {
  const cards = [];
  for (const [side, piles] of [['me', { deck: FILL, ...me }], ['bot', { deck: FILL, ...bot }]]) {
    for (const [pile, names] of Object.entries(piles)) {
      names.forEach((n, i) => cards.push({ side, code: code(n), location: PILE[pile][0], sequence: pile === 'field' ? 5 : i, position: PILE[pile][1] }));
    }
  }
  return newGame({ lib, table, scripts, me: { main: [], extra: [] }, bot: { main: [], extra: [] }, seed: [5n, 6n, 7n, 8n], start: { lp: { me: 8000, bot: 8000 }, cards }, ...opts });
}
const can = (g, field, n) => g.prompt.type === M.SELECT_IDLECMD && g.prompt[field].some((c) => name(c) === n);
const idle = (g, field, action, n) => {
  assert.ok(can(g, field, n), `${n} nicht in ${field}: ${JSON.stringify(g.prompt[field]?.map(name))}`);
  g.respond({ type: R.SELECT_IDLECMD, action, index: g.prompt[field].findIndex((c) => name(c) === n) });
};
const activate = (g, n) => idle(g, 'activates', IDLE.SELECT_ACTIVATE, n);
const summon = (g, n) => idle(g, 'summons', IDLE.SELECT_SUMMON, n);
const endTurn = (g) => g.respond({ type: R.SELECT_IDLECMD, action: IDLE.TO_EP, index: null });
const pass = { type: R.SELECT_CHAIN, index: null };
const offered = (g) => (g.prompt?.type === M.SELECT_CHAIN ? g.prompt.selects.map(name) : []);
/** Beantwortet Fragen bis `stop(g)`; want = bevorzugte Kartennamen, Ketten werden nur für Karten aus want genutzt. */
function play(g, want = [], stop = () => g.prompt.type === M.SELECT_IDLECMD) {
  for (let n = 0; g.prompt && !stop(g); n += 1) {
    assert.ok(n < 60, `hängt bei Frage ${g.prompt.type}`);
    const p = g.prompt;
    const wanted = (list) => { const i = list.findIndex((c) => want.includes(name(c))); return i < 0 ? null : i; };
    if (p.type === M.SELECT_CHAIN) g.respond({ type: R.SELECT_CHAIN, index: wanted(p.selects) ?? (p.forced ? 0 : null) });
    else if (p.type === M.SELECT_CARD) g.respond({ type: R.SELECT_CARD, indicies: [wanted(p.selects) ?? 0] });
    else if (p.type === M.SELECT_TRIBUTE) g.respond({ type: R.SELECT_TRIBUTE, indicies: [wanted(p.selects) ?? 0] });
    else if (p.type === M.SELECT_UNSELECT_CARD) g.respond({ type: R.SELECT_UNSELECT_CARD, index: p.can_finish ? null : wanted(p.select_cards) ?? 0 });
    else if (p.type === M.SELECT_POSITION) g.respond({ type: R.SELECT_POSITION, position: P.FACEUP_ATTACK });
    else if (p.type === M.SELECT_EFFECTYN) g.respond({ type: R.SELECT_EFFECTYN, yes: true });
    else if (p.type === M.SELECT_YESNO) g.respond({ type: R.SELECT_YESNO, yes: true });
    else if (p.type === M.SELECT_OPTION) g.respond({ type: R.SELECT_OPTION, index: 0 });
    else if (p.type === M.SELECT_IDLECMD) endTurn(g);
    else if (p.type === M.SELECT_BATTLECMD) g.respond({ type: R.SELECT_BATTLECMD, action: BATTLE.TO_EP, index: null });
    else assert.fail(`Frage ${p.type} nicht erwartet`);
  }
}
const names = (list) => list.filter(Boolean).map(name);
let failed = 0;
function rule(title, run) {
  const games = [];
  try { run((...a) => { const g = board(...a); games.push(g); return g; }); for (const g of games) assert.deepEqual(g.errors, []); console.log(`  ok  ${title}`); } catch (e) { failed += 1; console.log(`FEHLT ${title}: ${e.message}`); } finally { for (const g of games) g.close(); }
}

rule('Future Fusion: Material sofort, Beschwörung in der zweiten eigenen Standby Phase ohne Kette', (b) => {
  const mats = ['Cyber Dragon', 'Machina Fortress', 'Jinzo'];
  const g = b({ hand: ['Future Fusion'], deck: [...FILL, ...mats], extra: ['Chimeratech Overdragon'] });
  activate(g, 'Future Fusion');
  play(g, ['Cyber Dragon', 'Machina Fortress']);
  assert.ok(names(g.view()[0].gy).includes('Cyber Dragon'), 'Material liegt sofort im Friedhof');
  assert.equal(g.turn, 1);
  play(g, [], () => g.turn === 3 && g.prompt.type === M.SELECT_IDLECMD);
  assert.deepEqual(names(g.view()[0].mz), [], 'erste eigene Standby Phase: noch nichts');
  play(g, [], () => g.turn === 5 && g.prompt.type === M.SELECT_IDLECMD);
  // Overdragon schickt danach alle anderen eigenen Karten weg, auch Future Fusion, und wird deshalb selbst zerstört.
  assert.ok(g.log.includes('Du: Spezialbeschwörung Chimeratech Overdragon'));
  assert.equal(g.log.filter((l) => l.includes('aktiviert Future Fusion')).length, 1, 'die Beschwörung startet keine Kette');
});
rule('Future Fusion: nicht aktivierbar ohne Material im Deck oder nur mit Chimeratech Fortress Dragon', (b) => {
  assert.ok(!can(b({ hand: ['Future Fusion'], extra: ['Chimeratech Overdragon'] }), 'activates', 'Future Fusion'));
  assert.ok(!can(b({ hand: ['Future Fusion'], deck: [...FILL, 'Cyber Dragon', 'Jinzo'], extra: ['Chimeratech Fortress Dragon'] }), 'activates', 'Future Fusion'));
});
for (const n of ['Goyo Guardian', 'Stardust Dragon', 'Dark Armed Dragon', 'Cyber Dragon']) {
  rule(`Brain Control: nimmt ${n}`, (b) => {
    const g = b({ hand: ['Brain Control'] }, { atk: [n] });
    activate(g, 'Brain Control'); play(g);
    assert.deepEqual(names(g.view()[0].mz), [n]);
  });
}
rule('Sangan: gesuchte Karte sofort nutzbar', (b) => {
  const g = b({ atk: ['Substitoad', 'Sangan'], deck: [...FILL, 'Lonefire Blossom', 'Gigaplant', 'Dupe Frog'] });
  activate(g, 'Substitoad'); play(g, ['Sangan', 'Lonefire Blossom']);
  summon(g, 'Lonefire Blossom');
  assert.ok(offered(g).includes('Lonefire Blossom'));
});
rule('Sangan: mehrmals pro Zug', (b) => {
  const g = b({ atk: ['Substitoad', 'Sangan', 'Sangan'], deck: [...FILL, 'Lonefire Blossom', 'Lonefire Blossom', 'Dupe Frog', 'Dupe Frog'] });
  for (let i = 0; i < 2; i += 1) { activate(g, 'Substitoad'); play(g, ['Sangan', 'Lonefire Blossom']); }
  assert.equal(names(g.view()[0].hand).filter((n) => n === 'Lonefire Blossom').length, 2);
});
const flipRyko = (b, yes) => {
  const g = b({ down: ['Ryko, Lightsworn Hunter'], set: ['Mystical Space Typhoon'] }, { atk: ['Goyo Guardian'], set: ['Mirror Force'] }, { askAllChains: true });
  play(g);
  idle(g, 'pos_changes', IDLE.SELECT_POS_CHANGE, 'Ryko, Lightsworn Hunter');
  play(g, [], () => g.prompt.type === M.SELECT_YESNO);
  assert.equal(names(g.view()[0].gy).length, 0);
  g.respond({ type: R.SELECT_YESNO, yes });
  return g;
};
rule('Ryko: wählt das Ziel bei der Aktivierung, zerstört es, dann drei Karten', (b) => {
  const g = flipRyko(b, true);
  play(g, ['Goyo Guardian'], () => g.prompt.type !== M.SELECT_CARD);
  assert.deepEqual(offered(g), ['Mystical Space Typhoon'], 'nach der Zielwahl darf noch angekettet werden');
  assert.deepEqual(names(g.view()[1].mz), ['Goyo Guardian']);
  play(g);
  assert.deepEqual(names(g.view()[1].gy), ['Goyo Guardian']);
  assert.equal(g.view()[0].gy.length, 3);
  const into = g.log.filter((l) => l.includes('→ Friedhof')).reverse();
  assert.ok(into[0].startsWith('Goyo Guardian'), 'erst zerstören, dann abwerfen');
});
rule('Ryko: ohne Ziel gehen die drei Karten trotzdem auf den Friedhof', (b) => {
  const g = flipRyko(b, false); play(g);
  assert.deepEqual(names(g.view()[1].mz), ['Goyo Guardian']);
  assert.equal(g.view()[0].gy.length, 3);
});
rule('Swap Frog: jede Kopie gibt zurück, nur eine Zusatzbeschwörung', (b) => {
  const g = b({ hand: ['Dupe Frog', 'Dupe Frog', 'Dupe Frog'], atk: ['Swap Frog', 'Swap Frog', 'Unifrog', 'Unifrog'] });
  for (let i = 0; i < 2; i += 1) { activate(g, 'Swap Frog'); play(g, ['Unifrog']); }
  assert.ok(!can(g, 'activates', 'Swap Frog'), 'je Kopie einmal');
  assert.equal(names(g.view()[0].hand).filter((n) => n === 'Unifrog').length, 2);
  for (let i = 0; i < 2; i += 1) { summon(g, 'Dupe Frog'); play(g); }
  assert.ok(!can(g, 'summons', 'Dupe Frog'), 'normale Beschwörung plus eine');
});
rule('Treeborn Frog: nach einer Annullierung in derselben Standby Phase erneut', (b) => {
  const g = b({ gy: ['Treeborn Frog'] }, { set: ['Royal Oppression'] });
  const tries = () => g.log.filter((l) => l.includes('aktiviert Treeborn Frog')).length;
  play(g, ['Treeborn Frog'], () => tries() >= 2 || g.prompt.type === M.SELECT_IDLECMD);
  assert.equal(g.turn, 1);
  assert.ok(g.log.some((l) => l.includes('aktiviert Royal Oppression')));
  assert.ok(tries() >= 2, 'zweiter Versuch in derselben Standby Phase');
  const { name: card, side, zone } = g.events.find((e) => e.type === 'negate');
  assert.deepEqual([card, side, zone], ['Treeborn Frog', 'me', 'gy'], 'das Ereignis nennt die annullierte Karte');
});
rule('Machina Gearframe: höchstens ein Union-Monster je Monster', (b) => {
  const g = b({ atk: ['Machina Fortress', 'Machina Gearframe', 'Machina Gearframe'] });
  activate(g, 'Machina Gearframe'); play(g, ['Machina Fortress']);
  assert.equal(g.view()[0].st.filter(Boolean).length, 1);
  const last = g.prompt.activates.findIndex((c) => name(c) === 'Machina Gearframe' && c.location === L.MZONE);
  assert.equal(last, -1, 'kein zweites Gearframe an Fortress');
});
// Edison: Gearframe wird statt des ausgerüsteten Monsters zerstört, außer beide werden gleichzeitig zerstört.
rule('Machina Gearframe: schützt auch vor Zerstörung durch Karteneffekte', (b) => {
  const g = b({ atk: ['Dark Armed Dragon', 'Machina Fortress', 'Machina Gearframe'], gy: ['Necro Gardna'] });
  activate(g, 'Machina Gearframe'); play(g, ['Machina Fortress']);
  activate(g, 'Dark Armed Dragon'); play(g, ['Machina Fortress', 'Necro Gardna']);
  assert.ok(names(g.view()[0].mz).includes('Machina Fortress'));
  assert.ok(names(g.view()[0].gy).includes('Machina Gearframe'));
});
rule('Machina Gearframe: kein Schutz, wenn Icarus Attack beide zerstört', (b) => {
  const g = b({ atk: ['Blackwing - Bora the Spear', 'Machina Fortress', 'Machina Gearframe'], set: ['Icarus Attack'] });
  activate(g, 'Machina Gearframe'); play(g, ['Machina Fortress']);
  activate(g, 'Icarus Attack');
  play(g, ['Blackwing - Bora the Spear'], () => g.prompt.type === M.SELECT_CARD && g.prompt.min === 2);
  g.respond({ type: R.SELECT_CARD, indicies: g.prompt.selects.map((c, i) => (name(c).startsWith('Machina') ? i : -1)).filter((i) => i >= 0) });
  play(g);
  assert.deepEqual(names(g.view()[0].mz), []);
});
rule('Ancient Fairy Dragon: jedes Exemplar darf seinen Effekt nutzen, gleichnamiger Feldzauber suchbar', (b) => {
  const AFD = 'Ancient Fairy Dragon';
  const g = b({ atk: [AFD, AFD], hand: ['Dupe Frog', 'Dupe Frog'], field: [FIELD], deck: [...FILL, FIELD] });
  const uses = () => g.log.filter((l) => l.includes(`aktiviert ${AFD}`)).length;
  while (can(g, 'activates', AFD)) { activate(g, AFD); play(g); }
  assert.equal(uses(), 3, 'zweimal beschwören, einmal den Feldzauber zerstören');
  assert.ok(names(g.view()[0].hand).includes(FIELD), 'gleichnamiger Feldzauber auf der Hand');
});
rule('Mark of the Rose: der Kontrollwechsel in der Standby Phase startet eine Kette', (b) => {
  const g = b({ hand: ['Mark of the Rose'], gy: ['Lonefire Blossom'] }, { atk: ['Goyo Guardian'] });
  activate(g, 'Mark of the Rose'); play(g);
  const mine = () => names(g.view()[0].mz);
  assert.deepEqual(mine(), ['Goyo Guardian']);
  const count = () => g.log.filter((l) => l.includes('aktiviert Mark of the Rose')).length;
  for (const turn of [3, 5]) {
    const before = count();
    play(g, [], () => g.turn === turn && g.prompt.type === M.SELECT_IDLECMD);
    assert.ok(g.log.length && mine().includes('Goyo Guardian'));
    assert.equal(count() - before, 2, 'End Phase und Standby Phase je eine Kette');
  }
});
rule('Priorität: Zündeffekt aus dem Friedhof vor Torrential Tribute', (b) => {
  const g = b({ hand: ['Dupe Frog', 'Des Frog'], gy: ['Plaguespreader Zombie'] }, { set: ['Torrential Tribute'] });
  summon(g, 'Dupe Frog');
  assert.deepEqual(offered(g), ['Plaguespreader Zombie']);
  assert.ok(!g.log.some((l) => l.includes('Torrential Tribute')));
  g.respond(pass);
  assert.ok(g.log.some((l) => l.includes('aktiviert Torrential Tribute')), 'nach dem Passen antwortet der Bot');
});
rule('Priorität: nach einer Kette ohne Beschwörung nur schnelle Effekte, Auswahl trifft die richtige Karte', (b) => {
  const g = b({ hand: ['Foolish Burial', 'Mystical Space Typhoon'], atk: ['Lonefire Blossom'], deck: [...FILL, 'Gigaplant'] }, { set: ['Call of the Haunted'] }, { askAllChains: true });
  play(g); activate(g, 'Foolish Burial');
  play(g, ['Gigaplant'], () => g.view()[0].gy.length > 0);
  assert.deepEqual(offered(g), ['Mystical Space Typhoon']);
  g.respond({ type: R.SELECT_CHAIN, index: 0 });
  assert.ok(g.log.some((l) => l.includes('aktiviert Mystical Space Typhoon')));
});
rule('Priorität: endet eine Kette mit einer eigenen Beschwörung, ist das Fenster wieder offen', (b) => {
  const g = b({ hand: ['Lonefire Blossom'], deck: ['Lonefire Blossom', 'Gigaplant', ...FILL] });
  summon(g, 'Lonefire Blossom'); g.respond({ type: R.SELECT_CHAIN, index: 0 });
  play(g, ['Lonefire Blossom'], () => g.prompt.type === M.SELECT_CHAIN);
  assert.deepEqual(offered(g), ['Lonefire Blossom']);
});
rule('Priorität: der Bot gibt sie vor jedem Phasenwechsel ab, auch ohne „Ketten: An“', (b) => {
  const g = b({ hand: ['Mystical Space Typhoon'] }, { set: ['Call of the Haunted'] });
  idle(g, 'spell_sets', IDLE.SELECT_SPELL_SET, 'Mystical Space Typhoon');
  const phases = new Set();
  play(g, [], () => { if (g.turn === 2 && g.prompt.type === M.SELECT_CHAIN) phases.add(g.phase); return g.turn === 3; });
  for (const phase of [1, 2, 4, 512]) assert.ok(phases.has(phase), `gefragt in Phase ${phase}`);
});
rule('Auslöser: Sangan als Tribut für Caius kommt zuerst auf die Kette', (b) => {
  const g = b({ hand: ['Caius the Shadow Monarch'], atk: ['Sangan'] });
  summon(g, 'Caius the Shadow Monarch'); play(g, ['Sangan']);
  const chain = g.log.filter((l) => l.includes('aktiviert ')).reverse().map((l) => l.replace(/^.*aktiviert | \(.*$/g, ''));
  assert.deepEqual(chain, ['Sangan', 'Caius the Shadow Monarch']);
});

console.log(failed ? `edison-rules: ${failed} Fälle fehlgeschlagen` : 'edison-rules: all checks passed');
process.exitCode = failed ? 1 : 0;
