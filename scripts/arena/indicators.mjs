// KI-Indikatoren je Partie: WARUM spielt der Bot ein Deck schwach? Ein Beobachter je Seite schreibt jede Entscheidung mit
// (observe(m, g, resp) vor dem Antworten), gameIndicators fasst am Spielende zusammen.
//   const rec = indicatorHook(table, plan, 'bot');  ...  rec.observe(m, g, resp);  ...  gameIndicators(g, rec)
// g ist die Sicht der beobachteten Seite: das Spiel selbst (Bot) oder der Spiegel Object.create(g) mit getauschtem bot/me.
// Sichtgrenze: observe nutzt nur, was ein fairer Beobachter dieser Seite hat (eigene Hand, offenes Feld, Prompt, LP).
// Verdeckte Gegnerkarten zählen nur als „verdeckt“ mit Schätzwert. gameIndicators ist Auswertung und darf das Endbrett lesen.
// plan = Eintrag aus data/deck-plans.json (darf fehlen: dann laufen nur die deck-unabhängigen Indikatoren).
import { L, P, M, IDLE, BATTLE } from '../../js/duel-core.js';

const TYPE_TRAP = 4, TYPE_TOKEN = 0x4000;
const FACEDOWN_GUESS = 1500; // wie js/decide.js: verdeckte Gegner-Monster
const SET_ST_VALUE = 1000, FACEUP_ST_VALUE = 1200; // ponytail: feste Schätzwerte für Zauber/Fallen, ohne Kartenkenntnis
const WASTE_GAP = 1000; // Ziel gilt als verschwendet, wenn ein wählbares Gegnerziel mindestens so viel mehr wert war
const ACTION_CAP = 15; // MAX_ACTIONS_PER_TURN in js/decide.js
const IDLE_PICK = { [IDLE.SELECT_SUMMON]: 'summons', [IDLE.SELECT_SPECIAL_SUMMON]: 'special_summons', [IDLE.SELECT_MONSTER_SET]: 'monster_sets', [IDLE.SELECT_SPELL_SET]: 'spell_sets', [IDLE.SELECT_ACTIVATE]: 'activates' };

/**
 * Höchster Schaden, den diese Angreifer in einer Battle Phase machen können (ohne Gegeneffekte).
 * atks: ATK-Werte, foes: [{ v, atk }] (v = Wert, atk = Angriffsposition). Wer ein Monster nicht zerstört, macht nichts;
 * direkt geht nur, wenn alle Gegner-Monster zerstört sind. Vollsuche, höchstens 7^5 Fälle.
 */
export function bestDamage(atks, foes) {
  let best = 0;
  const go = (i, dead, dmg, direct) => {
    if (i === atks.length) { if (dead.size === foes.length) dmg += direct; best = Math.max(best, dmg); return; }
    const a = atks[i];
    go(i + 1, dead, dmg, direct); // greift nicht an
    go(i + 1, dead, dmg, direct + a); // direkt (zählt nur, wenn am Ende alles weg ist)
    foes.forEach((f, k) => {
      if (dead.has(k) || (f.atk ? a < f.v : a <= f.v)) return;
      go(i + 1, new Set(dead).add(k), dmg + (f.atk ? a - f.v : 0), direct);
    });
  };
  go(0, new Set(), 0, 0);
  return best;
}

/** Faire Werte des Gegnerfelds aus Sicht von g.bot: verdeckt = Schätzwert. */
const foeMonsters = (v) => v.mz.filter(Boolean).map((c) => (c.position & P.FACEDOWN ? { v: FACEDOWN_GUESS, atk: false }
  : c.position & P.DEFENSE ? { v: c.defense, atk: false } : { v: c.attack, atk: true }));

