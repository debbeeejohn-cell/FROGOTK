// Probewelten für mehrere Aktionen in einem Zug. Grundbaustein der Combo Engine (docs/ai/COMBO_ENGINE_PROGRESS.md).
//
// Problem des Advisors (js/advisor/probe.js): Eine Probewelt beginnt am Zuganfang und kennt mitten im Zug die Merker
// „Normalbeschwörung schon genutzt“ und „einmal pro Zug“ nicht. Lösung hier, ohne Eingriff in die Engine:
//   1. Anker: Am Anfang der Hauptphase 1 jedes Bot-Zuges merkt sich der Bot die Ansicht (TurnTrace.anchor).
//   2. Jede eigene Antwort des Bots in diesem Zug wird als Identität gespeichert (Karte, Zone, Effekt), nicht als Index.
//   3. Eine Probewelt startet am Anker (Stellung aus dem öffentlichen Stand, verdeckte Gegnerkarten gezogen) und spielt die
//      gespeicherten Antworten nach. Danach stehen die Merker der Engine genau wie im echten Duell.
//   4. Weicht die Probewelt ab (der Gegner hat im echten Duell etwas aktiviert, das die gezogene Welt nicht hat), ist sie
//      ungültig. Sind zu viele Welten ungültig, startet die Probewelt am aktuellen Stand (Modus 'now', Merker fehlen; in diesem
//      Modus stehen keine Normalbeschwörungen im Plan, wenn die echte Frage keine anbietet).
// Ein Plan ist eine Folge von Makro-Aktionen. Ein Makro = eine Hauptphasen-Aktion plus alle Folgefragen bis zur nächsten freien
// Hauptphasen-Frage (Kosten, Ziele, Material, Position). Folgefragen beantwortet der bisherige Bot, außer das Makro legt eine
// Wahl fest (picks). Danach spielt der bisherige Bot den Zug zu Ende (weitere Aktionen, Kampf, Hauptphase 2): Der leere Plan ist
// damit genau „so weiterspielen wie der bisherige Bot“, und ein Plan zählt nur, wenn er davor etwas Besseres tut. Die Engine
// bleibt die einzige Regelquelle: Was sie nicht anbietet, kann kein Plan tun.
import { newGame, botAnswer, L, P, M, R, IDLE, BATTLE } from '../duel-core.js';
import { botPlay } from '../decide.js';

export const MAIN1 = 4; export const MAIN2 = 256;
const IDLE_LIST = { [IDLE.SELECT_SUMMON]: 'summons', [IDLE.SELECT_SPECIAL_SUMMON]: 'special_summons', [IDLE.SELECT_POS_CHANGE]: 'pos_changes', [IDLE.SELECT_MONSTER_SET]: 'monster_sets', [IDLE.SELECT_SPELL_SET]: 'spell_sets', [IDLE.SELECT_ACTIVATE]: 'activates' };
export const VERB = { summons: 'Normalbeschwörung', special_summons: 'Spezialbeschwörung', pos_changes: 'Position ändern', monster_sets: 'Monster setzen', spell_sets: 'Setzen', activates: 'Aktivieren' };
const ACTION_OF = Object.fromEntries(Object.entries(IDLE_LIST).map(([a, l]) => [l, Number(a)]));
const MAX_STEPS = 400;
const INERT_TRAP = 1; const INERT_MONSTER = 2; // eigene Passcodes ohne Skript: verdeckte Gegnerkarten der „sichtbaren Welt“

// --- Identitäten statt Indizes ------------------------------------------------------------------------------------------
const cardId = (c, g) => ({ own: c.controller === g.bot, loc: c.location, code: c.code, seq: c.location === L.HAND ? -1 : c.sequence, desc: c.description === undefined ? undefined : String(c.description) });
const same = (c, id, g, strict) => (c.controller === g.bot) === id.own && c.location === id.loc && c.code === id.code
  && (!strict || id.seq === -1 || c.sequence === id.seq) && (id.desc === undefined || c.description === undefined || String(c.description) === id.desc);
