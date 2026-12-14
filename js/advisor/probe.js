// Messung in Probewelten: Jede legale Hauptphasen-Aktion wird von der ENGINE ausgeführt, davor und danach wird der Zustand
// verglichen. Der Bot kennt dadurch Kosten, Mengen und Obergrenzen, ohne Kartenregeln nachzubauen.
//
// Eine Probewelt entsteht aus dem öffentlichen Stand (js/lookahead.js: snapshot): Der Bot sieht sich selbst vollständig, vom
// Gegner nur Offenes. Verdeckte Gegnerkarten werden aus dem Restpool seiner Decklist gezogen (js/guess.js).
// sanitize() entfernt vorher alles Verdeckte aus der Ansicht, damit nichts davon in eine Probewelt gelangen KANN.
//
// Ohne `live` misst das nur die erste Aktion einer Hauptphase: Die Probewelt beginnt am Zuganfang und kennt die Merker
// „Normalbeschwörung schon genutzt“ und „einmal pro Zug“ nicht. Mit `live` (live.js) spielt die Probewelt erst die Aktionen
// nach, die der Bot in diesem Zug schon gemacht hat (Trail), und misst dann; so gelten die Merker von selbst.
import { newGame, seededRandom, seedWords, botAnswer, P, M, R, IDLE, BATTLE } from '../duel-core.js';
import { botPlay } from '../decide.js';
import { snapshot } from '../lookahead.js';
import { sideState, observe } from './resources.js';
import { measure, compare, combine } from './dimensions.js';

const MAX_STEPS = 80;
const STOP_TURN = 3; // Zug 1 der Gegner passt, Zug 2 der Bot: danach braucht die Messung nichts mehr
export const LIST = {
  [IDLE.SELECT_SUMMON]: ['summons', 'Normalbeschwören'], [IDLE.SELECT_SPECIAL_SUMMON]: ['special_summons', 'Spezialbeschwören'],
  [IDLE.SELECT_ACTIVATE]: ['activates', 'Aktivieren'], [IDLE.SELECT_SPELL_SET]: ['spell_sets', 'Setzen'], [IDLE.SELECT_MONSTER_SET]: ['monster_sets', 'Monster setzen']
};

/** Ansicht ohne Verdecktes: Gegnerhand, verdeckte Gegnerkarten und sein Extra Deck tragen nur Platzhalter aus seiner Decklist. */
export function sanitize(view, foe, { foeMain, foeExtra }) {
  const dummy = foeMain[0];
  const blank = (c) => (c && c.position & P.FACEDOWN ? { ...c, code: dummy, attack: 0, defense: 0 } : c);
  return view.map((v, p) => (p !== foe ? v : {
    ...v,
    hand: v.hand.map(() => ({ code: dummy, position: P.FACEDOWN, attack: 0, defense: 0 })),
    mz: v.mz.map(blank), st: v.st.map(blank), field: blank(v.field),
    extra: foeExtra.map((code) => ({ code }))
  }));
}

/** Alle legalen Hauptphasen-Aktionen aus der Engine-Frage. first = wie man sie in einer Probewelt wiederfindet. */
export function candidates(m, table) {
  const out = [];
  for (const [action, [list, verb]] of Object.entries(LIST)) {
    m[list].forEach((c, index) => out.push({
      key: `${list}:${index}`, label: `${verb} ${table.name(c.code)}`,
      response: { type: R.SELECT_IDLECMD, action: Number(action), index }, first: { action: Number(action), code: c.code }
    }));
  }
  if (m.to_bp) out.push({ key: 'to_bp', label: 'Battle Phase', response: { type: R.SELECT_IDLECMD, action: IDLE.TO_BP, index: null }, first: null, pass: true });
  return out;
}