export function indicatorHook(table, plan = {}, side = 'bot') {
  const name = (code) => table.name(code);
  const data = (code) => table.data.get(code);
  const hold = new Set(plan.holdCards ?? []); // Karten, die der Plan bewusst hält (Gorz, Book of Moon): nie „tot“
  const key = new Set([...(plan.keyCards ?? []), ...(plan.bombs ?? [])].filter((n) => !hold.has(n)));
  const removalPlan = new Map((plan.removal ?? []).map((r) => [r.card, r]));
  const rec = {
    side, plan, turns: [], cur: null, handSeen: new Set(), offeredEver: new Set(), declined: new Map(),
    removal: { picks: 0, waste: 0, first: null }, comboTurn: null, source: null, missed: []
  };
  const finish = () => { if (rec.cur) rec.turns.push(rec.cur); rec.cur = null; };
  const pickedFrom = (m, resp) => {
    const list = IDLE_PICK[resp.action];
    return list && resp.index != null ? m[list]?.[resp.index] : null;
  };

  rec.observe = (m, g, resp) => {
    const view = g.view(); const mine = view[g.bot]; const foe = view[g.me];
    for (const c of mine.hand) rec.handSeen.add(name(c.code));
    const ours = g.active === g.bot;
    if (rec.cur && rec.cur.turn !== g.turn) finish();
    if (ours && !rec.cur) rec.cur = { turn: g.turn, idle: 0, nsOffered: [], nsHigh: false, nsUsed: false, exOffered: [], exUsed: false, gyOffered: [], gyUsed: false, keyOffered: new Set(), hand: [], potential: null, foeLp: g.lp[g.me], evFrom: g.events.length, evTo: g.events.length };
    const t = ours ? rec.cur : null;
    if (t) { t.hand = mine.hand.map((c) => name(c.code)); t.evTo = g.events.length; t.foeLpEnd = g.lp[g.me]; }

    // Kettenfenster: eigene Karte im Feld wählbar, aber abgelehnt (für setTrapsUnused)
    if (m.type === M.SELECT_CHAIN) {
      m.selects.forEach((c, i) => {
        if (c.location === L.SZONE && i !== resp.index) rec.declined.set(c.code, (rec.declined.get(c.code) ?? 0) + 1);
      });
      rec.source = resp.index != null ? name(m.selects[resp.index].code) : null;
    }
    if (m.type === M.SELECT_IDLECMD && t) {
      t.idle += 1;
      for (const list of ['summons', 'special_summons', 'activates', 'monster_sets', 'spell_sets']) for (const c of m[list] ?? []) rec.offeredEver.add(name(c.code));
      const ns = [...(m.summons ?? []), ...(m.monster_sets ?? [])];
      if (ns.length) t.nsOffered = [...new Set([...t.nsOffered, ...ns.map((c) => name(c.code))])];
      if (ns.some((c) => data(c.code)?.level >= 5)) t.nsHigh = true; // Tribut nötig (oder Sonderregel wie Sirocco)
      if (resp.action === IDLE.SELECT_SUMMON || resp.action === IDLE.SELECT_MONSTER_SET) t.nsUsed = true;
      const ex = (m.special_summons ?? []).filter((c) => c.location === L.EXTRA); const gy = (m.activates ?? []).filter((c) => c.location === L.GRAVE);
      if (ex.length) t.exOffered = [...new Set([...t.exOffered, ...ex.map((c) => name(c.code))])];
      if (gy.length) t.gyOffered = [...new Set([...t.gyOffered, ...gy.map((c) => name(c.code))])];
      for (const list of ['summons', 'special_summons', 'activates']) for (const c of m[list] ?? []) {
        if (c.location === L.HAND && key.has(name(c.code))) t.keyOffered.add(name(c.code));
      }
      const picked = pickedFrom(m, resp);
      if (picked?.location === L.EXTRA && resp.action === IDLE.SELECT_SPECIAL_SUMMON) t.exUsed = true;
      if (picked?.location === L.GRAVE && resp.action === IDLE.SELECT_ACTIVATE) t.gyUsed = true;
      rec.source = picked ? name(picked.code) : null;
      // Combo gezogen: alle Teile einer Menge gleichzeitig in Hand oder offen auf dem eigenen Feld
      if (rec.comboTurn == null && plan.comboPieces?.length) {
        // Extra-Deck-Teile sind immer „da“; eine Menge zählt nur, wenn mindestens ein Teil aus Hand/Feld kommt
        const count = (list) => list.reduce((m2, n) => m2.set(n, (m2.get(n) ?? 0) + 1), new Map());
        const have = count([...mine.hand, ...mine.mz.filter((x) => x && !(x.position & P.FACEDOWN))].map((c) => name(c.code)));
        const extra = count(mine.extra.map((c) => name(c.code)));
        const drawn = (set) => set.some((n) => !extra.has(n)) && [...count(set)].every(([n, k]) => (have.get(n) ?? 0) + (extra.get(n) ?? 0) >= k);
        if (plan.comboPieces.some(drawn)) rec.comboTurn = g.turn;
      }
      // Battle Phase ausgelassen: Zug beendet mit möglichem Angriff
      if (resp.action === IDLE.TO_EP && m.to_bp) {
        const atks = mine.mz.filter((c) => c && c.position === P.FACEUP_ATTACK).map((c) => c.attack);
        t.potential ??= { dmg: bestDamage(atks, foeMonsters(foe)), lp: g.lp[g.me], ev: g.events.length };
        if (!foe.mz.some(Boolean) && atks.reduce((a, b) => a + b, 0) >= g.lp[g.me]) rec.missed.push({ turn: g.turn, text: `Zug ohne Battle Phase beendet, ${atks.reduce((a, b) => a + b, 0)} direkt gegen ${g.lp[g.me]} LP` });
      }
    }
    if (m.type === M.SELECT_BATTLECMD && t) {
      const atkOf = (c) => mine.mz[c.sequence]?.attack ?? 0;
      // erstes Battle-Fenster des Zugs: was lag auf dem Feld (alle Angreifer, die noch dürfen)
      t.potential ??= { dmg: bestDamage((m.attacks ?? []).map(atkOf), foeMonsters(foe)), lp: g.lp[g.me], ev: g.events.length };
      if (resp.action === BATTLE.TO_M2 || resp.action === BATTLE.TO_EP) {
        const direct = (m.attacks ?? []).filter((c) => c.can_direct).reduce((s, c) => s + atkOf(c), 0);
        if (direct >= g.lp[g.me]) rec.missed.push({ turn: g.turn, text: `Battle Phase verlassen, ${direct} direkt gegen ${g.lp[g.me]} LP` });
      }
      rec.source = resp.action === BATTLE.SELECT_BATTLE ? 'Angriff' : resp.action === BATTLE.SELECT_CHAIN ? name(m.chains[resp.index]?.code) : null;
    }
    if (m.type === M.SELECT_EFFECTYN) rec.source = resp.yes ? name(m.code ?? 0) : null; // ausgelöster Effekt
    // Entfernung: Kartenwahl auf dem Gegnerfeld, nicht als Angriffsziel
    if ((m.type === M.SELECT_CARD || m.type === M.SELECT_UNSELECT_CARD) && rec.source && rec.source !== 'Angriff') {
      const list = m.type === M.SELECT_CARD ? m.selects : m.select_cards;
      const picks = m.type === M.SELECT_CARD ? resp.indicies ?? [] : resp.index == null ? [] : [resp.index];
      const value = (c) => {
        if (c.controller !== g.me) return null;
        if (c.location === L.MZONE) {
          const f = foe.mz[c.sequence]; if (!f) return null;
          if (data(f.code)?.type & TYPE_TOKEN) return 0; // Spielstein ist öffentlich
          return f.position & P.FACEDOWN ? FACEDOWN_GUESS : f.attack;
        }
        if (c.location === L.SZONE) { const f = foe.st[c.sequence] ?? foe.field; return f ? (f.position & P.FACEDOWN ? SET_ST_VALUE : FACEUP_ST_VALUE) : null; }
        return null;
      };
      const vals = (list ?? []).map(value);
      if (vals.some((v) => v != null)) {
        const best = Math.max(...vals.filter((v, i) => v != null && !picks.includes(i)), -Infinity);
        const rp = removalPlan.get(rec.source);
        for (const i of picks) {
          if (vals[i] == null) continue;
          rec.removal.picks += 1;
          const c = list[i]; const f = c.location === L.MZONE ? foe.mz[c.sequence] : foe.st[c.sequence];
          const tag = vals[i] === 0 ? 'token' : c.location === L.SZONE && f?.position & P.FACEDOWN ? 'facedownST' : c.location === L.MZONE && f?.position & P.FACEDOWN ? 'facedownMonster' : null;
          const planWaste = Array.isArray(rp?.waste) && rp.waste.some((w) => w === tag || (f && !(f.position & P.FACEDOWN) && w === name(f.code)));
          if (best - vals[i] >= WASTE_GAP || planWaste) {
            rec.removal.waste += 1;
            rec.removal.first ??= { turn: g.turn, text: `${rec.source} trifft ${tag ?? `Wert ${vals[i]}`}, besser war Wert ${best === -Infinity ? '–' : best}` };
          }
        }
      }
    }
  };
  rec.finish = finish; rec.name = name;
  return rec;
}