const find = (list, id, g) => { let i = list.findIndex((c) => same(c, id, g, true)); if (i < 0) i = list.findIndex((c) => same(c, id, g, false)); return i; };
const findAll = (list, ids, g) => {
  const used = new Set(); const out = [];
  for (const id of ids) {
    const i = list.findIndex((c, k) => !used.has(k) && same(c, id, g, true)); const j = i >= 0 ? i : list.findIndex((c, k) => !used.has(k) && same(c, id, g, false));
    if (j < 0) return null;
    used.add(j); out.push(j);
  }
  return out;
};

/** Eine Antwort des Bots als Identität, die sich in einer anderen Welt wiederfinden lässt. null = nicht nötig (automatisch). */
export function encode(m, r, g) {
  switch (m.type) {
    case M.SELECT_IDLECMD: { const list = IDLE_LIST[r.action]; return { t: m.type, action: r.action, card: list ? cardId(m[list][r.index], g) : null }; }
    case M.SELECT_BATTLECMD: {
      const list = r.action === BATTLE.SELECT_BATTLE ? 'attacks' : r.action === BATTLE.SELECT_CHAIN ? 'chains' : null;
      return { t: m.type, action: r.action, card: list ? cardId(m[list][r.index], g) : null };
    }
    case M.SELECT_CHAIN: return { t: m.type, card: r.index == null ? null : cardId(m.selects[r.index], g) };
    case M.SELECT_CARD: case M.SELECT_TRIBUTE: case M.SELECT_SUM: return { t: m.type, cards: (r.indicies ?? []).map((i) => cardId(m.selects[i], g)) };
    case M.SELECT_UNSELECT_CARD: return { t: m.type, card: r.index == null ? null : cardId([...m.select_cards, ...m.unselect_cards][r.index], g) };
    case M.SELECT_EFFECTYN: case M.SELECT_YESNO: case M.SELECT_OPTION: case M.SELECT_POSITION:
    case M.ANNOUNCE_RACE: case M.ANNOUNCE_ATTRIB: case M.ANNOUNCE_NUMBER: case M.ANNOUNCE_CARD: return { t: m.type, raw: r };
    default: return null; // Zonen, Sortieren, Zähler: autoAnswer, in jeder Welt gleich
  }
}

/** Identität -> Antwort für die Frage m dieser Welt. null = gibt es hier nicht (Welt weicht ab). */
export function decode(m, id, g) {
  if (!id || id.t !== m.type) return null;
  switch (m.type) {
    case M.SELECT_IDLECMD: case M.SELECT_BATTLECMD: {
      if (!id.card) return (m.type === M.SELECT_IDLECMD ? (id.action === IDLE.TO_BP ? m.to_bp : id.action === IDLE.TO_EP ? m.to_ep : true) : (id.action === BATTLE.TO_M2 ? m.to_m2 : id.action === BATTLE.TO_EP ? m.to_ep : true))
        ? { type: m.type === M.SELECT_IDLECMD ? R.SELECT_IDLECMD : R.SELECT_BATTLECMD, action: id.action, index: null } : null;
      const list = m.type === M.SELECT_IDLECMD ? m[IDLE_LIST[id.action]] : m[id.action === BATTLE.SELECT_BATTLE ? 'attacks' : 'chains'];
      const i = list ? find(list, id.card, g) : -1;
      return i < 0 ? null : { type: m.type === M.SELECT_IDLECMD ? R.SELECT_IDLECMD : R.SELECT_BATTLECMD, action: id.action, index: i };
    }
    case M.SELECT_CHAIN: { if (!id.card) return { type: R.SELECT_CHAIN, index: null }; const i = find(m.selects, id.card, g); return i < 0 ? null : { type: R.SELECT_CHAIN, index: i }; }
    case M.SELECT_CARD: case M.SELECT_TRIBUTE: case M.SELECT_SUM: {
      const idx = findAll(m.selects, id.cards, g);
      return idx && { type: m.type === M.SELECT_CARD ? R.SELECT_CARD : m.type === M.SELECT_TRIBUTE ? R.SELECT_TRIBUTE : R.SELECT_SUM, indicies: idx };
    }
    case M.SELECT_UNSELECT_CARD: { if (!id.card) return { type: R.SELECT_UNSELECT_CARD, index: null }; const i = find([...m.select_cards, ...m.unselect_cards], id.card, g); return i < 0 ? null : { type: R.SELECT_UNSELECT_CARD, index: i }; }
    default: return id.raw;
  }
}

