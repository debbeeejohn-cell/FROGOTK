// Bot-Entscheidungen: wählt unter den legalen Aktionen, die die Engine anbietet. Die Regeln bestimmt die Engine.
// Phase 1 des Entscheidungsmoduls: die bisherige Heuristik, unverändert, nur an einen eigenen Ort verschoben.
import { OcgLocation as L, OcgPosition as P, OcgMessageType as M, OcgResponseType as R, SelectIdleCMDAction as IDLE, SelectBattleCMDAction as BATTLE } from '../vendor/ocgcore/index.js';

const ZONES = 5;
const FACEDOWN_GUESS = 1500; // the bot must not peek at my face-down monsters
const TYPE_SPELL = 2; const TYPE_TRAP = 4; const TYPE_CONTINUOUS = 0x20000; const TYPE_FIELD = 0x80000;
const MAX_BACKROW = 3; // do not overcommit into Heavy Storm
const MAX_BOARD_INTO_BACKROW = 3; // ... or into Mirror Force / Torrential Tribute when I have 2+ set cards
const MAX_ACTIONS_PER_TURN = 15; // stops effect loops (e.g. Swap Frog bouncing itself forever)
// Zauber aus der Hand, die der Bot spielt, je mit der Lage, die sie brauchen (foe = meine Seite, wie der Bot sie sieht;
// x = eigene Sicht: Hand, Friedhof, Feld als Kartendaten, summonable = eine lohnende Normalbeschwörung ist angeboten).
const ATTR_WATER = 0x2; const RACE_MACHINE = 0x20n; const TYPE_MONSTER = 1; const TYPE_GEMINI = 0x800;
const monsters = (list) => list.filter((d) => d.type & TYPE_MONSTER);
const SPELL_WHEN = {
  // Allure immer: die Sperre „nur mit zweitem FINSTERNIS-Monster“ kostete Blackwing Siege (Messung Phase 2, docs/ai/deck-indicators.md).
  'Allure of Darkness': () => true,
  'Pot of Avarice': () => true,
  'Mystical Space Typhoon': (own, foe) => foe.backrow > 0,
  'Heavy Storm': (own, foe) => foe.backrow >= 2 && foe.backrow > own.backrow,
  'Giant Trunade': (own, foe) => foe.backrow >= 2 && own.backrow === 0,
  'Brain Control': (own, foe) => foe.faceUp > 0,
  'Mark of the Rose': (own, foe) => foe.faceUp > 0,
  'Mind Control': (own, foe) => foe.faceUp > 0,
  'Foolish Burial': () => true,
  'One for One': () => true,
  'Gold Sarcophagus': () => true,
  'Reinforcement of the Army': () => true,
  'Moray of Greed': () => true,
  'Salvage': (own, foe, x) => monsters(x.gy).filter((d) => d.attribute & ATTR_WATER && d.attack <= 1500).length >= 2,
  // Hidden Armory verbietet die Normalbeschwörung in diesem Zug: nur, wenn keine lohnende angeboten ist.
  'Hidden Armory': (own, foe, x) => !x.summonable,
  // Chimeratech Overdragon: Cyber Dragon plus weitere Maschinen aus Feld und Friedhof, ab 3 Material (2400 ATK).
  'Overload Fusion': (own, foe, x) => {
    const pool = monsters([...x.gy, ...x.field]);
    return pool.some((d) => d.code === CYBER_DRAGON) && pool.filter((d) => d.race & RACE_MACHINE).length >= 3;
  },
  'Supervise': (own, foe, x) => x.faceUpField.some((d) => d.type & TYPE_GEMINI),
  // D.D.R.: ein eigenes verbanntes Monster (meist der Lonefire aus Gold Sarcophagus) und eine zweite Handkarte zum Abwerfen.
  'D.D.R. - Different Dimension Reincarnation': (own, foe, x) => EXTENDERS.on && monsters(x.banished).length > 0 && x.hand.length >= 2
};
// Extender-Wahl (Leope, 18.12.2026): Gold Sarcophagus holt, was gerade gebraucht wird; Super Solar Nutrient tributet Token/Nettles
// und holt Lonefire; D.D.R. wirft eine unwichtige Karte ab und holt Lonefire zurück. Schalter für die Messung (combo-eval --what extenders).
export const EXTENDERS = { on: true };
// Video (Marcus, Gigavise): Hidden Armory nimmt Supervise nur, solange keines in Hand oder auf dem Feld ist, sonst Mark of the Rose,
// damit Power Tool Dragon im Deck noch Supervise zum Zeigen hat; Power Tool zeigt möglichst viele Supervise (GV4, 2 von 3 = 66 %).
export const VIDEO = { supervise: true };
const KEEP = new Set(['Supervise', 'Lonefire Blossom', 'Gigaplant', 'Miracle Fertilizer', 'Super Solar Nutrient', 'Gold Sarcophagus',
  'D.D.R. - Different Dimension Reincarnation', 'Copy Plant', 'Mark of the Rose']);
