// Live-Evaluation: Der Advisor entscheidet JEDE Hauptphasen-Frage des Bot-Zuges (Main 1 und Main 2), nicht nur die erste.
//   advisorHook(opts, weights, { live: true, kb })     // kb = makeContext(card-context.json, table) aus context.js, optional
//
// Prinzip: Bei der ersten Hauptphasen-Frage eines Zuges merkt sich der Bot die bereinigte Ansicht (sanitize) und die LP als
// Zuganfang (g.liveStart) und protokolliert ab da jede seiner Antworten als { action, code } (g.liveTrail). Für jede weitere
// Frage startet die Probewelt am Zuganfang, spielt den Trail nach (gleiche Aktion per Passcode, Unterfragen wie im echten Spiel
// per botPlay/botAnswer) und misst erst dann die Kandidaten (probe.js). Die Merker „Normalbeschwörung schon genutzt“ und
// „einmal pro Zug“ entstehen so in der Engine von selbst.
// Eine Welt zählt nur, wenn sie nach dem Trail öffentlich genauso aussieht wie das echte Spiel (Fingerabdruck `print`). Damit
// fallen Welten weg, in denen der Trail anders ausging, z. B. weil im echten Spiel der Gegner etwas angekettet hat. Passt keine
// Welt, misst die Bewertung vom jetzigen Stand aus (ohne Merker des Zuges, siehe evaluateLive); die Gewinnersuche tut das nicht
// (eine vergessene Normalbeschwörung ergäbe falsche Lines). Ist gar nichts messbar, entscheidet der bisherige Bot.
// ponytail: Unterfragen (Ziele, Kosten, Suchen) wählt die Probewelt mit den Faustregeln; weicht das echte Spiel davon ab, fällt die
// Welt über den Fingerabdruck weg (kein Wert statt falschem Wert). Feiner wäre, die echten Unterantworten mitzuschreiben.
//
// Risiko (Kontext-Datenbank, context.js): Für jede verdeckte Gegnerkarte in der Zauber-/Fallenzone gilt der Belief
// faceDownOdds(Restpool seiner Decklist, Setz-Tendenzen, nur Nicht-Monster) aus guess.js. Trifft eine mögliche Karte die
// Aktion (kb.hits), droht der Verlust kb.value(der betroffenen Karten), mal riskMitigated, wenn der Bot eine Antwort darauf hält
// (kb.answers, z. B. Return from the Different Dimension gegen „banish“). Mehrere gesetzte Karten: P(mindestens eine trifft) =
// 1 − Π(1 − p_i); der Verlust zählt einmal (die Karte kann nur einmal verloren gehen).
// Keine Doppelzählung: Mit live passt der Gegner in den Probewelten während des Bot-Zuges (probe.js branch). Die Messung zeigt
// also, was die Aktion ungestört bringt, das Risiko steht nur hier, analytisch und mit den Bedingungen aus der Datenbank. Das ist
// robuster als gezogene Fallen in wenigen Probewelten (Rauschen, und botAnswer kettet jede Falle ohne Bedingung).
// ponytail: Beliefs je gesetzter Karte gelten als unabhängig (eigentlich Ziehen ohne Zurücklegen); Handfallen zählen nicht.
//
// opts.perfectInfo === true (nur Tests und Gegenproben): Der Belief ist die echte verdeckte Karte. Standard aus; im Normalmodus
// liest nichts hier eine verdeckte Gegnerkarte (nur, DASS sie verdeckt liegt).
import { newGame, seededRandom, seedWords, botAnswer, P, L, M, R, IDLE, BATTLE } from '../duel-core.js';
import { botPlay } from '../decide.js';
import { unseenPool, faceDownOdds } from '../guess.js';
import { counted, snapshot } from '../lookahead.js';
import { sanitize, LIST, evaluateMain, actionOf, replay, endTurn, sides } from './probe.js';
import { measure, combine } from './dimensions.js';

const MAIN1 = 4; const MAIN2 = 256;
const TYPE_MONSTER = 1; const TYPE_SPELL = 2; const TYPE_TRAP = 4; const TYPE_QUICKPLAY = 0x10000;

/** Haupt- oder Battle-Phase-Frage im Bot-Zug, die live entscheidet (Zug 1 nicht, wie beim bisherigen Advisor). */
export const isLive = (m, g) => g.active === g.bot && g.turn !== 1
  && ((m.type === M.SELECT_IDLECMD && (g.phase === MAIN1 || g.phase === MAIN2)) || (m.type === M.SELECT_BATTLECMD && !!g.liveTrail?.length && g.liveStart?.turn === g.turn));

/** Merkt den Zuganfang bei der ersten Hauptphasen-Frage des Zuges. Danach wächst g.liveTrail. */
export function remember(g, opts) {
  if (g.liveStart?.turn === g.turn) return;
  g.liveStart = { turn: g.turn, view: sanitize(g.view(), g.me, { foeMain: opts.me.main, foeExtra: opts.me.extra }), lp: [...g.lp] };
  g.liveTrail = [];
}

/** Schreibt die Antwort des Bots (Haupt- oder Battle Phase) in den Trail. */
export const record = (g, m, r) => g.liveTrail.push(actionOf(m, r));

