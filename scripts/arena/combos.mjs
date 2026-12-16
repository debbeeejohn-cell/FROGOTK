#!/usr/bin/env node
// Combo-Prüfstand: eine feste Stellung, ich (me) spiele eine Combo Schritt für Schritt, die Engine entscheidet, ob jeder
// Schritt legal ist. Prüft, ob Combo-Linien aus Videos (data/combos/*.json) mit den Kartenskripten der Engine wirklich gehen.
//   node --no-warnings scripts/arena/combos.mjs [datei.json] [--id GC1] [--trace]
// Schritte (je einer beantwortet eine Engine-Frage):
//   summon:X | set:X | sp:X | act:X | act:X#2 (zweiter Eintrag mit dem Namen, z. B. zweiter Effekt) | bp | m2 | ep
//   attack:X (Angreifer) | pick:A;B (Kartenwahl, Tribut, Summe, Material; A@gy / A@deck / A@mz / A@hand / A@extra grenzt den Ort ein, A#2 = zweite Karte mit dem Namen)
//   chain:X (in Kettenfenster X aktivieren) | yes | no | opt:N | pos:atk | pos:def
// Ohne passenden Schritt: Kettenfenster = passen, Position = Angriff. Jede andere Frage ohne Schritt bricht ab (streng).
import fs from 'node:fs';
import { parseArgs } from 'node:util';
import { loadCore, cardTable, newGame, L, P, M, R, IDLE, BATTLE, ZONE } from '../../js/duel-core.js';

const json = (f) => JSON.parse(fs.readFileSync(new URL(`../../data/${f}`, import.meta.url)));
const POS = { offenAngriff: P.FACEUP_ATTACK, offenVerteidigung: P.FACEUP_DEFENSE, verdeckt: P.FACEDOWN, verdecktVerteidigung: P.FACEDOWN_DEFENSE };
const LOC = { hand: L.HAND, mz: L.MZONE, st: L.SZONE, deck: L.DECK, gy: L.GRAVE, extra: L.EXTRA, banished: L.REMOVED };
const FILLER = { me: 'Des Frog', bot: 'Black Whirlwind' }; // Zugkarten oben auf dem Deck, damit niemand durch leeres Deck verliert

let env = null;
export async function load() {
  if (env) return env;
  const table = cardTable(json('core-cards.json'));
  const { scripts } = json('core-scripts.json');
  const id = new Map(json('cards.json').cards.map((c) => [c.name, c.id]));
  env = { lib: await loadCore(), table, scripts, id };
  return env;
}

/** Stellung aus spec.karten: Deckkarten in Listenreihenfolge (letzte oben), danach je 3 Füllkarten oben drauf. */
export function position(spec, { id }) {
  const code = (name) => id.get(name) ?? (() => { throw new Error(`Karte unbekannt: ${name}`); })();
  const cards = spec.karten.map((k) => ({ side: k.seite, code: code(k.karte), location: LOC[k.ort], sequence: k.platz ?? 0,
    position: POS[k.lage] ?? (k.ort === 'mz' ? P.FACEUP_ATTACK : P.FACEDOWN) }));
  for (const side of ['me', 'bot']) for (let i = 0; i < 3; i += 1) cards.push({ side, code: code(FILLER[side]), location: L.DECK, sequence: 0, position: P.FACEDOWN_DEFENSE });
  return { lp: spec.lp ?? { me: 8000, bot: 8000 }, cards };
}

const where = (c) => ZONE[c.location] ?? String(c.location);
/** Indizes in list für die Namen (je Name der erste noch freie Treffer, A@ort grenzt ein). */
function indicesFor(list, names, name) {
  const used = new Set();
  return names.map((n) => {
    const [base, nth = '1'] = n.split('#');
    const [card, at] = base.split('@');
    let seen = 0;
    const k = list.findIndex((c, i) => !used.has(i) && name(c) === card && (!at || where(c) === at) && (seen += 1) === +nth);
    if (k < 0) throw new Error(`nicht wählbar: ${n} (angeboten: ${list.map((c) => `${name(c)}@${where(c)}`).join(', ')})`);
    used.add(k); return k;
  });
}

