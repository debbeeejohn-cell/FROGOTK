// Strategische Ziele. Ein Ziel ändert, wie stark die Dimensionen der Bewertung zählen (Multiplikatoren), und erklärt die Wahl.
// Mehrere Ziele gelten gleichzeitig; ihre Priorität (0..1) skaliert den Multiplikator: m = 1 + Σ priorität × (faktor − 1).
// Eingabe ist nur die Beobachtung des Bots (eigene Seite, öffentliche Gegnerseite, LP, Muster-Analyse, Lethal-Vorfilter).
// Jedes Ziel trägt: Aktivierung (wann), Priorität, Fortschritt (aus Features eines Plans), Ressourcen, Risiken, Abbruch, Alternativen.
import { P } from '../duel-core.js';

const down = (c) => !!(c.position & P.FACEDOWN);
const atkUp = (v) => v.mz.filter((c) => c && !down(c) && !(c.position & P.DEFENSE)).reduce((t, c) => t + (c.attack ?? 0), 0);

/** Lethal-Vorfilter. Nur IMPOSSIBLE_PROVEN schließt die Suche aus; die Beweisregel steht in docs/ai/COMBO_ENGINE_PROGRESS.md. */
export function lethalPrefilter(m, view, own, lp, { noBattle = false } = {}) {
  const o = view[own]; const f = view[1 - own];
  const offered = ['summons', 'special_summons', 'activates', 'spell_sets', 'monster_sets', 'pos_changes'].some((k) => m[k]?.length);
  const atk = atkUp(o);
  // Beweis: keine Aktion außer Phasenwechsel, keine Handkarte (keine Schnelleffekte aus der Hand im Kampf), und selbst
  // doppelte Angriffe aller offenen Angriffsmonster erreichen die LP nicht (oder es gibt keine Battle Phase).
  if (!offered && o.hand.length === 0 && (noBattle || !m.to_bp || 2 * atk < lp[1 - own])) return { status: 'IMPOSSIBLE_PROVEN', reason: 'keine Aktion, keine Handkarte, Angriffe reichen nicht' };
  const foeMonsters = f.mz.filter(Boolean).length;
  if (!noBattle && m.to_bp && foeMonsters === 0 && atk >= lp[1 - own]) return { status: 'POSSIBLE', reason: `direkte Angriffe ${atk} ≥ ${lp[1 - own]} LP` };
  return { status: 'UNKNOWN', reason: offered ? 'Aktionen offen, Schaden nicht beschränkt' : 'Handkarten oder Kampf offen' };
}