/** Öffentlicher Fingerabdruck: eigene Seite ganz, Gegner nur Offenes und Anzahlen. Gleich = Probewelt passt zum echten Spiel. */
export function print(view, own, foe, lp, phase) {
  const card = (c) => (c ? `${c.code}/${c.position}` : 0);
  const open = (c) => (!c ? 0 : c.position & P.FACEDOWN ? 'x' : card(c));
  const codes = (list) => list.map((c) => c.code);
  const o = view[own]; const f = view[foe];
  return JSON.stringify([phase, lp[own], lp[foe], o.hand.length, o.deck, o.mz.map(card), o.st.map(card), card(o.field), codes(o.gy), codes(o.banished),
    f.hand.length, f.mz.map(open), f.st.map(open), open(f.field), codes(f.gy), codes(f.banished)]);
}

/** Ereignis einer Kandidaten-Aktion für kb.hits, oder null (Setzen löst nichts aus). */
export function eventOf(first, table) {
  const d = table.data.get(first.code);
  if (!d) return null;
  const kind = first.action === IDLE.SELECT_SUMMON ? 'normal' : first.action === IDLE.SELECT_SPECIAL_SUMMON ? 'special'
    : first.action !== IDLE.SELECT_ACTIVATE ? null : d.type & TYPE_MONSTER ? 'activate_monster' : d.type & TYPE_TRAP ? 'activate_trap' : d.type & TYPE_SPELL ? 'activate_spell' : null;
  return kind && { kind, code: d.code, atk: d.attack, def: d.defense, level: d.level, attribute: d.attribute, race: Number(d.race), type: d.type };
}

const NONE = { value: 0, p: 0, threats: [] };
// Wirkungen, die die Karte kosten. 'special' (Gorz, Return), 'stop_attack', 'burn' usw. nehmen der Aktion keine Karte.
const LOSES = ['banish', 'destroy', 'negate', 'bounce', 'control', 'spin', 'send_gy'];

/**
 * Erwarteter Verlust (in kb.value-Einheiten, Standard 1 = eine Karte) einer Aktion durch Gegnerkarten in der Zauber-/Fallenzone.
 * Verdeckte Karten: Belief aus dem Restpool, nur Bedrohungen, die aus dem Gesetzten kommen (from 'set'). Offene Karten (z. B. eine
 * aktive Royal Oppression) sind bekannt: p = 1, nur Bedrohungen vom Feld (from 'field'). Eine verdeckte Royal Oppression wirkt
 * also noch nicht. Aktionen, die etwas beschwören (Kontext-DB: does 'special' oder Rolle 'extender'), werden zusätzlich als
 * Spezialbeschwörung eines unbekannten Monsters geprüft (Verlust 1).
 * Ergebnis { value, p (mindestens eine trifft), threats: [{ card, p, does, loss }] } für Log und Erklärung.
 */
