// Kalibrierung des Gegnermodells der Combo Engine (js/combo/interruptions.js posterior). An jeder Suche protokolliert der Bot je
// Unterbrechung im Gegnerdeck Vorwissen (prior) und Nachher-Wert (posterior). Dieses Skript (nicht der Bot) schaut danach in die
// echten verdeckten Gegnerkarten und misst Brier-Score und Log-Loss beider Schätzungen, dazu eine Basisrate als Vergleich.
//   node --no-warnings scripts/combo-calibration.mjs [seeds=10] [profil=selfplay]
import { newGame, seedWords, botAnswer, P } from '../js/duel-core.js';
import { botPlay } from '../js/decide.js';
import { comboHook } from '../js/combo/index.js';
import { setup } from './audit-leak.mjs';
import { PAIRS } from './bot-eval.mjs';
import fs from 'node:fs';

const json = (f) => JSON.parse(fs.readFileSync(new URL(`../data/${f}`, import.meta.url)));
const [seeds = 10, profile = 'selfplay'] = process.argv.slice(2);
const env = await setup();
const rows = []; // { prior, posterior, truth, replay }
for (let i = 0; i < Number(seeds); i += 1) for (const [meDeck, botDeck] of PAIRS) {
  const opts = { lib: env.lib, table: env.table, scripts: env.scripts, me: env.deck(meDeck), bot: env.deck(botDeck), seed: seedWords(9800 + i), botPlays: true, stopTurn: 40 };
  const hook = comboHook(opts, { profiles: json('combo-profiles.json'), patterns: json('combos/patterns.json'), profile, deck: botDeck });
  opts.botHook = (m, g) => {
    const before = g.comboLog?.length ?? 0;
    const r = hook(m, g);
    const e = g.comboLog?.[before];
    if (e?.kind === 'search' && e.model) {
      const f = g.view()[g.me]; // Wahrheit, nur für die Messung
      const hidden = [...f.hand, ...[...f.mz, ...f.st].filter((c) => c && c.position & P.FACEDOWN)].map((c) => c.code);
      for (const x of e.model) rows.push({ prior: x.prior, posterior: x.posterior, truth: hidden.includes(codeOf(x.name)) ? 1 : 0, replay: e.mode === 'replay' && x.n > 0 });
    }
    return r;
  };
  const g = newGame(opts);
  const mirror = Object.assign(Object.create(g), { bot: g.me, me: g.bot });
  let turn = 0;
  for (let k = 0; g.prompt && k < 3000; k += 1) { if (g.turn !== turn) { turn = g.turn; mirror.botActs = 0; } g.respond(botPlay(g.prompt, env.table, mirror) || botAnswer(g.prompt, env.table, mirror)); }
  g.close();
}
function codeOf(name) { const m = (codeOf.m ??= new Map([...env.table.data.keys()].map((c) => [env.table.name(c), c]))); return m.get(name) ?? null; }

const clamp = (p) => Math.min(1 - 1e-6, Math.max(1e-6, p));
const brier = (xs, get) => xs.reduce((t, r) => t + (get(r) - r.truth) ** 2, 0) / xs.length;
const logloss = (xs, get) => -xs.reduce((t, r) => t + (r.truth ? Math.log(clamp(get(r))) : Math.log(1 - clamp(get(r)))), 0) / xs.length;
const base = rows.reduce((t, r) => t + r.truth, 0) / rows.length;
const out = { rows: rows.length, positives: rows.filter((r) => r.truth).length, baseRate: +base.toFixed(4) };
for (const [k, get] of [['basisrate', () => base], ['prior', (r) => r.prior], ['posterior', (r) => r.posterior]]) out[k] = { brier: +brier(rows, get).toFixed(5), logloss: +logloss(rows, get).toFixed(5) };
const rep = rows.filter((r) => r.replay);
out.nurNachgespielt = { rows: rep.length, prior: { brier: +brier(rep, (r) => r.prior).toFixed(5) }, posterior: { brier: +brier(rep, (r) => r.posterior).toFixed(5) } };
console.log(JSON.stringify(out, null, 1));
