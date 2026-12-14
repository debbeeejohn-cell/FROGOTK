#!/usr/bin/env node
// Live im Terminal zusehen: Bot gegen Bot, ASCII-Brett nach jeder Entscheidung.
//   node --no-warnings scripts/arena/watch.mjs [deckA] [deckB] [seed] [variante B] [ms]
//   Beispiel: node --no-warnings scripts/arena/watch.mjs frogOtk blackwing 7 advisor 400
// A (unten) spielt immer den aktuellen aktiven Bot, B (oben) die Variante: aktiv | lookahead | advisor | live (js/advisor/live.js) | bot-v0 (eingefroren).
// ms = Pause je Schritt (0 = nur Endstand). Der Zuschauer sieht alles, verdeckte Karten stehen in Klammern.
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// Eingefrorene Bots: Commit auf main (Tags lassen sich aus dieser Umgebung nicht pushen). Neue Version = neue Zeile nach einer Annahme.
export const VERSIONS = { 'bot-v0': 'd84437b' };
/** botPlay + botAnswer des eingefrorenen Stands, geladen aus einem git worktree unter .arena/ (gitignored). */
export async function frozen(name) {
  const dir = new URL(`../../.arena/${name}/`, import.meta.url);
  if (!fs.existsSync(dir)) execFileSync('git', ['worktree', 'add', '--detach', fileURLToPath(dir), VERSIONS[name]], { stdio: 'ignore' });
  const [d, c] = await Promise.all([import(new URL('js/decide.js', dir)), import(new URL('js/duel-core.js', dir))]);
  return (m, table, g) => d.botPlay(m, table, g) || c.botAnswer(m, table, g);
}
import { loadCore, cardTable, newGame, seedWords, botAnswer, PHASE } from '../../js/duel-core.js';
import { botPlay } from '../../js/decide.js';
import { lookahead } from '../../js/lookahead.js';
import { advisorHook } from '../../js/advisor/index.js';
import { makeContext } from '../../js/advisor/context.js';

const json = (f) => JSON.parse(fs.readFileSync(new URL(`../../data/${f}`, import.meta.url)));
const decks = json('decks.json');
const table = cardTable(json('core-cards.json'));
const byName = new Map(json('cards.json').cards.map((c) => [c.name, c.id]));
const deckCodes = (d) => {
  if (!d) throw new Error(`Unbekanntes Deck. Möglich: ${Object.keys(decks).join(', ')}`);
  const codes = (list = []) => list.flatMap((c) => Array(c.count).fill(byName.get(c.card))).filter((c) => table.data.has(c));
  return { main: codes(d.main), extra: codes(d.extra) };
};

const sleep = (t) => t > 0 && Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, t);
const W = 16;
const cut = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s.padEnd(n));
const cell = (c) => {
  if (!c) return cut('·', W);
  const name = table.name(c.code);
  if (c.position & 0xa) return cut(`(${name})`, W); // 2|8 = verdeckt
  return cut(c.attack >= 0 ? `${name} ${c.attack}` : name, W);
};

/** Das ganze Brett als Text, B oben, A unten, darunter die letzten Log-Zeilen. */
export function render(g, names, note = '') {
  const v = g.view();
  const info = (p, label) => `${label} ${names[p]}  LP ${g.lp[p]}  Deck ${v[p].deck}  Friedhof ${v[p].gy.length}  Extra ${v[p].extra.length}`;
  const hand = (p) => `Hand: ${v[p].hand.map((c) => table.name(c.code)).join(', ') || '–'}`;
  const row = (p, k, label) => `  ${label} | ${v[p][k].map(cell).join('|')}`;
  const bar = '─'.repeat(8 + 5 * (W + 1));
  const who = g.active == null ? '' : g.active === g.me ? 'A' : 'B';
  return [
    `Zug ${g.turn} (${who})  ${PHASE[g.phase] ?? ''}`, bar,
    info(g.bot, 'B'), hand(g.bot), row(g.bot, 'st', 'Z/F'), row(g.bot, 'mz', 'Mon'), bar,
    row(g.me, 'mz', 'Mon'), row(g.me, 'st', 'Z/F'), info(g.me, 'A'), hand(g.me), bar,
    ...g.log.slice(0, 8).reverse().map((l) => l.replace(/^Du ziehst/, 'A zieht').replace(/^Du\b/, 'A').replace(/^Bot\b|^Der Bot\b/, 'B').replace(/: Du —/, ': A —').replace(/: Bot —/, ': B —')), note
  ].join('\n');
}

/** Eine Partie Bot gegen Bot. onStep(g) vor jeder Entscheidung beider Seiten. */
export async function watch({ deckA = 'frogOtk', deckB = 'blackwing', seed = 1, variant = 'aktiv', onStep = () => {} } = {}) {
  const lib = await loadCore();
  const opts = { lib, table, scripts: json('core-scripts.json').scripts, me: deckCodes(decks[deckA]), bot: deckCodes(decks[deckB]), seed: seedWords(BigInt(seed)), botPlays: true };
  const setWeights = Object.fromEntries(Object.entries(json('set-tendencies.json').weights).map(([n, w]) => [byName.get(n), w]));
  if (variant === 'lookahead') opts.botHook = lookahead(opts, setWeights);
  else if (variant === 'advisor' || variant === 'live') {
    opts.tendencies = setWeights;
    opts.botHook = advisorHook(opts, json('advisor-weights.json'), { chain: true, live: variant === 'live', kb: makeContext(json('card-context.json'), table) });
  }
  else if (VERSIONS[variant]) { const old = await frozen(variant); opts.botHook = (m, g) => old(m, table, g); }
  else if (variant !== 'aktiv') throw new Error(`Variante: aktiv | lookahead | advisor | live | ${Object.keys(VERSIONS).join(' | ')}`);
  const inner = opts.botHook;
  opts.botHook = (m, g) => { onStep(g); return inner?.(m, g); };
  const g = newGame(opts);
  const mirror = Object.assign(Object.create(g), { bot: g.me, me: g.bot }); // A, gespielt nach den Regeln des Bots
  let turn = 0;
  for (let i = 0; g.prompt && g.winner === null && i < 2000; i += 1) {
    if (g.turn !== turn) { turn = g.turn; mirror.botActs = 0; }
    onStep(g);
    g.respond(botPlay(g.prompt, table, mirror) || botAnswer(g.prompt, table, mirror));
  }
  return g;
}

if (process.argv[1]?.replaceAll('\\', '/').endsWith('scripts/arena/watch.mjs')) {
  const [deckA = 'frogOtk', deckB = 'blackwing', seed = '1', variant = 'aktiv', ms = '300'] = process.argv.slice(2);
  const names = (g) => ({ [g.me]: `${deckA} (aktiv)`, [g.bot]: `${deckB} (${variant})` });
  const show = (g, note) => process.stdout.write((+ms > 0 ? '\x1b[2J\x1b[H' : '') + render(g, names(g), note) + '\n');
  const g = await watch({ deckA, deckB, seed, variant, onStep: (g) => { if (+ms > 0) { show(g); sleep(+ms); } } });
  const end = g.winner === g.me ? `A gewinnt (${deckA})` : g.winner === g.bot ? `B gewinnt (${deckB}, ${variant})` : g.winner === null ? 'abgebrochen' : 'Unentschieden';
  show(g, `\n>>> ${end} nach ${g.turn} Zügen`);
  g.close();
}