/** Beschreibung einer offenen Frage, für Fehlermeldungen und --trace. */
export function describe(p, name) {
  const list = (l) => (l ?? []).map((c) => `${name(c)}@${where(c)}`).join(', ');
  switch (p.type) {
    case M.SELECT_IDLECMD: return `IDLE summon[${list(p.summons)}] sp[${list(p.special_summons)}] act[${list(p.activates)}] set[${list([...p.monster_sets, ...p.spell_sets])}]${p.to_bp ? ' bp' : ''}`;
    case M.SELECT_BATTLECMD: return `BATTLE attack[${list(p.attacks)}] chain[${list(p.chains)}]`;
    case M.SELECT_CARD: case M.SELECT_TRIBUTE: return `CARD(${p.min}-${p.max}) [${list(p.selects)}]`;
    case M.SELECT_UNSELECT_CARD: return `UNSELECT(${p.min}-${p.max}${p.can_finish ? ', fertig möglich' : ''}) [${list(p.select_cards)}] gewählt [${list(p.unselect_cards)}]`;
    case M.SELECT_SUM: return `SUM(${p.amount & 0xffff}) [${list(p.selects)}] muss [${list(p.selects_must)}]`;
    case M.SELECT_CHAIN: return `CHAIN${p.forced ? ' (Pflicht)' : ''} [${list(p.selects)}]`;
    case M.SELECT_EFFECTYN: return `EFFECTYN ${name(p)}`;
    case M.SELECT_YESNO: return 'YESNO';
    case M.SELECT_OPTION: return `OPTION [${p.options?.join(', ')}]`;
    case M.SELECT_POSITION: return `POSITION ${name(p)}`;
    default: return `Frage ${p.type}`;
  }
}

/** Antwort für einen Schritt auf die offene Frage p, oder null, wenn der Schritt nicht zu dieser Frage passt. */
function answer(p, step, name) {
  const [verb, arg = ''] = step.split(/:(.*)/s);
  const [card, nth = '1'] = arg.split('#');
  const nthIndex = (list) => {
    let seen = 0;
    const k = list.findIndex((c) => name(c) === card && (seen += 1) === +nth);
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
    if (p.type === M.SELECT_CARD) return { type: R.SELECT_CARD, indicies: indicesFor(p.selects, names, name) };
    if (p.type === M.SELECT_TRIBUTE) return { type: R.SELECT_TRIBUTE, indicies: indicesFor(p.selects, names, name) };
    if (p.type === M.SELECT_SUM) return { type: R.SELECT_SUM, indicies: indicesFor(p.selects, names, name) };
    if (p.type === M.SELECT_UNSELECT_CARD) return { type: R.SELECT_UNSELECT_CARD, index: names[0] === '-' ? null : indicesFor(p.select_cards, names.slice(0, 1), name)[0] };
    return null;
  }
  if (verb === 'chain' && p.type === M.SELECT_CHAIN) return { type: R.SELECT_CHAIN, index: nthIndex(p.selects) };
  if ((verb === 'yes' || verb === 'no') && p.type === M.SELECT_EFFECTYN) return { type: R.SELECT_EFFECTYN, yes: verb === 'yes' };
  if ((verb === 'yes' || verb === 'no') && p.type === M.SELECT_YESNO) return { type: R.SELECT_YESNO, yes: verb === 'yes' };
  if (verb === 'opt' && p.type === M.SELECT_OPTION) return { type: R.SELECT_OPTION, index: +arg };
  if (verb === 'pos' && p.type === M.SELECT_POSITION) return { type: R.SELECT_POSITION, position: arg === 'def' ? P.FACEUP_DEFENSE : P.FACEUP_ATTACK };
  return null;
}