/** Index der ersten Karte aus names (Reihenfolge = Vorrang), sonst -1. */
const firstOf = (selects, table, names) => { for (const n of names) { const k = selects.findIndex((c) => table.name(c.code) === n); if (k >= 0) return k; } return -1; };
function extenderPick(m, table, g, mine, theirs) {
  const src = g.chainBy === g.bot && g.chainCode ? table.name(g.chainCode) : g.botUsing;
  const names = (list) => list.filter(Boolean).map((c) => table.name(c.code));
  const hand = names(mine.hand); const foeBackrow = theirs.st.filter(Boolean).length + (theirs.field ? 1 : 0);
  const at = (loc) => m.selects.every((c) => c.location === loc && c.controller === g.bot);
  let k = -1;
  if (src === 'Gold Sarcophagus' && at(L.DECK)) {
    const ddrLine = hand.includes('D.D.R. - Different Dimension Reincarnation') && !names(mine.banished).includes('Lonefire Blossom');
    const order = ddrLine ? ['Lonefire Blossom'] : [];
    if (foeBackrow >= 2) order.push('Heavy Storm', 'Giant Trunade');
    if (!hand.includes('Lonefire Blossom')) order.push('Lonefire Blossom');
    order.push('Miracle Fertilizer', 'Supervise', 'Lonefire Blossom');
    k = firstOf(m.selects, table, order);
  } else if (VIDEO.supervise && (src === 'Hidden Armory' || src === 'Power Tool Dragon')) {
    const svFirst = src === 'Power Tool Dragon' || ![...hand, ...names(mine.st)].includes('Supervise');
    const order = svFirst ? ['Supervise', 'Mark of the Rose'] : ['Mark of the Rose', '', 'Supervise']; // '' = andere Ausrüstung
    const rank = (c) => { const r = order.indexOf(table.name(c.code)); return (r < 0 ? 1.5 : r) - (c.location === L.GRAVE ? 0.1 : 0); }; // Friedhof zuerst: Deck-Supervise bleiben
    const best = m.selects.map((c, i) => ({ i, r: rank(c) })).sort((a, b) => a.r - b.r).slice(0, Math.max(m.min, 1)).map((x) => x.i);
    return { type: R.SELECT_CARD, indicies: best.sort((a, b) => a - b) };
  } else if (src === 'Super Solar Nutrient') {
    if (at(L.MZONE)) k = firstOf(m.selects, table, ['Fluff Token', 'Nettles', 'Copy Plant']);
    else k = firstOf(m.selects, table, ['Lonefire Blossom', 'Dandylion', 'Gigaplant']);
  } else if (src === 'D.D.R. - Different Dimension Reincarnation') {
    if (at(L.HAND)) k = m.selects.findIndex((c) => !KEEP.has(table.name(c.code)));
    else if (at(L.REMOVED)) k = firstOf(m.selects, table, ['Lonefire Blossom', 'Gigaplant']);
  }
  return k >= 0 ? { type: R.SELECT_CARD, indicies: [k] } : undefined;
}
const CYBER_DRAGON = 70095154;
// Karten, die der Bot nur in einer lohnenden Lage ankettet (foe = meine Seite, g = Spiel). Alles andere kettet er wie bisher an.
// Icarus Attack ist eine Reaktion, keine Beschwörungsstrafe: Sie zerstört 2 Karten und kommt nur, wenn beide Ziele meine
// Karten sein können, mindestens eines davon etwas wert ist (offenes Monster ab 1500 ATK oder eine Zauber-/Fallenkarte)
// und ich gerade etwas aktiviert (Kette) oder angegriffen habe.
// ponytail: g.attackBy gilt bis zum Ende der Battle Phase, nicht nur im Fenster der Angriffserklärung.
export const CHAIN_WHEN = {
  'Icarus Attack': (own, foe, g) => foe.cards >= 2 && foe.strong + foe.backrow >= 1 && (g.chainBy === g.me || g.attackBy === g.me)
};
const STRONG_ATK = 1500;
// Tribut-Kosten einer Normalbeschwörung ab Stufe 5: Stufe 5–6 ein Tribut, ab 7 zwei, billigste eigene Monster zuerst (ATK).
// Karte schon auf dem Feld (Gemini wie Gigaplant) oder weniger eigene Monster als nötig (Sirocco ohne Tribut): kostet nichts.
export function tributeCost(c, level, mine) {
  const need = level >= 7 ? 2 : 1; const own = mine.mz.filter(Boolean).map((x) => x.attack ?? 0).sort((a, b) => a - b);
  return c.location === L.MZONE || own.length < need ? 0 : own.slice(0, need).reduce((a, b) => a + b, 0);
}

