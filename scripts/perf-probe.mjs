#!/usr/bin/env node
// Laufzeit der Probewelten messen (Combo Engine Phase 0, docs/ai/COMBO_ENGINE_PROGRESS.md).
//   node --no-warnings scripts/perf-probe.mjs [n=60]
// Je Schritt Median, p95, p99 und Speicher: Engine-Duell anlegen, Lua-Prelude laden, Karten anlegen, bis zur ersten Frage,
// eine Probewelt (branch), g.view(). Gleiche Seeds in jedem Lauf, damit zwei Stände vergleichbar sind.
import fs from 'node:fs';
import { performance } from 'node:perf_hooks';
import { loadCore, cardTable, newGame, seededRandom, seedWords, L, P, IDLE } from '../js/duel-core.js';
import { OcgDuelMode } from '../vendor/ocgcore/index.js';
import { snapshot } from '../js/lookahead.js';
import { branch } from '../js/advisor/probe.js';

const json = (f) => JSON.parse(fs.readFileSync(new URL(`../data/${f}`, import.meta.url)));
const table = cardTable(json('core-cards.json'));
const { scripts } = json('core-scripts.json');
const id = new Map(json('cards.json').cards.map((c) => [c.name, c.id]));
const decks = json('decks.json');
const codes = (d) => ({ main: d.main.flatMap((c) => Array(c.count).fill(id.get(c.card))), extra: (d.extra || []).flatMap((c) => Array(c.count).fill(id.get(c.card))) });
const lib = await loadCore();
const N = Number(process.argv[2] ?? 60);

const quantile = (xs, q) => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; };
const time = (f) => { const t = performance.now(); const r = f(); return [performance.now() - t, r]; };
const rows = {};
const put = (k, ms) => (rows[k] ??= []).push(ms);
const team = { drawCountPerTurn: 1, startingDrawCount: 5, startingLP: 8000 };

const me = codes(decks.frogOtk); const bot = codes(decks.blackwing);
for (let i = 0; i < N; i += 1) {
  // 1. Rohe Engine-Schritte, einzeln gestoppt (dieselben Aufrufe wie newGame)
  const [tCreate, h] = time(() => lib.createDuel({ flags: OcgDuelMode.MODE_MR1, seed: seedWords(i), team1: team, team2: team,
    cardReader: (code) => table.data.get(code) ?? null, scriptReader: (name) => scripts[name] ?? null, errorHandler: () => {} }));
  const [tLua] = time(() => { for (const f of ['constant.lua', 'utility.lua']) lib.loadScript(h, f, scripts[f]); });
  const [tCards] = time(() => {
    for (const [p, d] of [[0, me], [1, bot]]) for (const [list, location] of [[d.main, L.DECK], [d.extra, L.EXTRA]]) {
      list.forEach((code) => lib.duelNewCard(h, { team: p, duelist: 0, code, controller: p, location, sequence: 0, position: P.FACEDOWN_DEFENSE }));
    }
  });
  const [tStart] = time(() => { lib.startDuel(h); lib.duelProcess(h); lib.duelGetMessage(h); });
  const [tDestroy] = time(() => lib.destroyDuel(h));
  put('createDuel', tCreate); put('Lua-Prelude constant+utility', tLua); put('Karten anlegen (Decks)', tCards); put('startDuel + erster Prozessschritt', tStart); put('destroyDuel', tDestroy);
  // 2. newGame komplett und g.view()
  const [tGame, g] = time(() => newGame({ lib, table, scripts, me, bot, seed: seedWords(i), botPlays: true }));
  put('newGame bis erste offene Frage', tGame);
  const [tView, view] = time(() => g.view()); put('g.view()', tView);
  // 3. Probewelt wie advisor/probe.js: Stellung bauen, bis zur Hauptphase des Bots spielen
  const [tSnap, start] = time(() => snapshot(view, { bot: g.bot, me: g.me, lp: g.lp, botMain: bot.main, meMain: me.main, table }, seededRandom(seedWords(i, 1))));
  put('snapshot()', tSnap);
  const [tBranch] = time(() => branch({ lib, table, scripts, me, bot }, start, { action: IDLE.SELECT_SUMMON, code: -1 }));
  put('branch(): Probewelt bis Bot-Hauptphase', tBranch);
  g.close();
}
const mem = process.memoryUsage();
const round = (x) => +x.toFixed(2);
console.log(JSON.stringify({
  node: process.version, n: N,
  ms: Object.fromEntries(Object.entries(rows).map(([k, xs]) => [k, { median: round(quantile(xs, 0.5)), p95: round(quantile(xs, 0.95)), p99: round(quantile(xs, 0.99)) }])),
  memoryMB: Object.fromEntries(['rss', 'heapUsed', 'external'].map((k) => [k, round(mem[k] / 2 ** 20)]))
}, null, 1));
