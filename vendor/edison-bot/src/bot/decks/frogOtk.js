// Deckwissen Frog OTK. Kern: jede Karte ist Treibstoff (1 Material), denn Abwurf -> Fishborg aus dem Friedhof -> Tribut fuer
// Substitoad -> Frosch aus dem Deck. prepare() zaehlt das Material, sucht die billigste Toetung (v.f.plan) und legt den
// naechsten Schritt fest (v.f.act); rate() setzt ihn um. Alles wird je Frage neu aus dem Brett berechnet, es gibt kein Gedaechtnis.
import { F, FROGS, L, POS, K, ASK, PHASE, Counts, wall, threat, damage, isPriority } from './frogs.js';
import { HINT, TYPE, ATTR } from '../../engine/const.js';

const L2 = new Set([F.SWAP, F.DUPE, F.UNI, F.FLIP]);
const NEED = { // Synchro -> Material ausser Fishborg
  [F.GOYO]: ['DES'], [F.GAIA]: ['DES'], [F.BRIO]: ['DES'], [F.URUQ]: ['DES'],
  [F.COLOSSAL]: ['DES', 'L2'], [F.RULER]: ['DES', 'L2'], [F.STARDUST]: ['DES', 'L2'], [F.ARM]: ['L2', 'L1'], [F.ANDROID]: ['L2', 'L2'], [F.CATASTOR]: ['L2', 'L2']
};
const SIX = [[F.GOYO, 2800], [F.GAIA, 2600], [F.BRIO, 2300], [F.URUQ, 2100]];
const FIVE = [[F.ANDROID, 2400], [F.CATASTOR, 2200]]; // ohne Des Frog: zwei L2-Froesche + Fishborg
const EIGHT = [[F.COLOSSAL, 2800], [F.RULER, 2700], [F.STARDUST, 2500]];
const GHOST = { cid: -1, code: 0, atk: -1, up: true, loc: L.MZONE };
const WIPE = new Set([F.STORM, 5318639, 60082869]); // zerstoert Zauber/Fallen (Mystical Space Typhoon, Dust Tornado)
const YES = 9; const NO = -9;
const water = (c) => !!((c.c?.attr ?? 0) & ATTR.WATER);
const salvageable = (c) => water(c) && c.type & TYPE.MONSTER && c.c.atk <= 1500;

/** Kann das Monster diesen Zug angreifen (steht so oder darf noch drehen)? */
const ready = (v) => (c) => c.atk > 0 && !c.attacked && (c.atkPos || c.turn !== v.turn);

