// Combo Engine als eigene Bot-Variante neben dem bisherigen Bot (js/decide.js) und dem Advisor (js/advisor/). Beide bleiben
// unverändert und Vergleichsbasis.
//   opts.botHook = comboHook(opts, { profiles, patterns, profile: 'fortgeschritten', flags })
// Entscheidet jede freie Hauptphasen-Frage (Hauptphase 1 und 2) des Bots: Probewelten am Anker des Zuges mit Nachspielen
// (world.js), Ziele (goals.js), Muster (patterns.js), Mehrschritt-Suche (search.js), Gewinnprüfung (lethal.js), optional
// Unterbrechungen (interruptions.js), Auswahl per Softmax (rng.js). Alle anderen Fragen (Ketten, Ziele, Kampf) beantwortet der
// bisherige Bot; nach dem Plan spielt er auch den Zug weiter (wie in den Probewelten). Der gewählte Plan wird zwischengespeichert und nur neu berechnet, wenn das echte Duell von der Vorhersage
// abweicht (Gegner antwortet, gezogene Karte, Aktion fehlt). Jede Entscheidung steht in g.comboLog (Protokoll + Erklärung).
import { M, R, botAnswer, P } from '../duel-core.js';
import { botPlay } from '../decide.js';
import { snapshot } from '../lookahead.js';
import { sanitize } from '../advisor/probe.js';
import { graveOption } from '../advisor/dimensions.js';
import { TurnTrace, anchorStart, playWorld, fingerprint, visible, inertTable, macros, macroKey, MAIN1, MAIN2, IDLE_LIST, VERB } from './world.js';
import { loadPatterns, analyze, ownState } from './patterns.js';
import { lethalPrefilter, observation, activeGoals } from './goals.js';
import { search, describe, summary, planBackward } from './search.js';
import { lethalCheck, RANK } from './lethal.js';
import { chokePoints, INTERRUPTS, holdChance, posterior } from './interruptions.js';
import { stream, softmaxPick } from './rng.js';

export const VERSION = 'combo-1';
export const FLAGS = { search: true, goals: true, patterns: true, lethal: true, interruptions: false };
const FORCE = new Set(['CERTAIN', 'VS_VISIBLE', 'LIKELY']); // Gewinnklassen, die die Wahl erzwingen

/** Profil auflösen: Budget, Gewichte, Temperatur. override = Teile des Budgets (z. B. { nodes: 4 } für Tests). */
export function resolveProfile(profiles, name, override = {}) {
  const p = profiles.profiles[name];
  if (!p) throw new Error(`Combo-Profil unbekannt: ${name}`);
  return { name, ...p, budget: { ...profiles.budgets[p.budget], closeMargin: p.closeMargin, ...override }, weights: { ...profiles.weights, ...p.weights } };
}

