#!/usr/bin/env node
// Deck-Bericht: jedes Deck gegen alle Decks (und Spiegel), N Seeds je Paar, im selben Prozess. Je Partie werden BEIDE Seiten
// beobachtet (scripts/arena/indicators.mjs), also jedes Deck einmal als Erster (Seite A/me) und einmal als Zweiter (Seite B/bot).
//   node --no-warnings scripts/arena/deck-report.mjs [N=20] [variante] [--json datei] [--plans datei] [--decks a,b]
// variante: '' bzw. aktiv = aktueller Bot auf beiden Seiten (Standard), advisor | passiv = nur Seite B spielt die Variante,
// dann zählt nur Seite B. Seed s = seedWords(s) wie scripts/arena/watch.mjs: Nachsehen mit
//   node --no-warnings scripts/arena/watch.mjs <A> <B> <seed>   (A = Erster/unten, B = Zweiter/oben).
import fs from 'node:fs';
import { newGame, botAnswer, seedWords } from '../../js/duel-core.js';
import { botPlay } from '../../js/decide.js';
import { advisorHook } from '../../js/advisor/index.js';
import { setup } from '../audit-leak.mjs';
import { indicatorHook, gameIndicators } from './indicators.mjs';
import { wilson } from './stats.mjs';

export const LABEL = {
  missedLethal: 'Lethal verschenkt (direkt)', lethalNotConverted: 'Lethal auf dem Feld, nicht umgesetzt', lethalInterrupted: 'Lethal durch Gegnerkette gestört',
  keyCardDead: 'Schlüsselkarte tot in der Hand', bombUnused: 'Bombe gezogen, nie eingesetzt', normalSummonUnused: 'Normalbeschwörung ungenutzt',
  removalWaste: 'Entfernung verschwendet', setTrapsUnused: 'Falle gesetzt, Fenster ausgelassen', comboFailed: 'Combo gezogen, Linie nicht gemacht',
  tributeSummonUnused: 'Stufe-5+-Beschwörung ungenutzt', extraSummonUnused: 'Extra Deck angeboten, nicht beschworen', graveEffectUnused: 'Friedhofseffekt ungenutzt', killLate: 'Sieg später als Plan-Zug', actionCap: 'Aktionsgrenze erreicht',
  engineError: 'Engine-Fehler', openGame: 'offen (Zuglimit)'
};

/** Eine Partie; gibt je beobachteter Seite { deck, opp, first, seed, ...gameIndicators } zurück. */
export function deckGame(env, plans, deckA, deckB, seed, variant = '') {
  const opts = { lib: env.lib, table: env.table, scripts: env.scripts, me: env.deck(deckA), bot: env.deck(deckB), seed: seedWords(seed), botPlays: true, stopTurn: 40 };
  const recB = indicatorHook(env.table, plans[deckB], 'bot'); const recA = indicatorHook(env.table, plans[deckA], 'me');
  const inner = variant === 'advisor' ? advisorHook(opts, env.weights, { worlds: 2 }) : null;
  opts.botHook = (m, g) => {
    const resp = variant === 'passiv' ? botAnswer(m, env.table, g) : inner?.(m, g) || botPlay(m, env.table, g) || botAnswer(m, env.table, g);
    recB.observe(m, g, resp);
    return resp;
  };
  let g = null; let mirror = null; const errors = [];
  try {
    g = newGame(opts);
    mirror = Object.assign(Object.create(g), { bot: g.me, me: g.bot });
    let turn = 0;
    for (let i = 0; g.prompt && i < 3000; i += 1) {
      if (g.turn !== turn) { turn = g.turn; mirror.botActs = 0; }
      const resp = botPlay(g.prompt, env.table, mirror) || botAnswer(g.prompt, env.table, mirror);
      recA.observe(g.prompt, mirror, resp);
      g.respond(resp);
    }
    if (g.prompt) errors.push('Antwortlimit');
    errors.push(...g.errors);
    const out = [{ deck: deckB, opp: deckA, first: false, seed, ...gameIndicators(g, recB, errors) }];
    if (!variant) out.push({ deck: deckA, opp: deckB, first: true, seed, ...gameIndicators(mirror, recA, errors) });
    return out;
  } catch (e) {
    const row = (deck, opp, first) => ({ deck, opp, first, seed, result: 'open', turns: g?.turn ?? 0, ind: { engineError: { hit: 1, opp: 1, text: `Ausnahme: ${e.message}` } } });
    return variant ? [row(deckB, deckA, false)] : [row(deckB, deckA, false), row(deckA, deckB, true)];
  } finally { g?.close(); }
}

