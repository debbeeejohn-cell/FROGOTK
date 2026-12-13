import assert from 'node:assert/strict';
import { wilson, signTest, pairedPlan, unpairedPlan, summarize, report, zOf } from './stats.mjs';

const near = (a, b, e = 0.005) => assert.ok(Math.abs(a - b) <= e, `${a} !~ ${b}`);

// Wilson: 39/120 (AUDIT_REPORT: alt) und 47/120 (31 %–48 %)
const w = wilson(39, 120);
near(w.p, 0.325); near(w.lo, 0.2478, 0.001); near(w.hi, 0.4131, 0.001);
const w2 = wilson(47, 120); near(w2.lo, 0.31, 0.01); near(w2.hi, 0.48, 0.01);
assert.deepEqual(wilson(0, 0), { p: null, lo: null, hi: null });
assert.equal(wilson(10, 10).hi, 1); assert.equal(wilson(0, 10).lo, 0);
near(wilson(25, 50).lo, 0.366, 0.003);

// Vorzeichentest: Werte aus docs/AUDIT_REPORT.md
near(signTest(8, 0), 0.0078, 0.0001);
near(signTest(11, 13), 0.839, 0.001);
assert.equal(signTest(0, 0), 1); assert.equal(signTest(0, 0 + 0), 1);
assert.equal(signTest(5, 5), 1); assert.equal(signTest(3, 4) > 0.99, true);
near(signTest(10, 0), 0.00195, 0.00001); near(signTest(6, 4), 0.754, 0.001);
assert.ok(signTest(1500, 1400) > 0 && Number.isFinite(signTest(2000, 1900))); // kein Überlauf
assert.equal(signTest(2, 8), signTest(8, 2));

// Normal-Quantil und Planung (agent6-daten: 392 / 1570 / 314 / 1250)
near(zOf(0.975), 1.95996, 0.0001); near(zOf(0.8), 0.84162, 0.0001); near(zOf(0.001), -3.0902, 0.001);
near(unpairedPlan({ delta: 0.1 }), 392, 2); near(unpairedPlan({ delta: 0.05 }), 1568, 4);
near(pairedPlan({ delta: 0.1, discordance: 0.4 }), 314, 2); near(pairedPlan({ delta: 0.05, discordance: 0.4 }), 1255, 4);

// summarize: offene Partien getrennt, gepaarter Vergleich
const rows = [];
const add = (pair, a, b) => { rows.push({ seed: pair, pair, variant: 'alt', result: a }, { seed: pair, pair, variant: 'neu', result: b }); };
for (let i = 0; i < 8; i += 1) add(i, 'loss', 'win');
add(8, 'win', 'win'); add(9, 'loss', 'loss'); add(10, 'open', 'win'); add(11, 'draw', 'loss');
const s = summarize(rows);
assert.deepEqual([s.variants.alt.n, s.variants.alt.win, s.variants.alt.loss, s.variants.alt.draw, s.variants.alt.open, s.variants.alt.finished], [12, 1, 9, 1, 1, 11]);
assert.equal(s.variants.neu.finished, 12);
const c = s.paired;
assert.deepEqual([c.pairs, c.skipped, c.both, c.onlyA, c.onlyB, c.neither], [11, 1, 1, 0, 8, 2]);
near(c.p, 0.0078, 0.0001); near(c.discordance, 8 / 11, 1e-9);
assert.equal(s.seedsDistinct, 12);
assert.equal(summarize(rows.filter((r) => r.variant === 'alt')).paired, null); // nur eine Variante
assert.equal(summarize([]).paired, null);

// Bericht
const md = report(s, { opponent: 'passiver Bot', seedsDistinct: 7 });
for (const t of ['| alt |', 'nur neu 8', 'p = 0.008', 'Prozentpunkten', 'passiver Bot', '7 verschiedene Seeds', 'zählen nicht als Niederlage']) assert.ok(md.includes(t), t);
assert.ok(report(summarize([]), {}).includes('unbekannt'));

console.log('arena-stats: all checks passed');
