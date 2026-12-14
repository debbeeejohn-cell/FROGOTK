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
import { newGame, seededRandom, seedWords, botAnswer, P, M, R, IDLE, BATTLE } from '../duel-core.js';
import { botPlay } from '../decide.js';
import { unseenPool, faceDownOdds } from '../guess.js';
import { counted, snapshot } from '../lookahead.js';
import { sanitize, LIST, evaluateMain, actionOf, replay, endTurn } from './probe.js';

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
  const zone = [...foe.st, foe.field].filter(Boolean);
  const down = zone.filter((c) => c.position & P.FACEDOWN);
  const up = zone.filter((c) => !(c.position & P.FACEDOWN));
  let odds = [];
  if (opts.perfectInfo !== true && down.length) {
    const seen = [...foe.mz, ...foe.st, foe.field].filter((c) => c && !(c.position & P.FACEDOWN)).concat(foe.gy, foe.banished).map((c) => c.code);
    odds = faceDownOdds(unseenPool(counted(opts.me.main), seen), ctx.tendencies ?? {}, (code) => !(table.data.get(code)?.type & TYPE_MONSTER));
  }
  const beliefs = [
    ...down.map((c) => ({ from: 'set', odds: opts.perfectInfo === true ? [{ card: c.code, p: 1 }] : odds })), // perfectInfo: nur Tests/Gegenproben
    ...up.map((c) => ({ from: 'field', odds: [{ card: c.code, p: 1 }] }))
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
  for (const { from, odds: belief } of beliefs) {
    let p = 0;
    for (const { card, p: q } of belief) {
      const hits = q > 0 ? events.flatMap((ev) => kb.hits(card, ev).filter((e) => LOSES.includes(e.does) && (e.from ?? from) === from).map((e) => ({ e, ev }))) : [];
      if (!hits.length) continue;
      const worst = hits.reduce((a, h) => (lossOf(h) > lossOf(a) ? h : a));
      const loss = lossOf(worst);
      p += q; mass += q; weighted += q * loss;
      const t = threats.get(card) ?? { miss: 1, does: worst.e.does, loss };
      t.miss *= 1 - q; threats.set(card, t);
    }
    miss *= 1 - p;
  }
  const hit = 1 - miss;
  return {
    value: mass ? (hit * weighted) / mass : 0, p: hit,
    threats: [...threats].map(([card, t]) => ({ card: table.name(card), p: 1 - t.miss, does: t.does, loss: t.loss })).sort((a, b) => b.p - a.p)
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
 */
export function playOut(opts, start, trail, plan, check) {
  const { lib, table, scripts } = opts;
  let k = 0; let failed = false; let fits = false; let next = null; let opts2 = null;
  const prefix = [...trail, ...plan];
  const fail = (m) => { failed = true; return endTurn(m); };
  const botHook = (m, g) => {
    if ((m.type !== M.SELECT_IDLECMD && m.type !== M.SELECT_BATTLECMD) || g.turn !== 2 || failed) return undefined;
    if (k === trail.length && !fits) { if (!check(g)) return fail(m); fits = true; }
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
      g.respond(g.turn === 1 ? pass ?? botAnswer(m, table, mirror) : botPlay(m, table, mirror) || botAnswer(m, table, mirror));
    }
    if (!fits) return null;
    return { won: g.winner === g.bot, next, options: failed ? [] : opts2 ?? [] };
  } catch { return fits && g ? { won: g.winner === g.bot, next, options: [] } : null; } finally { g?.close(); }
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