export function riskOf(first, g, opts, ctx, kb) {
  const { table } = opts;
  const event = kb && eventOf(first, table);
  if (!event) return NONE;
  const info = kb.info(first.code);
  const events = [event];
  if (event.kind.startsWith('activate') && (info?.does?.includes('special') || info?.roles?.includes('extender'))) {
    events.push({ kind: 'special', code: first.code, atk: -1, type: TYPE_MONSTER, summoned: true }); // ATK unbekannt: Bedingungen gelten als erfüllt
  }
  const v = g.view(); const foe = v[g.me]; const own = v[g.bot];
  const zone = [...foe.st, foe.field].map((c, slot) => c && { ...c, slot }).filter(Boolean); // slot: Platz in der Zauber-/Fallenzone, 5 = Feldzauber
  const down = zone.filter((c) => c.position & P.FACEDOWN);
  const up = zone.filter((c) => !(c.position & P.FACEDOWN));
  let odds = [];
  if (opts.perfectInfo !== true && down.length) {
    const seen = [...foe.mz, ...foe.st, foe.field].filter((c) => c && !(c.position & P.FACEDOWN)).concat(foe.gy, foe.banished).map((c) => c.code);
    odds = faceDownOdds(unseenPool(counted(opts.me.main), seen), ctx.tendencies ?? {}, (code) => !(table.data.get(code)?.type & TYPE_MONSTER));
  }
  const beliefs = [
    ...down.map((c) => ({ from: 'set', slot: c.slot, odds: opts.perfectInfo === true ? [{ card: c.code, p: 1 }] : odds })), // perfectInfo: nur Tests/Gegenproben
    ...up.map((c) => ({ from: 'field', slot: null, odds: [{ card: c.code, p: 1 }] }))
  ];
  if (!beliefs.length) return NONE;
  // Antworten: nur, was der Bot jetzt aktivieren kann: eigene Karten in der Zauber-/Fallenzone und Schnellzauber auf der Hand.
  // ponytail: ob eine gesetzte Falle schon aktivierbar ist (nicht diesen Zug gesetzt) und ihre Bedingungen erfüllt sind, prüft das
  // nicht; Return from the Different Dimension genügt, weil die Bedrohung selbst verbannt.
  const quick = (c) => (table.data.get(c.code)?.type & (TYPE_SPELL | TYPE_QUICKPLAY)) === (TYPE_SPELL | TYPE_QUICKPLAY);
  const mine = [...own.st, own.field].filter(Boolean).concat(own.hand.filter(quick)).map((c) => c.code);
  mine.splice(mine.indexOf(first.code), mine.includes(first.code) ? 1 : 0); // die gespielte Karte antwortet nicht auf sich selbst
  const field = own.mz.filter(Boolean).map((c) => c.code);
  const foeField = foe.mz.filter(Boolean).map((c) => (c.position & P.FACEDOWN ? null : c.code)); // verdeckt: Wert 1, Identität unbekannt
  const worth = (codes) => codes.reduce((sum, code) => sum + (code ? kb.value(code) : 1), 0);
  const mitigated = ctx.weights.riskMitigated ?? 0.3;
  // Verlust: die betroffene Karte. scope 'all' ohne Bedingung (Torrential Tribute) räumt das ganze Feld, eigene minus gegnerische.
  // ponytail: scope 'all' MIT Bedingung (Bottomless Trap Hole) gilt als „alle gerade beschworenen“ = nur diese Karte; ein eigenes
  // Schema-Feld (scope 'summoned' vs. 'field') wäre sauberer.
  const lossOf = ({ e, ev }) => {
    const self = ev.summoned ? 1 : kb.value(ev.code);
    const loss = e.scope === 'all' && !e.if ? Math.max(0, worth(field) + self - worth(foeField)) : self;
    return mine.some((code) => kb.answers(code, e.does)) ? loss * mitigated : loss;
  };
  const threats = new Map(); let miss = 1; let mass = 0; let weighted = 0;
  for (const { from, slot, odds: belief } of beliefs) {
    let p = 0;
    for (const { card, p: q } of belief) {
      const hits = q > 0 ? events.flatMap((ev) => kb.hits(card, ev).filter((e) => LOSES.includes(e.does) && (e.from ?? from) === from).map((e) => ({ e, ev }))) : [];
      if (!hits.length) continue;
      const worst = hits.reduce((a, h) => (lossOf(h) > lossOf(a) ? h : a));
      const loss = lossOf(worst);
      p += q; mass += q; weighted += q * loss;
      const t = threats.get(card) ?? { miss: 1, does: worst.e.does, loss, slot };
      t.miss *= 1 - q; threats.set(card, t);
    }
    miss *= 1 - p;
  }
  const hit = 1 - miss;
  return {
    value: mass ? (hit * weighted) / mass : 0, p: hit,
    threats: [...threats].map(([card, t]) => ({ card: table.name(card), code: card, slot: t.slot, p: 1 - t.miss, does: t.does, loss: t.loss })).sort((a, b) => b.p - a.p)
  };
}

/**
 * Misst alle Kandidaten der aktuellen Frage live (Zuganfang + Trail) und zieht das Risiko ab. Ergebnis { results, anchor }.
 * Passt keine Welt zum echten Spiel (der Gegner hat im echten Zug etwas getan, das die Welten nicht nachspielen), misst es vom
 * jetzigen Stand aus (anchor 'jetzt', wie der bisherige Advisor am Zuganfang): Die Kandidaten kommen aus der echten Engine-Frage
 * und sind legal, nur Folgen von Merkern dieses Zuges fehlen der Messung. results [] = nicht messbar.
 */
export function evaluateLive(opts, g, m, ctx, { worlds = 4, kb = null } = {}) {
  remember(g, opts);
  const real = print(g.view(), g.bot, g.me, g.lp, g.phase);
  let anchor = 'zuganfang';
  let results = evaluateMain(opts, g, m, ctx, { worlds, live: { view: g.liveStart.view, lp: g.liveStart.lp, trail: g.liveTrail, check: (x) => print(x.view(), x.bot, x.me, x.lp, x.phase) === real } });
  if (!results.length && g.liveTrail.length) {
    anchor = 'jetzt';
    results = evaluateMain(opts, g, m, ctx, { worlds, live: { view: sanitize(g.view(), g.me, { foeMain: opts.me.main, foeExtra: opts.me.extra }), lp: g.lp, trail: [], check: () => true } });
  }
  const w = ctx.weights.weights.risk ?? 0;
  return {
    anchor,
    results: results.map((r) => {
      const risk = riskOf(r.first, g, opts, ctx, kb);
      const part = risk.value ? -w * risk.value : 0;
      return { ...r, risk, parts: { ...r.parts, risk: part }, total: r.total + part };
    })
  };
}