export function comboHook(opts, { profiles, patterns: patternJson = null, profile = 'fortgeschritten', flags = {}, budget: override = {}, deck = null, live = false } = {}) {
  const prof = resolveProfile(profiles, profile, override);
  const F = { ...FLAGS, ...flags };
  const { table } = opts;
  const patterns = F.patterns && patternJson ? loadPatterns(patternJson, deck) : null;
  const evalCtx = { table, patterns, gyOption: graveOption(opts.scripts, table), mainDeck: opts.bot.main };
  const env = { lib: opts.lib, table, scripts: opts.scripts, me: opts.me, bot: opts.bot };
  const visEnv = { ...env, table: inertTable(table) };
  const budget = { ...prof.budget, ms: live ? prof.budget.ms : null, depth: F.search ? prof.budget.depth : 1, variants: F.search ? prof.budget.variants : 0 };
  const seedPart = (opts.seed ?? [0n]).map((x) => BigInt(x) & 0xffffffffn);
  const payoffs = new Set((patterns ?? []).map((p) => p.auszahlung.karte).filter(Boolean));

  const decide = (m, g, trace) => {
    const t0 = Date.now();
    const nth = (g.comboN = (g.comboN ?? 0) + 1);
    const foeKnown = { foeMain: opts.me.main, foeExtra: opts.me.extra ?? [] };
    const now = sanitize(g.view(), g.me, foeKnown); // ab hier nur noch Beobachtung (verdeckte Gegnerkarten unkenntlich)
    const noBattle = g.turn === 1 || g.phase === MAIN2 || !m.to_bp;
    // Probewelten: Nachspielen ab dem Anker, ungültige Welten verworfen (Ablehnungsstichprobe = Beobachtung bedingt). Zu wenige
    // gültige: Modus 'now' (Stellung jetzt, Merker dieses Zuges fehlen).
    const W = budget.maxWorlds; const need = budget.worlds;
    const build = (mode) => {
      const out = []; let tries = 0;
      const base = mode === 'replay' ? sanitize(trace.anchor.view, g.me, foeKnown) : now;
      const lp = mode === 'replay' ? trace.anchor.lp : g.lp;
      const top = mode === 'replay' ? trace.deckTop(g.view(), g.bot, opts.bot.main) : [];
      const run = mode === 'replay'
        ? { prefix: trace.steps, expectAnchor: fingerprint(base, g.bot, lp), noBattle }
        : { prefix: [], noBattle, noSummon: !(m.summons.length || m.monster_sets.length) };
      while (out.length < W && tries < 2 * W) {
        const rand = stream('worlds', ...seedPart, g.turn, nth, tries); tries += 1;
        let start = snapshot(base, { bot: g.bot, me: g.me, lp, botMain: opts.bot.main, meMain: opts.me.main, table, weights: opts.tendencies ?? {} }, rand);
        if (mode === 'replay') start = anchorStart(start, top);
        if (mode === 'replay' && !playWorld(env, start, { ...run, plan: [] }).valid) continue;
        out.push(start);
      }
      return { mode, worlds: out, run, tries };
    };
    let w = trace.anchor && g.phase === MAIN1 ? build('replay') : null;
    if (!w || w.worlds.length < need) w = build('now');
    const ctx = { env, evalCtx, weights: prof.weights, mult: {}, run: w.run, macrosOf: (next) => macros(next, { bot: 1 }), prior: (x) => (payoffs.has(table.name(x.card.code)) ? 0.5 : 0) };

    // Beobachtung: Muster, Lethal-Vorfilter, Ziele.
    const analysis = patterns ? analyze(patterns, ownState(now, g.bot, { mainDeck: opts.bot.main, normalSummon: m.summons.length > 0 }), table) : [];
    const pre = lethalPrefilter(m, now, g.bot, g.lp, { noBattle });
    const goals = activeGoals(observation(now, g.bot, g.lp, analysis, pre), { enabled: F.goals });
    ctx.mult = goals.mult;

    const result = search(ctx, w.worlds, macros(m, g), budget);
    if (!result.best) return { entry: { fallback: result.stats.stop, mode: w.mode, stats: result.stats } };

    // Gewinnprüfung: mehr Welten und die sichtbare Welt.
    const foeHidden = now[g.me].hand.length + [...now[g.me].mz, ...now[g.me].st].filter((c) => c && c.position & P.FACEDOWN).length;
    const lethal = F.lethal ? lethalCheck({ ...ctx, env: visEnv }, result, { visibleStart: visible(w.worlds[0]), foeHidden, prefilter: pre, budget, evaluateMore: result.evaluate }) : { status: 'AUS', lines: [] };

    // Kandidaten: bester Plan je erster Aktion (die Wahl betrifft nur die nächste Aktion), dazu Phase wechseln.
    const firsts = new Map();
    for (const n of result.ranked) { const k = firstKey(n); if (!firsts.has(k)) firsts.set(k, n); }
    const cands = [...firsts.values()].map((node) => ({ node, score: node.mean, base: node.mean }));
    // Gegnermodell: je bekannter Unterbrechung im Gegnerdeck Vorwissen und Nachher-Wert aus den gültigen Probewelten.
    const pool = foePool(opts.me.main, now[g.me]);
    const model = INTERRUPTS.map((x) => ({ ...x, code: nameCode(table, x.name) })).filter((x) => x.code && pool.copies.get(x.code)).map((x) => {
      const prior = holdChance(pool, x.code, foeHidden); const post = posterior(w.worlds, x.code, prior);
      return { name: x.name, code: x.code, where: x.where, prior: +prior.toFixed(4), posterior: +post.p.toFixed(4), k: post.k, n: post.n };
    });
    // Unterbrechungen (optional): erwarteter Verlust je Karte × Wahrscheinlichkeit (Vorwissen), für die zwei besten Kandidaten.
    let chokes = null;
    if (F.interruptions && cands.length) {
      const cards = model.filter((x) => x.prior > 0); // Vorwissen: in scripts/combo-calibration.mjs besser kalibriert als der Nachher-Wert
      chokes = [];
      for (const c of [...cands].sort((a, b) => b.score - a.score).slice(0, 2)) {
        const r = chokePoints({ ...ctx, env: visEnv }, visible(w.worlds[0]), c.node.plan, cards);
        if (!r.valid) continue;
        const loss = r.cards.reduce((t, x) => t + (x.legal ? cards.find((y) => y.name === x.name).prior * x.loss : 0), 0);
        c.score -= (prof.weights.recovery ?? 0) * loss;
        chokes.push({ plan: describe(c.node.plan, table), expectedLoss: +loss.toFixed(3), cards: r.cards });
      }
    }
    const win = lethal.lines.find((l) => FORCE.has(l.cls));
    const forced = win ? cands.find((c) => firstKey(c.node) === firstKey(win.node)) ?? null : null;
    if (forced) forced.node = win.node;
    const pick = softmaxPick(cands, { temperature: prof.temperature, floor: prof.floor, rand: stream('decide', ...seedPart, g.turn, nth), forced }).pick;
    const plan = pick.node.plan;

    // Vorhersage je Schritt (Welt 0) für das Neu-Planen.
    const fps = [];
    playWorld(env, w.worlds[0], { ...w.run, plan, onStep: (pg, k) => { fps[k] = fingerprint(pg.view(), pg.bot, pg.lp); } });
    const back = patterns ? planBackward(result.root, pick.node, evalCtx) : null;
    const old = botPlay(m, table, Object.create(g)); // Vergleich: was der bisherige Bot hier täte (ohne seinen Zähler zu ändern)
    const entry = {
      legacy: old?.type === R.SELECT_IDLECMD && IDLE_LIST[old.action] ? `${VERB[IDLE_LIST[old.action]]} ${table.name(m[IDLE_LIST[old.action]][old.index].code)}` : 'Phase wechseln',
      version: VERSION, turn: g.turn, phase: g.phase === MAIN1 ? 'M1' : 'M2', decision: nth, profile: prof.name, flags: F, mode: w.mode,
      worlds: w.worlds.length, worldTries: w.tries, prefilter: pre, goals: goals.goals.map((x) => ({ id: x.id, priority: +x.priority.toFixed(2) })), mult: goals.mult,
      patterns: analysis.map((a) => ({ id: a.id, active: a.active, readiness: +a.readiness.toFixed(2), missing: a.missing.map((r) => r.id) })),
      candidates: cands.map((c) => ({ plan: describe(c.node.plan, table), score: +c.score.toFixed(3), mean: +c.base.toFixed(3), sd: +c.node.sd.toFixed(3), n: c.node.n, wins: c.node.wins, cat: c.node.cat ?? 'phase', ...summary(c.node) })),
      chosen: describe(plan, table), forced: !!forced, lethal: { status: lethal.status, lines: lethal.lines.map((l) => ({ plan: describe(l.node.plan, table), cls: l.cls, wins: l.wins, n: l.n, low: +l.low.toFixed(3), visible: l.visible })) },
      model: model.map(({ code, where, ...x }) => x), chokepoints: chokes, backward: back, stats: result.stats, ms: Date.now() - t0, seeds: { worlds: ['worlds', ...seedPart.map(String), g.turn, nth], decide: ['decide', ...seedPart.map(String), g.turn, nth] }
    };
    entry.explanation = explain(entry);
    return { plan, fps, entry };
  };

  return (m, g) => {
    const trace = (g.comboTrace ??= new TurnTrace()); // am Spiel, nicht am Haken: Rückgängig (neu abspielen) entscheidet wieder gleich
    trace.observe(m, g);
    let r;
    if (m.type === M.SELECT_IDLECMD && g.active === g.bot && (g.phase === MAIN1 || g.phase === MAIN2)) r = idle(m, g, trace);
    else if (g.comboPick?.length && g.active === g.bot && g.comboPlan?.turn === g.turn && (m.type === M.SELECT_CARD || m.type === M.SELECT_TRIBUTE) && m.min === 1 && m.max === 1) {
      const code = g.comboPick.shift(); const i = m.selects.findIndex((c) => c.code === code);
      if (i >= 0) r = { type: m.type === M.SELECT_CARD ? R.SELECT_CARD : R.SELECT_TRIBUTE, indicies: [i] };
    }
    r ??= botPlay(m, table, g) || botAnswer(m, table, g);
    trace.record(m, r, g);
    return r;
  };

  function idle(m, g, trace) {
    g.comboPick = [];
    const c = g.comboPlan;
    // Gespeicherter Plan gilt weiter, solange das echte Duell genau wie Welt 0 verläuft (gleicher Fingerabdruck an derselben Frage).
    if (c && c.turn === g.turn && c.fps[c.step] !== undefined && c.fps[c.step] === fingerprint(g.view(), g.bot, g.lp)) { c.step += 1; return follow(m, g, c, true); }
    const d = decide(m, g, trace);
    (g.comboLog ??= []).push({ kind: 'search', ...d.entry });
    if (!d.plan) { g.comboPlan = null; return undefined; } // nicht messbar: der bisherige Bot entscheidet
    g.comboPlan = { turn: g.turn, plan: d.plan, fps: d.fps, at: 0, step: 1 };
    return follow(m, g, g.comboPlan, false);
  }

  /** Nächstes angebotenes Makro des Plans (fehlende überspringen, wie in den Probewelten); Plan zu Ende: der bisherige Bot. */
  function follow(m, g, c, logIt) {
    while (c.at < c.plan.length) {
      const x = c.plan[c.at]; c.at += 1;
      const i = offeredAt(m, x, g);
      if (i < 0) continue;
      g.comboPick = [...x.picks];
      if (logIt) (g.comboLog ??= []).push({ version: VERSION, turn: g.turn, kind: 'plan', step: c.at, chosen: describe([x], table) });
      return { type: R.SELECT_IDLECMD, action: x.action, index: i };
    }
    return undefined;
  }
}

