#!/usr/bin/env node
// Goldfish: der aktive Bot spielt ein Deck gegen einen Gegner, der nichts tut (passiver Bot auf meiner Seite).
// Misst, wie schnell ein Combo-Deck tötet. Für Frog OTK ist „Sieg bis Zug 4“ (1. oder 2. eigener Zug) die Kennzahl.
//   node --no-warnings scripts/arena/goldfish.mjs [deck=frogOtk] [partien=100] [gegner=blackwing]
// Grenze: Der Gegner tut nichts, also misst das nur die eigene Combo, nicht Spielstärke.
import fs from 'node:fs';
import { loadCore, cardTable, newGame, seedWords, botAnswer } from '../../js/duel-core.js';

const json = (f) => JSON.parse(fs.readFileSync(new URL(`../../data/${f}`, import.meta.url)));
const decks = json('decks.json');
const table = cardTable(json('core-cards.json'));
const byName = new Map(json('cards.json').cards.map((c) => [c.name, c.id]));
const codes = (d) => ({ main: d.main.flatMap((c) => Array(c.count).fill(byName.get(c.card))), extra: (d.extra ?? []).flatMap((c) => Array(c.count).fill(byName.get(c.card))) });
const USED = /^Bot: (aktiviert|Spezialbeschwörung|Normalbeschwörung) /;

/** Eine Partie, der Bot beginnt. Ergebnis: Sieger, Zug, Engine-Fehler und die Aktionen des Bots (aus g.log). */
export async function goldfish(deck, seed, opp = 'blackwing') {
  const g = newGame({ lib: await loadCore(), table, scripts: json('core-scripts.json').scripts, me: codes(decks[opp]), bot: codes(decks[deck]), seed: seedWords(seed), botPlays: true, second: true });
  const used = [];
  const take = () => { used.push(...g.log.filter((l) => USED.test(l)).reverse()); g.log.length = 0; };
  for (let i = 0; g.prompt && g.winner === null && i < 2000 && g.turn < 30; i += 1) { take(); g.respond(botAnswer(g.prompt, table, g)); }
  take();
  const out = { seed, win: g.winner === g.bot, turn: g.turn, errors: g.errors.length, used };
  g.close();
  return out;
}

export function summary(rows) {
  const wins = rows.filter((r) => r.win), turns = wins.map((r) => r.turn).sort((a, b) => a - b);
  return { n: rows.length, wins: wins.length, medianTurn: turns[turns.length >> 1] ?? null, byTurn4: wins.filter((r) => r.turn <= 4).length, errors: rows.reduce((t, r) => t + r.errors, 0) };
}

if (process.argv[1]?.replaceAll('\\', '/').endsWith('scripts/arena/goldfish.mjs')) {
  const [deck = 'frogOtk', n = '100', opp = 'blackwing'] = process.argv.slice(2);
  const rows = [];
  for (let s = 1; s <= +n; s += 1) rows.push(await goldfish(deck, s, opp));
  const count = {};
  for (const r of rows) for (const l of r.used) { const k = l.replace(/^Bot: /, '').replace(/ \(Kettenglied \d+\)$/, ''); count[k] = (count[k] ?? 0) + 1; }
  const s = summary(rows);
  console.log(`${deck} gegen passiven ${opp}, ${s.n} Seeds: Siege ${s.wins}, Sieg-Zug Median ${s.medianTurn}, Sieg bis Zug 4: ${s.byTurn4}, Engine-Fehler ${s.errors}`);
  console.log(Object.entries(count).sort((a, b) => b[1] - a[1]).map(([k, v]) => `  ${v}\t${k}`).join('\n'));
}