// --- Gewinnersuche (Lethal) -----------------------------------------------------------------------------------------------
// Vor der normalen Bewertung: Gibt es eine Folge eigener Aktionen, die den Gegner DIESEN Zug auf 0 LP bringt, mit dem, was der
// Bot weiß? (1) Billiger Vorfilter nur aus öffentlichen Daten (bound). (2) Tiefensuche über eigene Haupt- und Battle-Phase-
// Aktionen in Probewelten: Jeder Knoten ist ein Start (Zuganfang + Trail + Plan nachgespielt), danach spielen die Faustregeln
// den Zug zu Ende und der Gegner reagiert in der Welt (botPlay/botAnswer). Budget = Starts (je Knoten geprüft; das Nachspielen
// einer gefundenen Line in allen Welten läuft zu Ende, das Budget kann also um bis zu `worlds` überschritten werden).
// (3) Jede gefundene Line wird in ALLEN Welten nachgespielt: Quote = Siege / max(messbare Welten, Untergrenze), ehrlich
// („tödlich in 3 von 4“). Zerbricht die Line in einer passenden Welt, ist das eine Niederlage, kein Ausfall.
// Sichere Lines: Gewählt wird die robusteste Line (höchste Quote, dann die kürzere), nicht die erste. Welten mit gezogenen
// Fallen zählen mit, der Gegner aktiviert sie dort (botAnswer). So gewinnt z. B. „erst Köder, dann Schlüsselmonster“ gegen
// Torrential Tribute oder Brionac (gesetzte Karte zurück auf die Hand) gegen Goyo, wenn es die Quote hebt.
// ponytail: Angriffsziele und Unterfragen wählen die Faustregeln (nicht verzweigt); Setzen gehört nicht zur Suche; Tiefe 3.

const MAX_DEPTH = 3;
const MAX_STEPS = 120;

/**
 * Obere Schranke des Schadens in diesem Zug aus Daten, die der Bot kennt. Körper = eigene Monster + Monster auf der Hand + je eine
 * Karte, die suchen, ziehen oder nachlegen kann (Rolle in der Kontext-DB), höchstens 5. Ihr Wert: die stärksten ATK aus Feld, Hand,
 * eigener Decklist (so viele wie Sucher) und Extra Deck (ein Synchro braucht 2 Körper, also höchstens Körper/2), dazu das stärkste
 * offene Gegnermonster (Übernahme wie Brain Control). Gegnermonster blocken in der Schranke nicht, Entfernen ändert sie also nicht.
 * Liegt eine Karte in Hand oder Feld, die laut Kontext-DB eine OTK ermöglicht und kein Entferner ist (Substitoad, Des Frog, Limiter
 * Removal, Future/Overload Fusion, Return), zählt das Körperzählen nicht: dann sucht der Bot immer.
 * ponytail: ATK-Erhöhungen und Burn anderer Karten fehlen; Main 2 gilt als 0.
 */
export function bound(g, m, opts, kb = null) {
  const { table } = opts;
  if (m.type === M.SELECT_IDLECMD && g.phase === MAIN2) return 0;
  const v = g.view(); const own = v[g.bot]; const foe = v[g.me];
  const atk = (c) => Math.max(0, c.attack ?? table.data.get(c.code)?.attack ?? 0);
  const sum = (xs) => xs.reduce((a, b) => a + b, 0);
  if (m.type === M.SELECT_BATTLECMD) return sum(m.attacks.map((c) => atk(own.mz[c.sequence] ?? c)));
  const monster = (code) => !!(table.data.get(code)?.type & TYPE_MONSTER);
  const atkOf = (codes, n) => codes.filter(monster).map((code) => Math.max(0, table.data.get(code)?.attack ?? 0)).sort((a, b) => b - a).slice(0, n);
  const field = own.mz.filter(Boolean);
  const hand = own.hand.map((c) => c.code);
  const mine = [...hand, ...field.map((c) => c.code), ...own.st.filter(Boolean).map((c) => c.code), own.field?.code].filter(Boolean);
  const roles = (code) => kb?.info(code)?.roles ?? [];
  const otk = (code) => (kb.info(code)?.enables ?? []).includes('otk') && !roles(code).includes('removal');
  if (!kb || mine.some(otk)) return Infinity;
  const fetchers = mine.filter((code) => roles(code).some((r) => ['search', 'extender', 'draw', 'recursion'].includes(r))).length;
  const bodies = Math.min(5, field.length + hand.filter(monster).length + fetchers);
  const pool = [...field.map(atk), ...atkOf(hand, 5), ...atkOf(opts.bot.main, fetchers), ...atkOf(own.extra.map((c) => c.code), Math.floor(bodies / 2))];
  const steal = Math.max(0, ...foe.mz.filter((c) => c && !(c.position & P.FACEDOWN)).map(atk));
  return sum(pool.sort((a, b) => b - a).slice(0, bodies)) + steal;
}

/** Optionen der Suche an einer eigenen Frage: Aktivieren, Beschwören, Battle Phase; in der Battle Phase Angriffe und Aktivieren. */
function options(m) {
  const out = []; const seen = new Set();
  const add = (o) => { const key = JSON.stringify(o); if (!seen.has(key)) { seen.add(key); out.push(o); } };
  if (m.type === M.SELECT_BATTLECMD) {
    m.attacks.forEach((c) => add({ action: BATTLE.SELECT_BATTLE, code: c.code, battle: true }));
    m.chains.forEach((c) => add({ action: BATTLE.SELECT_CHAIN, code: c.code, battle: true }));
  } else {
    for (const action of [IDLE.SELECT_ACTIVATE, IDLE.SELECT_SPECIAL_SUMMON, IDLE.SELECT_SUMMON]) m[LIST[action][0]].forEach((c) => add({ action, code: c.code }));
    if (m.to_bp) add({ action: IDLE.TO_BP, code: null });
  }
  return out;
}