// Phase 3: Bewertung der Hauptphase. Die Gewichte sind so gewählt, dass die Kategorie-Reihenfolge der bisherigen
// Heuristik (Zauber, Beschwörung, Spezialbeschwörung, Effekt, Falle, Battle Phase) gilt. Die Bewertung entscheidet
// nur innerhalb einer Kategorie, z. B. welche Spezialbeschwörung. Ein Abstand von 1000 zwischen den Kategorien ist
// größer als jeder Wert innerhalb einer Kategorie (ATK-Anteil höchstens 0,1 * 2800 = 280).
export const WEIGHTS = {
  board: 0.1, damage: 0.1, hand: 10, risk: 10,
  kind: { spell: 4000, summon: 3000, special: 2000, effect: 1000, set: 500, phase: 0 }
};

export function score(cat, f, w = WEIGHTS) {
  return w.kind[cat] + w.board * f.boardGain + w.damage * f.damage - w.hand * f.handCost - w.risk * f.risk;
}

// Softmax-Auswahl: mit Temperatur 0 ist es immer die beste Aktion. Phase 4 setzt die Temperatur je Profil.
export function pickSoftmax(scored, temperature, rand = Math.random) {
  if (temperature <= 0 || scored.length === 1) return scored.reduce((a, b) => (b.score > a.score ? b : a));
  const top = Math.max(...scored.map((x) => x.score));
  const weights = scored.map((x) => Math.exp((x.score - top) / temperature));
  let r = rand() * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < scored.length; i += 1) {
    r -= weights[i];
    if (r <= 0) return scored[i];
  }
  return scored[scored.length - 1];
}

function logBattle(g, entry) {
  (g.botLog ??= []).push(entry);
}

// Wert einer Karte auf dem Gegnerfeld als Ziel: Spielstein 0, offenes Monster ATK, verdeckt geschätzt (nicht spicken).
const TYPE_TOKEN = 0x4000;
const targetValue = (c, view, data) => {
  const card = c.location === L.MZONE ? view.mz[c.sequence] : c.location === L.SZONE ? view.st[c.sequence] ?? view.field : null;
  if (!card) return 0;
  if (c.location !== L.MZONE) return card.position & P.FACEDOWN ? 1000 : 1200;
  return card.position & P.FACEDOWN ? FACEDOWN_GUESS : data(card)?.type & TYPE_TOKEN ? 0 : card.attack;
};

const act = (action, index) => ({ type: R.SELECT_IDLECMD, action, index });
const sideOf = (v) => ({
  cards: [...v.mz, ...v.st, v.field].filter(Boolean).length, backrow: v.st.filter(Boolean).length,
  faceUp: v.mz.filter((c) => c && !(c.position & P.FACEDOWN)).length,
  strong: v.mz.filter((c) => c && !(c.position & P.FACEDOWN) && c.attack >= STRONG_ATK).length
});