/** Spielt spec.schritte. Rückgabe { id, ok, fehler, lp, winner, schritte (erledigt), board, log, trace }. */
export async function runCombo(spec, { seed = spec.seed ?? [1, 2, 3, 4], trace = false } = {}) {
  const e = await load();
  const name = (c) => e.table.name(c.code);
  const steps = [...spec.schritte];
  const tr = [];
  let g = null; let fehler = null; let done = 0;
  try {
    g = newGame({ lib: e.lib, table: e.table, scripts: e.scripts, me: { main: [], extra: [] }, bot: { main: [], extra: [] },
      start: position(spec, e), seed: seed.map(BigInt), second: true, stopTurn: 3 }); // ich ziehe als Zweiter: Zug 2 ist meiner, mit Battle Phase
    for (let i = 0; i < 500 && g.prompt && g.winner === null; i += 1) {
      const p = g.prompt; const step = steps[0];
      let resp = step ? answer(p, step, name) : null; let used = 'auto';
      if (resp) { steps.shift(); done += 1; used = step; } else if (p.type === M.SELECT_CHAIN) resp = { type: R.SELECT_CHAIN, index: p.forced ? 0 : null };
      else if (p.type === M.SELECT_POSITION) resp = { type: R.SELECT_POSITION, position: P.FACEUP_ATTACK };
      else if (!step && (p.type === M.SELECT_IDLECMD || p.type === M.SELECT_BATTLECMD)) break; // Combo zu Ende
      else throw new Error(`Schritt ${done + 1} „${step ?? '—'}“ passt nicht zu: ${describe(p, name)}`);
      if (trace) tr.push(`${describe(p, name)}  →  ${used}`);
      const before = g.rejected;
      g.respond(resp);
      if (g.rejected > before) throw new Error(`Engine lehnt „${used}“ ab bei: ${describe(p, name)}`);
    }
    if (steps.length) fehler = `nicht ausgeführt: ${steps.join(' | ')}`;
    if (g.errors.length) fehler = `Engine-Fehler: ${g.errors[0]}`;
  } catch (err) { fehler = err.message; }
  const v = g?.view();
  const board = v && { me: v[g.me].mz.filter(Boolean).map((c) => `${name(c)} ${c.attack}`), hand: v[g.me].hand.map(name), gy: v[g.me].gy.map(name), deck: v[g.me].deck };
  const out = { id: spec.id, ok: !fehler, fehler, lp: g ? { me: g.lp[g.me], bot: g.lp[g.bot] } : null, winner: g?.winner == null ? null : g.winner === g.me ? 'me' : 'bot',
    schritte: done, board, log: g ? [...g.log].reverse() : [], trace: tr };
  g?.close();
  return out;
}

/** Prüfungen aus spec.pruefung gegen das Ergebnis (nur wenn die Schritte durchliefen). */
export function check(spec, r) {
  if (!r.ok) return [r.fehler];
  return (spec.pruefung ?? []).map((p) => {
    if (p.typ === 'sieger') return r.winner === 'me' ? null : `kein Sieg (LP Gegner ${r.lp.bot})`;
    if (p.typ === 'lpBotHoechstens') return r.lp.bot <= p.wert ? null : `LP Gegner ${r.lp.bot}, erwartet höchstens ${p.wert}`;
    if (p.typ === 'hand') return r.board.hand.filter((n) => n === p.karte).length >= (p.anzahl ?? 1) ? null : `Hand ohne ${p.karte}`;
    if (p.typ === 'feld') return r.board.me.some((x) => x.startsWith(p.karte)) ? null : `Feld ohne ${p.karte}`;
    if (p.typ === 'atkSumme') { const s = r.board.me.reduce((t, x) => t + +x.split(' ').pop(), 0); return s >= p.wert ? null : `ATK-Summe ${s}, erwartet ${p.wert}`; }
    return `unbekannte Prüfung ${p.typ}`;
  }).filter(Boolean);
}

if (process.argv[1]?.replaceAll('\\', '/').endsWith('scripts/arena/combos.mjs')) {
  const { values: a, positionals } = parseArgs({ allowPositionals: true, options: { id: { type: 'string' }, trace: { type: 'boolean' }, seeds: { type: 'string', default: '0' } } });
  const file = positionals[0] ?? new URL('../../data/combos/gigavise.json', import.meta.url);
  const specs = JSON.parse(fs.readFileSync(file, 'utf8')).combos.filter((s) => !a.id || s.id === a.id);
  let bad = 0;
  for (const spec of specs) {
    const r = await runCombo(spec, { trace: a.trace });
    const fails = check(spec, r);
    if (fails.length) bad += 1;
    console.log(`${fails.length ? 'FEHLT' : 'ok   '} ${spec.id} ${spec.name}: ${fails.join('; ') || `LP Gegner ${r.lp.bot}`}`);
    // --seeds N: dieselbe Combo mit N Engine-Seeds, zeigt, wie oft der Zufall (Power Tool) mitspielt.
    if (+a.seeds) {
      let hit = 0;
      for (let i = 1; i <= +a.seeds; i += 1) if (!check(spec, await runCombo(spec, { seed: [i, 7, 11, 13] })).length) hit += 1;
      console.log(`      ${hit}/${a.seeds} Seeds gehen auf (${spec.zufall ?? 'kein Zufall angegeben'})`);
    }
    if (a.trace || fails.length) {
      if (a.trace) r.trace.forEach((t) => console.log('   ', t));
      r.log.forEach((l) => console.log('     |', l));
      console.log('     Feld:', r.board?.me.join(', '), '| Hand:', r.board?.hand.join(', '));
    }
  }
  process.exitCode = bad ? 1 : 0;
}