/**
 * Eine Welt bis Zugende: Trail, dann check, dann Plan nachspielen; danach Faustregeln (Bot) und Reaktionen (Gegner).
 * Ergebnis { won, next (erste Aktion nach dem Plan), options (an dieser Stelle) }, oder null nur, wenn die Welt nicht zum echten
 * Spiel passt (Trail nicht nachspielbar, check falsch, Engine-Fehler davor). Zerbricht der Plan danach (z. B. eine Falle hat das
 * Schlüsselmonster zerstört, der Angriff fehlt), ist das eine Niederlage der Line: { won: false }.
 * Mit foe zusätzlich before (Stand beim check, mit lp [eigen, Gegner]) und end (Stand am Ende, ebenso) für die Messung in whatIf.
 * foe = { code } (Was wäre wenn): Ab dem check passt der Gegner im Bot-Zug bei jeder freiwilligen Kette, außer er kann eine Karte
 * mit diesem Passcode aktivieren (dann tut er das); code 0 = er passt immer. Ohne foe reagiert er nach den Faustregeln (unverändert).
 */
export function playOut(opts, start, trail, plan, check, foe = null) {
  const { lib, table, scripts } = opts;
  let k = 0; let failed = false; let fits = false; let next = null; let opts2 = null; let before = null;
  // Zustände nur mit foe: die Gewinnersuche braucht sie nicht (Engine-Abfragen kosten Zeit)
  const state = (g) => { if (!foe) return undefined; try { return { ...sides(g, table), lp: [g.lp[g.bot], g.lp[g.me]] }; } catch { return null; } };
  const prefix = [...trail, ...plan];
  const fail = (m) => { failed = true; return endTurn(m); };
  const botHook = (m, g) => {
    if ((m.type !== M.SELECT_IDLECMD && m.type !== M.SELECT_BATTLECMD) || g.turn !== 2 || failed) return undefined;
    if (k === trail.length && !fits) { if (!check(g)) return fail(m); fits = true; before = state(g); }
    if (k < prefix.length) { const r = replay(m, prefix[k], g); k += 1; return r ?? fail(m); }
    k += 1;
    const r = botPlay(m, table, g) || botAnswer(m, table, g);
    if (!next) { next = actionOf(m, r); opts2 = options(m); }
    return r;
  };
  let g = null;
  try {
    g = newGame({ lib, table, scripts, lean: true, me: opts.me, bot: opts.bot, start, seed: [1n, 1n, 1n, 1n], botPlays: true, botHook, stopTurn: 3 });
    const mirror = Object.assign(Object.create(g), { bot: g.me, me: g.bot });
    let turn = 0;
    for (let i = 0; g.prompt && !(failed && !fits) && i < MAX_STEPS; i += 1) {
      const m = g.prompt;
      if (g.turn !== turn) { turn = g.turn; mirror.botActs = 0; }
      const pass = m.type === M.SELECT_CHAIN && !m.forced ? { type: R.SELECT_CHAIN, index: null } : m.type === M.SELECT_EFFECTYN ? { type: R.SELECT_EFFECTYN, yes: false } : null;
      const own = foe && pass?.type === R.SELECT_CHAIN && fits && foe.code ? m.selects.findIndex((c) => c.code === foe.code) : -1;
      g.respond(own >= 0 ? { type: R.SELECT_CHAIN, index: own } : g.turn === 1 || foe ? pass ?? botAnswer(m, table, mirror) : botPlay(m, table, mirror) || botAnswer(m, table, mirror));
    }
    if (!fits) return null;
    return { won: g.winner === g.bot, next, options: failed ? [] : opts2 ?? [], before, end: state(g) };
  } catch { return fits && g ? { won: g.winner === g.bot, next, options: [], before, end: state(g) } : null; } finally { g?.close(); }
}

/**
 * Sucht tödliche Lines für die aktuelle Frage und nimmt die robusteste: höchste Siegquote über ALLE Probewelten (auch Welten, in
 * denen der Gegner gezogene Fallen aktiviert), bei Gleichstand die kürzere. Gesammelt wird, bis das Budget (Starts) erschöpft ist
 * oder eine Line in jeder Welt gewinnt. Ergebnis null (Vorfilter, keine Line) oder { plan, first, wins, worlds, rate, lines, starts }.
 * Liest nur die bereinigte Ansicht vom Zuganfang (g.liveStart) und Öffentliches.
 */
