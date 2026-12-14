#!/usr/bin/env node
// Auswertung von scripts/arena/bench.mjs: gepaarte Vergleiche (stats.mjs), Laufzeit, Entscheidungen der Live-Variante, Gewinnersuche.
//   node scripts/arena/bench-report.mjs a.jsonl [b.jsonl ...]
// Gezählt werden nur Seeds/Richtungen, für die ALLE Varianten eine Partie haben (sonst wären die Paare ungleich).
import fs from 'node:fs';
import { summarize, wilson } from './stats.mjs';

const rows = process.argv.slice(2).flatMap((f) => fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)));
const key = (r) => `${r.deckA}~${r.deckB}:${r.seed}`;
const variants = [...new Set(rows.map((r) => r.variant))];
const by = new Map();
for (const r of rows) (by.get(key(r)) ?? by.set(key(r), new Map()).get(key(r))).set(r.variant, r);
const full = rows.filter((r) => by.get(key(r)).size === variants.length);
const pc = (x) => (x == null ? '–' : `${(x * 100).toFixed(0)} %`);
const matchup = (r) => [r.deckA, r.deckB].sort().join(' / ');
const groups = [['alle', () => true], ...[...new Set(full.map(matchup))].map((m) => [m, (r) => matchup(r) === m])];

console.log(`Partien gesamt ${rows.length}, vollständige Paare ${full.length / variants.length} (Seeds ${Math.min(...full.map((r) => r.seed))}–${Math.max(...full.map((r) => r.seed))})\n`);
console.log('| Gruppe | Variante B | Partien | Siege | Niederl. | Remis | offen | Siegquote (95 % Wilson) |\n|---|---|---|---|---|---|---|---|');
for (const [g, f] of groups) for (const v of variants) {
  const xs = full.filter((r) => f(r) && r.variant === v); const c = (k) => xs.filter((r) => r.result === k).length;
  const w = wilson(c('win'), c('win') + c('loss') + c('draw'));
  console.log(`| ${g} | ${v} | ${xs.length} | ${c('win')} | ${c('loss')} | ${c('draw')} | ${c('open')} | ${pc(w.p)} (${pc(w.lo)}–${pc(w.hi)}) |`);
}
console.log('\n| Gruppe | Vergleich | Paare | beide | nur A | nur B | keiner | Diskordanz | p (Vorzeichentest) |\n|---|---|---|---|---|---|---|---|---|');
const cmp = [['live-wi', 'live'], ['live', 'advisor'], ['live', 'bot-v0'], ['advisor', 'bot-v0']].filter(([a, b]) => variants.includes(a) && variants.includes(b));
for (const [g, f] of groups) for (const [a, b] of cmp) {
  const s = summarize(full.filter((r) => f(r) && (r.variant === a || r.variant === b)).map((r) => ({ seed: key(r), pair: key(r), variant: r.variant, result: r.result }))).paired;
  console.log(`| ${g} | ${a} vs ${b} | ${s.pairs} | ${s.both} | ${s.onlyA} | ${s.onlyB} | ${s.neither} | ${pc(s.discordance)} | ${s.p.toFixed(3)} |`);
}
const q = (xs, p) => { const s = [...xs].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.ceil(p * s.length) - 1)]; };
console.log('\n| Gruppe | Variante | s/Partie Mittel | Median | p95 | max | Züge Median |\n|---|---|---|---|---|---|---|');
for (const [g, f] of groups) for (const v of variants) {
  const xs = full.filter((r) => f(r) && r.variant === v); const ms = xs.map((r) => r.ms / 1000);
  console.log(`| ${g} | ${v} | ${(ms.reduce((a, b) => a + b, 0) / ms.length).toFixed(1)} | ${q(ms, 0.5).toFixed(1)} | ${q(ms, 0.95).toFixed(1)} | ${Math.max(...ms).toFixed(1)} | ${q(xs.map((r) => r.turns), 0.5)} |`);
}
const wi = full.filter((r) => r.variant === 'live-wi');
if (wi.length) {
  const all = wi.flatMap((r) => r.whatIf ?? []);
  const flips = all.filter((x) => x.flipped);
  console.log(`\nWas wäre wenn (live-wi): ${all.length} Matrizen in ${wi.filter((r) => r.whatIf?.length).length} von ${wi.length} Partien, Wahl gekippt ${flips.length} (${pc(all.length ? flips.length / all.length : null)}), playOuts im Mittel ${(all.reduce((a, x) => a + x.cost, 0) / Math.max(1, all.length)).toFixed(1)}.`);
  for (const x of flips.slice(0, 5)) console.log(`- ${x.why} (ohne: ${x.without ?? 'Faustregel'})`);
}
for (const name of ['live', 'live-wi']) {
  const lv = full.filter((r) => r.variant === name);
  if (!lv.length) continue;
  const d = lv.reduce((s, r) => ({ live: s.live + r.decisions.live, lethal: s.lethal + r.decisions.lethal, fallback: s.fallback + r.decisions.fallback }), { live: 0, lethal: 0, fallback: 0 });
  const n = d.live + d.lethal + d.fallback;
  const played = lv.reduce((s, r) => s + r.lethalPlayedTurns, 0); const won = lv.reduce((s, r) => s + r.lethalWonTurns, 0);
  console.log(`\n${name}: Live-Entscheidungen (Haupt-/Battle-Phase-Fragen im Bot-Zug): ${n}; Bewertung gewählt ${d.live} (${pc(d.live / n)}), Gewinnerzug ${d.lethal} (${pc(d.lethal / n)}), Rückfall Faustregel ${d.fallback} (${pc(d.fallback / n)}).`);
  console.log(`Gewinnersuche mit gefundener Line: ${lv.reduce((s, r) => s + r.lethalSearches, 0)} Einträge in ${lv.filter((r) => r.lethalSearches).length} von ${lv.length} Partien; Züge mit gespielter Line ${played}, davon im selben Zug gewonnen ${won} (${pc(played ? won / played : null)}).`);
}
console.log(`Engine-Fehler: ${full.filter((r) => r.errors).map((r) => `${r.variant} ${key(r)}`).join(', ') || 'keine'}`);
