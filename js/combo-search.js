// Combo-Suche für den Bot: Am Anfang seiner Hauptphase sucht er in einer Probewelt eine Folge von Entscheidungen, die den
// Gegner IN DIESEM ZUG auf 0 LP bringt (Frog-OTK-Lines aus docs/ai/frog-otk.md: Open 8k, Lil-Arm, Anti-Tyt, ...). Gefunden:
// Er spielt sie im echten Duell nach, Schritt für Schritt nach Kartenname. Weicht das echte Duell ab, gibt er den Plan auf.
// Die Probewelt (js/lookahead.js snapshot) kennt nur, was der Bot sehen darf: eigene Karten, das öffentliche Brett des
// Gegners, sein eigenes Deck als Inhalt ohne Reihenfolge. Gegnerhand: leer.
// Suche: Tiefensuche mit wenigen Abweichungen (limited discrepancy search). Die Reihenfolge der Optionen kommt aus den Regeln
// des Videos (KEEP in js/decide.js, Synchro zuerst, Substitoad als Normalbeschwörung); meist trifft schon der erste Pfad.
// ponytail: Gegnerhand leer, also keine Rücksicht auf Gorz, Kalut, Crow; verdeckte Gegnerkarten geschätzt wie im Lookahead.
// Budget in Knoten (Entscheidungen); Laufzeit siehe findLine.
import { newGame, seededRandom, L, P, M, R, IDLE, BATTLE } from './duel-core.js';
import { snapshot } from './lookahead.js';
import { KEEP } from './decide.js';

const BUDGET = +(globalThis.process?.env?.COMBO_BUDGET ?? 3000); const TIME_MS = +(globalThis.process?.env?.COMBO_MS ?? 2000); // Grenzen je Suche
const MAX_DISC = 2; const MAX_SEARCHES_PER_TURN = 2; const MAIN1 = 4;
const GIVE = new Set([500, 501, 503, 504]); const RTOHAND = 505; // HINTMSG RELEASE, DISCARD, REMOVE, TOGRAVE, RTOHAND
const NORMAL_SUMMON = { Substitoad: 0, 'Swap Frog': 1, Unifrog: 2, 'Fishborg Blaster': 3, 'Dupe Frog': 4, 'Treeborn Frog': 5 };
const SYNCHRO = {
  crash: ['Armory Arm', 'Colossal Fighter', 'Brionac, Dragon of the Ice Barrier', 'Goyo Guardian'],
  set: ['Black Rose Dragon', 'Goyo Guardian', 'Brionac, Dragon of the Ice Barrier', 'Armory Arm'],
  open: ['Goyo Guardian', 'Brionac, Dragon of the Ice Barrier', 'Magical Android', 'Gaia Knight, the Force of Earth', 'Armory Arm']
};
const UNUSED_PROCS = ['proc_xyz.lua', 'proc_pendulum.lua', 'proc_link.lua', 'proc_skill.lua', 'proc_rush.lua', 'proc_maximum.lua'];
const DUMMY = 'Mirror Force'; // Zugkarte ohne Wirkung aus der Hand (Falle): der Gegner der Probewelt zieht sie