// Alle Hauptphasen-Aktionen, die die bisherigen Regeln zulassen, mit Score, beste zuerst. Bei Gleichstand gewinnt die früher genannte.
export function mainCandidates(m, table, g, mine = g.view()[g.bot], theirs = g.view()[g.me]) {
  const data = (c) => table.data.get(c.code);
  const own = sideOf(mine); const foe = sideOf(theirs);
  const feats = features(m, table, g, g.bot);
  const f = (kind, index) => feats.find((x) => x.kind === kind && x.index === index) ?? {};
  const cands = [];
  const datas = (list) => list.filter(Boolean).map(data).filter(Boolean);
  const summonCost = (c) => { const d = data(c); return !d ? null : d.level <= 4 ? 0 : d.attack > tributeCost(c, d.level, mine) ? tributeCost(c, d.level, mine) : null; };
  const x = { hand: datas(mine.hand), gy: datas(mine.gy), banished: datas(mine.banished), field: datas(mine.mz), faceUpField: datas(mine.mz.filter((c) => c && !(c.position & P.FACEDOWN))),
    summonable: m.summons.some((c) => summonCost(c) != null) };
  const add = (cat, kind, index, response, cost = 0) => cands.push({ response, score: score(cat, f(kind, index)) - WEIGHTS.board * cost });
  m.activates.forEach((c, i) => {
    const spell = c.location === L.HAND && data(c)?.type & TYPE_SPELL;
    if (spell && (data(c).type & (TYPE_CONTINUOUS | TYPE_FIELD) || SPELL_WHEN[table.name(c.code)]?.(own, foe, x))) add('spell', 'activates', i, act(IDLE.SELECT_ACTIVATE, i));
  });
  m.summons.forEach((c, i) => { const cost = summonCost(c); if (cost != null) add('summon', 'summons', i, act(IDLE.SELECT_SUMMON, i), cost); });
  if (mine.mz.filter(Boolean).length < (foe.backrow >= 2 ? MAX_BOARD_INTO_BACKROW : ZONES)) {
    m.special_summons.forEach((c, i) => add('special', 'special_summons', i, act(IDLE.SELECT_SPECIAL_SUMMON, i)));
  }
  // Effekte von Monstern und von offenen Karten der Zauberzone (Miracle Fertilizer). Friedhofseffekte (Fishborg Blaster,
  // Plaguespreader) brachten in der Messung nichts (Frosch 8:14 Paare, Abwurf = erste Handkarte) und bleiben aus.
  const faceUpST = (c) => c.location === L.SZONE && (mine.st[c.sequence] ?? mine.field) && !((mine.st[c.sequence] ?? mine.field).position & P.FACEDOWN);
  m.activates.forEach((c, i) => { if (c.location === L.MZONE || faceUpST(c)) add('effect', 'activates', i, act(IDLE.SELECT_ACTIVATE, i)); });
  if (own.backrow < MAX_BACKROW) {
    m.spell_sets.forEach((c, i) => { if (data(c)?.type & TYPE_TRAP) add('set', 'spell_sets', i, act(IDLE.SELECT_SPELL_SET, i)); });
  }
  if (m.to_bp) add('phase', 'to_bp', null, act(IDLE.TO_BP, null));
  return cands.map((c, i) => ({ ...c, i })).sort((a, b) => b.score - a.score || a.i - b.i); // beste zuerst
}

/**
 * Simple active bot (rules of thumb, no look-ahead). Returns undefined when it has nothing to do,
 * then botAnswer passes. Its Main Phase, in this order (Blackwing-style tempo, works for any deck):
 *   1. activate Continuous/Field Spells and the Normal Spells in SPELL_WHEN (Black Whirlwind first),
 *   2. Normal Summon the strongest Level 4 or lower monster (triggers Whirlwind),
 *   3. Special Summon whatever the engine offers (Bora, Gale, Dark Armed Dragon, Synchros),
 *   4. use monster effects on the field (Gale, Dark Armed Dragon), 5. set traps, 6. attack.
 * Attack order is always lowest ATK first, so an opposing Gorz gets the smallest token.
 * Level 5+ Normal Summons only when the monster is worth more ATK than its cheapest tributes (tributeCost).
 * ponytail: no per-deck combo plans; add a plan table per deck when needed.
 */