const RECORDED = new Set([M.SELECT_IDLECMD, M.SELECT_BATTLECMD, M.SELECT_CHAIN, M.SELECT_CARD, M.SELECT_TRIBUTE, M.SELECT_SUM, M.SELECT_UNSELECT_CARD,
  M.SELECT_EFFECTYN, M.SELECT_YESNO, M.SELECT_OPTION, M.SELECT_POSITION, M.ANNOUNCE_RACE, M.ANNOUNCE_ATTRIB, M.ANNOUNCE_NUMBER, M.ANNOUNCE_CARD]);
const softPass = (id) => id.t === M.SELECT_CHAIN && !id.card;

/** Gespeicherte Antworten des Bots seit dem Anker dieses Zuges. Der Anker ist die Ansicht am Anfang der Hauptphase 1. */
export class TurnTrace {
  constructor() { this.turn = null; this.anchor = null; this.steps = []; }
  /** Vor jeder Bot-Antwort aufrufen. Legt am Anfang der Hauptphase 1 eines eigenen Zuges den Anker an. */
  observe(m, g) {
    if (g.turn !== this.turn) { this.turn = g.turn; this.anchor = null; this.steps = []; }
    if (!this.anchor && g.active === g.bot && g.phase === MAIN1 && m.type === M.SELECT_IDLECMD) this.anchor = { view: structuredClone(g.view()), lp: [...g.lp], turn: g.turn };
  }
  record(m, r, g) { if (this.anchor && g.turn === this.turn) { const id = encode(m, r, g); if (id) this.steps.push(id); } }
  /**
   * Karten, die seit dem Anker das eigene Deck verlassen haben (gezogen, gesucht, gemahlen): eigenes Wissen des Bots. In der
   * Probewelt liegen sie oben auf dem Deck, damit Ziehen nach dem Anker dieselben Karten bringt. mainDeck = eigene Decklist.
   */
  deckTop(view, own, mainDeck) {
    if (!this.anchor) return [];
    const outside = (v) => [...v.hand, ...v.mz, ...v.st, v.field, ...v.gy, ...v.banished].filter(Boolean).map((c) => c.code);
    const left = new Map(); for (const c of mainDeck) left.set(c, (left.get(c) ?? 0) + 1);
    const before = new Map(); for (const c of outside(this.anchor.view[own])) before.set(c, (before.get(c) ?? 0) + 1);
    const out = [];
    for (const c of outside(view[own])) {
      if (before.get(c) > 0) { before.set(c, before.get(c) - 1); continue; }
      if (left.get(c) > 0) { left.set(c, left.get(c) - 1); out.push(c); }
    }
    return out;
  }
}

/** Stellung einer Probewelt am Anker: lookahead.snapshot, dazu liegen `top` (deckTop) direkt unter der Zugkarte des Bots. */
export function anchorStart(start, top) {
  if (!top.length) return start;
  const deck = start.cards.filter((c) => c.side === 'bot' && c.location === L.DECK);
  const draw = start.botDraws === false ? null : deck.pop(); // oberste Karte = Handkarte, die der Bot in Zug 2 zieht
  const rest = [...deck];
  const moved = [];
  for (const code of top) { const i = rest.findIndex((c) => c.code === code); if (i >= 0) moved.push(rest.splice(i, 1)[0]); }
  const others = start.cards.filter((c) => !(c.side === 'bot' && c.location === L.DECK));
  return { ...start, cards: [...others, ...rest, ...moved.reverse(), ...(draw ? [draw] : [])] };
}

