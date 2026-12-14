// Run: node --no-warnings js/advisor/context.test.mjs  (Kontext-Datenbank data/card-context.json, ohne Engine)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { cardTable } from '../duel-core.js';
import { makeContext, ROLES, ONS, DOES, ANSWERS, FROM, HITS, IF_KEYS, NEEDS_KEYS, PROTECT_ZONES, ATTRIBUTE, RACE } from './context.js';

const json = (f) => JSON.parse(fs.readFileSync(new URL(`../../data/${f}`, import.meta.url)));
const table = cardTable(json('core-cards.json'));
const db = json('card-context.json');
const kb = makeContext(db, table);
const id = new Map(json('cards.json').cards.map((c) => [c.name, c.id]));
const n = (name) => id.get(name);
const ev = (kind, name, extra = {}) => ({ kind, code: n(name), ...extra });

// Vollständigkeit: jede Karte aus allen Decks (Main, Extra, Side) plus RFADD
const names = new Set(['Armageddon Knight', 'Return from the Different Dimension']);
for (const deck of Object.values(json('decks.json'))) for (const s of ['main', 'extra', 'side']) (deck[s] || []).forEach((c) => names.add(c.card));
for (const name of names) assert.ok(db[name], `kein Eintrag: ${name}`);
for (const [name, e] of Object.entries(db)) assert.equal(e.id, n(name), `Passcode passt nicht: ${name}`);

// Tippfehler-Schutz: nur Werte aus den festen Listen
const inList = (values, allowed, what) => values.forEach((v) => assert.ok(allowed.includes(v), `${what}: ${v}`));
for (const [name, e] of Object.entries(db)) {
  inList(e.roles ?? [], ROLES, `${name} roles`);
  inList(e.does ?? [], DOES, `${name} does`);
  inList(e.answers ?? [], ANSWERS, `${name} answers`);
  if (e.hits) inList([e.hits], HITS, `${name} hits`);
  for (const t of e.threat ?? []) {
    inList([t.on].flat(), ONS, `${name} threat.on`);
    inList([t.does], DOES, `${name} threat.does`);
    inList(Object.keys(t.if ?? {}), IF_KEYS, `${name} threat.if`);
    if (t.from) inList([t.from], FROM, `${name} threat.from`);
    if (t.hits) inList([t.hits], HITS, `${name} threat.hits`);
    if (t.if?.attribute || t.if?.notAttribute) assert.ok(ATTRIBUTE[t.if.attribute ?? t.if.notAttribute], `${name} attribute`);
    if (t.if?.race || t.if?.notRace) assert.ok(RACE[t.if.race ?? t.if.notRace], `${name} race`);
    if (t.speed !== undefined) assert.ok([1, 2, 3].includes(t.speed), `${name} speed`);
  }
  inList(Object.keys(e.needs ?? {}), NEEDS_KEYS, `${name} needs`);
  for (const p of e.protects ?? []) assert.ok(PROTECT_ZONES.includes(p.split(':')[0]), `${name} protects ${p}`);
  for (const x of [...(e.enables ?? []), ...(e.synergy ?? []), ...(e.needs?.have ?? [])]) assert.ok(['otk', 'swing'].includes(x) || db[x], `${name}: unbekannte Karte ${x}`);
  if (e.value !== undefined) assert.ok(e.value >= 0 && e.value <= 3, `${name} value`);
}

// Bottomless Trap Hole: Sirocco (2000) ja, Armageddon Knight (1400) nein
const BTH = n('Bottomless Trap Hole');
assert.equal(kb.hits(BTH, ev('normal', 'Blackwing - Sirocco the Dawn')).length, 1);
assert.equal(kb.hits(BTH, ev('special', 'Blackwing - Sirocco the Dawn')).length, 1);
assert.equal(kb.hits(BTH, ev('flip', 'Blackwing - Sirocco the Dawn')).length, 1);
assert.equal(kb.hits(BTH, ev('normal', 'Armageddon Knight')).length, 0, 'AK hat nur 1400 ATK');
assert.equal(kb.hits(BTH, ev('attack', 'Blackwing - Sirocco the Dawn')).length, 0, 'kein Angriffsauslöser');
assert.equal(kb.hits(BTH, ev('normal', 'Armageddon Knight', { atk: 1900 })).length, 1, 'ATK aus dem Ereignis geht vor');
assert.equal(kb.hits(BTH, ev('normal', 'Blackwing - Sirocco the Dawn'))[0].does, 'banish');
// Deck Devastation Virus ist das Gegenstück: trifft nur ATK <= 1500
const DDV = n('Deck Devastation Virus');
assert.equal(kb.hits(DDV, ev('normal', 'Armageddon Knight')).length, 1);
assert.equal(kb.hits(DDV, ev('normal', 'Blackwing - Sirocco the Dawn')).length, 0);

// Antworten
const RFADD = n('Return from the Different Dimension');
assert.ok(kb.answers(RFADD, 'banish'));
assert.ok(!kb.answers(RFADD, 'destroy'));
assert.ok(kb.answers(n('Starlight Road'), 'destroy'));
assert.ok(kb.answers(n('Seven Tools of the Bandit'), 'trap'));
assert.ok(!kb.answers(n('Armageddon Knight'), 'banish'));

