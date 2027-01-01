// Bot Duel, reine Hilfen ohne DOM (testbar in Node): was die Engine anbietet, als Aktionen je Karte, Phasenmenü, Zonenzahlen, Summenregel.
// js/duel.js zeichnet damit das Brett und die Menüs; die Engine bleibt die einzige Regel-Quelle.
import { M, R, IDLE, BATTLE, L, P } from './duel-core.js';
import { STRIKES } from './duel-effects.js';

export const key = (c) => `${c.controller}:${c.location}:${c.sequence}`;

/** Kurznamen der Phasen für die Anzeige. Der Schadensschritt und die Kampfschritte zählen zur Battle Phase. */
export const PHASE_SHORT = { 1: 'DP', 2: 'SP', 4: 'MP1', 8: 'BP', 16: 'BP', 32: 'BP', 64: 'BP', 128: 'BP', 256: 'MP2', 512: 'EP' };
const PHASE_MENU = [['DP', 'Draw Phase'], ['SP', 'Standby Phase'], ['MP1', 'Main Phase 1'], ['BP', 'Battle Phase'], ['MP2', 'Main Phase 2'], ['EP', 'End Phase']];

/** Aktionen, die die Engine im offenen Spielzustand anbietet, je Karte (Schlüssel controller:location:sequence). */
export function actionsByCard(p, table) {
  const map = new Map();
  const push = (c, label, response) => { if (!map.has(key(c))) map.set(key(c), []); map.get(key(c)).push({ label, response }); };
  const effect = (c) => { const t = table.text(c.description); return t && !t.startsWith('Effekt von') ? `Aktivieren: ${t}` : 'Aktivieren'; };
  if (p?.type === M.SELECT_IDLECMD) {
    [['summons', IDLE.SELECT_SUMMON, 'Normalbeschwören'], ['special_summons', IDLE.SELECT_SPECIAL_SUMMON, 'Spezialbeschwören'],
      ['pos_changes', IDLE.SELECT_POS_CHANGE, 'Position ändern'], ['monster_sets', IDLE.SELECT_MONSTER_SET, 'Monster setzen'],
      ['spell_sets', IDLE.SELECT_SPELL_SET, 'Setzen'], ['activates', IDLE.SELECT_ACTIVATE, null]]
      .forEach(([field, action, label]) => p[field].forEach((c, index) => push(c, label ?? effect(c), { type: R.SELECT_IDLECMD, action, index })));
  }
  if (p?.type === M.SELECT_BATTLECMD) {
    p.attacks.forEach((c, index) => push(c, 'Angreifen', { type: R.SELECT_BATTLECMD, action: BATTLE.SELECT_BATTLE, index }));
    p.chains.forEach((c, index) => push(c, effect(c), { type: R.SELECT_BATTLECMD, action: BATTLE.SELECT_CHAIN, index }));
  }
  return map;
}

/** Phasenwechsel, die die Engine gerade anbietet: Battle Phase, Main Phase 2, Zug beenden. */
export function phaseButtons(p) {
  const b = (label, response, primary) => ({ label, response, primary });
  if (p?.type === M.SELECT_IDLECMD) return [p.to_bp && b('Battle Phase', { type: R.SELECT_IDLECMD, action: IDLE.TO_BP, index: null }), p.to_ep && b('Zug beenden', { type: R.SELECT_IDLECMD, action: IDLE.TO_EP, index: null }, true)].filter(Boolean);
  if (p?.type === M.SELECT_BATTLECMD) return [p.to_m2 && b('Main Phase 2', { type: R.SELECT_BATTLECMD, action: BATTLE.TO_M2, index: null }), p.to_ep && b('Zug beenden', { type: R.SELECT_BATTLECMD, action: BATTLE.TO_EP, index: null }, true)].filter(Boolean);
  return [];
}

/**
 * Menü aller sechs Phasen. `response` gibt es nur für das, was die Engine anbietet (Battle Phase, Main Phase 2, End Phase);
 * der Rest ist angezeigt, aber nicht wählbar. `current` markiert die laufende Phase.
 */
export function phaseMenu(p, phase) {
  const go = Object.fromEntries(phaseButtons(p).map((b) => [b.label, b.response]));
  const response = { BP: go['Battle Phase'], MP2: go['Main Phase 2'], EP: go['Zug beenden'] };
  return PHASE_MENU.map(([id, label]) => ({ id, label, current: PHASE_SHORT[phase] === id, response: response[id] ?? null }));
}

/**
 * Worauf eine Kettenfrage reagiert, als Satz aus den letzten Ereignissen: { text, name } (name = die Karte, um die es geht, oder null).
 * s: { events, chainEnded, active: 'me'|'bot', target(at) -> Name des angegriffenen Monsters oder null, wenn es verdeckt ist }
 */