/** Brett zaehlen: h Hand, g Friedhof, d Deck, x Extra; sub/fish = offene Karten auf dem Feld, boss = fertige Angreifer, spare = Koerper */
function scan(v) {
  const { my } = v; const f = Object.assign(new Counts(my), { sub: null, fish: null, boss: [], spare: [] });
  for (const c of my.mon) {
    if (c.up && c.code === F.SUBST && !c.off && !f.sub) f.sub = c;
    else if (c.up && c.code === F.FISH && !f.fish) f.fish = c;
    else if (c.up && c.atk >= 1500 && c.code !== F.DES) f.boss.push(c);
    else f.spare.push(c);
  }
  f.spare.sort((a, b) => a.atk - b.atk);
  f.fuel = my.grave.reduce((n, c) => n + (c.type & TYPE.MONSTER && c.code !== F.FISH ? 1 : 0), 0); // Ziele fuer Pot of Avarice
  f.salv = my.grave.reduce((n, c) => n + (salvageable(c) && (c.code !== F.FISH || f.g[F.FISH] > 1) ? 1 : 0), 0);
  f.normal = v.summons[v.me] === 0;
  return f;
}
/** Wie kommen Substitoad aufs Feld und Fishborg in den Friedhof? -> { ok, m: Material danach, act: naechster Schritt } */
function start(v, f) {
  const { h, g, d } = f; const full = v.my.mon.length >= 5; let n = v.my.hand.length; let b = f.spare.length + (f.fish ? 1 : 0); let act = null; const step = (t, code, x) => { act ??= { t, code, ...x }; };
  let fish = !!(g[F.FISH] || f.fish); let sub = !!f.sub; let fh = h[F.FISH] ?? 0; let ofo = h[F.OFO] ?? 0; let salv = h[F.SALVAGE] ?? 0;
  const mons = v.my.hand.reduce((s, c) => s + (c.type & TYPE.MONSTER ? 1 : 0), 0); let { swapIn } = f;
  if (!fish && fh && h[F.SWAP]) { step('swap', F.SWAP); n -= 2; b++; fh--; fish = swapIn = true; }
  if (!sub && full) { // kein Platz fuer Substitoad: Swap Frog nimmt etwas vom Feld auf die Hand
    const s = f.spare.find((c) => c.code === F.SWAP && c.up); if (!s || !h[F.SUBST] && !ofo) return { ok: false, m: 0, act: null };
    step('bounce', F.SWAP, { cid: s.cid });
  }
  if (!sub) {
    const set = f.spare.find((c) => c.code === F.SUBST && !c.up && c.turn !== v.turn);
    if (set) { step('flip', F.SUBST, { cid: set.cid }); b--; sub = true; }
    else if (h[F.SUBST] && f.normal) { step('normal', F.SUBST); n--; sub = true; }
    else if (ofo && (d[F.SUBST] || h[F.SUBST]) && mons > 0) { step('ofo', F.OFO, { get: F.SUBST }); ofo = 0; n -= d[F.SUBST] ? 2 : 3; if (fh) { fh--; fish = true; } sub = true; }
    else if (salv && f.normal && (g[F.SUBST] || swapIn && d[F.SUBST])) {
      const two = f.salv + (g[F.SUBST] ? 0 : 1) > 1; // sonst kommt Fishborg mit zurueck und muss noch einmal fuer Swap abgeworfen werden
      if (two || swapIn || g[F.FISH] && f.spare.some((c) => c.code === F.SWAP)) { step('spell', F.SALVAGE); salv--; sub = true; if (!two) n--; }
    }
  }
  if (!fish && sub) {
    if (h[F.FOOLISH] && d[F.FISH]) { step('spell', F.FOOLISH, { get: F.FISH }); n--; fish = true; }
    else if (ofo && mons > 0 && (d[F.FISH] || fh)) { step('ofo', F.OFO, { get: fh ? F.TREE : F.FISH }); ofo = 0; n -= 2; b++; fish = true; }
    else if (fh && f.spare.length) { // Koerper -> Swap, Swap auf die Hand, neu beschwoeren und dabei Fishborg abwerfen
      const s = f.spare.find((c) => c.code === F.SWAP);
      if (s) step('bounce', F.SWAP, { cid: s.cid }); else if (d[F.SWAP]) step('subst', F.SUBST, { trib: f.spare[0].cid, get: F.SWAP });
      if (s || d[F.SWAP]) { n--; fish = true; }
    }
  }
  let m = n + b + 1;
  if (salv) m++;
  if (h[F.AVARICE] && f.fuel + mons >= 5) m++;
  if (v.my.mon.length <= 3) { if (h[F.DANDY]) m += 2; else if (h[F.FOOLISH] && d[F.DANDY]) m++; }
  for (const s of v.my.st) if (s.code === F.RECKLESS && s.turn < v.turn) m += 2;
  return { ok: fish && sub, m, act };
}
/** Billigstes Endfeld, das mit m Material toetet. foes = gegnerische Monster, boss = schon fertige Angreifer. */
function search(v, f, m, foes, boss, goal = v.opLp) {
  const base = boss.filter((c) => !c.attacked).map((c) => c.atk); const brioUp = boss.some((c) => c.code === F.BRIO);
  const back2 = f.h[F.AVARICE] && f.fuel >= 5 ? f.g : {}; // Pot of Avarice mischt sie gleich zurueck
  const des = (f.d[F.DES] ?? 0) + (back2[F.DES] ?? 0) + f.spare.filter((c) => c.code === F.DES).length; const swaps = (f.d[F.SWAP] ?? 0) + (back2[F.SWAP] ?? 0) + (f.s.act?.t === 'swap' ? 1 : 0) + f.spare.filter((c) => c.code === F.SWAP && ready(v)(c)).length;
  const six = SIX.filter(([c]) => f.x[c]); const five = FIVE.filter(([c]) => f.x[c]); const eight = EIGHT.filter(([c]) => f.x[c]); const back = v.op.st.length; let best = null;
  const order = [...foes].sort((a, b) => threat(b) - threat(a));
  for (let s8 = 0; s8 <= Math.min(1, eight.length); s8++) for (let s6 = 0; s6 <= six.length && s6 + s8 <= des; s6++) for (let s5 = 0; s5 <= five.length; s5++) {
    const ns = s5 + s6 + s8; if (boss.length + ns > 3 && ns) break;
    if (2 * s6 + 3 * (s8 + s5) > m) break;
    for (let brio = 0; brio <= (s6 && !brioUp && f.x[F.BRIO] ? 1 : 0); brio++) {
      const list = brio ? [six.find((x) => x[0] === F.BRIO), ...six.filter((x) => x[0] !== F.BRIO).slice(0, s6 - 1)] : six.slice(0, s6);
      const syn = [...list, ...eight.slice(0, s8), ...five.slice(0, s5)]; const bounce = brio || brioUp;
      for (let x = 0; x <= des - s6 - s8; x++) for (let y = 0; y <= swaps; y++) {
        if (boss.length + syn.length + x + y > 5) break;
        const c0 = 2 * s6 + 3 * (s8 + s5) + x + y; if (c0 > m) break;
        if (best && (bounce ? 3 * Math.min(m - c0, back) : 0) - c0 <= best.val) continue; // kann nicht mehr besser werden
        const atks = [...base, ...syn.map((q) => q[1])]; for (let i = 0; i < x; i++) atks.push(1900); for (let i = 0; i < y; i++) atks.push(1000);
        atks.sort((p, q) => q - p);
        for (let b = 0; b <= (bounce ? order.length : 0) && c0 + b <= m; b++) {
          if (damage(atks, order.slice(b)) < goal) continue;
          const extra = bounce ? Math.min(m - c0 - b, back) : 0; const val = -c0 - b + 3 * extra;
          if (!best || val > best.val) best = { val, cost: c0 + b, syn: syn.map((q) => q[0]), des: x, swap: y, bounce: b + extra, foes: b };
          break;
        }
      }
    }
  }
  return best;
}
/** Colossal Fighter rennt wiederholt in ein Gegnermonster mit Armory Arm: je Absturz Schaden = ATK von Colossal */
function crash(v, f, m) {
  const colo = f.boss.find((c) => c.code === F.COLOSSAL && !c.attacked); if (!colo && !f.x[F.COLOSSAL]) return null;
  const arm = f.boss.find((c) => c.code === F.ARM); const worn = v.my.st.find((c) => c.code === F.ARM && c.up);
  if (!arm && !worn && !f.x[F.ARM]) return null;
  let war = 0; for (const p of [v.my, v.op]) for (const c of p.grave) if (c.c?.race === 1) war++;
  const atk = 2800 + 100 * war; const cost = (colo ? 0 : 3) + (arm || worn ? 0 : 3);
  if (cost > m || !colo && !(f.d[F.DES] || f.spare.some((c) => c.code === F.DES))) return null;
  let best = null;
  for (const t of v.op.mon) {
    if (!t.up || !(t.pos & POS.UP_ATK) || t.code === F.RULER && !t.off || // Thought Ruler heilt den Schaden wieder
      worn && worn.eq !== t.cid) continue;
    const lead = t.atk + (worn ? 0 : 1000) - atk; const times = Math.ceil(v.opLp / atk);
    if (lead > 0 && lead * times < v.myLp && (!best || lead < best.lead)) best = { lead, cid: t.cid };
  }
  return best && { cost, crash: best.cid, syn: [...(colo ? [] : [F.COLOSSAL]), ...(arm || worn ? [] : [F.ARM])], des: 0, swap: 0, bounce: 0, arm, worn, colo };
}
/** Kartenvorteil, Ausruesten und Raeumung vor dem naechsten Umbau */
function drawStep(v, f, p) {
  const { h, d } = f;
  if (v.my.st.some((s) => s.code === F.RECKLESS && !s.up && s.turn < v.turn)) return { t: 'spell', code: F.RECKLESS };
  if (v.op.st.length && (p.cost < f.s.m || f.blocked)) { if (h[F.STORM]) return { t: 'spell', code: F.STORM }; if (h[F.TRUNADE]) return { t: 'spell', code: F.TRUNADE }; }
  if (p.arm) return { t: 'equip', code: F.ARM, cid: p.arm.cid, to: p.crash };
  if (p.bounce && f.boss.some((c) => c.code === F.BRIO) && v.my.hand.length) return { t: 'brio', code: F.BRIO, n: p.bounce };
  if (!f.sub) return null;
  if (h[F.SALVAGE] && f.salv > 1) return { t: 'spell', code: F.SALVAGE };
  if (h[F.AVARICE] && f.fuel >= 5) return { t: 'spell', code: F.AVARICE };
  if (h[F.FOOLISH] && d[F.DANDY] && v.my.mon.length <= 3) return { t: 'spell', code: F.FOOLISH, get: F.DANDY };
  return null;
}
/** Naechster Schritt der Toetung, wenn Substitoad liegt und Fishborg im Friedhof (oder auf dem Feld) ist */
function advance(v, f, p) {
  const { d } = f; const hand = v.my.hand.length; const full = v.my.mon.length >= 5;
  const spare = [...f.spare]; const take = (test) => { const i = spare.findIndex(test); return i < 0 ? null : spare.splice(i, 1)[0]; };
  // einen Koerper in den Frosch get verwandeln
  const convert = (get, last) => {
    const x = spare.find((q) => !(p.swap && q.code === F.SWAP && ready(v)(q))) ?? (hand && !full || f.fish ? null : spare[0]); // Swap Frogs des Endfelds schonen
    if (x) return { t: 'subst', code: F.SUBST, trib: x.cid, get };
    if (f.fish) return { t: 'subst', code: F.SUBST, trib: f.fish.cid, get };
    if (hand && !full) return { t: 'fish', code: F.FISH };
    return last && f.sub ? { t: 'subst', code: F.SUBST, trib: f.sub.cid, get } : null;
  };
  const revive = () => {
    if (!full) return hand ? { t: 'fish', code: F.FISH } : null;
    const x = f.spare.find((c) => c.code === F.SWAP); return x ? { t: 'bounce', code: F.SWAP, cid: x.cid } : null;
  };
  if (p.syn.length) {
    const s = p.syn[0]; const mat = [];
    for (const r of NEED[s]) {
      const c = r === 'DES' ? take((q) => q.code === F.DES) : r === 'L2' ? take((q) => L2.has(q.code) && q.up) : take((q) => q.code === F.TREE && q.up) ?? (p.syn.length === 1 ? f.sub : null);
      if (!c) return convert(r === 'DES' ? F.DES : r === 'L1' ? F.TREE : d[F.SWAP] > 1 ? F.SWAP : d[F.UNI] ? F.UNI : d[F.DUPE] ? F.DUPE : F.FLIP, false);
      mat.push(c.cid);
    }
    return f.fish ? { t: 'syn', code: s, mat } : revive();
  }
  for (const [code, want] of [[F.DES, p.des], [F.SWAP, p.swap]]) for (let i = 0; i < want; i++) if (!take((q) => q.code === code && ready(v)(q))) {
    if (code === F.DES && spare.length > 1) spare.sort((a, b) => (a.code === F.SWAP) - (b.code === F.SWAP) || a.atk - b.atk);
    return convert(code, true);
  }
  return { t: 'battle' };
}

