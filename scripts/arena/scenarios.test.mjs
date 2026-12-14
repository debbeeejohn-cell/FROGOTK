// Run: node --no-warnings scripts/arena/scenarios.test.mjs  (Rätsel-Tests für den Bot, alter aktiver Bot)
import assert from 'node:assert/strict';
import { loadScenarios, runScenario } from './scenarios.mjs';

const specs = loadScenarios(new URL('../../data/scenarios', import.meta.url).pathname);
assert.ok(specs.length >= 6 && specs.length <= 40, `6 bis 40 Szenarien, gefunden ${specs.length}`);
assert.equal(new Set(specs.map((s) => s.id)).size, specs.length, 'ids eindeutig');
for (const s of specs) {
  assert.ok(['regel', 'strategie'].includes(s.art), `${s.id}: art`);
  assert.ok(s.beschreibung && s.quelle && Array.isArray(s.seed) && s.seed.length === 4 && s.pruefung?.length, `${s.id}: Felder`);
  assert.ok(!s.erwartet || s.erwartet === 'offen', `${s.id}: erwartet`);
}

const results = [];
for (const s of specs) results.push({ ...(await runScenario(s)), art: s.art, erwartet: s.erwartet ?? '' });
const again = await runScenario(specs[0]);
assert.deepEqual(again, { id: results[0].id, pass: results[0].pass, detail: results[0].detail }, 'deterministisch');

console.table(results.map((r) => ({ id: r.id, art: r.art, pass: r.pass, erwartet: r.erwartet, detail: r.detail })));
for (const r of results.filter((x) => x.art === 'regel')) assert.ok(r.pass, `Regel-Szenario ${r.id}: ${r.detail}`);
for (const r of results.filter((x) => x.erwartet === 'offen')) assert.equal(r.pass, false, `${r.id} ist als offen markiert, besteht aber: Markierung entfernen`);
assert.ok(results.find((r) => r.id === 'frog-colossal-arm')?.pass, 'Frog OTK: Colossal-Arm-Linie gewinnt (js/frog-plan.js, Armory-Arm-Skript in data/edison-scripts.json)');
console.log('arena-scenarios: all checks passed');