export function chainReason({ events, chainEnded, active, target }) {
  const who = (e) => (e.side === 'me' ? 'Du' : 'Bot');
  const verb = (e, me, bot) => `${who(e)} ${e.side === 'me' ? me : bot}`;
  let phase = null;
  for (let i = events.length - 1; i >= 0; i -= 1) {
    const e = events[i];
    if (e.type === 'summon') return { name: e.name, text: `${verb(e, 'beschwörst', 'beschwört')} ${e.name} (${e.atk} ATK)${{ special: ' als Spezialbeschwörung', flip: ' als Flippbeschwörung' }[e.kind] ?? ''}` };
    if (e.type === 'chain') return { name: e.name, text: chainEnded ? `Nach dem Effekt von ${e.name}` : `${verb(e, 'aktivierst', 'aktiviert')} ${e.name}${e.link > 1 ? ` (Kettenglied ${e.link})` : ''}` };
    if (e.type === 'set') return { name: null, text: `${verb(e, 'setzt', 'setzt')} eine Karte` };
    if (e.type === 'attack') {
      const from = { side: e.from.side }; const mine = e.from.side === 'me';
      return { name: e.name, text: e.to ? `${verb(from, 'greifst', 'greift')} mit ${e.name} ${target(e.to) ?? 'ein verdecktes Monster'} an` : `${verb(from, 'greifst', 'greift')} ${mine ? 'den Bot' : 'dich'} direkt mit ${e.name} an` };
    }
    // Battle Phase und Damage Step: steht davor ein Angriff, geht es um ihn.
    if (e.type === 'phase') { phase ??= e.phase; if (!['Battle Phase', 'Damage Step'].includes(e.phase)) break; }
    if (e.type === 'turn') break;
  }
  return { name: null, text: phase ? `${phase} ${active === 'me' ? 'in deinem Zug' : 'im Zug des Bots'}` : active === 'me' ? 'Dein Zug' : 'Zug des Bots' };
}

/** Zahlen für die Beschriftungen DECK n / EXTRA n / FH n / VERB. n eines Spielers (aus g.view()[p]). */
export const zoneCounts = (v) => ({ deck: v.deck, extra: v.extra.length, gy: v.gy.length, banished: v.banished.length });

/**
 * Stufensummen (z. B. Machina Fortress): genau das Ziel, oder (select_max = 1) mindestens das Ziel, wobei jede gewählte Karte gebraucht wird.
 * Es zählt der erste Wert der Karte; amount >>> 16 wäre eine alternative Stufe.
 */
export function sumState(p, picked) {
  const lvl = (c) => c.amount & 0xffff;
  const target = p.amount & 0xffff;
  const parts = [...picked].map((i) => lvl(p.selects[i]));
  const total = p.selects_must.reduce((t, c) => t + lvl(c), 0) + parts.reduce((t, n) => t + n, 0);
  const ok = p.select_max ? total >= target && parts.every((n) => total - n < target) : total === target;
  return { total, ok };
}

/** Banner-Texte der Phasen (wie im Godot-Client). Der Schadensschritt hat keinen und bleibt stumm. */
export const PHASE_BANNER = { 'Draw Phase': 'Draw-Phase', 'Standby Phase': 'Standby-Phase', 'Main Phase 1': 'Main-Phase 1', 'Battle Phase': 'Battle-Phase', 'Main Phase 2': 'Main-Phase 2', 'End Phase': 'End-Phase' };

/**
 * Aus neuen Ereignissen (g.events.slice(vorher)) die Schritte für die Animation, in der Reihenfolge der Engine:
 *   banner  Phasenwechsel (nie zweimal dieselbe Phase hintereinander, wie in Godot; der Schadensschritt bleibt stumm)
 *   fly     eine Karte wechselt die Zone (Beschwören, Setzen, Friedhof, Hand, Suchen …): move
 *   draw    Karten ziehen (nur die Anzahl, die Karten stehen schon in der Hand)
 *   show    Beschwörung eines offenen Monsters: Vollbild mit Wappen
 *   chain   Effekt-Aktivierung mit Kettennummer
 *   attack  Angriff auf ein Monster (to) oder direkt (null)
 *   strike  Karten, die eine Karte mit eigener Inszenierung (STRIKES) vom Feld nimmt: alle zusammen in einem Schritt
 *   lp      LP-Änderung
 * `lastPhase` ist der zuletzt gezeigte Banner-Text; das Ergebnis liefert den neuen.
 */
