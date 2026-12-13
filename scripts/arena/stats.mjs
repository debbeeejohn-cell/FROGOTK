// Arena-Statistik: Wilson, Vorzeichentest, Stichprobenplanung, Zusammenfassung und Bericht.
// Reines ESM, keine Abhängigkeiten. Gleiche Formeln wie scripts/bot-audit.mjs:23-39 (dort Arrays statt Objekt).
// Annahme überall: unabhängige Partien. Gleiche Anfangsstapel (Seed-Kollision, js/duel-core.js:60) machen die
// Werte zu optimistisch; darum nennt der Bericht die Zahl verschiedener Seeds (meta.seedsDistinct).

/** Wilson-Intervall für k von n (Wilson 1927). n = 0 → alles null. */
export function wilson(k, n, z = 1.96) {
  if (!n) return { p: null, lo: null, hi: null };
  const p = k / n, d = 1 + (z * z) / n;
  const c = (p + (z * z) / (2 * n)) / d;
  const h = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return { p, lo: Math.max(0, c - h), hi: Math.min(1, c + h) };
}

/** Exakter zweiseitiger Vorzeichentest (Binomial 0,5) über diskordante Paare; in Log-Form, stabil für große n. */
export function signTest(onlyA, onlyB) {
  const n = onlyA + onlyB;
  if (!n) return 1;
  const lf = [0];
  for (let i = 1; i <= n; i += 1) lf[i] = lf[i - 1] + Math.log(i);
  let tail = 0;
  for (let i = 0; i <= Math.min(onlyA, onlyB); i += 1) tail += Math.exp(lf[n] - lf[i] - lf[n - i] - n * Math.LN2);
  return Math.min(1, 2 * tail);
}

/** Umkehrfunktion der Normalverteilung (Acklam-Näherung, Fehler < 1,2e-9). */
export function zOf(q) {
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
  const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  const poly = (k, t) => k.reduce((s, x) => s * t + x);
  if (q < 0.02425) { const t = Math.sqrt(-2 * Math.log(q)); return poly(c, t) / (poly(d, t) * t + 1); }
  if (q > 1 - 0.02425) return -zOf(1 - q);
  const t = q - 0.5, r = t * t;
  return (poly(a, r) * t) / (poly(b, r) * r + 1);
}
const zSum = (alpha, power) => zOf(1 - alpha / 2) + zOf(power);

/**
 * Gepaart (McNemar, Näherung): Paare n = (z_{1-α/2} + z_{power})² · d / Δ², d = Anteil diskordanter Paare,
 * Δ = Unterschied der Siegquoten (Δ = Anteil nur-A minus Anteil nur-B). Bei α=0,05 / 80 %: n ≈ 7,84·d/Δ².
 */
export function pairedPlan({ delta, discordance, alpha = 0.05, power = 0.8 }) {
  return Math.ceil((zSum(alpha, power) ** 2 * discordance) / delta ** 2);
}

/**
 * Ungepaart (Zwei-Anteile-Test, gleiche Varianz p(1-p) angenommen): n je Gruppe = 2·(z_{1-α/2} + z_{power})² · p(1-p) / Δ².
 * Bei α=0,05 / 80 %: n ≈ 15,7·p(1-p)/Δ² (p=0,5, Δ=0,10 → ca. 392).
 */
export function unpairedPlan({ p = 0.5, delta, alpha = 0.05, power = 0.8 }) {
  return Math.ceil((2 * zSum(alpha, power) ** 2 * p * (1 - p)) / delta ** 2);
}