const pc = (x) => (x == null ? '–' : `${Math.round(x * 100)} %`);
const ci = (k, n) => { const w = wilson(k, n); return n ? `${pc(w.p)} (${pc(w.lo)}–${pc(w.hi)})` : '–'; };

/** Aggregat je Deck: Siegquote, je Indikator Auslösequote, Rate je Gelegenheit, Siegquote mit/ohne, Kosten, Beispiel. */
export function aggregate(rows) {
  const out = {};
  for (const r of rows) {
    const d = (out[r.deck] ??= { games: 0, win: 0, finished: 0, firstWin: 0, firstN: 0, secondWin: 0, secondN: 0, kills: [], dmg: [], deadHand: [], ind: {}, names: {} });
    d.games += 1;
    const won = r.result === 'win';
    if (r.result !== 'open') d.finished += 1;
    if (won) d.win += 1;
    if (r.first) { d.firstN += 1; d.firstWin += won; } else { d.secondN += 1; d.secondWin += won; }
    if (r.killTurn != null) d.kills.push(r.killTurn);
    if (r.damagePerTurn != null) d.dmg.push(r.damagePerTurn);
    if (r.deadHand != null) d.deadHand.push(r.deadHand);
    const bucket = r.ownTurns <= 3 ? 0 : r.ownTurns <= 6 ? 1 : r.ownTurns <= 10 ? 2 : 3; // Schichten nach Partielänge
    for (const [k, v] of Object.entries(r.ind)) {
      for (const n of v.names ?? []) { const m = (d.names[k] ??= {}); m[n] = (m[n] ?? 0) + 1; }
      const s = (d.ind[k] ??= { n: 0, opp: 0, hit: 0, winHit: 0, winNo: 0, nNo: 0, k: 0, kn: 0, example: null, strata: [0, 1, 2, 3].map(() => ({ h: 0, hw: 0, o: 0, ow: 0 })) });
      s.n += 1; s.opp += v.opp ? 1 : 0; s.hit += v.hit ? 1 : 0;
      const st = s.strata[bucket];
      if (v.hit) { s.winHit += won; st.h += 1; st.hw += won; } else { s.winNo += won; s.nNo += 1; st.o += 1; st.ow += won; }
      if (v.rate) { s.k += v.rate[0]; s.kn += v.rate[1]; }
      // Beispiel: bevorzugt aus einer verlorenen Partie
      if (v.hit && (!s.example || (s.example.result !== 'loss' && r.result === 'loss'))) s.example = { opp: r.opp, seed: r.seed, first: r.first, turn: v.turn, text: v.text, result: r.result, deck: r.deck };
    }
  }
  for (const d of Object.values(out)) {
    for (const s of Object.values(d.ind)) {
      s.freq = s.hit / s.n;
      s.winWith = s.hit ? s.winHit / s.hit : null; s.winWithout = s.nNo ? s.winNo / s.nNo : null;
      // Kosten ≈ Auslösequote × (Siegquote ohne − mit), innerhalb gleich langer Partien (Schichten nach eigenen Zügen,
      // gewichtet mit den Partien mit Auslösung). Lange Partien lösen sonst alles öfter aus. Bleibt korrelativ.
      let wsum = 0, dsum = 0;
      for (const st of s.strata) if (st.h && st.o) { wsum += st.h; dsum += st.h * (st.ow / st.o - st.hw / st.h); }
      s.cost = wsum ? s.freq * (dsum / wsum) : 0;
    }
    const outcome = new Set(['engineError', 'openGame', 'lethalInterrupted', 'killLate']); // Ergebnis/Technik, keine Bot-Schwäche
    // Mit/ohne braucht beide Gruppen: Indikatoren in ≥ 90 % der Partien sind „Dauerbefund“ (Wirkung nicht schätzbar, aber immer da)
    const real = Object.entries(d.ind).filter(([k, s]) => s.hit && !outcome.has(k));
    d.chronic = real.filter(([, s]) => s.freq >= 0.9);
    d.weak = real.filter(([, s]) => s.freq < 0.9 && s.cost > 0).sort((a, b) => b[1].cost - a[1].cost).slice(0, 3);
  }
  return out;
}