/** Eine eigene Aktion als { action, code, battle } (Passcode statt Index), damit eine andere Welt sie wiederfindet. */
export function actionOf(m, r) {
  const battle = m.type === M.SELECT_BATTLECMD;
  const list = battle ? (r.action === BATTLE.SELECT_BATTLE ? m.attacks : r.action === BATTLE.SELECT_CHAIN ? m.chains : null) : m[LIST[r.action]?.[0]];
  return { action: r.action, code: list?.[r.index]?.code ?? null, ...(battle ? { battle } : {}) };
}

/**
 * Antwort, die die Aktion t (actionOf) in dieser Engine-Frage wiederfindet, oder null. Ein Angriff merkt sich wie botPlay die
 * ATK des Angreifers (g.botAtk), damit die Zielwahl danach dieselbe Faustregel nutzt.
 */
export function replay(m, t, g) {
  const battle = m.type === M.SELECT_BATTLECMD;
  if (battle !== !!t.battle) return null;
  const type = battle ? R.SELECT_BATTLECMD : R.SELECT_IDLECMD;
  const list = battle ? (t.action === BATTLE.SELECT_BATTLE ? m.attacks : t.action === BATTLE.SELECT_CHAIN ? m.chains : null) : m[LIST[t.action]?.[0]];
  if (!list) {
    const open = battle ? (t.action === BATTLE.TO_M2 ? m.to_m2 : m.to_ep) : t.action === IDLE.TO_BP ? m.to_bp : t.action === IDLE.TO_EP ? m.to_ep : false;
    return open ? { type, action: t.action, index: null } : null;
  }
  const index = list.findIndex((c) => c.code === t.code);
  if (index < 0) return null;
  if (battle && t.action === BATTLE.SELECT_BATTLE) g.botAtk = g.view()[g.bot].mz[list[index].sequence]?.attack ?? 0;
  return { type, action: t.action, index };
}

/** Beide Seiten aus Sicht des Bots (resources.js sideState), Eingabe für measure(). */
export const sides = (g, table) => { const v = g.view(); return { own: sideState(v[g.bot], table), foe: sideState(v[g.me], table) }; };

/** Antwort, die den Zug beendet (Hauptphase oder Battle Phase). */
export const endTurn = (m) => (m.type === M.SELECT_BATTLECMD ? { type: R.SELECT_BATTLECMD, action: m.to_ep ? BATTLE.TO_EP : BATTLE.TO_M2, index: null } : { type: R.SELECT_IDLECMD, action: IDLE.TO_EP, index: null });

/**
 * Eine Probewelt, eine erste Aktion: Zustand am Anfang der Hauptphase und nachdem die Aktion abgewickelt ist. null = nicht messbar.
 * live = { trail, check(g) } (live.js): erst den Trail nachspielen (Haupt- und Battle-Phase-Aktionen), dann muss check(g) die
 * Probewelt als gleich zur echten Lage bestätigen. Mit live passt der Gegner im Bot-Zug (das Risiko rechnet live.js analytisch,
 * sonst zählte es doppelt).
 */
export function branch(opts, start, first, live = null) {
  const { lib, table, scripts } = opts;
  let before = null; let after = null; let failed = false; let k = 0;
  const snap = (g) => sides(g, table);
  const fail = (m) => { failed = true; return endTurn(m); };
  const botHook = (m, g) => {
    const own = m.type === M.SELECT_IDLECMD || (live && m.type === M.SELECT_BATTLECMD);
    if (!own || g.turn !== 2 || after) return undefined;
    // misfit: die Welt passt nicht zum echten Spiel (vor der Aktion), für jeden Kandidaten gleich; evaluateMain überspringt sie dann.
    const misfit = (x) => { if (live) live.misfit = true; return fail(x); };
    if (live && k < live.trail.length) return replay(m, live.trail[k++], g) ?? misfit(m);
    if (m.type !== M.SELECT_IDLECMD) return fail(m);
    if (!before) {
      if (live && !live.check(g)) return misfit(m);
      before = snap(g);
      return replay(m, first, g) ?? fail(m);
    }
    after = snap(g); // wieder in der Hauptphase: die Aktion ist abgewickelt
    return { type: R.SELECT_IDLECMD, action: IDLE.TO_EP, index: null };
  };
  let g = null;
  try {
    g = newGame({ lib, table, scripts, lean: true, me: opts.me, bot: opts.bot, start, seed: [1n, 1n, 1n, 1n], botPlays: true, botHook, stopTurn: STOP_TURN });
    const mirror = Object.assign(Object.create(g), { bot: g.me, me: g.bot }); // der Gegner, nach den Regeln des Bots gespielt
    let turn = 0;
    for (let i = 0; g.prompt && !after && !failed && i < MAX_STEPS; i += 1) {
      const m = g.prompt;
      if (g.turn !== turn) { turn = g.turn; mirror.botActs = 0; }
      const pass = m.type === M.SELECT_CHAIN && !m.forced ? { type: R.SELECT_CHAIN, index: null } : m.type === M.SELECT_EFFECTYN ? { type: R.SELECT_EFFECTYN, yes: false } : null;
      g.respond(g.turn === 1 || live ? pass ?? botAnswer(m, table, mirror) : botPlay(m, table, mirror) || botAnswer(m, table, mirror));
    }
    return before && after && !failed ? { before, after } : null;
  } catch { return null; } finally { g?.close(); }
}

