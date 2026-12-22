// Prüft die Schule: Nachspielen ist exakt (Grundlage des Richters), der Schüler sieht keine verdeckten Gegnerkarten,
// der Schüler lernt eine Lektion, der Richter urteilt.
//   node --no-warnings scripts/schule/schule.test.mjs
import assert from 'node:assert/strict';
import { setup } from '../audit-leak.mjs';
import { play } from './match.mjs';
import { teacher, explain, fixKey } from './teacher.mjs';
import { judge } from './judge.mjs';
import { Student, observe, choices } from './student.mjs';

const env = await setup();
const lehrer = teacher(env);

// 1. Gleicher Seed + gleiche Antworten = gleiche Partie.
const first = play(env, { deckA: 'blackwing', seed: 3, A: lehrer, B: lehrer });
const again = play(env, { deckA: 'blackwing', seed: 3, A: lehrer, B: lehrer, prefix: first.trace.map((x) => x.resp) });
assert.equal(again.winner, first.winner); assert.equal(again.turns, first.turns); assert.equal(again.trace.length, first.trace.length);
first.g.close(); again.g.close();

// 2. Sichtgrenze: keine Karte, die nur verdeckt beim Gegner liegt, in den Merkmalen der Lage oder der Antworten.
let checked = 0;
const spy = (m, ctx, seat) => {
  const v = ctx.view(); const foe = v[1 - seat]; const down = (c) => c.position & 0xa;
  const seen = new Set([...v[seat].hand, ...v[seat].mz, ...v[seat].st, ...foe.mz.filter((c) => c && !down(c)), ...foe.gy, ...v[seat].gy].filter(Boolean).map((c) => c.code));
  const hidden = [...foe.hand, ...foe.mz.filter((c) => c && down(c)), ...foe.st.filter((c) => c && down(c))].map((c) => c.code).filter((code) => !seen.has(code));
  const tok = [observe(ctx, seat), ...(choices(m, seat, env.table)?.list ?? []).map((x) => x.tok)].flat().join(' ');
  for (const code of hidden) assert.ok(!tok.includes(`:${code}`), `verdeckte Karte ${code} sichtbar`);
  checked += 1;
  return lehrer(m, ctx, seat);
};
for (const seed of [5, 6, 7]) { const r = play(env, { deckA: 'frogOtk', deckB: 'blackwing', seed, A: spy, B: lehrer }); r.g.close(); if (r.failure) throw r.failure; }
assert.ok(checked > 20, `nur ${checked} Fragen geprüft`);

// 3. Der Schüler lernt: nach einigen Lektionen wählt er in derselben Lage die Antwort des Lehrers, auch nach Speichern/Laden.
const stu = new Student();
const ctxTok = ['b', 'ph:4']; const list = [{ tok: ['idle:bp'] }, { tok: ['idle:ep'] }, { tok: ['idle:summons', 'idle:summons|c:1'] }];
for (let k = 0; k < 30; k += 1) stu.learn(stu.look(ctxTok, list), [0, 0, 1]);
assert.equal(stu.pick(stu.look(ctxTok, list)).tok[0], 'idle:summons');
const loaded = Student.from(JSON.parse(JSON.stringify(stu)));
assert.equal(loaded.pick(loaded.look(ctxTok, list)).tok[0], 'idle:summons');

// 4. Richter: „Lehrer-Zug oder Zug beenden?“ an einer echten Stelle ergibt ein Urteil mit Text; der Lehrer antwortet mit Text.
let asked = null;
const probe = (m, ctx, seat, trace) => {
  const out = lehrer(m, ctx, seat);
  const ch = choices(m, seat, env.table);
  const ep = ch && !ch.multi && ch.list.find((x) => x.tok[0] === 'idle:ep');
  if (!asked && ep && ctx.turn >= 2 && !ch.list.every((x) => x === ep)) asked = { i: trace.length, seat, a: out.resp, b: ep.resp, why: explain(env, m, ctx, out, ep.resp) };
  return out;
};
const game = play(env, { deckA: 'blackwing', seed: 9, A: probe, B: lehrer }); game.g.close();
assert.ok(asked, 'keine Frage gefunden');
assert.equal(typeof asked.why.text, 'string');
const v = judge(env, { deckA: 'blackwing', deckB: 'blackwing', seed: 9, trace: game.trace }, asked.i, asked.seat, asked.a, asked.b, lehrer);
assert.equal(typeof v.text, 'string'); assert.equal(typeof v.klar, 'boolean'); assert.equal(v.ungueltig, false);
// Eine Antwort, die die Engine nicht annimmt, darf kein Unentschieden ergeben, sondern ein ungültiges Urteil.
const bad = judge(env, { deckA: 'blackwing', deckB: 'blackwing', seed: 9, trace: game.trace }, asked.i, asked.seat, asked.a, { ...asked.b, action: 0, index: 99 }, lehrer); // Normalbeschwörung Nr. 99 gibt es nicht
assert.equal(bad.ungueltig, true); assert.equal(bad.klar, false);

// 5. Korrektur „statt a lieber b“: Der Lehrer nimmt danach b, wo er sonst a nähme.
let fixed = null;
const korr = new Map();
const learner = teacher(env, korr);
const watcher = (m, ctx, seat) => {
  const out = lehrer(m, Object.create(ctx), seat);
  const ch = choices(m, seat, env.table);
  if (!fixed && ch && !ch.multi && out.source === 'regel' && m.type === 11) {
    const a = ch.list.find((x) => JSON.stringify(x.resp) === JSON.stringify(out.resp)); const b = ch.list.find((x) => x !== a);
    if (a && b) { korr.set(fixKey(m, ctx, a, b), { von: 'Test', grund: 'b ist besser' }); fixed = JSON.stringify(learner(m, Object.create(ctx), seat).resp) === JSON.stringify(b.resp); }
  }
  return lehrer(m, ctx, seat);
};
play(env, { deckA: 'blackwing', seed: 11, A: watcher, B: lehrer }).g.close();
assert.equal(fixed, true);

// Combo-Pläne: der Lehrer spielt sie mit Gigavise (auch gigaviseDamien) auf beiden Plätzen, nie mit anderen Decks, und begründet sie.
for (const [dA, dB, k] of [['gigaviseDamien', 'frogOtk', 0], ['frogOtk', 'gigaviseDamien', 1]]) {
  const cnt = [0, 0]; let why = null;
  const w = (i) => (m, ctx, seat) => { const o = lehrer(m, ctx, seat); if (o.source === 'plan') { cnt[i] += 1; why ??= explain(env, m, ctx, o, null); } return o; };
  play(env, { deckA: dA, deckB: dB, seed: 46, A: w(0), B: w(1) }).g.close();
  assert.ok(cnt[k] > 0 && cnt[1 - k] === 0, `Plan-Züge ${cnt}`);
  assert.ok(why.sicher && /Combo GC/.test(why.text), why.text);
}
console.log('all checks passed');