export const watchCmd = (e) => `node --no-warnings scripts/arena/watch.mjs ${e.first ? `${e.deck} ${e.opp}` : `${e.opp} ${e.deck}`} ${e.seed}`;

export function markdown(agg, meta) {
  const mean = (a) => (a.length ? (a.reduce((x, y) => x + y, 0) / a.length).toFixed(1) : '–');
  const keys = ['missedLethal', 'lethalNotConverted', 'keyCardDead', 'bombUnused', 'normalSummonUnused', 'tributeSummonUnused', 'extraSummonUnused', 'graveEffectUnused', 'removalWaste', 'setTrapsUnused', 'comboFailed', 'actionCap', 'engineError', 'openGame'];
  const L = [`## Deck-Indikatoren (${meta.n} Seeds je Paar, Variante ${meta.variant || 'aktiv'}, ${meta.games} Partien, ${meta.seconds} s)`, ''];
  L.push('| Deck | Partien | Siegquote (95 %) | als Erster | als Zweiter | Kill-Zug (eigene) | Schaden/Zug | tote Hand bei Niederlage |', '|---|---|---|---|---|---|---|---|');
  for (const [deck, d] of Object.entries(agg)) {
    L.push(`| ${deck} | ${d.games} | ${ci(d.win, d.finished)} | ${pc(d.firstN ? d.firstWin / d.firstN : null)} | ${pc(d.secondN ? d.secondWin / d.secondN : null)} | ${mean(d.kills)} | ${mean(d.dmg)} | ${mean(d.deadHand)} |`);
  }
  L.push('', 'Auslösequote je Partie (Anteil Partien mit mindestens einer Auslösung); in Klammern Siegquote mit / ohne Auslösung.', '');
  L.push(`| Deck | ${keys.map((k) => LABEL[k]).join(' | ')} |`, `|---|${keys.map(() => '---').join('|')}|`);
  for (const [deck, d] of Object.entries(agg)) {
    L.push(`| ${deck} | ${keys.map((k) => { const s = d.ind[k]; return s ? `${pc(s.freq)} (${pc(s.winWith)}/${pc(s.winWithout)})` : '–'; }).join(' | ')} |`);
  }
  L.push('', 'Raten je Gelegenheit (95 %): Normalbeschwörung = ungenutzte / angebotene Züge, Entfernung = verschwendete / alle Ziele auf dem Gegnerfeld.', '');
  L.push('| Deck | Normalbeschwörung ungenutzt je Zug | davon Stufe 5+ je Zug | Extra Deck ungenutzt je Zug | Friedhofseffekt ungenutzt je Zug | Entfernung verschwendet je Ziel | Sieg später als Plan (unter Siegen) |', '|---|---|---|---|---|---|---|');
  const r = (s) => (s?.kn ? ci(s.k, s.kn) : '–');
  for (const [deck, d] of Object.entries(agg)) {
    const kl = d.ind.killLate;
    L.push(`| ${deck} | ${r(d.ind.normalSummonUnused)} | ${r(d.ind.tributeSummonUnused)} | ${r(d.ind.extraSummonUnused)} | ${r(d.ind.graveEffectUnused)} | ${r(d.ind.removalWaste)} | ${kl ? ci(kl.hit, kl.opp) : '–'} |`);
  }
  L.push('', 'Häufigste Karten je Indikator (Anzahl Partien bzw. Züge):', '');
  const top = (m) => Object.entries(m ?? {}).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([n, c]) => `${n} ${c}×`).join(', ') || '–';
  L.push('| Deck | Normalbeschwörung ungenutzt | Schlüsselkarte tot | Bombe nie eingesetzt | Extra Deck ungenutzt | Falle nie aktiviert |', '|---|---|---|---|---|---|');
  for (const [deck, d] of Object.entries(agg)) L.push(`| ${deck} | ${top(d.names.normalSummonUnused)} | ${top(d.names.keyCardDead)} | ${top(d.names.bombUnused)} | ${top(d.names.extraSummonUnused)} | ${top(d.names.setTrapsUnused)} |`);
  L.push('', '### Schwächen-Ranking je Deck', '', 'Kosten = Auslösequote × (Siegquote ohne − mit), geschichtet nach Partielänge (eigene Züge ≤3, 4–6, 7–10, >10). Korrelativ, kein Beweis.', '');
  for (const [deck, d] of Object.entries(agg)) {
    L.push(`**${deck}**`);
    for (const [k, s] of d.chronic) L.push(`- Dauerbefund ${LABEL[k] ?? k}: ${pc(s.freq)} der Partien. Beispiel: \`${watchCmd(s.example)}\` (Zug ${s.example.turn ?? '?'}: ${s.example.text})`);
    if (!d.weak.length) L.push('- keine weitere Schwäche mit messbaren Kosten');
    for (const [k, s] of d.weak) {
      const e = s.example;
      L.push(`- ${LABEL[k] ?? k}: ${pc(s.freq)} der Partien, Kosten ${(s.cost * 100).toFixed(1)} Punkte. Beispiel: gegen ${e.opp}, Seed ${e.seed}, Zug ${e.turn ?? '?'} (${e.result}) – ${e.text || ''} → \`${watchCmd(e)}\``);
    }
    L.push('');
  }
  return L.join('\n');
}

