// Bewertung einer Endstellung (Probewelt nach Plan und Zugrest). Skala aller Dimensionen: Karten (1 = eine gewöhnliche Karte).
// Jede Größe zählt nur einmal (Doppelbewertung vermeiden, docs/ai/COMBO_ENGINE_PROGRESS.md „Bewertung“):
//   resources    Pool eigen − Pool Gegner (Hand + Feld, ohne Tokens). Zählt jede Karte genau einmal.
//   board        nur der Kampfwert über die Kartenzahl hinaus: ATK/DEF offener Monster (Karte selbst steckt in resources).
//   damage       LP-Verlauf beider Seiten seit Planbeginn, 2000 LP = 1 Karte.
//   combo        Bereitschaft bekannter Muster (patterns.js). Friedhofskarten liegen nicht im Pool, also keine Doppelzählung.
//   graveyard    Friedhofsoptionen (Skript hat SetRange GRAVE), ohne Karten, die schon ein Muster trägt.
//   risk         Überausdehnung: eigene Monster über 2 hinaus mal verdeckte Gegnerkarten (Torrential, Mirror Force, Heavy Storm).
//   disruption   eigene verdeckte Zauber/Fallen: nur der Aufschlag über die Karte (die Karte selbst steckt in resources).
//   flexibility  log2(1 + verschiedene eigene Hauptphasen-Aktionen danach): viele bedeutungslose Optionen zählen kaum.
// recovery steht nicht hier: Er wird für die besten Pläne in interruptions.js gemessen (Wert nach der schlimmsten Unterbrechung).
// Sieg und Niederlage liegen außerhalb der Gewichte (terminal = ±1, Wert ±100).
import { P } from '../duel-core.js';
import { analyze, comboValue, protectedCards, ownState } from './patterns.js';

const TYPE_TOKEN = 0x4000; const TYPE_TRAP = 4; const TYPE_QUICK = 0x10000;
export const DIMS = ['resources', 'board', 'damage', 'combo', 'graveyard', 'risk', 'disruption', 'flexibility'];
const down = (c) => !!(c.position & P.FACEDOWN);

/**
 * state = { view, lp: [p0, p1], winner, own (Spieler des Bots in dieser Welt), startLp: [p0, p1], next (Hauptphasen-Frage
 * danach oder null) }. ctx = { table, patterns, gyOption, mainDeck }.
 */
export function features(state, ctx) {
  const { view, lp, own } = state; const foe = 1 - own;
  const { table } = ctx;
  const token = (c) => !!(table.data.get(c.code)?.type & TYPE_TOKEN);
  const pool = (v) => v.hand.length + [...v.mz, ...v.st, v.field].filter((c) => c && !token(c)).length;
  const power = (v, guessDown) => v.mz.reduce((t, c) => {
    if (!c) return t;
    if (down(c)) return t + (guessDown ? 0.75 : 0);
    const x = c.position & P.DEFENSE ? (c.defense ?? 0) * 0.5 : (c.attack ?? 0);
    return t + Math.min(3000, Math.max(0, x)) / 2000;
  }, 0);
  const o = view[own]; const f = view[foe];
  const analysis = ctx.patterns ? analyze(ctx.patterns, ownState(view, own, { mainDeck: ctx.mainDeck, normalSummon: state.next ? state.next.summons?.length > 0 : false }), table) : [];
  const shielded = protectedCards(analysis);
  const ownMonsters = o.mz.filter((c) => c && !token(c)).length;
  const foeSet = f.st.filter((c) => c && down(c)).length;
  const distinct = state.next ? new Set(['summons', 'special_summons', 'activates', 'spell_sets', 'monster_sets'].flatMap((k) => (state.next[k] ?? []).map((c) => `${k}:${c.code}`))).size : 0;
  return {
    terminal: state.winner == null ? 0 : state.winner === own ? 1 : state.winner === foe ? -1 : 0,
    resources: pool(o) - pool(f),
    board: power(o, true) - power(f, true),
    damage: ((state.startLp[foe] - lp[foe]) - (state.startLp[own] - lp[own])) / 2000,
    combo: comboValue(analysis),
    graveyard: ctx.gyOption ? o.gy.filter((c) => ctx.gyOption(c.code) && !shielded.has(c.code)).length : 0,
    risk: Math.max(0, ownMonsters - 2) * foeSet / 2,
    disruption: o.st.filter((c) => c && down(c) && table.data.get(c.code)?.type & (TYPE_TRAP | TYPE_QUICK)).length,
    flexibility: Math.log2(1 + distinct),
    analysis
  };
}

/** Gesamtwert mit Gewichten w (Profil) und Ziel-Multiplikatoren mult (goals.js). Gibt Teile für das Protokoll zurück. */
export function score(f, w, mult = {}) {
  if (f.terminal) return { total: 100 * f.terminal, parts: { terminal: 100 * f.terminal } };
  const parts = {};
  for (const k of DIMS) parts[k] = (k === 'risk' ? -1 : 1) * (w[k] ?? 0) * (mult[k] ?? 1) * f[k];
  return { total: Object.values(parts).reduce((a, b) => a + b, 0), parts };
}
