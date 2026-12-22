// Unterbrechungen und Recovery: An welcher Stelle eines Plans kann eine bestimmte Gegnerkarte legal antworten, und was bleibt dann?
// Gemessen in der sichtbaren Welt (verdeckte Gegnerkarten wirkungslos), in die genau eine Karte X gelegt wird (Hand oder gesetzt).
// Ablauf je X: (1) Plan spielen, der Gegner nutzt X nie, aber jede Gelegenheit wird gezählt (legal laut Engine). (2) Je Gelegenheit k
// den Plan erneut spielen, der Gegner nutzt X genau bei Gelegenheit k. Schlimmster Wert = Choke Point, Wert danach = Recovery.
// Unterscheidung: keine legale Antwort (keine Gelegenheit) | Antwort möglich (mit Verlust) | öffentlich bekannte Antwort (X liegt offen).
import { playWorld, visible } from './world.js';
import { features, score } from './evaluate.js';
import { M, R, L, P } from '../duel-core.js';

/** Karten, die als Unterbrechung geprüft werden, je wo sie liegen (Hand = Handfallen-Effekte, st = gesetzt). */
export const INTERRUPTS = [
  { name: 'Book of Moon', where: 'st' }, { name: 'Bottomless Trap Hole', where: 'st' }, { name: 'Torrential Tribute', where: 'st' },
  { name: 'Solemn Judgment', where: 'st' }, { name: 'Royal Oppression', where: 'st' }, { name: 'Mirror Force', where: 'st' },
  { name: 'Dimensional Prison', where: 'st' }, { name: 'D.D. Crow', where: 'hand' }, { name: 'Gorz the Emissary of Darkness', where: 'hand' },
  { name: 'Battle Fader', where: 'hand' }, { name: 'Honest', where: 'hand' }, { name: 'Blackwing - Kalut the Moon Shadow', where: 'hand' }
];

const offeredCode = (m, code) => {
  if (m.type === M.SELECT_CHAIN) return m.selects.findIndex((c) => c.code === code);
  if (m.type === M.SELECT_EFFECTYN) return m.code === code ? 0 : -1;
  return -1;
};
const useIt = (m, i) => (m.type === M.SELECT_CHAIN ? { type: R.SELECT_CHAIN, index: i } : { type: R.SELECT_EFFECTYN, yes: true });
const decline = (m) => (m.type === M.SELECT_CHAIN ? (m.forced ? undefined : { type: R.SELECT_CHAIN, index: null }) : { type: R.SELECT_EFFECTYN, yes: false });

/**
 * ctx wie search(); base = sichtbare Welt-Stellung (visible(...)); plan = Makros; cards = [{ code, name, where }].
 * Ergebnis je Karte: { name, legal, chances: [{ k, at, value, win }], worst, loss, recovery, stillWins }.
 */
export function chokePoints(ctx, base, plan, cards, { maxChances = 5 } = {}) {
  const value = (r) => {
    const f = features({ view: r.end.view, lp: r.end.lp, winner: r.end.winner, own: r.bot, startLp: r.lpPlanStart ?? r.end.lp, next: r.next }, ctx.evalCtx);
    return { v: score(f, ctx.weights, ctx.mult).total, win: f.terminal === 1 };
  };
  const clean = playWorld(ctx.env, base, { ...ctx.run, plan });
  if (!clean.valid) return { valid: false, reason: clean.reason };
  const v0 = value(clean);
  const out = [];
  for (const x of cards) {
    const start = visible(base, [{ code: x.code, where: x.where }]);
    const chances = [];
    const scout = playWorld(ctx.env, start, { ...ctx.run, plan, oppPolicy: (m, g, info) => {
      const i = offeredCode(m, x.code);
      if (i < 0) return undefined;
      chances.push({ k: chances.length, at: info.stage === 'rest' ? 'Kampf/Zugrest' : info.macro >= 0 ? `Makro ${info.macro + 1}` : 'vor dem Plan' });
      return decline(m);
    } });
    if (!scout.valid) { out.push({ name: x.name, legal: null, reason: scout.reason }); continue; }
    for (const c of chances.slice(0, maxChances)) {
      let seen = 0;
      const r = playWorld(ctx.env, start, { ...ctx.run, plan, oppPolicy: (m) => {
        const i = offeredCode(m, x.code);
        if (i < 0) return undefined;
        const now = seen; seen += 1;
        return now === c.k ? useIt(m, i) : decline(m);
      } });
      if (r.valid) Object.assign(c, value(r));
    }
    const measured = chances.filter((c) => c.v !== undefined);
    const worst = measured.reduce((a, b) => (b.v < a.v ? b : a), measured[0]);
    out.push({ name: x.name, legal: chances.length > 0, chances: measured.map((c) => ({ at: c.at, value: +c.v.toFixed(3), win: c.win })),
      worst: worst?.at ?? null, loss: worst ? +(v0.v - worst.v).toFixed(3) : 0, recovery: worst ? +worst.v.toFixed(3) : +v0.v.toFixed(3), stillWins: worst ? worst.win : v0.win });
  }
  return { valid: true, clean: { value: +v0.v.toFixed(3), win: v0.win }, cards: out };
}

/** Wahrscheinlichkeit, dass der Gegner mindestens eine Kopie von `code` unter `hidden` verdeckten Karten hat (ohne Zurücklegen). */
export function holdChance(pool, code, hidden) {
  const N = pool.total; const k = pool.copies.get(code) ?? 0;
  if (!k || !hidden || !N) return 0;
  let none = 1;
  for (let i = 0; i < Math.min(hidden, N); i += 1) none *= Math.max(0, (N - k - i) / (N - i));
  return 1 - none;
}

/**
 * Gegnermodell für eine Karte: Vorwissen (holdChance aus Decklist und offen gesehenen Karten) und Nachher-Wert aus den gültigen
 * Probewelten. Welten, die dem beobachteten Zugverlauf widersprechen, sind beim Nachspielen schon verworfen (Ablehnungsstichprobe):
 * Hätte der Gegner die Karte gehabt und genutzt, wäre die Welt abgewichen. Glättung zum Vorwissen mit Stärke `a` (wenige Welten).
 * worlds = Probewelt-Stellungen; zählt nur verdeckte Gegnerkarten (Hand, verdeckt gesetzt).
 */
export function posterior(worlds, code, prior, a = 2) {
  const holds = (start) => start.cards.some((c) => c.side === 'me' && c.code === code && (c.location === L.HAND || ((c.location === L.SZONE || c.location === L.MZONE) && c.position & P.FACEDOWN)));
  const k = worlds.filter(holds).length;
  return { k, n: worlds.length, p: (k + a * prior) / (worlds.length + a) };
}