export function prepare(v) {
  const f = (v.f = scan(v)); if (!v.myTurn || !v.main) return;
  // Substitoad loest gerade auf: der bezahlte Tribut zaehlt als namenloser Koerper, so nennt der naechste Schritt den gesuchten Frosch
  // (ebenso ein Monster, dessen Position gerade gewaehlt wird)
  const { prompt } = v; f.pending = prompt.type === ASK.POSITION || prompt.type === ASK.CARD && prompt.src === F.SUBST && prompt.hint.dc === 0 && prompt.hint.di === HINT.SPSUMMON;
  f.swapIn = prompt.options[0].code === F.SWAP && prompt.type === ASK.POSITION; // sein Ausloeser kommt noch
  if (f.pending) {
    const code = prompt.type === ASK.POSITION ? prompt.options[0].code : 0;
    if (!f.sub && (!code || code === F.SUBST)) f.sub = GHOST; else if (code === F.FISH) f.fish = GHOST; else f.spare.unshift(code ? { ...GHOST, code, atk: v.pool.get(code).atk, atkPos: true } : GHOST);
  }
  const wipe = f.h[F.STORM] ? F.STORM : f.h[F.TRUNADE] ? F.TRUNADE : 0;
  f.blocked = v.op.st.some((c) => c.up && !c.off && c.code === F.OPPRESSION);
  f.s = start(v, f); f.attack = v.phase === PHASE.MAIN1 && v.turn > 1;
  if (f.attack && (!f.blocked || wipe)) {
    const m = Math.max(0, f.s.ok ? f.s.m - (f.blocked ? 1 : 0) : 0); const foes = v.op.mon;
    const boss = f.s.ok ? f.boss : [...f.boss, ...f.spare.filter(ready(v))]; // Motor aus: es zaehlt nur, was schon liegt
    let p = search(v, f, m, foes, boss); const c = crash(v, f, m);
    if (c && (!p || c.cost < p.cost)) p = c;
    if (!p && f.h[F.BRAIN] && v.myLp > 800 && foes.some((t) => t.up)) { // Brain Control: staerkstes Monster wechselt die Seite
      const t = foes.reduce((a, x) => (x.up && (!a || x.atk > a.atk) ? x : a), null);
      p = search(v, f, Math.max(0, m - 1), foes.filter((x) => x !== t), [...boss, { atk: t.atk, code: t.code }]);
      if (p) p.brain = t.cid;
    }
    if (!p && f.s.ok && foes.length && v.op.st.every((c) => c.up)) p = search(v, f, m, foes, boss, v.opLp / 2); // kein Kill: wenigstens Feld raeumen und halbieren
    f.plan = p;
  }
  if (f.plan) f.act = f.plan.brain ? { t: 'spell', code: F.BRAIN, to: f.plan.brain } : (!f.pending && drawStep(v, f, f.plan)) || (f.plan.cost && f.s.act) || advance(v, f, f.plan);
  else f.act = develop(v, f);
}
/** Kein Kill: Dupe Frog als Mauer hinter Substitoad, Flip Flop Frog raeumt jede Runde, Treeborn liefert den Tribut. Handkarten halten. */
function develop(v, f) {
  if (f.blocked) return null;
  const { my } = v; const up = (code) => my.mon.some((c) => c.code === code && c.up); const late = v.phase === PHASE.MAIN2 || v.turn === 1;
  const stolen = my.mon.find((c) => c.own !== v.me && c.up && (late || c.attacked || !c.atkPos)); // geliehenes Monster loswerden, bevor es zurueckgeht
  const swap = f.spare.find((c) => c.code === F.SWAP && c.up);
  if (stolen && !f.sub && swap) return { t: 'bounce', code: F.SWAP, cid: swap.cid, back: stolen.cid };
  const s = f.s.act; const loose = f.h[F.FISH] && !f.g[F.FISH] && !f.fish; // Fishborg haengt auf der Hand fest
  if (loose && s && (s.t === 'bounce' || s.t === 'subst')) return s;
  if (loose && !f.h[F.SWAP] && f.d[F.SWAP] && !f.spare.length) { // Substitoad opfert sich fuer Swap Frog, Salvage oder die zweite Kopie ersetzt sie
    if (f.sub && (f.h[F.SUBST] || f.h[F.SALVAGE])) return { t: 'subst', code: F.SUBST, trib: f.sub.cid, get: F.SWAP };
    if (f.normal && !f.sub && (f.h[F.SUBST] > 1 || f.h[F.SUBST] && f.h[F.SALVAGE])) return { t: 'normal', code: F.SUBST };
  }
  if (loose && swap && !f.h[F.SWAP]) return { t: 'bounce', code: F.SWAP, cid: swap.cid };
  if (f.sub) {
    const get = !up(F.DUPE) && f.d[F.DUPE] ? F.DUPE : !my.mon.some((c) => c.code === F.FLIP) && f.d[F.FLIP] ? F.FLIP : f.d[F.DUPE] ? F.DUPE : (f.d[F.SWAP] ?? 0) > 1 ? F.SWAP : f.spare[0]?.type & TYPE.TOKEN ? (f.d[F.TREE] ? F.TREE : f.d[F.UNI] ? F.UNI : 0) : 0;
    const x = stolen ?? f.spare.find((c) => c.code !== F.DUPE && c.code !== F.FLIP && !(get === F.SWAP && c.code === F.SWAP) && (c.own === v.me || late)) ?? (get === F.DUPE && !up(F.DUPE) ? f.spare[0] ?? f.fish : null);
    if (x && get) return { t: 'subst', code: F.SUBST, trib: x.cid, get };
    if (!up(F.DUPE) && get === F.DUPE && f.g[F.FISH] && my.hand.length > 1) return { t: 'fish', code: F.FISH };
  }
  return null;
}