export function botPlay(m, table, g) {
  const view = g.view(); const mine = view[g.bot]; const theirs = view[g.me];
  const foes = theirs.mz.filter(Boolean);
  const data = (c) => table.data.get(c.code);
  if (m.type === M.SELECT_IDLECMD && (g.botActs = (g.botActs ?? 0) + 1) <= MAX_ACTIONS_PER_TURN) {
    const best = mainCandidates(m, table, g, mine, theirs)[0];
    g.botUsing = best?.response.action === IDLE.SELECT_ACTIVATE ? table.name(m.activates[best.response.index].code) : null;
    if (best) return best.response;
  }
  if (m.type === M.SELECT_CHAIN && !m.forced) {
    // Zündeffekte aus Hand und Friedhof nutzt der Bot im Fenster nach einer Beschwörung nicht (wie in mainCandidates).
    // Erste Karte, deren Bedingung passt. Passt die vorderste, entscheidet botAnswer wie bisher (nie auf die eigene Kette).
    const fits = m.selects.findIndex((c) => CHAIN_WHEN[table.name(c.code)]?.(sideOf(mine), sideOf(theirs), g) ?? !(c.ignition && c.location !== L.MZONE));
    if (fits !== 0) return { type: R.SELECT_CHAIN, index: fits > 0 && g.chainBy !== g.bot ? fits : null };
  }
  const value = (c) => (c.position & P.FACEDOWN ? FACEDOWN_GUESS : c.position & P.DEFENSE ? c.defense : c.attack);
  // Angriffskontext gilt bis zur nächsten Phasenfrage, auch für eine zweite Zielwahl nach einem Replay (Battle Fader, Scapegoat).
  if (m.type === M.SELECT_BATTLECMD || m.type === M.SELECT_IDLECMD) g.botAtk = null;
  if (m.type === M.SELECT_BATTLECMD) {
    const weakest = Math.min(...foes.map(value));
    const weakestCard = foes.reduce((x, y) => (value(y) < value(x) ? y : x), foes[0] ?? {});
    const next = m.attacks.map((c, index) => ({ index, atk: mine.mz[c.sequence]?.attack ?? 0, direct: c.can_direct }))
      .filter((a) => a.direct || a.atk > weakest).sort((a, b) => a.atk - b.atk)[0];
    // Protokoll (ändert nichts): was der Bot hatte, welches Ziel er als schwächstes sah, und was er tat.
    logBattle(g, {
      turn: g.turn,
      attackers: m.attacks.map((c) => ({ atk: mine.mz[c.sequence]?.attack ?? 0, direct: !!c.can_direct })),
      weakest: foes.length ? { value: weakest, faceDown: !!(weakestCard.position & P.FACEDOWN) } : null,
      chosen: next ? { atk: next.atk, direct: !!next.direct } : null
    });
    if (next) { g.botAtk = next.atk; return { type: R.SELECT_BATTLECMD, action: BATTLE.SELECT_BATTLE, index: next.index }; }
  }
  if (m.type === M.SELECT_TRIBUTE) {
    // Billigste eigene Monster zuerst (wie tributeCost).
    const atk = (c) => (c.controller === g.bot && c.location === L.MZONE ? mine.mz[c.sequence]?.attack ?? 0 : Infinity);
    const order = m.selects.map((c, index) => ({ index, v: atk(c) })).sort((a, b) => a.v - b.v);
    return { type: R.SELECT_TRIBUTE, indicies: order.slice(0, Math.min(Math.max(m.min, 1), m.selects.length)).map((x) => x.index) };
  }
  if (m.type === M.SELECT_CARD && EXTENDERS.on) { const pick = extenderPick(m, table, g, mine, theirs); if (pick) return pick; }
  if (m.type === M.SELECT_CARD) {
    const count = Math.min(Math.max(m.min, 1), m.selects.length);
    // Attack target: the strongest monster this attacker still beats.
    if (g.botAtk != null && m.selects.every((c) => c.controller === g.me && c.location === L.MZONE)) {
      const atk = g.botAtk;
      const beat = m.selects.map((c, index) => ({ index, v: value(theirs.mz[c.sequence]) })).filter((t) => t.v < atk).sort((a, b) => b.v - a.v)[0];
      // Kein schlagbares Ziel: wie bisher botAnswer (erste Karte), nicht die Wertwahl unten (die nähme das stärkste Monster).
      return beat ? { type: R.SELECT_CARD, indicies: [beat.index] } : undefined;
    }
    // Nur Gegnerkarten auf dem Feld nach eigener Aktivierung (Brain Control, Mark of the Rose, Brionac): die wertvollsten zuerst.
    if (m.selects.every((c) => c.controller === g.me && c.location & (L.MZONE | L.SZONE))) {
      const order = m.selects.map((c, index) => ({ index, v: targetValue(c, theirs, data) })).sort((a, b) => b.v - a.v);
      return { type: R.SELECT_CARD, indicies: order.slice(0, count).map((t) => t.index).sort((a, b) => a - b) };
    }
    // A choice across both fields is removal (Icarus Attack, Dark Armed Dragon): hit my cards, not its own.
    const sides = new Set(m.selects.map((c) => c.controller));
    if (sides.size === 2) {
      const order = m.selects.map((c, index) => ({ index, own: c.controller === g.bot })).sort((a, b) => a.own - b.own);
      return { type: R.SELECT_CARD, indicies: order.slice(0, count).map((x) => x.index).sort((a, b) => a - b) };
    }
  }
  return undefined;
}

