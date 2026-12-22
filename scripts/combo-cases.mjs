// Sucht echte Stellungen, in denen die Combo Engine anders entscheidet als der bisherige Bot, und misst die Folgen im echten Duell.
//   node --no-warnings scripts/combo-cases.mjs [seeds=6] [profil=selfplay] [deckpaar=frogOtk:blackwing]
// Je Seed: Partie mit dem bisherigen Bot. An jeder ersten Hauptphasen-Frage eines Bot-Zuges (ab Zug 2) entscheidet die Combo Engine
// einmal mit allen Modulen und je einmal mit einem abgeschalteten Modul (Ablation). Weicht die volle Engine vom bisherigen Bot ab,
// wird dieselbe Partie (gleicher Seed) noch einmal gespielt, wobei die Combo Engine nur diesen einen Zug spielt: Vergleich von
// LP-Differenz am Zugende und Sieger. Ausgabe: JSON-Zeilen (eine je Fall) für docs/ai/COMBO_ENGINE_PROGRESS.md.
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { loadCore, cardTable, newGame, seedWords, botAnswer, M } from '../js/duel-core.js';
import { botPlay } from '../js/decide.js';
import { comboHook } from '../js/combo/index.js';

const json = (f) => JSON.parse(fs.readFileSync(new URL(`../data/${f}`, import.meta.url)));
const table = cardTable(json('core-cards.json')); const { scripts } = json('core-scripts.json');
const id = new Map(json('cards.json').cards.map((c) => [c.name, c.id])); const decks = json('decks.json');
const codes = (d) => ({ main: d.main.flatMap((c) => Array(c.count).fill(id.get(c.card))), extra: (d.extra || []).flatMap((c) => Array(c.count).fill(id.get(c.card))) });
const profiles = json('combo-profiles.json'); const patterns = json('combos/patterns.json');
const lib = await loadCore();
const ABLATE = ['search', 'goals', 'patterns', 'lethal'];

/** Partie spielen. comboTurn = Zug, in dem die Combo Engine spielt (null = nie). onFirst(m, g) an der ersten Frage jedes Bot-Zuges. */
export function game(pair, profile, seed, comboTurn, onFirst) {
  const opts = { lib, table, scripts, me: codes(decks[pair[0]]), bot: codes(decks[pair[1]]), seed: seedWords(seed), botPlays: true, stopTurn: 40 };
  const combo = comboHook(opts, { profiles, patterns, profile, deck: pair[1] });
  let seen = 0; const lpStart = {};
  opts.botHook = (m, g) => {
    if (m.type === M.SELECT_IDLECMD && g.active === g.bot && g.phase === 4 && g.turn > 1 && seen !== g.turn) { seen = g.turn; onFirst?.(m, g, opts); }
    if (comboTurn !== null && g.turn === comboTurn) return combo(m, g);
    return undefined;
  };
  const g = newGame(opts);
  const mirror = Object.assign(Object.create(g), { bot: g.me, me: g.bot });
  let turn = 0;
  for (let i = 0; g.prompt && i < 3000; i += 1) { if (g.turn !== turn) { turn = g.turn; mirror.botActs = 0; lpStart[turn] = [...g.lp]; } g.respond(botPlay(g.prompt, table, mirror) || botAnswer(g.prompt, table, mirror)); }
  const lpAfter = (t) => { const lp = lpStart[t + 1] ?? g.lp; return lp[g.bot] - lp[g.me]; }; // LP-Differenz (Bot − Gegner) nach Zug t
  const out = { winner: g.winner === null ? null : g.winner === g.bot ? 'bot' : 'gegner', turns: g.turn, lpAfter };
  g.close();
  return out;
}

const firstOf = (log) => log.find((e) => e.kind === 'search');
/** Alle Abweichungen vom bisherigen Bot in einer Partie (Seed), je mit Ablation und gemessenem Ergebnis im echten Duell. */
export function cases(pair, profile, seed) {
  const found = []; const out = [];
  const base = game(pair, profile, seed, null, (m, g, opts) => {
    const decide = (flags) => { const w = Object.create(g); comboHook(opts, { profiles, patterns, profile, deck: pair[1], flags })(m, w); return firstOf(w.comboLog ?? []); };
    const full = decide({});
    if (!full) return;
    const abl = Object.fromEntries(ABLATE.map((k) => [k, decide({ [k]: false })?.chosen ?? null]));
    found.push({ turn: g.turn, legacy: full.legacy, chosen: full.chosen, lethal: full.lethal.status, goals: full.goals.slice(0, 2), ablation: abl, explanation: full.explanation });
  });
  for (const c of found) {
    if (c.chosen.startsWith('weiter wie') || c.chosen.split(' → ')[0] === c.legacy) continue; // gleiche erste Aktion wie der bisherige Bot
    const alt = game(pair, profile, seed, c.turn);
    out.push({ seed, pair, profile, ...c, outcome: { legacy: { winner: base.winner, turns: base.turns, lpDiffAfterTurn: base.lpAfter(c.turn) }, combo: { winner: alt.winner, turns: alt.turns, lpDiffAfterTurn: alt.lpAfter(c.turn) } } });
  }
  return out;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [seeds, profile, pair] = [Number(process.argv[2] ?? 6), process.argv[3] ?? 'selfplay', (process.argv[4] ?? 'frogOtk:blackwing').split(':')];
  for (let s = 0; s < seeds; s += 1) for (const c of cases(pair, profile, 7000 + s)) console.log(JSON.stringify(c));
}