export function findLethal(opts, g, m, ctx, { worlds = 4, budget = 100, kb = null } = {}) {
  remember(g, opts);
  if (bound(g, m, opts, kb) < g.lp[g.me]) return null;
  const real = print(g.view(), g.bot, g.me, g.lp, g.phase);
  const check = (x) => print(x.view(), x.bot, x.me, x.lp, x.phase) === real;
  const info = { bot: g.bot, me: g.me, lp: g.liveStart.lp, botMain: opts.bot.main, meMain: opts.me.main, table: opts.table, weights: ctx.tendencies ?? {} };
  const starts = Array.from({ length: worlds }, (_, w) => snapshot(g.liveStart.view, info, seededRandom(seedWords(...opts.seed, g.turn, w, 2)))); // 2 = Gewinnersuche
  const trail = g.liveTrail;
  let used = 0; let best = null; const tried = new Set();
  const floor = Math.max(Math.min(worlds, 2), Math.ceil(worlds / 2)); // so viele Welten muss eine Line mindestens gemessen haben
  const judge = (plan, home) => { // die Line in allen Welten nachspielen
    const key = JSON.stringify(plan);
    if (tried.has(key)) return;
    tried.add(key);
    let wins = 0; let measured = 0;
    for (const s of starts) {
      const r = s === home ? { won: true } : (used += 1, playOut(opts, s, trail, plan, check));
      if (r) { measured += 1; wins += r.won ? 1 : 0; }
    }
    // Nicht messbare Welten zählen bis zur Untergrenze als verloren: 1 von 1 ist kein Beweis.
    const line = { plan, first: plan[0], wins, worlds: measured, rate: wins / Math.max(measured, floor), all: measured === worlds };
    if (!best || line.rate > best.rate + 1e-9 || (Math.abs(line.rate - best.rate) <= 1e-9 && plan.length < best.plan.length)) best = line;
  };
  const done = () => used >= budget || (best?.rate === 1 && best.all);
  const dfs = (start, plan) => {
    used += 1;
    const r = playOut(opts, start, trail, plan, check);
    if (!r) return;
    if (r.won) { const line = r.next ? [...plan, r.next] : plan; if (line.length) judge(line, start); }
    if (plan.length >= MAX_DEPTH) return;
    for (const o of r.options) { if (done()) return; dfs(start, [...plan, o]); }
  };
  for (const start of starts) { if (done()) break; dfs(start, []); }
  g.lethalSpent = (g.lethalSpent ?? 0) + used; // das Budget gilt je Zug (index.js), nicht je Frage
  if (!best) return null;
  const { all, ...line } = best;
  return { ...line, lines: tried.size, starts: used };
}

// --- Was wäre wenn ---------------------------------------------------------------------------------------------------------
// „Was bringt mir diese Aktion im Vergleich zu jener?“, „Was ist, wenn der Gegner Karte X aktiviert?“, „Kann ich noch aufholen?“,
// „Bin ich bereit, das Risiko einzugehen?“ Am Zuganfang-Anker (anchor 'zuganfang') spielt der Bot seine besten Kandidaten in einer
// kleinen Matrix Kandidat × Szenario bis Zugende durch (Battle Phase inklusive, danach Faustregeln). Szenario = „der Gegner
// aktiviert Karte X“ (die Karte wird in den verdeckten Platz der Probewelt gelegt, plant) oder „nichts“ (er passt immer). Die
// Szenarien und ihre Wahrscheinlichkeiten kommen aus dem Belief (riskOf.threats), nie aus der echten verdeckten Karte.
// Alle Zellen nutzen dieselben Starts (gepaart). Zelle = combine(measure(vorher, Zugende)) + lp · (LP-Verlust Gegner − eigen)/1000
// + 5 bei Sieg. Je Kandidat: E = V0 + Σ p_s (V_s − V0) − risk · Σ p · Verlust (Bedrohungen außerhalb der Matrix, analytisch),
// W = schlechteste Zelle mit p ≥ 0,15. Gewählt wird nach E − λ (E − W) (chooseRisk): λ = caution, halbiert, wenn der Bot hinten
// liegt, mal 1,5, wenn er vorn liegt. Dazu eine Zeile „Nichtstun“ (Battle Phase bzw. Zugende, nur im Szenario „nichts“ gemessen):
// Ist sie am besten, geht der Bot weiter, statt in die Falle zu spielen.
// ponytail: Szenarien gelten als einander ausschließend (p0 = 1 − Σ p); zwei gesetzte Bedrohungen gleichzeitig spielt keine Zelle.

const WI_WORLDS = 2; const WI_SCENARIOS = 2; const WI_MIN_P = 0.15;

/**
 * Probewelt mit der vermuteten Karte `code` im verdeckten Gegner-Platz `slot` (Zauber-/Fallenzone, 5 = Feldzauber). Die Menge bleibt
 * gleich: Die Karte tauscht den Code mit einer Kopie aus seinem Deck oder seiner Hand. Kopie des Starts, oder null (kein Platz).
 */
export function plant(start, slot, code) {
  const cards = start.cards.map((c) => ({ ...c }));
  const at = cards.find((c) => c.side === 'me' && c.location === L.SZONE && c.sequence === slot && c.position & P.FACEDOWN);
  if (!at) return null;
  if (at.code !== code) {
    const twin = cards.find((c) => c.side === 'me' && (c.location === L.DECK || c.location === L.HAND) && c.code === code);
    if (twin) twin.code = at.code; // ponytail: ohne freie Kopie (alle in anderen gesetzten Plätzen) liegt eine Kopie zu viel im Spiel
    at.code = code;
  }
  return { ...start, cards };
}

