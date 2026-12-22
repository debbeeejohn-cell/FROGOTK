// Getrennte, reproduzierbare Zufallsquellen der Combo Engine und eine numerisch stabile Softmax-Auswahl.
// Strom = eigener Zweck, eigener Seed: Entscheidungszufall, Probewelten (verdeckte Karten), Benchmark. Die Engine mischt mit
// ihrem eigenen Seed (js/duel-core.js) und wird hier nie berührt. Der Bot-Seed ist ein Hash, aus dem nichts über die Engine
// zurückgerechnet wird; Probewelten ziehen verdeckte Karten nur aus dem öffentlichen Restpool.
import { seededRandom, seedWords } from '../duel-core.js';

/** Zufallsfunktion [0,1) für einen Zweck: stream('decide', botSeed, turn, n). Gleiche Teile = gleiche Folge. */
export function stream(purpose, ...parts) {
  let h = 0;
  for (const ch of purpose) h = (Math.imul(h, 31) + ch.charCodeAt(0)) | 0;
  return seededRandom(seedWords(h >>> 0, ...parts.map((p) => BigInt(p))));
}

/**
 * Softmax-Auswahl aus legalen Kandidaten [{ score, ... }]. Stabil für große Abstände (Abzug des Maximums), negative Werte und
 * Gleichstände (frühester gewinnt bei Temperatur 0). Nicht endliche Werte fallen heraus; bleibt nichts, gilt der erste Kandidat
 * (Pflichtentscheidung: es gibt immer eine Antwort). floor: Kandidaten, die mehr als `floor` unter dem besten liegen, sind auch bei
 * hoher Temperatur ausgeschlossen (keine offensichtlich schlechten Züge durch Zufall). forced: dieser Kandidat gewinnt immer
 * (nachweislicher Sieg). Gibt { pick, probs } zurück.
 */
export function softmaxPick(cands, { temperature = 0, rand = () => 0, floor = Infinity, forced = null } = {}) {
  if (!cands.length) throw new Error('softmaxPick: keine Kandidaten');
  if (forced) return { pick: forced, probs: cands.map((c) => (c === forced ? 1 : 0)) };
  const ok = cands.filter((c) => Number.isFinite(c.score));
  if (!ok.length) return { pick: cands[0], probs: cands.map((_, i) => (i === 0 ? 1 : 0)) };
  const top = Math.max(...ok.map((c) => c.score));
  const live = ok.filter((c) => top - c.score <= floor);
  if (!(temperature > 0) || live.length === 1) {
    const pick = live.find((c) => c.score === top);
    return { pick, probs: cands.map((c) => (c === pick ? 1 : 0)) };
  }
  const w = live.map((c) => Math.exp((c.score - top) / temperature));
  const sum = w.reduce((a, b) => a + b, 0);
  let r = rand() * sum; let pick = live[live.length - 1];
  for (let i = 0; i < live.length; i += 1) { r -= w[i]; if (r < 0) { pick = live[i]; break; } }
  return { pick, probs: cands.map((c) => { const i = live.indexOf(c); return i < 0 ? 0 : w[i] / sum; }) };
}
