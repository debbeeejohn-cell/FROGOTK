// Das Zuschauer-Fenster bekommt Duelle, und das Zusehen ändert nichts am Lernen (gleiche Gewichte mit und ohne Aufzeichnung).
//   node --no-warnings scripts/schule/live.test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'));
const train = fileURLToPath(new URL('./train.mjs', import.meta.url));
const run = (name, ipc) => new Promise((resolve) => {
  const got = []; const dir = path.join(tmp, name);
  const child = spawn(process.execPath, ['--no-warnings', train, '--runden', '2', '--lektionen', '6', '--pruefung', '1', '--decks', 'blackwing,gigavise', '--ordner', dir], { stdio: ['ignore', 'ignore', 'inherit', ...(ipc ? ['ipc'] : [])] });
  child.on('message', (d) => got.push(d));
  child.on('close', (code) => { assert.equal(code, 0); resolve({ got, w: fs.readFileSync(path.join(dir, 'schueler.json.gz')) }); });
});
const [ohne, mit] = await Promise.all([run('ohne', false), run('mit', true)]);
assert.ok(ohne.w.equals(mit.w), 'Aufzeichnen verändert das Lernen');
assert.equal(mit.got.length, 2 * (6 + 2 * 2), 'jede Lektion und jede Prüfungspartie des Schülers');
assert.deepEqual([...new Set(mit.got.map((d) => d.art))].sort(), ['allein', 'lektion', 'pruefung']);
for (const d of mit.got) {
  assert.ok(d.ich === 0 || d.ich === 1); assert.ok(d.bilder.length > 1);
  const ende = d.bilder.at(-1).lp;
  if (Math.min(...ende) <= 0) assert.equal(d.sieg, ende[d.ich] > 0, 'Sieger passt zu den LP');
  if (d.art === 'pruefung') assert.ok(d.bilder.every((b) => !b.lern));
}
const lern = mit.got.flatMap((d) => d.bilder).map((b) => b.lern).filter(Boolean);
assert.ok(lern.some((x) => x.art === 'lehrer')); assert.ok(lern.every((x) => x.art === 'richtig' || x.text));
fs.rmSync(tmp, { recursive: true });
console.log('all checks passed');