const isMain = process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href;
if (isMain) {
  const args = process.argv.slice(2);
  const flag = (f) => { const i = args.indexOf(f); return i >= 0 ? args.splice(i, 2)[1] : null; };
  const jsonOut = flag('--json'); const plansFile = flag('--plans') ?? new URL('../../data/deck-plans.json', import.meta.url);
  const only = flag('--decks');
  const n = Number(args[0] ?? 20); const variant = args[1] === 'aktiv' ? '' : args[1] ?? '';
  const env = await setup();
  let plans = {};
  try { plans = JSON.parse(fs.readFileSync(plansFile, 'utf8')); } catch { console.error('Keine Deckpläne gefunden: nur deck-unabhängige Indikatoren.'); }
  if (plans.decks) plans = plans.decks; // falls das Schema einen Hüllknoten hat
  const decks = only ? only.split(',') : Object.keys(JSON.parse(fs.readFileSync(new URL('../../data/decks.json', import.meta.url))));
  const t0 = Date.now(); const rows = [];
  for (const a of decks) for (const b of decks) for (let s = 1; s <= n; s += 1) rows.push(...deckGame(env, plans, a, b, s, variant));
  const seconds = ((Date.now() - t0) / 1000).toFixed(0);
  const agg = aggregate(rows);
  console.log(markdown(agg, { n, variant, games: decks.length ** 2 * n, seconds }));
  if (jsonOut) fs.writeFileSync(jsonOut, JSON.stringify({ meta: { n, variant, seconds }, agg, rows }, null, 1));
}
