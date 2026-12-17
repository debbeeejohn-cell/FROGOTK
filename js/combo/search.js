// Budgetierte Mehrschritt-Suche über Makro-Aktionen eines Zuges (Beam Search mit Kategorie-Reserve, iterativer Vertiefung,
// Duplikat-Erkennung und anytime-Abbruch). Jeder Knoten ist ein offener Plan (Folge von Makros), der in denselben Probewelten
// bewertet wird (gemeinsame Zufallszahlen: alle Pläne sehen dieselben gezogenen Gegnerkarten). Ein Plan ist in jeder Welt
// gleich und reagiert nur auf Beobachtbares (fehlt eine Aktion, wird sie übersprungen): kein Strategy Fusion.
//
// Budget: nodes = Anzahl Plan-Bewertungen (jede über alle Welten) für reproduzierbare Läufe; ms = Zeitgrenze nur im Live-Betrieb.
// Ergebnis ist immer eine legale Wahl: Der leere Plan (weiter wie der bisherige Bot) ist die Wurzel und wird zuerst bewertet.
import { playWorld, macroKey, fingerprint, VERB } from './world.js';
import { features, score, DIMS } from './evaluate.js';
import { analyze, ownState, backward } from './patterns.js';

const CATS = ['finisher', 'damage', 'removal', 'setup', 'extension', 'resource', 'protection', 'other'];

const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : -Infinity);
const sd = (xs) => { if (xs.length < 2) return 0; const u = mean(xs); return Math.sqrt(xs.reduce((t, x) => t + (x - u) ** 2, 0) / (xs.length - 1)); };

/** Kategorie einer Aktion aus dem gemessenen Unterschied in Welt 0 (vor/nach dem letzten Makro). */
function category(prev, cur, own, wins) {
  if (wins > 0) return 'finisher';
  if (!prev || !cur) return 'other';
  const [a, b] = [prev.view, cur.view]; const foe = 1 - own;
  const cnt = (v) => [...v.mz, ...v.st, v.field].filter(Boolean).length;
  if (cur.lp[foe] < prev.lp[foe]) return 'damage';
  if (cnt(b[foe]) < cnt(a[foe])) return 'removal';
  if (b[own].hand.length > a[own].hand.length - (b[own].mz.filter(Boolean).length > a[own].mz.filter(Boolean).length ? 1 : 0)) return 'resource';
  if (b[own].st.filter(Boolean).length > a[own].st.filter(Boolean).length) return 'protection';
  if (b[own].gy.length > a[own].gy.length) return 'setup';
  if (b[own].mz.filter(Boolean).length > a[own].mz.filter(Boolean).length) return 'extension';
  return 'other';
}

/**
 * ctx = { env, evalCtx, weights, mult, run: { prefix, expectAnchor, noBattle, noSummon, horizon }, label(macro) }
 * worlds = [start, ...] (Probewelt-Stellungen), root = Makros der ECHTEN Frage, budget = { nodes, ms, beam, depth, worlds, maxWorlds, closeMargin, variants }
 */