// Mirror Force: Angriff, alle; Solemn: Beschwörung und Zauber/Fallen, aber keine Monstereffekte
const MF = kb.hits(n('Mirror Force'), ev('attack', 'Blackwing - Sirocco the Dawn'));
assert.deepEqual([MF.length, MF[0].does, MF[0].scope], [1, 'destroy', 'all']);
assert.equal(kb.hits(n('Mirror Force'), ev('normal', 'Blackwing - Sirocco the Dawn')).length, 0);
const SJ = n('Solemn Judgment');
for (const kind of ['normal', 'special', 'flip']) assert.equal(kb.hits(SJ, ev(kind, 'Armageddon Knight')).length, 1, kind);
assert.equal(kb.hits(SJ, ev('activate_spell', 'Heavy Storm')).length, 1);
assert.equal(kb.hits(SJ, ev('activate_monster', 'Dark Armed Dragon')).length, 0);
assert.equal(kb.hits(n('Torrential Tribute'), ev('special', 'Armageddon Knight'))[0].scope, 'all');
assert.equal(kb.hits(n('Dimensional Prison'), ev('attack', 'Armageddon Knight'))[0].does, 'banish');

// Bedingungen nach Ereignis: Gorz/Battle Fader nur bei direktem Angriff, Catastor nicht gegen FINSTERNIS, Stardust nur gegen Zerstörung
assert.equal(kb.hits(n('Battle Fader'), ev('attack', 'Armageddon Knight', { direct: true })).length, 1);
assert.equal(kb.hits(n('Battle Fader'), ev('attack', 'Armageddon Knight', { direct: false })).length, 0);
assert.equal(kb.hits(n('Gorz the Emissary of Darkness'), ev('attack', 'Armageddon Knight', { direct: true })).length, 1);
assert.equal(kb.hits(n('Ally of Justice Catastor'), ev('attack', 'Armageddon Knight')).length, 0);
assert.equal(kb.hits(n('Ally of Justice Catastor'), ev('attack', 'Cyber Dragon')).length, 1);
assert.equal(kb.hits(n('Stardust Dragon'), ev('activate_spell', 'Heavy Storm')).length, 1);
assert.equal(kb.hits(n('Stardust Dragon'), ev('activate_spell', 'Brain Control')).length, 0);
assert.equal(kb.hits(n('Royal Oppression'), ev('normal', 'Armageddon Knight')).length, 0);
assert.equal(kb.hits(n('Royal Oppression'), ev('special', 'Armageddon Knight')).length, 1);
assert.equal(kb.hits(n('Jinzo'), ev('activate_trap', 'Mirror Force')).length, 1);
assert.equal(kb.hits(n('Consecrated Light'), ev('normal', 'Armageddon Knight')).length, 1);
assert.equal(kb.hits(n('Consecrated Light'), ev('normal', 'Cyber Dragon')).length, 0);
assert.equal(kb.hits(n('Trap Dustshoot'), ev('any', 'Armageddon Knight', { hand: 3 })).length, 0);

// Wert, unbekannte Karten
assert.equal(kb.value(n('Stardust Dragon')), 3);
assert.equal(kb.value(12345), 1, 'Standard 1');
assert.equal(kb.info(12345), null);
assert.deepEqual(kb.hits(12345, ev('normal', 'Armageddon Knight')), []);

// Bombs und Fortschritt
for (const name of ['Dark Armed Dragon', 'Brain Control', 'Return from the Different Dimension', 'Future Fusion', 'Stardust Dragon']) assert.ok(kb.isBomb(n(name)), name);
assert.ok(!kb.isBomb(n('Armageddon Knight')));
const DAD = n('Dark Armed Dragon');
const darks = ['Armageddon Knight', 'Necro Gardna', 'Dark Grepher', 'Plaguespreader Zombie'].map(n);
assert.equal(kb.bombProgress(DAD, { gy: darks.slice(0, 3) }), 1);
assert.ok(Math.abs(kb.bombProgress(DAD, { gy: darks.slice(0, 2) }) - 2 / 3) < 1e-9);
assert.equal(kb.bombProgress(DAD, { gy: [...darks.slice(0, 2), n('Heavy Storm'), n('Cyber Dragon')] }), 2 / 3, 'nur FINSTERNIS-Monster zählen');
assert.equal(kb.bombProgress(DAD, { gy: darks }), 0.5, 'genau 3: einer zu viel');
assert.deepEqual(db['Dark Armed Dragon'].protects, ['hand:self', 'gy:DARK']);
assert.equal(kb.bombProgress(RFADD, { banished: [] }), 0);
assert.equal(kb.bombProgress(RFADD, { banished: [n('Blackwing - Sirocco the Dawn'), n('Armageddon Knight')] }), 1);
assert.equal(kb.bombProgress(n('Brain Control'), { lp: 8000, foeField: [] }), 0.5);
assert.equal(kb.bombProgress(n('Brain Control'), { lp: 8000, foeField: [n('Cyber Dragon')] }), 1);
// Synchro: Stufensumme und Tuner
const SD = n('Stardust Dragon');
assert.equal(kb.bombProgress(SD, { field: [n('Blackwing - Gale the Whirlwind'), n('Blackwing - Sirocco the Dawn')] }), 1, '3 + 5 mit Tuner');
assert.equal(kb.bombProgress(SD, { field: [n('Blackwing - Sirocco the Dawn')] }), (5 / 8) / 2, 'ohne Tuner');
assert.equal(kb.bombProgress(n('Jinzo'), {}), 1, 'ohne needs');

console.log('context: all checks passed');
