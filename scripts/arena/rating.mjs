// Deck-Ratings auf der Skala 100–2000: wie gut spielt DER BOT ein Deck? Reine Funktionen, keine Abhängigkeiten.
// Begründung, Simulation und Vergleich der Verfahren: docs/ai/deck-rating.md.
//   leope   Leopes Regel: Start 100, Sieg +2, Niederlage −1, Remis 0, Grenzen 100..2000. Wächst mit der Partienzahl.
//   elo     Elo (Start 1500, K 16), Mittel über mehrere zufällige Reihenfolgen, damit die Reihenfolge nicht zählt.
//   bt      EMPFOHLEN: Bradley-Terry-Maximum-Likelihood (= Elo ohne Reihenfolge) mit schwacher Normal-Priori.
//           Verankert: bestes Deck des Bots = 1500 (Deckpotenzial), oder Mittel einer Referenz-Variante (`ref`) = anchor.
//           Rating = anchor − Bot-Lücke. Mit Standardfehler `btSe` (wie RD bei Glicko), konvergiert statt zu inflationieren.
// Partie: { deckA, deckB, botA, botB, winner: 'A'|'B'|'draw'|null }; null = offen, zählt nirgends.

export const MIN = 100, MAX = 2000, ANCHOR = 1500;
const clamp = (x) => Math.min(MAX, Math.max(MIN, x));
const expect = (ra, rb) => 1 / (1 + 10 ** ((rb - ra) / 400));

/** Leopes Regel für eine Partie aus Sicht eines Decks: score 1 Sieg, 0 Niederlage, 0,5 Remis (bleibt). */
export const leopeUpdate = (r, score) => clamp(r + (score === 1 ? 2 : score === 0 ? -1 : 0));

/** Elo für beide Seiten; score aus Sicht von A. Ergebnis geklemmt auf 100..2000. */
export function eloUpdate(ra, rb, score, k = 16) {
  const d = k * (score - expect(ra, rb));
  return [clamp(ra + d), clamp(rb - d)];
}

/** Bradley-Terry-Fit (Elo-Einheiten). n[i][j] = Partien i gegen j, w[i][j] = Punkte von i gegen j (Remis 0,5).
 *  Priori N(0, sigma²) je Rating hält 0 %/100 % endlich. Newton je Koordinate. Rückgabe { r, se } (zentriert, Mittel 0). */
export function btFit(n, w, { sigma = 400, iters = 500 } = {}) {
  const k = n.length, c = Math.LN10 / 400; const r = Array(k).fill(0); const se = Array(k).fill(sigma);
  for (let it = 0; it < iters; it += 1) {
    let moved = 0;
    for (let i = 0; i < k; i += 1) {
      let g = -r[i] / sigma ** 2, h = 1 / sigma ** 2;
      for (let j = 0; j < k; j += 1) {
        if (i === j || !n[i][j]) continue;
        const p = expect(r[i], r[j]);
        g += c * (w[i][j] - n[i][j] * p); h += c * c * n[i][j] * p * (1 - p);
      }
      const step = g / h; r[i] += step; se[i] = 1 / Math.sqrt(h); moved = Math.max(moved, Math.abs(step));
    }
    if (moved < 1e-6) break;
  }
  const mean = r.reduce((s, x) => s + x, 0) / k;
  return { r: r.map((x) => x - mean), se };
}

/** Kleiner seeded Zufall (mulberry32) für die Elo-Reihenfolgen. */
function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t ^= t + Math.imul(t ^ (t >>> 7), 61 | t); return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; };
}

/** Schlüssel einer Partei: nur das Deck, wenn der Bot der aktuelle ist (''), sonst deck@bot. */
export const entity = (deck, bot = '') => (bot ? `${deck}@${bot}` : deck);

/**
 * Alle Ratings aus einer Partienliste. Rückgabe: { [deck oder deck@bot]: { games, wins, losses, draws, open, winRate,
 * leope, elo, bt, btSe } }. Optionen: orders (Elo-Reihenfolgen), k, sigma, anchor, ref (Bot-Variante als Referenz).
 */
export function rateGames(games, { orders = 50, k = 16, sigma = 400, anchor = ANCHOR, ref = null } = {}) {
  const keys = [...new Set(games.flatMap((x) => [entity(x.deckA, x.botA), entity(x.deckB, x.botB)]))].sort();
  const at = new Map(keys.map((key, i) => [key, i]));
  const out = Object.fromEntries(keys.map((key) => [key, { games: 0, wins: 0, losses: 0, draws: 0, open: 0, winRate: null, leope: MIN, elo: 0, bt: null, btSe: null }]));
  const n = keys.map(() => Array(keys.length).fill(0)); const w = keys.map(() => Array(keys.length).fill(0));
  const done = [];
  for (const x of games) {
    const a = entity(x.deckA, x.botA), b = entity(x.deckB, x.botB);
    if (x.winner == null) { out[a].open += 1; out[b].open += 1; continue; }
    const s = x.winner === 'A' ? 1 : x.winner === 'B' ? 0 : 0.5;
    done.push([at.get(a), at.get(b), s]);
    for (const [key, sc] of [[a, s], [b, 1 - s]]) {
      const o = out[key]; o.games += 1; o[sc === 1 ? 'wins' : sc === 0 ? 'losses' : 'draws'] += 1; o.leope = leopeUpdate(o.leope, sc);
    }
    n[at.get(a)][at.get(b)] += 1; n[at.get(b)][at.get(a)] += 1; w[at.get(a)][at.get(b)] += s; w[at.get(b)][at.get(a)] += 1 - s;
  }
  // Elo: gleiche Partien in `orders` zufälligen Reihenfolgen, Endstände gemittelt (Reihenfolge-Unabhängigkeit).
  const sumElo = keys.map(() => 0); const rand = rng(1);
  for (let o = 0; o < orders; o += 1) {
    const list = done.slice();
    for (let i = list.length - 1; i > 0; i -= 1) { const j = Math.floor(rand() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
    const r = keys.map(() => ANCHOR);
    for (const [i, j, s] of list) [r[i], r[j]] = eloUpdate(r[i], r[j], s, k);
    r.forEach((x, i) => { sumElo[i] += x; });
  }
  // Empfohlen: Bradley-Terry, verankert. Ohne ref: bestes Deck = anchor (Rating = anchor − Lücke zum bestgespielten Deck).
  const fit = btFit(n, w, { sigma });
  const refIdx = ref ? keys.map((key, i) => (key.endsWith(`@${ref}`) ? i : -1)).filter((i) => i >= 0) : [];
  const shift = refIdx.length ? anchor - refIdx.reduce((s, i) => s + fit.r[i], 0) / refIdx.length : anchor - Math.max(...fit.r);
  keys.forEach((key, i) => {
    const o = out[key];
    o.winRate = o.games ? (o.wins + o.draws / 2) / o.games : null;
    o.elo = Math.round(sumElo[i] / Math.max(1, orders));
    o.bt = Math.round(clamp(fit.r[i] + shift)); o.btSe = Math.round(fit.se[i]);
  });
  return out;
}