/** Risikobereitschaft: score = E − λ (E − W). lead ≤ −2 (hinten): λ/2, lead ≥ 2 (vorn): λ · 1,5. Rein, setzt row.score. */
export function chooseRisk(rows, caution, lead) {
  const lambda = lead <= -2 ? caution / 2 : lead >= 2 ? caution * 1.5 : caution;
  for (const r of rows) r.score = r.E - lambda * (r.E - r.W);
  return { best: rows.reduce((a, b) => (b.score > a.score + 1e-9 ? b : a)), lambda };
}

/** Vorsprung aus öffentlichen Zahlen: Karten (Hand + Feld) eigen − Gegner + LP-Differenz / 2000. */
export function leadOf(g) {
  const v = g.view();
  const n = (s) => s.hand.length + [...s.mz, ...s.st, s.field].filter(Boolean).length;
  return n(v[g.bot]) - n(v[g.me]) + (g.lp[g.bot] - g.lp[g.me]) / 2000;
}

/** Wert einer Zelle aus playOut (before/end) und seine Teile für die Erklärung. */
function cellOf(r, potential, ctx) {
  const s = combine(measure(r.before, r.end, ctx), potential, ctx.weights);
  const lp = ((ctx.weights.lp ?? 0.5) * ((r.before.lp[1] - r.end.lp[1]) - (r.before.lp[0] - r.end.lp[0]))) / 1000;
  const win = r.won ? 5 : 0;
  return { value: s.total + lp + win, cards: s.parts.raw, board: s.total - s.parts.raw, lp: lp + win };
}
const avg = (xs) => (!xs.length ? null : Object.fromEntries(Object.keys(xs[0]).map((k) => [k, xs.reduce((a, x) => a + x[k], 0) / xs.length])));

const short = (name) => name.replace(/^[^-]+ - /, '').split(/,| the /)[0]; // „Blackwing - Sirocco the Dawn“ → „Sirocco“
const num = (x) => (Math.abs(x) < 0.05 ? '0' : x.toFixed(1).replace('.', ',').replace('-', '−'));
const pct = (p) => `${Math.round(p * 100)} %`;

/**
 * Was wäre wenn für die aktuelle Frage. results = evaluateLive(...).results. budget = playOuts, die dieser Zug noch hat.
 * Ergebnis null (kein Anker, keine Bedrohung, Budget zu klein) oder { chosen (Kandidat aus results oder die Zeile „Nichtstun“ mit
 * response), log, cost }.
 */
export function whatIf(opts, g, m, ctx, results, kb, budget) {
  if (!kb || g.liveStart?.turn !== g.turn) return null;
  const free = (r) => r.total - (r.parts.risk ?? 0); // ungestörter Wert
  const pos = results.filter((r) => r.first && free(r) > 1e-9);
  const byFree = [...pos].sort((a, b) => free(b) - free(a));
  const bestLive = [...pos].sort((a, b) => b.total - a.total)[0];
  let cands = [...new Set([byFree[0], byFree[1], bestLive].filter(Boolean))];
  const pool = new Map();
  for (const t of cands.flatMap((r) => r.risk?.threats ?? [])) if (!pool.has(t.code)) pool.set(t.code, t);
  if (!pool.size) return null;
  const scen = [...pool.values()].sort((a, b) => b.p - a.p).slice(0, WI_SCENARIOS);
  const hits = (r, s) => (r.risk?.threats ?? []).some((t) => t.code === s.code);
  const cost = (list) => WI_WORLDS * (1 + list.reduce((sum, r) => sum + 1 + scen.filter((s) => hits(r, s)).length, 0)); // 1 = Nichtstun
  if (cost(cands) > budget) cands = cands.slice(0, 2);
  if (cost(cands) > budget) return null;

  const real = print(g.view(), g.bot, g.me, g.lp, g.phase);
  const check = (x) => print(x.view(), x.bot, x.me, x.lp, x.phase) === real;
  const info = { bot: g.bot, me: g.me, lp: g.liveStart.lp, botMain: opts.bot.main, meMain: opts.me.main, table: opts.table, weights: ctx.tendencies ?? {} };
  const starts = Array.from({ length: WI_WORLDS }, (_, w) => snapshot(g.liveStart.view, info, seededRandom(seedWords(...opts.seed, g.turn, w, 3)))); // 3 = Was wäre wenn
  let used = 0;
  const cell = (plan, potential, s = null) => {
    const xs = [];
    for (const st of starts) {
      const start = s && s.slot != null ? plant(st, s.slot, s.code) : st;
      if (!start) continue;
      used += 1;
      const r = playOut(opts, start, g.liveTrail, plan, check, { code: s ? s.code : 0 });
      if (r?.before && r.end) xs.push(cellOf(r, potential, ctx));
    }
    return avg(xs);
  };
  const w = ctx.weights.weights.risk ?? 0;
  const p0 = Math.max(0, 1 - scen.reduce((a, s) => a + s.p, 0));
  const rows = [];
  const pass = m.to_bp ? IDLE.TO_BP : IDLE.TO_EP;
  const idle = cell([{ action: pass, code: null }], null);
  if (idle) rows.push({ label: 'Nichtstun', response: { type: R.SELECT_IDLECMD, action: pass, index: null }, free: 0, cells: [{ scenario: 'nichts', p: p0, ...idle, sim: true }], E: idle.value, W: idle.value });
  for (const r of cands) {
    const v0 = cell([r.first], r.potential);
    if (!v0) continue;
    const cells = [{ scenario: 'nichts', p: p0, ...v0, sim: true }];
    for (const s of scen) {
      const t = (r.risk?.threats ?? []).find((x) => x.code === s.code);
      const vs = t ? cell([r.first], r.potential, s) : null;
      // Trifft die Bedrohung nicht (oder ist keine Welt messbar): Wert von „nichts“, bzw. analytisch V0 − risk · Verlust
      cells.push({ scenario: s.card, p: s.p, ...(vs ?? (t ? { ...v0, value: v0.value - w * t.loss, board: v0.board - w * t.loss } : v0)), sim: !!vs });
    }
    const outside = (r.risk?.threats ?? []).filter((t) => !scen.some((s) => s.code === t.code));
    const E = v0.value + cells.slice(1).reduce((a, c) => a + c.p * (c.value - v0.value), 0) - w * outside.reduce((a, t) => a + t.p * t.loss, 0);
    const counted = cells.filter((c) => c.p >= WI_MIN_P).map((c) => c.value);
    rows.push({ label: short(opts.table.name(r.first.code)), result: r, free: free(r), cells, E, W: counted.length ? Math.min(...counted) : E });
  }
  g.whatIfSpent = (g.whatIfSpent ?? 0) + used;
  if (rows.length < 2 || !rows.some((x) => x.result)) return null;
  const lead = leadOf(g);
  const { best, lambda } = chooseRisk(rows, ctx.weights.caution ?? 0.5, lead);
  const why = explain(rows, best, scen, lead, lambda, g);
  return {
    chosen: best.result ?? { label: best.label, response: best.response, total: 0 },
    cost: used,
    log: {
      scenarios: [{ card: 'nichts', p: p0 }, ...scen.map((s) => ({ card: s.card, p: s.p, slot: s.slot }))],
      rows: rows.map((x) => ({ label: x.label, cells: x.cells, E: x.E, W: x.W, score: x.score })), caution: lambda, lead, why, cost: used
    }
  };
}