/** Abwerfen: je hoeher, desto lieber */
function junk(v, f, c) {
  switch (c.code) {
    case F.FISH: return f.g[F.FISH] || f.fish ? 4 : 10;
    case F.DANDY: return v.my.mon.length <= 2 ? 9 : 1.5;
    case F.TREE: return 7.5; case F.UNI: return 6; case F.FLIP: return 5; case F.FADER: return f.plan ? 6.5 : 2.5; case F.RECKLESS: return 5.5; case F.OFO: return f.s?.ok && f.plan ? 6 : 1.5;
    case F.DES: return 5.2; case F.DUPE: return 4.5; case F.SCAPE: return f.plan ? 6 : 3; case F.MORAY: return 5; case F.TRUNADE: case F.STORM: return f.plan ? 5 : 1;
    case F.GORZ: return f.plan ? 4 : 0; case F.BRAIN: return f.plan ? 4 : 1; case F.FOOLISH: return f.plan ? 4.5 : 1.5;
    case F.SWAP: return (f.h[F.SWAP] ?? 0) > 1 ? 4.6 : f.plan ? 3.5 : 1.8; case F.SUBST: return f.plan ? 3 : (f.h[F.SUBST] ?? 0) > 1 ? 2.5 : 0.5; case F.SALVAGE: return 1.2; case F.AVARICE: return 1;
    default: return 3;
  }
}
/** Aus dem Deck in den Friedhof (Swap Frog, Foolish) */
function filler(v, f, code) {
  switch (code) {
    case F.SUBST: return !f.sub && !f.h[F.SUBST] && (f.h[F.SALVAGE] || !f.g[F.SUBST]) ? 6 : 1.5; // macht jede Salvage zum Zugang
    case F.TREE: return f.g[F.TREE] ? 0 : 5; case F.UNI: return 4; case F.FLIP: return 3.5; case F.DUPE: return 2.5; case F.SWAP: return -1; case F.DES: return -5;
    default: return 0;
  }
}
function ratePick(v, o, f) {
  const a = f.act; const src = v.prompt.src; const h = v.prompt.hint.dc === 0 ? v.prompt.hint.di : -1;
  if (src === F.BRIO && h === HINT.DISCARD) { // so viele Karten abwerfen, wie wir zurueckgeben wollen
    const n = a?.t === 'brio' ? a.n : 1; const got = v.prompt.multi?.picked.length ?? 0;
    return o.k === K.DONE ? (got >= n ? YES : 0) : o.k === K.PICK ? (got >= n ? -3 : junk(v, f, o)) : NO;
  }
  if (o.k === K.DONE) return 0; if (o.k === K.CANCEL) return h === HINT.ATTACKTARGET ? -50 : -6; // Angriff abbrechen fuehrt nur im Kreis
  const c = v.card(o.cid);
  switch (h) {
    case HINT.DISCARD: return junk(v, f, o);
    case HINT.RELEASE: if (src === F.SUBST) return a?.t === 'subst' ? (o.cid === a.trib ? YES : 0) : o.cid === f.sub?.cid ? -3 : 2 - (c?.atk ?? 0) / 1000; return undefined;
    case HINT.SPSUMMON:
      if (src === F.SUBST) return fetch(v, f, o.code);
      if (src === F.OFO) return o.code === (f.sub ? (f.g[F.FISH] ? F.TREE : F.FISH) : F.SUBST) ? YES : 0;
      if (src === F.COLOSSAL) return o.code === F.COLOSSAL ? YES : 0;
      return undefined;
    case HINT.TOGRAVE:
      if (src === F.SWAP) return o.loc === L.DECK ? filler(v, f, o.code) : -3;
      if (src === F.FOOLISH) return o.code === F.SUBST ? (f.h[F.SALVAGE] && !f.s?.ok && !f.g[F.SUBST] && !f.h[F.SUBST] && !f.sub ? 9 : 0) : o.code === F.FISH ? (f.g[F.FISH] || f.fish ? 1 : f.h[F.FISH] && f.h[F.SWAP] ? 3 : 8) : o.code === F.DANDY ? 5 : filler(v, f, o.code);
      if (src === F.OFO) return junk(v, f, o);
      return undefined;
    case HINT.SMATERIAL: return a?.t === 'syn' ? (a.mat.includes(o.cid) || o.code === F.FISH ? YES : 0) : -(c?.atk ?? 0) / 500;
    case HINT.ATOHAND:
      if (src === F.SALVAGE) return o.code === F.SUBST ? (f.sub || f.h[F.SUBST] ? 5 : 9) : o.code === F.SWAP ? 4 : o.code === F.FISH ? (f.g[F.FISH] > 1 ? 1 : -6) : o.code === F.UNI ? 3 : 2;
      if (src === F.DUPE) return o.code === F.SWAP ? 4 : o.code === F.DUPE ? 3 : o.code === F.TREE ? 2 : 1;
      return undefined;
    case HINT.TODECK:
      if (src === F.AVARICE) return o.code === F.FISH ? (f.g[F.FISH] > 2 ? 0 : -9) : o.code === F.DES ? 6 : o.code === F.SWAP ? 5 : o.code === F.DUPE ? 4 : o.code === F.SUBST ? (f.g[F.SUBST] > 1 ? 2 : -1) : c?.type & TYPE.SYNCHRO ? 4.5 : o.code === F.DANDY ? 3.5 : o.code === F.TREE ? -2 : 3;
      if (src === F.MORAY) return mull(f, o.code);
      return undefined;
    case HINT.RTOHAND:
      if (src === F.SWAP) return a?.t === 'bounce' ? (o.cid === (a.back ?? a.cid) ? YES : 0) : o.code === F.SWAP ? 3 : -2;
      if (src === F.BRIO) return o.con === v.me ? NO : o.loc === L.MZONE ? 4 + (c ? threat(c) : 0) / 1000 : (f.plan?.foes ?? 0) > 0 ? 2 : 3;
      return undefined;
    case HINT.EQUIP: return a?.to ? (o.cid === a.to ? YES : NO) : o.con === v.me ? (c?.atk ?? 0) / 1000 : NO;
    case HINT.CONTROL: return a?.to ? (o.cid === a.to ? YES : 0) : undefined;
    default: return undefined;
  }
}
/** Moray of Greed: was wird zurueckgemischt */
const mull = (f, code) => (code === F.DES ? 6 : code === F.FISH ? (f.h[F.FISH] > 1 || f.g[F.FISH] ? 5 : -4) : code === F.TREE ? 3 : code === F.UNI ? 4 : code === F.FLIP ? 3.5 : code === F.DUPE ? 3.2 : code === F.SWAP ? (f.h[F.SWAP] > 1 ? 2 : -1) : f.h[F.SUBST] > 1 ? 1 : -3);
/** Substitoad holt: der Tribut ist schon bezahlt, also neu aus dem Plan ableiten */
function fetch(v, f, code) {
  if (f.plan) { const want = f.act?.get ?? (f.plan.des ? F.DES : F.SWAP); return code === want ? YES : code === F.DES ? 3 : code === F.SWAP ? 2 : 0; }
  if (f.act?.get) return code === f.act.get ? YES : 0;
  const dupe = v.my.mon.some((c) => c.code === F.DUPE && c.up);
  return code === F.DUPE ? (dupe ? 3 : 6) : code === F.SWAP ? 4 : code === F.TREE ? 1 : code === F.DES ? 2 : 1;
}
/** Passt die Option zum naechsten Schritt? */
function isAct(a, o) {
  switch (a.t) {
    case 'swap': return o.k === K.SPSUMMON && o.code === F.SWAP;
    case 'normal': return o.k === K.SUMMON && o.code === a.code;
    case 'flip': return o.k === K.REPOS && o.cid === a.cid;
    case 'syn': return o.k === K.SPSUMMON && o.code === a.code;
    case 'battle': return o.k === K.BATTLE;
    case 'fish': return o.code === F.FISH && o.loc === L.GRAVE && (o.k === K.ACTIVATE || o.k === K.CHAIN);
    case 'subst': case 'brio': return o.code === a.code && o.loc === L.MZONE && (o.k === K.ACTIVATE || o.k === K.CHAIN);
    case 'bounce': case 'equip': return o.cid === a.cid && (o.k === K.ACTIVATE || o.k === K.CHAIN);
    default: return o.code === a.code && o.k === K.ACTIVATE;
  }
}
function rateIdle(v, o, f) {
  if (o.k === K.REPOS && o.code === F.FLIP && !v.card(o.cid).up) return v.op.mon.length ? YES + 2 : -1; // Aufdecken raeumt gratis, danach neu rechnen
  if (f.act && isAct(f.act, o)) return f.plan ? YES : 3.5;
  const c = v.card(o.cid); const plan = !!f.plan;
  switch (o.k) {
    case K.ACTIVATE:
      switch (o.code) {
        case F.RECKLESS: return 6;
        case F.AVARICE: return f.fuel >= 5 ? 3 : -2;
        case F.MORAY: { const w = v.my.hand.filter(water).map((x) => mull(f, x.code)).sort((x, y) => y - x); return plan ? -1 : w[1] > 2 ? 3 : w[1] > (f.s.ok ? 0 : -2) ? 1 : -1; }
        case F.SALVAGE: return !f.sub && !f.h[F.SUBST] && f.g[F.SUBST] ? 2.8 : v.my.hand.length <= 2 ? 1 : -1;
        case F.FISH: case F.SUBST: return plan ? 0 : -1;
        case F.SWAP: return plan ? -1 : c && c.loc === L.MZONE && !f.sub && !f.fish ? 1.5 : -2;
        case F.FLIP: return plan ? -1 : 2;
        case F.STORM: return v.op.st.length > 1 ? 1 : -2;
        case F.FOOLISH: return !f.sub && !f.h[F.SUBST] && !f.g[F.SUBST] && f.h[F.SALVAGE] && f.salv ? 2.5 : !f.g[F.TREE] && !f.s.ok && !v.my.mon.length ? 1.2 : -1.5;
        case F.BRAIN: return v.myLp > 800 && f.attack && v.op.mon.some((t) => t.up && t.atk >= 1900) && (f.sub || f.spare.some((x) => x.code === F.SWAP && x.up) || v.op.mon.length === 1) ? 2.5 : -2;
        case F.OFO: return !f.sub && f.spare.length > 1 && v.op.mon.length ? 2 : !f.sub && v.op.mon.length && v.myLp < 4000 && v.my.mon.length < 4 ? 1.3 : -1.5;
        case F.TRUNADE: case F.SCAPE: return -1.5;
        case F.BRIO: return -2; case F.ARM: return -3;
        default: return undefined;
      }
    case K.SPSUMMON:
      if (f.blocked) return -4;
      if (o.code === F.SWAP) return plan || v.my.mon.length === 4 && !f.sub ? -1 : f.h[F.FISH] && !f.g[F.FISH] || f.h[F.TREE] ? 3 : -1;
      return plan ? 0 : undefined;
    case K.SUMMON:
      if (o.code === F.SUBST) return !plan && (f.spare.length || f.g[F.FISH] && v.my.hand.length > 3) ? 1.6 : -1;
      if (o.code === F.DES && !plan) return v.op.mon.every((t) => wall(t) < 1900) && f.spare[0]?.atk < 500 && f.spare[0].code !== F.DUPE ? 1.4 : -2;
      return -2;
    case K.MSET: return plan || v.my.mon.length > 3 ? -2 : o.code === F.DUPE ? 1.5 : o.code === F.FLIP ? 2 : o.code === F.DANDY ? 1.6 :
      o.code === F.SUBST && !v.my.mon.length && (f.h[F.SUBST] > 1 || f.h[F.SALVAGE] || v.myLp < 4000) ? 1.2 : o.code === F.UNI ? 0.8 : !v.my.mon.length && v.op.mon.length ? (o.code === F.SWAP ? 0.5 : o.code === F.TREE ? 0.9 : o.code === F.SUBST ? -1 : -2) : -2;
    case K.SSET: return plan ? -2 : o.code === F.RECKLESS ? 2 : o.code === F.SCAPE ? 1.5 : -4;
    case K.REPOS:
      if (!plan && c && !c.up && (c.code === F.SWAP || c.code === F.SUBST && f.d[F.DUPE] && f.spare.length > 1)) return 2.2; // Aufdecken loest Swap Frog aus
      if (plan && c && !c.atkPos && c.atk >= 1000) return YES + 1; if (!plan && c && (c.code === F.SUBST || c.code === F.DUPE) && c.up) return c.atkPos ? 2 : -3; return undefined;
    default: return undefined;
  }
}