/** rows = [{ seed, pair, variant, result }]; result 'win'|'loss'|'draw'|'open'. Offene Partien zählen nicht als Niederlage. */
export function summarize(rows) {
  const variants = {};
  for (const r of rows) {
    const v = (variants[r.variant] ??= { n: 0, win: 0, loss: 0, draw: 0, open: 0 });
    v.n += 1;
    v[r.result] += 1;
  }
  for (const v of Object.values(variants)) {
    v.finished = v.win + v.loss + v.draw;
    v.rate = wilson(v.win, v.finished);
  }
  const out = { variants, seedsDistinct: new Set(rows.map((r) => r.seed)).size, paired: null };
  const names = Object.keys(variants);
  if (names.length === 2) {
    const [A, B] = names, by = new Map();
    for (const r of rows) (by.get(r.pair) ?? by.set(r.pair, {}).get(r.pair))[r.variant] = r.result;
    let both = 0, onlyA = 0, onlyB = 0, neither = 0, skipped = 0;
    for (const m of by.values()) {
      if (!m[A] || !m[B] || m[A] === 'open' || m[B] === 'open') { skipped += 1; continue; }
      const a = m[A] === 'win', b = m[B] === 'win';
      if (a && b) both += 1; else if (a) onlyA += 1; else if (b) onlyB += 1; else neither += 1;
    }
    const pairs = both + onlyA + onlyB + neither;
    out.paired = { a: A, b: B, pairs, skipped, both, onlyA, onlyB, neither, p: signTest(onlyA, onlyB), discordance: pairs ? (onlyA + onlyB) / pairs : null };
  }
  return out;
}

const pc = (x) => (x == null ? '–' : `${(x * 100).toFixed(0)} %`);

/** Deutscher Markdown-Bericht. meta: { opponent, seedsDistinct, title }. */
export function report(summary, meta = {}) {
  const L = [`## ${meta.title ?? 'Arena-Ergebnis'}`, ''];
  L.push('| Variante | Partien | Siege | Niederlagen | Remis | offen | Siegquote (95 %) |', '|---|---|---|---|---|---|---|');
  for (const [name, v] of Object.entries(summary.variants)) {
    L.push(`| ${name} | ${v.n} | ${v.win} | ${v.loss} | ${v.draw} | ${v.open} | ${pc(v.rate.p)} (${pc(v.rate.lo)}–${pc(v.rate.hi)}) |`);
  }
  L.push('', 'Offene Partien (Zuglimit/Antwortlimit) zählen nicht als Niederlage; die Quote bezieht sich auf beendete Partien.');
  const c = summary.paired;
  if (c) {
    L.push('', `**Gepaarter Vergleich ${c.a} gegen ${c.b}** (${c.pairs} Paare, ${c.skipped} wegen offener Partie übersprungen): beide ${c.both}, nur ${c.a} ${c.onlyA}, nur ${c.b} ${c.onlyB}, keiner ${c.neither}; p = ${c.p.toFixed(3)}.`);
    if (c.pairs) {
      const d = Math.max(c.discordance, 0.1); // ponytail: bei d=0 Untergrenze 0,1 statt Division durch 0
      const delta = zSum(0.05, 0.8) * Math.sqrt(d / c.pairs);
      L.push(`Aussagekraft: mit ${c.pairs} Paaren und Diskordanz ${pc(c.discordance)} erkennbar ab ca. ${(delta * 100).toFixed(0)} Prozentpunkten Unterschied (α 0,05, Power 80 %). ` +
        `Für 10 Punkte wären ca. ${pairedPlan({ delta: 0.1, discordance: d })} Paare nötig, für 5 Punkte ca. ${pairedPlan({ delta: 0.05, discordance: d })}.` +
        (c.p >= 0.05 ? ' „Nicht unterscheidbar“ heißt nicht „gleich stark“.' : ''));
    }
  }
  const sd = meta.seedsDistinct ?? summary.seedsDistinct;
  L.push('', `Grenzen: Gegner ${meta.opponent ?? 'unbekannt'}; ${sd} verschiedene Seeds bei ${Math.max(0, ...Object.values(summary.variants).map((v) => v.n))} Partien je Variante. ` +
    'Wilson und Vorzeichentest setzen unabhängige Partien voraus; gleiche Anfangsstapel machen Intervalle zu eng. Misst Stellvertreter, ersetzt keinen Menschen.');
  return L.join('\n');
}