const GOALS = [
  { id: 'LETHAL', faktor: { damage: 3, risk: 0.5 }, abbruch: 'Vorfilter IMPOSSIBLE_PROVEN oder kein Plan gewinnt in einer Welt', alternativen: ['BREAK_BOARD', 'ESTABLISH_BOARD'],
    wann: (o) => (o.lethal.status === 'IMPOSSIBLE_PROVEN' ? 0 : o.lethal.status === 'POSSIBLE' ? 1 : o.foeLp <= 3000 ? 0.7 : o.foeLp <= o.ownAtk + 2000 ? 0.5 : 0.1),
    fortschritt: (f) => Math.max(0, Math.min(1, f.damage / 4)), ressourcen: 'Angreifer, Schadenssteigerung', risiken: 'Mirror Force, Battle Fader, Gorz, Kalut' },
  { id: 'SURVIVE', faktor: { risk: 1.5, board: 1.5, resources: 1.2 }, abbruch: 'Gegner hat keinen tödlichen Angriff mehr', alternativen: ['RECOVER'],
    wann: (o) => (o.foeAtk >= o.ownLp ? 1 : o.foeAtk >= o.ownLp / 2 ? 0.4 : 0), fortschritt: (f) => Math.max(0, Math.min(1, 0.5 + f.board / 4)), ressourcen: 'Monster in Verteidigung, Fallen', risiken: 'Durchschlagen' },
  { id: 'BREAK_BOARD', faktor: { resources: 1.3, board: 1.2 }, abbruch: 'Gegnerfeld leer', alternativen: ['GENERATE_ADVANTAGE'],
    wann: (o) => (o.foeField >= 2 && o.foeField > o.ownField ? 0.7 : o.foeField >= 1 ? 0.3 : 0), fortschritt: (f) => Math.max(0, Math.min(1, f.resources / 3 + 0.5)), ressourcen: 'Entfernung', risiken: 'Unterbrechung der Entfernung' },
  { id: 'ESTABLISH_BOARD', faktor: { board: 1.5, disruption: 1.3 }, abbruch: 'eigenes Feld steht', alternativen: ['PRESERVE_RESOURCES'],
    wann: (o) => (o.ownMonsters === 0 ? 0.8 : o.ownMonsters === 1 ? 0.3 : 0), fortschritt: (f) => Math.max(0, Math.min(1, f.board / 2)), ressourcen: 'Beschwörungen', risiken: 'Torrential Tribute, Heavy Storm' },
  { id: 'ENABLE_COMBO', faktor: { combo: 1.6 }, abbruch: 'Auszahlung verloren oder Voraussetzung nicht mehr erreichbar', alternativen: ['GENERATE_ADVANTAGE'],
    wann: (o) => Math.max(0, ...o.analysis.filter((a) => a.active && a.readiness < 1).map((a) => (a.ziel === 'ENABLE_COMBO' ? 0.5 + 0.5 * a.readiness : 0))), fortschritt: (f) => Math.min(1, f.combo / 2), ressourcen: 'Karten, die eine Voraussetzung tragen', risiken: 'Friedhofsräumung, Negierung' },
  { id: 'EXTEND_COMBO', faktor: { combo: 1.3, flexibility: 1.3 }, abbruch: 'keine Fortsetzung angeboten', alternativen: ['ESTABLISH_BOARD'],
    wann: (o) => (o.analysis.some((a) => a.active && a.readiness >= 1 && a.ziel === 'EXTEND_COMBO') ? 0.6 : 0), fortschritt: (f) => Math.min(1, f.combo / 2), ressourcen: 'Normalbeschwörung, Materialien', risiken: 'Unterbrechung mitten in der Kette' },
  { id: 'SETUP_GRAVEYARD', faktor: { combo: 1.3, graveyard: 1.5 }, abbruch: 'Friedhof geräumt', alternativen: ['ENABLE_COMBO'],
    wann: (o) => (o.analysis.some((a) => a.active && a.missing.some((r) => r.in === 'gy')) ? 0.5 : 0), fortschritt: (f) => Math.min(1, f.graveyard / 3), ressourcen: 'Abwurf, Kosten, Kampf', risiken: 'D.D. Crow, Macro Cosmos' },
  { id: 'SETUP_BANISHED', faktor: { combo: 1.2 }, abbruch: '-', alternativen: [], wann: (o) => (o.analysis.some((a) => a.active && a.missing.some((r) => r.in === 'banished')) ? 0.5 : 0),
    fortschritt: () => 0, ressourcen: 'Verbannen', risiken: '-' },
  { id: 'GENERATE_ADVANTAGE', faktor: { resources: 1.2 }, abbruch: '-', alternativen: [], wann: () => 0.3, fortschritt: (f) => Math.max(0, Math.min(1, f.resources / 3 + 0.5)), ressourcen: 'Zieh- und Suchkarten', risiken: '-' },
  { id: 'PROTECT_ENGINE', faktor: { risk: 1.5, disruption: 1.2 }, abbruch: 'keine geschützte Ressource mehr', alternativen: ['PRESERVE_RESOURCES'],
    wann: (o) => (o.protectedCount > 0 && o.foeSet >= 2 ? 0.5 : 0), fortschritt: (f) => (f.risk > 0 ? 0 : 1), ressourcen: 'Karten, die Muster tragen', risiken: 'Heavy Storm, Torrential Tribute' },
  { id: 'DISRUPT_OPPONENT', faktor: { disruption: 1.6 }, abbruch: 'Gegner ohne Ressourcen', alternativen: [], wann: (o) => (o.foeHand >= 4 || o.foeAtk >= 2500 ? 0.4 : 0), fortschritt: (f) => Math.min(1, f.disruption / 2), ressourcen: 'gesetzte Fallen', risiken: 'Heavy Storm' },
  { id: 'RECOVER', faktor: { resources: 1.3, flexibility: 1.5 }, abbruch: 'Ressourcen wieder ausgeglichen', alternativen: ['SURVIVE'], wann: (o) => (o.poolDiff <= -2 ? 0.7 : 0), fortschritt: (f) => Math.max(0, Math.min(1, f.resources / 2 + 0.5)), ressourcen: 'Friedhof, Hand', risiken: '-' },
  { id: 'PRESERVE_RESOURCES', faktor: { resources: 1.3, risk: 1.2 }, abbruch: 'Sieg in Reichweite', alternativen: ['GENERATE_ADVANTAGE'],
    wann: (o) => (o.ownHand <= 2 && o.lethal.status !== 'POSSIBLE' ? 0.5 : 0), fortschritt: (f) => Math.max(0, Math.min(1, f.resources / 2 + 0.5)), ressourcen: 'Handkarten', risiken: 'Überausdehnung' }
];
export const GOAL_IDS = GOALS.map((x) => x.id);

/** Beobachtungsgrößen für die Ziele (nur öffentliches und eigenes Wissen). */
export function observation(view, own, lp, analysis, lethal) {
  const o = view[own]; const f = view[1 - own];
  const field = (v) => [...v.mz, ...v.st, v.field].filter(Boolean).length;
  const pool = (v) => v.hand.length + field(v);
  return {
    ownLp: lp[own], foeLp: lp[1 - own], ownAtk: atkUp(o), foeAtk: atkUp(f),
    ownField: field(o), foeField: field(f), ownMonsters: o.mz.filter(Boolean).length, foeSet: f.st.filter((c) => c && down(c)).length,
    ownHand: o.hand.length, foeHand: f.hand.length, poolDiff: pool(o) - pool(f), analysis, lethal,
    protectedCount: analysis.filter((a) => a.active).reduce((t, a) => t + a.reqs.reduce((s, r) => s + (r.cards?.length ?? 0), 0), 0)
  };
}

/** Aktive Ziele mit Priorität und die daraus folgenden Multiplikatoren je Dimension. enabled = false: alle Multiplikatoren 1. */
export function activeGoals(obs, { enabled = true } = {}) {
  const goals = GOALS.map((x) => ({ id: x.id, priority: Math.max(0, Math.min(1, x.wann(obs))), faktor: x.faktor, ressourcen: x.ressourcen, risiken: x.risiken, abbruch: x.abbruch, alternativen: x.alternativen, fortschritt: x.fortschritt }))
    .filter((x) => x.priority > 0).sort((a, b) => b.priority - a.priority);
  const mult = {};
  if (enabled) for (const x of goals) for (const [k, v] of Object.entries(x.faktor)) mult[k] = (mult[k] ?? 1) + x.priority * (v - 1);
  return { goals, mult };
}