export function rate(v, o) {
  const { f } = v; const { type } = v.prompt;
  if (type === ASK.IDLECMD) return rateIdle(v, o, f);
  if (type === ASK.CARD || type === ASK.UNSELECT) return ratePick(v, o, f);
  if (isPriority(v)) return o.k === K.PASS ? 0 : f.act && isAct(f.act, o) ? YES : -2;
  if ((o.k === K.YES || o.k === K.CHAIN) && o.code === F.TREE && v.my.mon.length === 4 && !f.sub && (f.h[F.SUBST] || f.h[F.OFO])) return -2; // Platz fuer Substitoad
  if (type === ASK.CHAIN && o.k === K.CHAIN) {
    const last = v.chain[v.chain.length - 1];
    if (o.code === F.RECKLESS) return last && last.player !== v.me && WIPE.has(last.code) ? 5 : v.myTurn ? 3 : -4;
    if (o.code === F.SCAPE) return v.phase === PHASE.END && !v.myTurn ? 3 : v.battle && !v.myTurn && !v.my.mon.length ? 2.5 : last && last.player !== v.me && WIPE.has(last.code) ? 3 : -3;
    return undefined;
  }
  if (type === ASK.POSITION) {
    const attack = f.attack && f.plan && o.code !== F.SUBST; const wallUp = o.code === F.DUPE || o.code === F.SUBST || FROGS.has(o.code) || o.code === F.FISH;
    return o.v === POS.UP_ATK ? (attack || !wallUp ? 2 : 0) : o.v === POS.UP_DEF ? 1 : 0;
  }
  if (type === ASK.BATTLECMD && f.boss.length) { // Absturz-Linie
    const worn = v.my.st.find((c) => c.code === F.ARM && c.up);
    const t = worn && v.card(worn.eq);
    if (t?.con === v.opp && o.k === K.ATTACK) { const a = v.card(o.cid); return a.code === F.COLOSSAL && t.atk > a.atk && t.atk - a.atk < v.myLp && t.code !== F.RULER ? YES : -3; }
  }
  return undefined;
}