/** Zusammenfassung einer Partie aus Sicht von g.bot. Rückgabe: { result, ind: { name: { hit, opp, turn, text } }, ... }. */
export function gameIndicators(g, rec, errors = []) {
  rec.finish();
  const plan = rec.plan; const ours = rec.side; const foeSide = ours === 'bot' ? 'me' : 'bot';
  const view = g.view(); const mine = view[g.bot];
  const result = g.winner === null ? 'open' : g.winner === g.bot ? 'win' : g.winner === g.me ? 'loss' : 'draw';
  const ind = {};
  const put = (k, hit, opp, turn = null, text = '') => { ind[k] = { hit, opp, turn, text }; };
  // Ereignisse nach Zug zuordnen
  let turnSide = null; let turnNo = 0; const used = new Set(); const foeChainAt = []; let dmg = 0; let ownTurns = 0;
  g.events.forEach((e, i) => {
    if (e.type === 'turn') { turnSide = e.side; turnNo = e.turn; if (e.side === ours) ownTurns += 1; }
    if ((e.type === 'summon' || e.type === 'chain') && e.side === ours && e.name) used.add(e.name);
    if (e.type === 'chain' && e.side === foeSide) foeChainAt.push(i);
    if (e.type === 'damage' && e.side === foeSide && turnSide === ours) dmg += e.amount;
  });
  const wonIn = result === 'win' ? g.turn : null;

  // missedLethal (hart): direkter Schaden ≥ LP lag offen und der Bot ging aus der Battle Phase / ließ sie aus
  put('missedLethal', rec.missed.length ? 1 : 0, 1, rec.missed[0]?.turn, rec.missed[0]?.text);
  // lethalNotConverted (weich): Feld konnte laut bestDamage töten, Gegner lebte nach dem Zug. Mit Gegner-Kette = gestört.
  const lethal = rec.turns.filter((t) => t.potential && t.potential.dmg >= t.potential.lp);
  const notConv = lethal.filter((t) => t.turn !== wonIn);
  const clean = notConv.filter((t) => !foeChainAt.some((i) => i >= t.potential.ev && i < t.evTo));
  put('lethalNotConverted', clean.length ? 1 : 0, lethal.length ? 1 : 0, clean[0]?.turn,
    clean[0] ? `Feld konnte ${clean[0].potential.dmg} gegen ${clean[0].potential.lp} LP, ohne Gegnerkette` : '');
  put('lethalInterrupted', notConv.length - clean.length ? 1 : 0, lethal.length ? 1 : 0, notConv.find((t) => !clean.includes(t))?.turn, 'Gegnerkette in der Battle Phase');

  // keyCardDead: Schlüsselkarte angeboten und am Zugende noch in der Hand, in ≥ 2 eigenen Zügen
  if (plan.keyCards?.length || plan.bombs?.length) {
    const dead = new Map(); const offered = new Set();
    for (const t of rec.turns) for (const n of t.keyOffered) {
      offered.add(n);
      if (t.hand.includes(n)) dead.set(n, [...(dead.get(n) ?? []), t.turn]);
    }
    const hits = [...dead].filter(([, ts]) => ts.length >= 2);
    put('keyCardDead', hits.length ? 1 : 0, offered.size ? 1 : 0, hits[0]?.[1][1], hits.map(([n, ts]) => `${n} (Züge ${ts.join(',')})`).join('; '));
    ind.keyCardDead.names = hits.map(([n]) => n);
  }
  // bombUsage: Bombe gezogen bzw. (Extra Deck) angeboten, aber nie beschworen/aktiviert
  if (plan.bombs?.length) {
    const avail = plan.bombs.filter((n) => rec.handSeen.has(n) || rec.offeredEver.has(n));
    const idle = avail.filter((n) => !used.has(n));
    put('bombUnused', idle.length ? 1 : 0, avail.length ? 1 : 0, null, idle.join(', '));
    ind.bombUnused.drawn = avail; ind.bombUnused.names = idle;
  }
  // normalSummonUnused: eigene Züge mit angebotener, aber ungenutzter Normalbeschwörung (oder Setzen)
  const nsTurns = rec.turns.filter((t) => t.nsOffered.length);
  const nsMiss = nsTurns.filter((t) => !t.nsUsed);
  put('normalSummonUnused', nsMiss.length ? 1 : 0, nsTurns.length ? 1 : 0, nsMiss[0]?.turn, nsMiss[0] ? `angeboten: ${nsMiss[0].nsOffered.join(', ')}` : '');
  ind.normalSummonUnused.rate = [nsMiss.length, nsTurns.length];
  ind.normalSummonUnused.names = nsMiss.flatMap((t) => t.nsOffered);
  // tributeSummonUnused: davon Züge, in denen eine Stufe-5+-Karte normal beschworen werden konnte (vor Phase 2 beschwor decide.js nur Stufe ≤ 4)
  const hi = nsTurns.filter((t) => t.nsHigh); const hiMiss = hi.filter((t) => !t.nsUsed);
  put('tributeSummonUnused', hiMiss.length ? 1 : 0, hi.length ? 1 : 0, hiMiss[0]?.turn, hiMiss[0] ? `angeboten: ${hiMiss[0].nsOffered.join(', ')}` : '');
  ind.tributeSummonUnused.rate = [hiMiss.length, hi.length];
  // extraSummonUnused: Synchro/Fusion aus dem Extra Deck angeboten, im ganzen Zug keine Extra-Deck-Beschwörung
  // graveEffectUnused: Effekt aus dem Friedhof angeboten (Fishborg Blaster), im ganzen Zug kein Friedhofseffekt
  for (const [k, off, use] of [['extraSummonUnused', 'exOffered', 'exUsed'], ['graveEffectUnused', 'gyOffered', 'gyUsed']]) {
    const o = rec.turns.filter((t) => t[off].length); const miss = o.filter((t) => !t[use]);
    put(k, miss.length ? 1 : 0, o.length ? 1 : 0, miss[0]?.turn, miss[0] ? `angeboten: ${miss[0][off].slice(0, 4).join(', ')}` : '');
    ind[k].rate = [miss.length, o.length]; ind[k].names = miss.flatMap((t) => t[off]);
  }
  // removalWaste: Entfernung traf ein Ziel, das ≥ WASTE_GAP weniger wert war als ein anderes wählbares (oder plan.removal.waste)
  put('removalWaste', rec.removal.waste ? 1 : 0, rec.removal.picks ? 1 : 0, rec.removal.first?.turn, rec.removal.first?.text);
  ind.removalWaste.rate = [rec.removal.waste, rec.removal.picks];
  // setTrapsUnused: am Ende noch verdeckt gesetzte eigene Falle, die mindestens ein Kettenfenster abgelehnt hat
  const setEnd = mine.st.filter((c) => c && c.position & P.FACEDOWN && rec.declined.has(c.code));
  put('setTrapsUnused', setEnd.length ? 1 : 0, rec.declined.size ? 1 : 0, null, setEnd.map((c) => rec.name(c.code)).join(', '));
  ind.setTrapsUnused.names = setEnd.map((c) => rec.name(c.code));
  // comboFailed: Combo-Teile gezogen, Linie (Synchro-Ziel) kam nie
  if (plan.comboPieces?.length && plan.synchroTargets?.length) {
    const made = plan.synchroTargets.some((n) => used.has(n));
    put('comboFailed', rec.comboTurn != null && !made ? 1 : 0, rec.comboTurn != null ? 1 : 0, rec.comboTurn, `Teile ab Zug ${rec.comboTurn}`);
  }
  // Tempo
  const target = plan.targetKillTurn ?? null;
  // killLate: nur gewonnene Partien (sonst wäre es dasselbe wie „verloren“): Sieg erst nach dem Plan-Zug
  if (target != null) put('killLate', result === 'win' && ownTurns > target ? 1 : 0, result === 'win' ? 1 : 0, null, `Sieg im ${ownTurns}. eigenen Zug, Ziel ${target}`);
  // Technik
  const capTurn = rec.turns.find((t) => t.idle > ACTION_CAP);
  put('actionCap', capTurn ? 1 : 0, 1, capTurn?.turn, 'Aktionsgrenze je Zug erreicht (Schleife?)');
  put('engineError', errors.length ? 1 : 0, 1, null, errors[0] ?? '');
  put('openGame', result === 'open' ? 1 : 0, 1, null, 'Partie offen (Zuglimit 40)');
  return {
    result, turns: g.turn, ownTurns, killTurn: result === 'win' ? ownTurns : null, targetKillTurn: target,
    damagePerTurn: ownTurns ? dmg / ownTurns : 0, deadHand: result === 'loss' ? mine.hand.length : null, ind
  };
}