/** Optionen einer Frage, gleiche Karten (Name, Ort, Besitzer) nur einmal. */
export function options(m, table) {
  const key = (c) => `${table.name(c.code)}@${c.location}.${c.controller}`;
  const uniq = (list) => { const seen = new Set(); return list.map((c, i) => [c, i]).filter(([c]) => !seen.has(key(c)) && seen.add(key(c))); };
  const sets = (cards, min, max) => {
    const out = []; const seen = new Set();
    const rec = (from, acc, k) => {
      if (out.length >= 40) return;
      if (acc.length === k) { const sig = acc.map((i) => key(cards[i])).sort().join('|'); if (!seen.has(sig)) { seen.add(sig); out.push([...acc]); } return; }
      for (let i = from; i < cards.length; i += 1) { acc.push(i); rec(i + 1, acc, k); acc.pop(); }
    };
    for (let k = Math.max(1, min); k <= Math.min(max, min + 1, cards.length); k += 1) rec(0, [], k);
    return out;
  };
  switch (m.type) {
    case M.SELECT_IDLECMD: return [
      ...(m.to_bp ? [{ type: R.SELECT_IDLECMD, action: IDLE.TO_BP, index: null }] : []),
      ...uniq(m.special_summons).map(([, i]) => ({ type: R.SELECT_IDLECMD, action: IDLE.SELECT_SPECIAL_SUMMON, index: i })),
      ...uniq(m.activates).map(([, i]) => ({ type: R.SELECT_IDLECMD, action: IDLE.SELECT_ACTIVATE, index: i })),
      ...uniq(m.summons).map(([, i]) => ({ type: R.SELECT_IDLECMD, action: IDLE.SELECT_SUMMON, index: i }))];
    case M.SELECT_BATTLECMD: return uniq(m.attacks).map(([, i]) => ({ type: R.SELECT_BATTLECMD, action: BATTLE.SELECT_BATTLE, index: i }));
    case M.SELECT_CARD: case M.SELECT_TRIBUTE: return sets(m.selects, m.min, m.max).map((s) => ({ type: m.type === M.SELECT_CARD ? R.SELECT_CARD : R.SELECT_TRIBUTE, indicies: s }));
    case M.SELECT_UNSELECT_CARD: return [...(m.can_finish ? [{ type: R.SELECT_UNSELECT_CARD, index: null }] : []), ...uniq(m.select_cards).map(([, i]) => ({ type: R.SELECT_UNSELECT_CARD, index: i }))];
    case M.SELECT_CHAIN: return [...(m.forced ? [] : [{ type: R.SELECT_CHAIN, index: null }]), ...uniq(m.selects).map(([, i]) => ({ type: R.SELECT_CHAIN, index: i }))];
    case M.SELECT_EFFECTYN: return [{ type: R.SELECT_EFFECTYN, yes: true }, { type: R.SELECT_EFFECTYN, yes: false }];
    case M.SELECT_YESNO: return [{ type: R.SELECT_YESNO, yes: true }, { type: R.SELECT_YESNO, yes: false }];
    case M.SELECT_OPTION: return m.options.map((_, i) => ({ type: R.SELECT_OPTION, index: i }));
    case M.SELECT_POSITION: return [{ type: R.SELECT_POSITION, position: m.positions & P.FACEUP_ATTACK ? P.FACEUP_ATTACK : P.FACEUP_DEFENSE }];
    case M.SELECT_SUM: {
      const lvl = (c) => c.amount & 0xffff; const target = (m.amount & 0xffff) - m.selects_must.reduce((t, c) => t + lvl(c), 0);
      const out = []; const seen = new Set();
      for (let mask = 1; mask < 1 << Math.min(m.selects.length, 12); mask += 1) {
        const picked = m.selects.map((_, k) => k).filter((k) => mask & (1 << k));
        const sig = picked.map((k) => key(m.selects[k])).sort().join('|');
        if (picked.reduce((t, k) => t + lvl(m.selects[k]), 0) === target && !seen.has(sig)) { seen.add(sig); out.push({ type: R.SELECT_SUM, indicies: picked }); }
      }
      return out;
    }
    default: return [];
  }
}