export function search(ctx, worlds, root, budget) {
  const t0 = Date.now();
  const stats = { nodes: 0, runs: 0, invalid: 0, dedup: 0, stop: 'erschöpft', depthReached: 0 };
  const seen = new Map(); // Fingerabdruck nach dem Plan (Welt 0) -> Knoten
  const all = [];
  const W = Math.min(budget.worlds, worlds.length);
  const out = () => Date.now() - t0 > (budget.ms ?? Infinity);

  const evaluate = (node, upto) => {
    for (let w = node.samples.length; w < upto; w += 1) {
      const r = playWorld(ctx.env, worlds[w], { ...ctx.run, plan: node.plan });
      stats.runs += 1;
      if (!r.valid) { node.samples.push(null); stats.invalid += 1; continue; }
      const f = features({ view: r.end.view, lp: r.end.lp, winner: r.end.winner, own: r.bot, startLp: r.lpPlanStart ?? r.end.lp, next: r.next }, ctx.evalCtx);
      const s = score(f, ctx.weights, ctx.mult);
      node.samples.push({ total: s.total, win: f.terminal === 1, loss: f.terminal === -1, parts: s.parts, f });
      if (w === 0) node.w0 = { view: r.afterPlan, lp: r.lpAfterPlan, next: r.next, followups: r.followups, own: r.bot, applied: r.applied };
    }
    const ok = node.samples.filter(Boolean);
    node.n = ok.length; node.mean = mean(ok.map((x) => x.total)); node.sd = sd(ok.map((x) => x.total));
    node.wins = ok.filter((x) => x.win).length; node.losses = ok.filter((x) => x.loss).length;
    return node;
  };
  const make = (plan, parent) => ({ plan, parent, samples: [], depth: plan.length, key: plan.map(macroKey).join(' > ') });

  // Wurzel: der bisherige Bot spielt den Zug (Vergleichsbasis jeder Entscheidung).
  const rootNode = evaluate(make([], null), W); stats.nodes += 1; all.push(rootNode);
  if (!rootNode.n) return { best: null, ranked: [], root: rootNode, stats: { ...stats, stop: 'keine gültige Probewelt', ms: Date.now() - t0 }, all, evaluate };
  let frontier = [rootNode];
  let best = rootNode;
  const better = (a, b) => (a.mean > b.mean + 1e-9) || (Math.abs(a.mean - b.mean) <= 1e-9 && a.depth < b.depth);

  for (let depth = 1; depth <= budget.depth; depth += 1) {
    const kids = [];
    for (const parent of frontier) {
      const options = parent === rootNode ? root : (parent.w0?.next ? ctx.macrosOf(parent.w0.next) : []);
      for (const x of options) {
        if (parent.plan.filter((y) => macroKey(y) === macroKey(x)).length >= 2) continue; // Schleifen (Swap Frog holt sich zurück)
        kids.push({ plan: [...parent.plan, x], parent, prior: parent.mean + (ctx.prior?.(x) ?? 0) });
      }
    }
    if (!kids.length) break;
    kids.sort((a, b) => b.prior - a.prior);
    const level = [];
    for (const k of kids) {
      if (stats.nodes >= budget.nodes) { stats.stop = 'Knotenbudget'; break; }
      if (out()) { stats.stop = 'Zeitbudget'; break; }
      const node = evaluate(make(k.plan, k.parent), W); stats.nodes += 1;
      if (!node.n) continue;
      node.cat = category(k.parent.w0, node.w0, node.w0?.own ?? 1, node.wins);
      const fp = node.w0 ? fingerprint(node.w0.view, node.w0.own, node.w0.lp) : node.key;
      const dup = seen.get(fp);
      if (dup) { stats.dedup += 1; if (!better(node, dup)) continue; }
      seen.set(fp, node); all.push(node); level.push(node);
      if (better(node, best)) best = node;
      // Alternative Wahl in der ersten Folgefrage (Abwurf, Material, Ziel): Geschwister mit festgelegter Wahl.
      const last = k.plan[k.plan.length - 1];
      const choice = node.w0?.followups?.[k.plan.length - 1]?.[0];
      if (budget.variants && !last.picks.length && choice && new Set(choice).size > 1) {
        for (const code of [...new Set(choice)].slice(0, budget.variants)) kids.push({ plan: [...k.plan.slice(0, -1), { ...last, picks: [code] }], parent: k.parent, prior: k.prior - 1e-6 });
      }
    }
    stats.depthReached = depth;
    if (!level.length || stats.stop !== 'erschöpft') { if (level.length) frontier = level; break; }
    // Beam mit Reserve: die besten nach Wert, dazu der beste Knoten jeder noch fehlenden Kategorie (Setup-Aktionen fallen nicht heraus).
    level.sort((a, b) => b.mean - a.mean);
    const keep = level.slice(0, Math.max(1, budget.beam - 2));
    for (const c of CATS) { if (keep.length >= budget.beam + 2) break; const x = level.find((n) => n.cat === c); if (x && !keep.includes(x)) keep.push(x); }
    frontier = keep;
  }

  // Ähnlich gute Spitzenkandidaten: mehr Welten für beide (dieselben Welten).
  const ranked = all.filter((n) => n.n).sort((a, b) => b.mean - a.mean);
  if (ranked.length >= 2 && budget.maxWorlds > W) {
    const [a, b] = ranked;
    if (Math.abs(a.mean - b.mean) < (budget.closeMargin ?? 0.5)) {
      const upto = Math.min(budget.maxWorlds, worlds.length);
      evaluate(a, upto); evaluate(b, upto); stats.extraWorlds = upto - W;
      ranked.sort((x, y) => y.mean - x.mean);
    }
  }
  best = ranked[0];
  if (out() && stats.stop === 'erschöpft') stats.stop = 'Zeitbudget';
  return { best, ranked, root: rootNode, stats: { ...stats, ms: Date.now() - t0, worlds: W }, all, evaluate };
}

/** Lesbare Beschreibung eines Plans. */
export function describe(plan, table) {
  if (!plan.length) return 'weiter wie der bisherige Bot';
  return plan.map((x) => `${VERB[x.list]} ${table.name(x.card.code)}${x.picks.length ? ` (Wahl: ${x.picks.map((c) => table.name(c)).join(', ')})` : ''}`).join(' → ');
}

/** Mittelwerte der Merkmale und Teilwerte eines Knotens (für Protokoll und Erklärung). */
export function summary(node) {
  const ok = node.samples.filter(Boolean);
  const avg = (get) => mean(ok.map(get));
  return {
    features: Object.fromEntries(DIMS.map((k) => [k, +avg((x) => x.f[k]).toFixed(3)])),
    parts: Object.fromEntries(Object.keys(ok[0]?.parts ?? {}).map((k) => [k, +avg((x) => x.parts[k]).toFixed(3)])),
    perWorld: node.samples.map((x) => (x ? +x.total.toFixed(3) : null))
  };
}

/** Rückwärtsplanung für einen Plan: welche Muster-Voraussetzungen er in Welt 0 erfüllt oder zerstört (vorher = Wurzel). */
export function planBackward(rootNode, node, evalCtx) {
  if (!rootNode.w0 || !node.w0) return null;
  const an = (w) => analyze(evalCtx.patterns, ownState(w.view, w.own, { mainDeck: evalCtx.mainDeck, normalSummon: (w.next?.summons?.length ?? 0) > 0 }), evalCtx.table);
  return backward(an(rootNode.w0), an(node.w0));
}
