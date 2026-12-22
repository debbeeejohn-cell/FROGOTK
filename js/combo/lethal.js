// Gewinnsuche: Pläne, die das Duell im laufenden Zug gewinnen, robust vergleichen. Die Suche (search.js) findet Kandidaten; hier
// werden sie in zusätzlichen Welten und in der sichtbaren Welt geprüft und eingestuft. Übermäßiger Schaden zählt nicht: Es zählt
// die Siegquote (Wilson-Untergrenze über dieselben Welten), danach weniger eingesetzte Aktionen.
// Klassen (stärkste zuerst):
//   CERTAIN       Gegner hat keine verdeckte Karte und bekam in der sichtbaren Welt keine einzige Antwortmöglichkeit angeboten.
//   VS_VISIBLE    gewinnt gegen das sichtbare Feld (verdeckte Gegnerkarten wirkungslos).
//   LIKELY        Siegquote ≥ 0,75 in den Probewelten.
//   RISKY         Siegquote > 0.
//   UNEXPLORED    Vorfilter erlaubt einen Sieg, das Budget reichte nicht für einen gefundenen Plan (kein Beweis, dass es keinen gibt).
import { playWorld } from './world.js';
import { M } from '../duel-core.js';

export const RANK = { CERTAIN: 4, VS_VISIBLE: 3, LIKELY: 2, RISKY: 1, UNEXPLORED: 0 };

/** Wilson-Untergrenze (95 %) einer Quote k/n. */
export function wilsonLow(k, n, z = 1.96) {
  if (!n) return 0;
  const p = k / n; const d = 1 + z * z / n;
  return Math.max(0, (p + z * z / (2 * n) - z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n))) / d);
}

/**
 * Prüft die Gewinnpläne aus der Suche. ctx wie search(); worlds = alle Probewelt-Stellungen; visibleStart = sichtbare Welt (oder null);
 * foeHidden = Anzahl verdeckter Gegnerkarten (Hand + gesetzt), öffentlich; evaluate(node, upto) aus search (mehr Welten).
 */
export function lethalCheck(ctx, result, { visibleStart, foeHidden, prefilter, budget, evaluateMore }) {
  if (prefilter.status === 'IMPOSSIBLE_PROVEN') return { status: 'IMPOSSIBLE_PROVEN', lines: [] };
  const cands = result.ranked.filter((n) => n.wins > 0).slice(0, budget.lethalLines ?? 3);
  const lines = [];
  for (const node of cands) {
    if (evaluateMore) evaluateMore(node, budget.lethalWorlds ?? node.samples.length);
    let vs = null; let offers = 0;
    if (visibleStart) {
      const r = playWorld(ctx.env, visibleStart, { ...ctx.run, plan: node.plan, oppPolicy: (m) => { if ((m.type === M.SELECT_CHAIN && m.selects.length) || m.type === M.SELECT_EFFECTYN) offers += 1; return undefined; } });
      vs = r.valid ? r.end.winner === r.bot : null;
    }
    const rate = node.n ? node.wins / node.n : 0;
    const cls = foeHidden === 0 && vs && offers === 0 ? 'CERTAIN' : vs ? 'VS_VISIBLE' : rate >= 0.75 ? 'LIKELY' : 'RISKY';
    lines.push({ node, cls, wins: node.wins, n: node.n, rate, low: wilsonLow(node.wins, node.n), visible: vs, foeOffers: offers, actions: node.plan.length });
  }
  lines.sort((a, b) => RANK[b.cls] - RANK[a.cls] || b.low - a.low || a.actions - b.actions);
  if (!lines.length) return { status: prefilter.status === 'POSSIBLE' || result.stats.stop !== 'erschöpft' ? 'UNEXPLORED' : 'NOT_FOUND', lines };
  return { status: lines[0].cls, lines };
}