/** Optionen in der Reihenfolge der Video-Regeln; g ist die Probewelt (Frog-Seite = g.me). */
export function ordered(m, g, table) {
  const o = options(m, table);
  const name = (c) => table.name(c.code);
  if (m.type === M.SELECT_IDLECMD) {
    const [mine, foe] = [g.view()[g.me], g.view()[1 - g.me]];
    const atk = mine.mz.filter((c) => c && c.position === P.FACEUP_ATTACK).reduce((t, c) => t + c.attack, 0);
    const lethal = !foe.mz.some(Boolean) && atk >= g.lp[1 - g.me];
    // Erst Material erzeugen (Monstereffekte auf dem Feld und im Friedhof, Beschwörungen aus der Hand), Synchros zuletzt
    // Synchro nach Lage (Video): Monster in Angriff beim Gegner -> Armory Arm, Colossal; verdeckt -> Black Rose; leer -> Goyo, Brionac
    const up = foe.mz.some((c) => c && c.position === P.FACEUP_ATTACK); const down = foe.mz.some((c) => c && c.position & P.FACEDOWN);
    const wish = up ? SYNCHRO.crash : down ? SYNCHRO.set : SYNCHRO.open;
    const synchro = (c) => 3 + ((wish.indexOf(name(c)) + 1 || wish.length + 1) / 100);
    const rank = (r) => (r.action === IDLE.TO_BP ? (lethal ? -1 : 9)
      : r.action === IDLE.SELECT_ACTIVATE ? (m.activates[r.index].location & (L.MZONE | L.GRAVE) ? 0 : 4)
        : r.action === IDLE.SELECT_SPECIAL_SUMMON ? (m.special_summons[r.index].location === L.EXTRA ? synchro(m.special_summons[r.index]) : 1)
          : 2 + (NORMAL_SUMMON[name(m.summons[r.index])] ?? 6) / 10);
    return o.sort((a, b) => rank(a) - rank(b));
  }
  if (m.type === M.SELECT_BATTLECMD) return o.sort((a, b) => g.view()[g.me].mz[m.attacks[b.index].sequence]?.attack - g.view()[g.me].mz[m.attacks[a.index].sequence]?.attack);
  // Eigene Trigger aus dem Friedhof annehmen (Colossal Fighter holt sich zurück); sonst bei freiwilligen Ketten erst passen
  if (m.type === M.SELECT_CHAIN) return o.sort((a, b) => (a.index != null && m.selects[a.index].location === L.GRAVE ? -1 : 0) - (b.index != null && m.selects[b.index].location === L.GRAVE ? -1 : 0));
  if (![M.SELECT_CARD, M.SELECT_TRIBUTE, M.SELECT_SUM, M.SELECT_UNSELECT_CARD].includes(m.type)) return o;
  const cards = m.type === M.SELECT_UNSELECT_CARD ? m.select_cards : m.selects;
  // Hergeben: entbehrlichste zuerst (Token, Fishborg, ...); Swap Frog bounct sich selbst. Sonst: stärkste Karte zuerst (Des Frog aus dem Deck).
  const TUNER = 0x1000;
  const keep = (c) => (g.meHint === RTOHAND && name(c) === 'Swap Frog' ? -1 : /Token/.test(name(c)) ? -0.5
    : c.location === L.MZONE && table.data.get(c.code)?.type & TUNER ? 8 : KEEP[name(c)] ?? 5); // Tuner auf dem Feld = Synchro-Material
  const give = GIVE.has(g.meHint) || g.meHint === RTOHAND;
  const cost = (r) => (r.indicies ?? (r.index == null ? [] : [r.index])).reduce((t, i) => t + (give ? keep(cards[i]) : -(table.data.get(cards[i].code)?.attack ?? 0) / 1000), 0);
  return o.sort((a, b) => cost(a) - cost(b));
}

/** Startstellung der Probewelt: die Frog-Seite (echter Bot) wird zu „me“, damit alle ihre Fragen hier ankommen. */
export function probeStart(g, opts) {
  const s = snapshot(g.view(), { bot: g.bot, me: g.me, lp: g.lp, botMain: opts.bot.main, meMain: opts.me.main, table: opts.table }, seededRandom([...opts.seed].reverse()));
  const dummy = [...opts.table.data.keys()].find((code) => opts.table.name(code) === DUMMY);
  const cards = s.cards.filter((c) => !(c.side === 'me' && (c.location === L.HAND || c.location === L.DECK)))
    .map((c) => ({ ...c, side: c.side === 'bot' ? 'me' : 'bot' }));
  for (let i = 0; i < 5; i += 1) cards.unshift({ side: 'bot', code: dummy, location: L.DECK, sequence: 0, position: P.FACEDOWN_DEFENSE });
  return { lp: { me: s.lp.bot, bot: s.lp.me }, cards };
}