const firstKey = (node) => (node.plan.length ? macroKey(node.plan[0]) : 'weiter');

/** Index des Makros x in der echten Frage m (gleiche Karte, Zone, Platz und Effekt) oder -1. */
function offeredAt(m, x, g) {
  const k = macroKey(x);
  return (m[x.list] ?? []).findIndex((c) => macroKey({ ...x, card: { own: c.controller === g.bot, loc: c.location, code: c.code, seq: x.card.seq === -1 ? -1 : c.sequence, desc: c.description === undefined ? undefined : String(c.description) } }) === k);
}

/** Restpool des Gegners aus seiner Decklist minus allem, was offen liegt (Friedhof, verbannt, offene Karten). */
function foePool(main, v) {
  const copies = new Map(); for (const c of main) copies.set(c, (copies.get(c) ?? 0) + 1);
  for (const c of [...v.gy, ...v.banished, ...v.mz, ...v.st, v.field].filter((x) => x && !(x.position & P.FACEDOWN))) if (copies.get(c.code)) copies.set(c.code, copies.get(c.code) - 1);
  return { copies, total: [...copies.values()].reduce((a, b) => a + b, 0) };
}

const codeCache = new WeakMap();
function nameCode(table, name) {
  let m = codeCache.get(table);
  if (!m) { m = new Map(); for (const code of table.data.keys()) m.set(table.name(code), code); codeCache.set(table, m); }
  return m.get(name) ?? null;
}