const KEYS = ['raw', 'quality', 'tempo', 'graveyard'];
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const spread = (xs) => { const u = mean(xs); return Math.sqrt(mean(xs.map((x) => (x - u) ** 2))); };

/**
 * Bewertet jede legale erste Hauptphasen-Aktion in `worlds` Probewelten. Nichtstun ist die Vergleichsbasis (alles 0), die
 * Dimensionen sind damit schon Aktion − Nichtstun (Opportunity Cost). Ergebnis je Aktion: Mittel, Streuung, Teile, Gesamtwert.
 * live = { view, lp, trail, check } (live.js): Probewelten aus dem Zuganfang, Trail nachgespielt.
 */
export function evaluateMain(opts, g, m, ctx, { worlds = 4, live = null } = {}) {
  const view = live?.view ?? sanitize(g.view(), g.me, { foeMain: opts.me.main, foeExtra: opts.me.extra }); // live: Zuganfang, schon bereinigt
  const info = { bot: g.bot, me: g.me, lp: live?.lp ?? g.lp, botMain: opts.bot.main, meMain: opts.me.main, table: opts.table, weights: ctx.tendencies ?? {} };
  const list = candidates(m, opts.table).filter((c) => !c.pass);
  const samples = new Map(list.map((c) => [c.key, []]));
  for (let w = 0; w < worlds; w += 1) {
    const rand = seededRandom(seedWords(...opts.seed, g.turn, w));
    const start = snapshot(view, info, rand);
    const seen = new Map(); // gleiche Karte zweimal auf der Hand = gleiche erste Aktion: einmal messen
    const here = live && { ...live, misfit: false };
    for (const c of list) {
      if (here?.misfit) break;
      const key = JSON.stringify(c.first);
      if (!seen.has(key)) seen.set(key, branch(opts, start, c.first, here));
      const r = seen.get(key);
      if (r) samples.get(c.key).push(measure(r.before, r.after, ctx));
    }
  }
  const zero = { raw: 0, quality: 0, tempo: 0, graveyard: 0 };
  return list.filter((c) => samples.get(c.key).length).map((c) => {
    const s = samples.get(c.key);
    const dims = Object.fromEntries(KEYS.map((k) => [k, mean(s.map((x) => x[k]))]));
    const potential = ctx.potential ? ctx.potential(c.first.code) : null;
    const scored = combine(compare(dims, zero), potential, ctx.weights);
    return { ...c, dims, spread: spread(s.map((x) => x.raw)), worlds: s.length, samples: s.map((x) => x.raw), potential, timing: scored.timing, waste: scored.waste, parts: scored.parts, total: scored.total };
  });
}

/** Wissensklassen der Gegnerkarten für den Log (aus der Beobachtung, nie aus echten Karten). */
export const observed = (g, table) => observe(g.view(), g.bot, table);