/** Fingerabdruck der eigenen Seite (Bot) und der öffentlichen Gegnerseite. Für den Vergleich echte Welt <-> Probewelt. */
export function fingerprint(view, own, lp) {
  const o = view[own]; const f = view[1 - own];
  const ids = (l) => l.filter(Boolean).map((c) => c.code).sort((a, b) => a - b).join(',');
  const zone = (l) => l.map((c) => (c ? `${c.code}:${c.position}` : '-')).join(',');
  const pub = (l) => l.map((c) => (!c ? '-' : c.position & P.FACEDOWN ? 'x' : `${c.code}:${c.position}`)).join(',');
  return [ids(o.hand), zone(o.mz), zone(o.st), o.field?.code ?? '-', ids(o.gy), ids(o.banished), o.deck, lp[own],
    f.hand.length, pub(f.mz), pub(f.st), ids(f.gy), ids(f.banished), f.deck, lp[1 - own]].join('|');
}

/** Karten-Tabelle mit zwei wirkungslosen Karten (Falle, Normales Monster) für die „sichtbare Welt“. Einmal je Kontext bauen. */
export function inertTable(table) {
  const base = { alias: 0, setcodes: [], level: 0, attribute: 0, race: 0n, attack: 0, defense: 0, lscale: 0, rscale: 0, link_marker: 0 };
  const data = new Map(table.data);
  data.set(INERT_TRAP, { ...base, code: INERT_TRAP, type: 4 });
  data.set(INERT_MONSTER, { ...base, code: INERT_MONSTER, type: 0x11, level: 1, attribute: 0x20, race: 1n });
  const name = (code) => (code === INERT_TRAP ? 'verdeckte Karte' : code === INERT_MONSTER ? 'unbekannte Karte' : table.name(code));
  return { ...table, data, name };
}

/**
 * Sichtbare Welt aus einer Probewelt-Stellung (snapshot/anchorStart): Alle verdeckten Karten des Gegners werden wirkungslos (Hand,
 * Deck, gesetzte Monster und Zauber/Fallen). Die eigene Seite bleibt, wie der Bot sie kennt. Zeigt, ob ein Plan gegen das sichtbare
 * Feld funktioniert. inject: [{ code, where: 'hand'|'st' }] legt eine bestimmte Karte in die Hand oder auf eine gesetzte Zone
 * (Unterbrechungsanalyse); fehlt eine gesetzte Zone, kommt eine freie dazu.
 */
export function visible(start, inject = []) {
  const hand = inject.filter((x) => x.where === 'hand').map((x) => x.code);
  const st = inject.filter((x) => x.where === 'st').map((x) => x.code);
  const cards = start.cards.map((c) => {
    if (c.side !== 'me') return c;
    if (c.location === L.HAND) return { ...c, code: hand.length ? hand.shift() : INERT_MONSTER };
    if (c.location === L.DECK) return { ...c, code: INERT_MONSTER };
    if (c.location === L.MZONE && c.position & P.FACEDOWN) return { ...c, code: INERT_MONSTER };
    if (c.location === L.SZONE && c.sequence < 5 && c.position & P.FACEDOWN) return { ...c, code: st.length ? st.shift() : INERT_TRAP };
    return c;
  });
  const used = new Set(cards.filter((c) => c.side === 'me' && c.location === L.SZONE).map((c) => c.sequence));
  for (const code of st) { const i = [0, 1, 2, 3, 4].find((k) => !used.has(k)); if (i === undefined) break; used.add(i); cards.push({ side: 'me', code, location: L.SZONE, sequence: i, position: P.FACEDOWN }); }
  for (const [i, code] of hand.entries()) cards.push({ side: 'me', code, location: L.HAND, sequence: 10 + i, position: P.FACEDOWN });
  return { ...start, cards };
}

/** Makro-Optionen einer Hauptphasen-Frage (ohne Phasenwechsel). */
export function macros(m, g) {
  const out = [];
  for (const [action, list] of Object.entries(IDLE_LIST)) {
    if (list === 'pos_changes') continue; // ponytail: Positionswechsel nicht durchsuchen; der bisherige Bot nutzt sie auch nicht
    (m[list] ?? []).forEach((c) => out.push({ list, action: Number(action), card: cardId(c, g), picks: [] }));
  }
  return out;
}
export const macroKey = (x) => `${x.list}:${x.card.code}:${x.card.loc}:${x.card.seq}:${x.card.desc ?? ''}:${x.picks.join('/')}`;