export function animationSteps(events, lastPhase = '') {
  const steps = [];
  let last = lastPhase;
  for (const e of events) {
    if (e.type === 'phase') {
      const text = PHASE_BANNER[e.phase];
      if (text && text !== last) { steps.push({ kind: 'banner', text }); last = text; }
    } else if (e.type === 'damage' || e.type === 'pay' || e.type === 'heal') {
      steps.push({ kind: 'lp', change: e.type, side: e.side, amount: e.amount, lp: e.lp });
    } else if (e.type === 'move' && STRIKES[e.by]) {
      const card = { name: e.name, from: e.from };
      if (steps.at(-1)?.by === e.by) steps.at(-1).cards.push(card);
      else steps.push({ kind: 'strike', by: e.by, source: e.source, cards: [card] });
    } else if (e.type === 'move') steps.push({ kind: 'fly', name: e.name, from: e.from, to: e.to, ...(e.destroyed ? { destroyed: true } : {}) });
    else if (e.type === 'draw') steps.push({ kind: 'draw', side: e.side, count: e.count });
    else if (e.type === 'summon' && !e.down) steps.push({ kind: 'show', name: e.name, atk: e.atk, def: e.def, pos: e.pos, side: e.side, zone: e.zone, index: e.index });
    else if (e.type === 'chain') steps.push({ kind: 'chain', name: e.name, link: e.link, side: e.side, zone: e.zone, index: e.index });
    else if (e.type === 'attack') steps.push({ kind: 'attack', name: e.name, from: e.from, to: e.to });
  }
  return { steps, lastPhase: last };
}

/**
 * Eine Antwort als Abfolge von Abschnitten, je einer pro Entscheidung des Bots: `start` ist das echte Brett vor dem Abschnitt,
 * `end` das danach, `steps` die Animation dazwischen. So zeigt die Oberfläche eine Bot-Runde Aktion für Aktion, statt sofort den
 * Endstand mit Animationen darüber. `frames` sind die Zwischenstände aus g.frames (opts.frames), `start`/`end` das Brett vor und
 * nach der Antwort, `n0` die Zahl der Ereignisse davor. Abschnitte ohne sichtbaren Schritt entfallen; Banner werden nie doppelt gezeigt.
 */
export function animationPlan(events, frames, n0, start, end, lastPhase = '') {
  const marks = [{ n: n0, snap: start }, ...frames.filter((f) => f.n > n0).map((f) => ({ n: f.n, snap: f })), { n: events.length, snap: end }];
  const segments = [];
  let last = lastPhase;
  for (let i = 0; i + 1 < marks.length; i += 1) {
    const part = animationSteps(events.slice(marks[i].n, marks[i + 1].n), last);
    last = part.lastPhase;
    if (part.steps.length) segments.push({ start: marks[i].snap, end: marks[i + 1].snap, steps: part.steps });
  }
  return { segments, lastPhase: last };
}

/**
 * Schlüssel des Elements (data-z im Feld) zu einem Ort aus einem Ereignis ({ side, zone, index }), oder null (z. B. Material).
 * Plätze: Spieler:Ort:Platz (wie data-key), Stapel: Spieler:deck|extra|gy|banished. me/bot sind die Spielerindizes der Partie.
 */
export function zoneKey(at, me, bot) {
  if (!at) return null;
  const p = at.side === 'me' ? me : bot;
  const place = { mz: L.MZONE, st: L.SZONE, hand: L.HAND }[at.zone];
  if (place) return `${p}:${place}:${at.index}`;
  if (at.zone === 'field') return `${p}:${L.SZONE}:5`;
  return ['deck', 'extra', 'gy', 'banished'].includes(at.zone) ? `${p}:${at.zone}` : null;
}

/**
 * ATK auf meinem Feld (mz aus g.view()): die Summe der offenen Monster in Angriffsposition, nur sie können angreifen.
 * Offene Monster in Verteidigung stehen getrennt, verdeckte zählen nicht (ihr Wert ist öffentlich unbekannt).
 */
export function atkTotal(mz) {
  const open = mz.filter((c) => c && !(c.position & P.FACEDOWN));
  const sum = (list) => list.reduce((total, c) => total + c.attack, 0);
  const attackers = open.filter((c) => !(c.position & P.DEFENSE));
  return { attack: sum(attackers), monsters: attackers.length, defense: sum(open.filter((c) => c.position & P.DEFENSE)) };
}

/** Füllstand des LP-Kreises: Anteil von 8000 (oben gedeckelt) und Farbton stufenlos rot (0) → gelb (60) → grün (120). */
export function lpRing(lp) {
  const ratio = Math.max(0, Math.min(1, lp / 8000));
  return { ratio, hue: Math.round(ratio * 120) };
}