const LIST = { [IDLE.SELECT_SUMMON]: 'summons', [IDLE.SELECT_SPECIAL_SUMMON]: 'special_summons', [IDLE.SELECT_ACTIVATE]: 'activates' };
const describe = (m, r, table, frog) => {
  const card = (c) => ({ name: table.name(c.code), location: c.location, own: c.controller === frog, sequence: c.sequence });
  const cards = m.type === M.SELECT_IDLECMD ? (LIST[r.action] ? [m[LIST[r.action]][r.index]] : [])
    : m.type === M.SELECT_BATTLECMD ? [m.attacks[r.index]] : m.type === M.SELECT_UNSELECT_CARD ? (r.index == null ? [] : [m.select_cards[r.index]])
      : r.indicies ? r.indicies.map((i) => m.selects[i]) : m.type === M.SELECT_CHAIN && r.index != null ? [m.selects[r.index]] : [];
  return { type: m.type, response: r, cards: cards.map(card) };
};

/**
 * Sucht in der Probewelt start eine Folge bis zum Sieg in diesem Zug. Ergebnis: Liste der Schritte ({ type, response, cards })
 * oder null. opts: lib, table, scripts (wie newGame). budget = höchstens so viele Probeduelle.
 */
export function findLine(start, opts, budget = BUDGET) {
  const empty = { main: [], extra: [] };
  const scripts = { ...opts.scripts }; // Probeduelle laden nur, was es 2010 gab: Xyz, Pendulum, Link, Skills, Rush fallen weg (ca. 3 ms je Duell)
  for (const f of UNUSED_PROCS) scripts[f] = '';
  const replay = (path) => {
    const g = newGame({ lib: opts.lib, table: opts.table, scripts, me: empty, bot: empty, start, seed: [1n, 2n, 3n, 4n], second: true, stopTurn: 3 });
    const steps = [];
    for (const r of path) { if (!g.prompt || g.winner !== null) break; steps.push(describe(g.prompt, r, opts.table, g.me)); g.respond(r); }
    return { g, steps };
  };
  const name = (c) => c && `${opts.table.name(c.code)}${c.position}`;
  let nodes = 0; let found = null; const seen = new Set(); const until = Date.now() + TIME_MS;
  // Tiefensuche in Vorordnung. Laufzeit: Ein neues Duell kostet ca. 17 ms (utility.lua laden), ein Schritt darin unter 1 ms.
  // Deshalb läuft die erste Option eines Knotens im selben Duell weiter; nur Abweichungen starten ein Duell neu (Replay).
  // Abweichungen liegen auf einem Stapel, die tiefste zuerst: gleiche Reihenfolge wie die rekursive Fassung.
  const search = (maxDisc) => {
    const stack = [{ path: [], disc: 0 }];
    while (stack.length && !found && nodes < budget && Date.now() < until) {
      const { path, disc } = stack.pop();
      let g = null;
      try {
        const run = replay(path); g = run.g; const steps = run.steps;
        for (let d = disc; !found && nodes < budget;) {
          nodes += 1;
          if (g.winner === g.me) { found = steps; break; }
          if (!g.prompt || g.winner !== null || g.turn > 2) break;
          const key = JSON.stringify([g.view().map((v) => [v.hand.map(name).sort(), v.mz.map(name), v.st.map(name), v.gy.map(name).sort(), v.banished.length, v.deck]), g.lp, g.phase, g.prompt.type, d,
            g.prompt.type === M.SELECT_IDLECMD ? ['activates', 'special_summons', 'summons'].map((l) => g.prompt[l].map(name).sort()) : path.length]);
          if (seen.has(key)) break;
          seen.add(key);
          const next = ordered(g.prompt, g, opts.table);
          if (!next.length) break;
          if (d + 1 <= maxDisc) for (let i = next.length - 1; i >= 1; i -= 1) stack.push({ path: [...path, next[i]], disc: d + 1 });
          steps.push(describe(g.prompt, next[0], opts.table, g.me)); path.push(next[0]);
          g.respond(next[0]);
        }
      } catch { /* Engine-Fehler in der Probewelt: diesen Zweig verwerfen */ } finally { g?.close(); }
    }
  };
  for (let maxDisc = 0; maxDisc <= MAX_DISC && !found && nodes < budget && Date.now() < until; maxDisc += 1) { seen.clear(); search(maxDisc); }
  return found;
}