/**
 * Deutscher Begründungssatz aus den gemessenen Zellen: gewählt gegen die ungestört beste Aktion (alt), im für alt teuersten
 * Szenario. Schadet keine Bedrohung alt, entscheidet der Wert bis Zugende (z. B. Brain Control: das Monster geht am Ende zurück).
 */
function explain(rows, best, scen, lead, lambda, g) {
  const acts = rows.filter((x) => x.result);
  const alt = acts.reduce((a, b) => (b.free > a.free ? b : a));
  const lossIn = (x, i) => x.cells[0].value - x.cells[i + 1].value; // i = Szenario
  const i = scen.map((_, k) => k).reduce((a, k) => (scen[k].p * lossIn(alt, k) > scen[a].p * lossIn(alt, a) ? k : a), 0);
  const s = scen[i]; const L = lossIn(alt, i);
  const parts = (c, base = { cards: 0, board: 0, lp: 0 }) => `Karten ${num(c.cards - base.cards)}, Brett ${num(c.board - base.board)}, LP ${num(c.lp - base.lp)}`;
  const loss = (x) => { const d = lossIn(x, i); const p = parts(x.cells[i + 1], x.cells[0]); return d > 0.05 ? `verliert dann ${num(d)} (${p})` : d < -0.05 ? `gewinnt dann ${num(-d)} (${p})` : 'verliert dann nichts'; };
  const lp = `LP ${g.lp[g.bot]} zu ${g.lp[g.me]}`;
  const mood = lead <= -2 ? `Ich liege hinten (${lp}), Vorsicht halbiert. ` : lead >= 2 ? `Ich liege vorn (${lp}), Vorsicht mal 1,5. ` : '';
  const tail = `Vorsicht ${num(lambda)} → ${best.label}.`;
  if (best === alt) return `${mood}${alt.label} trotz ${s.card} (${pct(s.p)}): ${loss(alt)}. Erwartung ${num(alt.E)}, schlimmstenfalls ${num(alt.W)}, ${tail}`;
  const vs = `Erwartung ${num(best.E)} gegen ${num(alt.E)}, schlimmstenfalls ${num(best.W)} gegen ${num(alt.W)}, ${tail}`;
  if (L <= 0.05) return `${mood}${best.label} statt ${alt.label}: Bis Zugende gespielt bringt ${alt.label} ${num(alt.cells[0].value)} (${parts(alt.cells[0])}), ${best.label} ${num(best.cells[0].value)}. ${vs}`;
  const when = s.slot == null ? `Wenn der Gegner ${s.card} aktiviert (${pct(s.p)})` : `Wenn die gesetzte Karte ${s.card} ist (${pct(s.p)})`;
  return `${mood}${best.label} statt ${alt.label}: ${when}, ${alt.label} ${loss(alt)}; ${best.label} ${best.result ? loss(best) : 'verliert dann nichts'}. ${vs}`;
}