/**
 * Spielt eine Probewelt. env = { lib, table, scripts, me, bot } (Decks wie im echten Duell), start = Stellung (snapshot, anchorStart, visible).
 * run = { prefix: Identitäten, plan: Makros, onStep(g, s): Rückruf an jeder eigenen Hauptphasen-Frage ab Planbeginn (s = 0, 1, ...), rest: 'legacy' | 'phase', noBattle: keine Battle Phase (echter Zug 1 oder schon vorbei), noSummon: Normalbeschwörung verbraucht (Modus 'now'), horizon: 'turn' | 'reply',
 *         oppPolicy(m, g, info) -> Antwort | undefined (Standard: Regeln des bisherigen Bots), expectAnchor: Fingerabdruck am Anker }
 * Ergebnis: { valid, reason, applied (Makros wirklich gespielt), afterPlan (Ansicht nach dem Plan), next (Hauptphasen-Frage nach dem
 * Plan, für die Erweiterung), followups (Wahlfragen je Makro), end: { view, lp, winner, turn }, bot, me } oder valid=false.
 */
export function playWorld(env, start, run) {
  const { table } = env;
  const plan = run.plan ?? []; const prefix = run.prefix ?? [];
  let stage = 'pre'; let p = 0; let k = 0; let reason = null; let applied = 0; let afterPlan = null; let lpAfterPlan = null; let lpPlanStart = null; let next = null;
  const followups = plan.map(() => []);
  let inMacro = -1; let picksLeft = []; let steps = 0;
  // Rest des Zuges nach dem Plan. rest 'legacy' (Standard): der bisherige Bot spielt den Zug weiter (Hauptphasen, Kampf), nur ohne
  // Battle Phase bei noBattle und ohne Normalbeschwörung bei noSummon. rest 'phase': sofort Battle Phase bzw. Zugende.
  const rest = (m, g, count) => {
    if (m.type !== M.SELECT_IDLECMD || g.turn !== 2) return undefined;
    if (count) { run.onStep?.(g, steps); steps += 1; }
    const end = { type: R.SELECT_IDLECMD, action: g.phase === MAIN1 && m.to_bp && !run.noBattle ? IDLE.TO_BP : IDLE.TO_EP, index: null };
    if (run.rest === 'phase') return end;
    const r = botPlay(m, table, g);
    if (!r || (r.action === IDLE.TO_BP && run.noBattle)) return end;
    if (run.noSummon && (r.action === IDLE.SELECT_SUMMON || r.action === IDLE.SELECT_MONSTER_SET)) return end;
    return r;
  };
  const result = (g) => ({ bot: g.bot, me: g.me, end: { view: g.view(), lp: [...g.lp], winner: g.winner, turn: g.turn } });
  const botHook = (m, g) => {
    if (g.turn === 1) return undefined; // Zug 1 der Probewelt: Gegnerzug, der Bot antwortet nach Regeln
    if (stage === 'pre') {
      if (m.type !== M.SELECT_IDLECMD || g.phase !== MAIN1) return undefined;
      if (run.expectAnchor && fingerprint(g.view(), g.bot, g.lp) !== run.expectAnchor) { reason = 'Anker weicht ab'; stage = 'dead'; return pass(m); }
      stage = 'prefix';
    }
    if (stage === 'prefix') {
      if (!RECORDED.has(m.type)) return undefined; // Zonen, Sortieren: automatisch, nie gespeichert
      // Ein ausgelassenes Kettenfenster ist „weich“: Es entsteht nicht in jeder Welt an derselben Stelle.
      while (p < prefix.length && softPass(prefix[p]) && m.type !== M.SELECT_CHAIN) p += 1;
      if (p < prefix.length) {
        if (m.type === M.SELECT_CHAIN && prefix[p].t !== M.SELECT_CHAIN) return pass(m);
        const r = decode(m, prefix[p], g);
        if (!r) { reason = `Nachspielen weicht ab bei Schritt ${p + 1}`; stage = 'dead'; return pass(m); }
        p += 1; return r;
      }
      stage = 'plan'; lpPlanStart = [...g.lp];
    }
    if (stage === 'plan') {
      if (m.type === M.SELECT_IDLECMD) {
        inMacro = -1;
        run.onStep?.(g, steps); steps += 1; // Vorhersage je Hauptphasen-Frage (index.js: neu planen, wenn das echte Duell abweicht)
        while (k < plan.length) {
          const x = plan[k]; k += 1;
          if (run.noSummon && (x.list === 'summons' || x.list === 'monster_sets')) continue;
          const i = find(m[x.list] ?? [], x.card, g);
          if (i < 0) continue; // in dieser Welt nicht angeboten: überspringen (beobachtungsabhängig, kein Wissen über Verdecktes)
          applied += 1; inMacro = k - 1; picksLeft = [...x.picks];
          return { type: R.SELECT_IDLECMD, action: x.action, index: i };
        }
        afterPlan = g.view(); lpAfterPlan = [...g.lp]; next = m; stage = 'rest';
        return rest(m, g, false);
      } else if (inMacro >= 0 && [M.SELECT_CARD, M.SELECT_TRIBUTE].includes(m.type) && m.min === 1 && m.max === 1) {
        followups[inMacro].push(m.selects.map((c) => c.code));
        if (picksLeft.length) {
          const code = picksLeft.shift(); const i = m.selects.findIndex((c) => c.code === code);
          if (i >= 0) return { type: m.type === M.SELECT_CARD ? R.SELECT_CARD : R.SELECT_TRIBUTE, indicies: [i] };
        }
        return undefined;
      } else return undefined;
    }
    if (stage === 'rest') return rest(m, g, true);
    return pass(m);
  };
  let g = null;
  try {
    g = newGame({ lib: env.lib, table, scripts: env.scripts, me: env.me, bot: env.bot, start, seed: [1n, 1n, 1n, 1n], botPlays: true, botHook, stopTurn: run.horizon === 'reply' ? 4 : 3 });
    const mirror = Object.assign(Object.create(g), { bot: g.me, me: g.bot }); // der Gegner, nach den Regeln des bisherigen Bots
    let turn = 0;
    for (let i = 0; g.prompt && stage !== 'dead' && i < MAX_STEPS; i += 1) {
      const m = g.prompt;
      if (g.turn !== turn) { turn = g.turn; mirror.botActs = 0; }
      if (g.turn === 1) { g.respond(pass(m) ?? botAnswer(m, table, mirror)); continue; }
      const own = run.oppPolicy?.(m, g, { stage, macro: inMacro, applied });
      g.respond(own ?? (botPlay(m, table, mirror) || botAnswer(m, table, mirror)));
    }
    if (stage === 'dead') return { valid: false, reason };
    if (stage === 'pre' || stage === 'prefix') return { valid: false, reason: g.winner !== null ? 'Duell vor dem Plan beendet' : 'Hauptphase nicht erreicht' };
    if (!afterPlan) { afterPlan = g.view(); lpAfterPlan = [...g.lp]; } // Plan endete durch Sieg/Abbruch mitten im Zug
    return { valid: true, applied, afterPlan, lpAfterPlan, lpPlanStart, next, followups, ...result(g) };
  } catch (e) {
    return { valid: false, reason: `Ausnahme: ${e.message}` };
  } finally { g?.close(); }
}

/** Freiwillige Fragen ablehnen, Pflichtfragen dem Aufrufer überlassen (undefined). */
function pass(m) {
  if (m.type === M.SELECT_CHAIN && !m.forced) return { type: R.SELECT_CHAIN, index: null };
  if (m.type === M.SELECT_EFFECTYN) return { type: R.SELECT_EFFECTYN, yes: false };
  if (m.type === M.SELECT_IDLECMD) return { type: R.SELECT_IDLECMD, action: m.to_ep ? IDLE.TO_EP : IDLE.TO_BP, index: null };
  if (m.type === M.SELECT_BATTLECMD) return { type: R.SELECT_BATTLECMD, action: m.to_ep ? BATTLE.TO_EP : BATTLE.TO_M2, index: null };
  return undefined;
}

export const INERT = { trap: INERT_TRAP, monster: INERT_MONSTER };
export { IDLE_LIST, ACTION_OF };