/** Antwort im echten Duell auf den nächsten Schritt des Plans; undefined = Frage gehört nicht zum Plan (Standard antwortet). */
function follow(plan, m, g, table) {
  const step = plan.steps[plan.at];
  if (!step) return undefined;
  if (step.type !== m.type) {
    if (m.type === M.SELECT_CHAIN && !m.forced) return { type: R.SELECT_CHAIN, index: null }; // die Probewelt passte hier ohne Frage
    if ([M.SELECT_PLACE, M.SELECT_DISFIELD, M.SORT_CARD, M.SORT_CHAIN].includes(m.type)) return undefined;
    plan.at = Infinity; return undefined; // abgewichen
  }
  const r = step.response;
  const same = (want) => (c) => c && table.name(c.code) === want.name && c.location === want.location && want.own === (c.controller === g.bot);
  const pick = (list, want) => { const hits = list.map((c, i) => [c, i]).filter(([c]) => same(want)(c)); return (hits.find(([c]) => c.sequence === want.sequence) ?? hits[0])?.[1] ?? -1; };
  let out = r;
  if (m.type === M.SELECT_IDLECMD && r.index != null) out = { ...r, index: pick(m[LIST[r.action]], step.cards[0]) };
  else if (m.type === M.SELECT_BATTLECMD) out = { ...r, index: pick(m.attacks, step.cards[0]) };
  else if (m.type === M.SELECT_UNSELECT_CARD && r.index != null) out = { ...r, index: pick(m.select_cards, step.cards[0]) };
  else if (m.type === M.SELECT_CHAIN && r.index != null) out = { ...r, index: pick(m.selects, step.cards[0]) };
  else if (r.indicies) {
    const used = new Set();
    for (const want of step.cards) { const i = m.selects.findIndex((c, k) => !used.has(k) && same(want)(c)); if (i >= 0) used.add(i); }
    out = { ...r, indicies: used.size === step.cards.length ? [...used].sort((a, b) => a - b) : null };
  }
  if ((out.index ?? 0) < 0 || out.indicies === null) { plan.at = Infinity; return undefined; }
  plan.at += 1;
  return out;
}

/** Für js/decide.js botPlay: folgt einem gefundenen Plan oder sucht am Anfang der Hauptphase einen. opts = Optionen von newGame. */
export function comboPlay(m, table, g, opts) {
  if (!opts?.lib || g.active !== g.bot) return undefined;
  if (g.plan?.turn === g.turn && g.plan.at < g.plan.steps.length) return follow(g.plan, m, g, table);
  if (m.type !== M.SELECT_IDLECMD || g.phase !== MAIN1 || g.turn === 1) return undefined;
  // Eine Suche je Zug; eine zweite nur, wenn der gefundene Plan im echten Duell abgewichen ist (sonst bringt sie nichts Neues)
  const diverged = g.plan?.turn === g.turn;
  g.searches = g.searchTurn === g.turn ? g.searches + 1 : 1; g.searchTurn = g.turn;
  if (g.searches > MAX_SEARCHES_PER_TURN || (g.searches > 1 && !diverged)) return undefined;
  const steps = findLine(probeStart(g, opts), opts);
  if (!steps) return undefined;
  g.plan = { turn: g.turn, steps, at: 0 };
  return follow(g.plan, m, g, table);
}