/**
 * Phase 2: Merkmale jeder legalen Aktion aus Sicht von `side`. Die Funktion verändert den Zustand nicht und
 * entscheidet nichts. Sie wird protokolliert, damit Phase 3 (Bewertung) später darauf aufbauen kann.
 * boardGain: ATK, die das Feld dazugewinnt. handCost: Karten, die die Hand verlassen. damage: erwarteter Schaden.
 * risk: verdeckte Karten des Gegners, die auf die Aktion antworten könnten (nur die Anzahl ist öffentlich).
 * Gegnerische verdeckte Monster zählen mit FACEDOWN_GUESS, nicht mit ihren echten Werten.
 */
export function features(m, table, g, side = g.bot) {
  const view = g.view();
  const own = view[side]; const foe = view[1 - side];
  const data = (c) => table.data.get(c.code);
  const hand = (c) => (c.location === L.HAND ? 1 : 0);
  const risk = foe.st.filter((c) => c && c.position & P.FACEDOWN).length;
  const valueOf = (c) => (c.position & P.FACEDOWN ? FACEDOWN_GUESS : c.position & P.DEFENSE ? c.defense : c.attack);
  const foeTop = Math.max(0, ...foe.mz.filter(Boolean).map(valueOf));
  const out = [];
  const add = (kind, index, f) => out.push({ kind, index, boardGain: 0, handCost: 0, damage: 0, risk: 0, ...f });
  if (m.type === M.SELECT_IDLECMD) {
    for (const field of ['summons', 'special_summons']) {
      m[field].forEach((c, i) => add(field, i, { boardGain: data(c)?.attack ?? 0, handCost: hand(c), risk }));
    }
    m.monster_sets.forEach((c, i) => add('monster_sets', i, { boardGain: data(c)?.defense ?? 0, handCost: hand(c) }));
    m.spell_sets.forEach((c, i) => add('spell_sets', i, { handCost: hand(c) }));
    m.activates.forEach((c, i) => add('activates', i, { handCost: hand(c), risk }));
    if (m.to_bp) add('to_bp', null, {});
    if (m.to_ep) add('to_ep', null, {});
  } else if (m.type === M.SELECT_BATTLECMD) {
    m.attacks.forEach((c, i) => {
      const atk = own.mz[c.sequence]?.attack ?? 0;
      add('attacks', i, { damage: c.can_direct ? atk : Math.max(0, atk - foeTop), risk });
    });
    m.chains.forEach((c, i) => add('chains', i, { handCost: hand(c), risk }));
  }
  return out;
}