/** Erklärung nur aus berechneten Daten des Protokolls (keine freien Behauptungen). */
export function explain(e) {
  const lines = [];
  const top = e.goals.slice(0, 2).map((x) => `${x.id} (${x.priority})`).join(', ');
  lines.push(`Ziele: ${top || 'keine'}. Probewelten: ${e.worlds} (${e.mode === 'replay' ? 'Zug nachgespielt' : 'Stellung jetzt'}).`);
  const sorted = [...e.candidates].sort((a, b) => b.score - a.score);
  const chosen = e.candidates.find((c) => c.plan === e.chosen) ?? sorted[0];
  const alt = sorted.find((c) => c !== chosen);
  lines.push(`Beste gefundene Kombination: ${e.chosen} (Wert ${chosen.score}${alt ? `, nächste Alternative ${alt.plan}: ${alt.score}` : ''}).`);
  if (e.forced) lines.push(`Gewinnlinie ${e.lethal.status}: ${e.lethal.lines[0].wins}/${e.lethal.lines[0].n} Welten gewonnen, Untergrenze ${e.lethal.lines[0].low}.`);
  else if (e.lethal.status !== 'AUS') lines.push(`Gewinnprüfung: ${e.lethal.status} (${e.prefilter.reason}).`);
  const parts = Object.entries(chosen.parts ?? {}).filter(([, v]) => Math.abs(v) >= 0.05).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).slice(0, 3);
  if (parts.length) lines.push(`Größte Anteile: ${parts.map(([k, v]) => `${k} ${v > 0 ? '+' : ''}${v}`).join(', ')}.`);
  if (e.backward?.completes.length) lines.push(`Macht Muster fertig: ${e.backward.completes.join(', ')}.`);
  if (e.chokepoints?.length) lines.push(`Erwarteter Verlust durch Unterbrechungen: ${e.chokepoints.map((c) => `${c.plan}: ${c.expectedLoss}`).join('; ')}.`);
  lines.push(`Suche: ${e.stats.nodes} Pläne, Tiefe ${e.stats.depthReached}, Ende: ${e.stats.stop}. Keine Garantie, dass es keine bessere Kombination gibt.`);
  return lines.join(' ');
}

export { RANK };
