// Die Engine des Edison-Bots (vendor/edison-bot) mit derselben Schnittstelle wie ocgcore-wasm, damit newGame (js/duel-core.js) unverändert
// darauf läuft: gleiche Ereignisse, gleiche Anzeige, gleiches Rückgängig. Nur in seiner eigenen Engine kann der Edison-Bot eine Stellung
// beliebig oft weiterspielen und so vorausrechnen.
//   const lib = edisonEngine(ocgcore, engine);  newGame({ ...opts, lib, botHook: () => ({ choice }) })   // choice = Option aus lib.duel.prompt
import { M, R, L, P, IDLE, BATTLE } from './duel-core.js';
import { OcgCoreInternal, OcgProcessResult } from '../vendor/ocgcore/index.js';
import { Duel, Pool, Rng, loadEngine } from '../vendor/edison-bot/src/engine/core.js';
import { asset, assetJson } from '../vendor/edison-bot/src/bot/assets.js';
import { Net } from '../vendor/edison-bot/src/bot/net.js';
import { Search, decide } from '../vendor/edison-bot/src/bot/search.js';
import { K, CARD, HEAD_INTS, CARD_INTS } from '../vendor/edison-bot/src/engine/const.js';

/**
 * Kartensatz für die Bot-Engine: die Karten des Edison-Bots (pool.json), ergänzt um alle übrigen der Website, damit dort jedes Deck spielbar ist.
 * Das Netz kennt die Ergänzungen nicht (`neu`), für sie entscheiden die Faustregeln und was es am übrigen Brett sieht.
 */
export function websitePool(json, decks, core, scripts) {
  const pool = new Pool({ cards: json.cards, scripts: { ...json.scripts } }, decks);
  for (const [code, alias, set, type, level, attr, race, atk, def, name] of core.cards) {
    if (pool.cards.has(code)) continue;
    const sets = []; for (let s = BigInt(set); s; s >>= 16n) if (s & 0xffffn) sets.push(Number(s & 0xffffn));
    pool.cards.set(code, { code, alias, sets, type, level: level & 0xff, attr, race, atk, def, name, text: '', strs: core.strings[code] ?? [], neu: true });
    pool.scripts[`c${code}.lua`] = scripts[`c${code}.lua`] ?? 'local s,id=GetID()\nfunction s.initial_effect(c) end';
  }
  return pool;
}
/** Welches seiner fünf Decks kommt dem Website-Deck am nächsten? Danach richten sich Netz und Faustregeln. */
export const nearestDeck = (name) => (name.startsWith('blackwing') ? 'blackwing' : 'frogOtk');

/** Liest rohe Engine-Nachrichten mit dem Parser von ocgcore-wasm: ihm wird statt der eigenen Engine dieser Puffer vorgelegt. */
function parser(core) {
  const { module: m } = core[OcgCoreInternal]; const team = { drawCountPerTurn: 0, startingDrawCount: 0, startingLP: 1 };
  const h = core.createDuel({ flags: 0n, seed: [1n, 1n, 1n, 1n], team1: team, team2: team, cardReader: () => null, scriptReader: () => '', errorHandler: () => {} });
  return (bytes) => {
    const at = m._malloc(bytes.length); m.HEAPU8.set(bytes, at); const own = m._ocgapiDuelGetMessage;
    m._ocgapiDuelGetMessage = (_h, len) => { new DataView(m.HEAPU8.buffer).setInt32(len, bytes.length, true); return at; };
    try { return core.duelGetMessage(h); } finally { m._ocgapiDuelGetMessage = own; m._free(at); }
  };
}

const FIELDS = { [IDLE.SELECT_SUMMON]: ['summons', K.SUMMON], [IDLE.SELECT_SPECIAL_SUMMON]: ['special_summons', K.SPSUMMON], [IDLE.SELECT_POS_CHANGE]: ['pos_changes', K.REPOS],
  [IDLE.SELECT_MONSTER_SET]: ['monster_sets', K.MSET], [IDLE.SELECT_SPELL_SET]: ['spell_sets', K.SSET], [IDLE.SELECT_ACTIVATE]: ['activates', K.ACTIVATE] };
const PILES = L.HAND | L.DECK | L.GRAVE | L.EXTRA | L.REMOVED;
// Gleiche Karten auf Hand, Friedhof usw. sind austauschbar; die Bot-Engine bietet jede nur einmal an.
const same = (o, c) => o.code === c.code && o.con === c.controller && o.loc === c.location && (o.loc & PILES || o.seq === c.sequence);
const effect = (o, c) => { const d = BigInt(c.description ?? 0); return BigInt(o.dc) === d >> 20n && BigInt(o.di) === (d & 0xfffffn); };

/** Antwort r auf die Frage m → Nummer der passenden Option oder -1. rest = noch zu wählende Karten einer Mehrfachauswahl. */
function click(options, m, r, rest) {
  const find = (f) => options.findIndex(f); const kind = (k) => find((o) => o.k === k);
  switch (r.type) {
    case R.SELECT_IDLECMD: {
      if (r.action === IDLE.TO_BP) return kind(K.BATTLE);
      if (r.action === IDLE.TO_EP) return kind(K.END);
      const [field, k] = FIELDS[r.action]; const c = m[field][r.index]; return c ? find((o) => o.k === k && same(o, c) && (k !== K.ACTIVATE || effect(o, c))) : -1;
    }
    case R.SELECT_BATTLECMD: {
      if (r.action === BATTLE.TO_M2) return kind(K.MAIN2);
      if (r.action === BATTLE.TO_EP) return kind(K.END);
      const hit = r.action === BATTLE.SELECT_BATTLE; const c = (hit ? m.attacks : m.chains)[r.index];
      return c ? find((o) => (hit ? o.k === K.ATTACK : o.k === K.ACTIVATE && effect(o, c)) && same(o, c)) : -1;
    }
    case R.SELECT_CHAIN: { if (r.index == null) return kind(K.PASS); const c = m.selects[r.index]; return c ? find((o) => o.k === K.CHAIN && same(o, c) && effect(o, c)) : -1; }
    case R.SELECT_EFFECTYN: case R.SELECT_YESNO: return kind(r.yes ? K.YES : K.NO);
    case R.SELECT_OPTION: return find((o) => o.r === r.index);
    case R.ANNOUNCE_NUMBER: return find((o) => o.r === r.value);
    case R.SELECT_POSITION: return find((o) => o.v === r.position);
    case R.ANNOUNCE_RACE: return find((o) => BigInt(o.v) === r.races[0]);
    case R.ANNOUNCE_ATTRIB: return find((o) => o.v === r.attributes[0]);
    case R.ANNOUNCE_CARD: return find((o) => o.code === r.card);
    case R.SELECT_SUM: {
      const key = (list) => list.map((c) => [c.code, c.con ?? c.controller, c.loc ?? c.location, (c.loc ?? c.location) & PILES ? 0 : c.seq ?? c.sequence].join()).sort().join('|');
      const want = key(r.indicies.map((i) => m.selects[i])); return find((o) => key(o.cards) === want);
    }
    case R.SELECT_UNSELECT_CARD: return r.index == null ? find((o) => o.k === K.DONE || o.k === K.CANCEL) : find((o) => o.k === K.PICK && m.select_cards[r.index] && same(o, m.select_cards[r.index]));
    case R.SELECT_CARD: case R.SELECT_TRIBUTE: {
      if (r.indicies === null) return kind(K.CANCEL);
      if (!rest.length) return kind(K.DONE);
      const i = find((o) => o.k === K.PICK && rest.some((c) => same(o, c))); if (i >= 0) rest.splice(rest.findIndex((c) => same(options[i], c)), 1);
      return i;
    }
    default: return -1;
  }
}

const QUESTIONS = new Set([M.SELECT_BATTLECMD, M.SELECT_IDLECMD, M.SELECT_EFFECTYN, M.SELECT_YESNO, M.SELECT_OPTION, M.SELECT_CARD, M.SELECT_CHAIN, M.SELECT_POSITION, M.SELECT_TRIBUTE,
  M.SELECT_SUM, M.SELECT_UNSELECT_CARD, M.ANNOUNCE_RACE, M.ANNOUNCE_ATTRIB, M.ANNOUNCE_CARD, M.ANNOUNCE_NUMBER]);
const SILENT = new Set([M.SELECT_PLACE, M.SELECT_DISFIELD, M.SORT_CARD, M.SORT_CHAIN, M.SELECT_COUNTER]); // beantwortet die Bot-Engine selbst
const MAIN = 4 | 256;

/** core = loadCore(), engine = loadEngine(pool) des Edison-Bots. Ein Duell zur Zeit; `duel` ist das laufende. */
export function edisonEngine(core, engine) {
  const read = parser(core); const ignition = new Map(); let d; // d: das offene Duell { lists, out, ask, duel }
  const hasIgnition = (code) => { if (!ignition.has(code)) ignition.set(code, /EFFECT_TYPE_IGNITION/.test(engine.pool.scripts[`c${code}.lua`] ?? '')); return ignition.get(code); };
  const tap = (bytes) => {
    if (d.mute) return;
    // Der Parser verwirft den Grund einer Bewegung, newGame fragt ihn für den Friedhof nach (zerstört oder nur abgelegt).
    const raw = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
    for (let o = 0; o < bytes.length; o += 4 + raw.getUint32(o, true)) if (bytes[o + 4] === M.MOVE && bytes[o + 20] === L.GRAVE) {
      d.graves.set(`${bytes[o + 19]}:${raw.getUint32(o + 21, true)}`, { code: raw.getUint32(o + 5, true), reason: raw.getUint32(o + 29, true) });
    }
    for (const m of read(bytes)) {
      if (SILENT.has(m.type)) continue;
      if (QUESTIONS.has(m.type)) { d.ask = m; continue; }
      if (m.type === M.NEW_TURN) d.active = m.player; else if (m.type === M.NEW_PHASE) d.phase = m.phase;
      else if (m.type === M.CHAINING) d.chain = true; else if (m.type === M.CHAIN_END) d.chain = false;
      d.out.push(m);
    }
  };
  /** Die offene Frage noch einmal stellen (eine Mehrfachauswahl des Bots geht Klick für Klick). */
  const ask = () => {
    if (d.duel.over) return;
    const m = d.ask;
    // Zündeffekte im Fenster nach der eigenen Beschwörung markieren, wie newGame es bei der anderen Engine tut.
    if (m.type === M.SELECT_CHAIN && !d.chain && m.spe_count !== 127 && d.active === m.player && d.phase & MAIN) for (const c of m.selects) if (hasIgnition(c.code)) c.ignition = true;
    d.out.push({ ...m });
  };
  return {
    get duel() { return d.duel; },
    /** Alle Antworten bisher, beide Seiten: gleiche Startlage und gleicher Verlauf = gleiche Stellung. */
    get trail() { return d.trail; },
    /** Rechnet fn(duel) auf dem laufenden Duell durch (Probezüge), ohne dass die Anzeige etwas davon mitbekommt. fn stellt den Stand wieder her. */
    probe(fn) { d.mute = true; try { return fn(d.duel); } finally { d.mute = false; } },
    createDuel({ seed }) { d = { lists: [0, 1].map(() => ({ main: [], extra: [], hand: [] })), trail: '', out: [], ask: null, graves: new Map(), chain: false, active: 0, phase: 0, seed: Number(BigInt.asIntN(32, seed.reduce((a, b) => a ^ b))) }; return d; },
    loadScript() {},
    duelNewCard(h, c) {
      if (!(c.location & (L.DECK | L.EXTRA | L.HAND))) throw new Error('Der Edison-Bot kann nur ganze Duelle spielen, keine gestellten Lagen.');
      h.lists[c.team][{ [L.EXTRA]: 'extra', [L.HAND]: 'hand' }[c.location] ?? 'main'].push(c.code);
    },
    startDuel(h) {
      for (const list of h.lists) list.main.push(...list.hand); // feste Starthand: sie liegt oben auf dem Deck und wird als Erstes gezogen
      h.duel = new Duel(engine, { decks: h.lists, seed: h.seed, shuffle: false, tap }); ask();
    },
    duelProcess: (h) => (h.duel.over ? OcgProcessResult.END : OcgProcessResult.WAITING),
    duelGetMessage(h) { const out = h.out; h.out = []; if (h.duel.over && !out.some((m) => m.type === M.WIN) && !h.won) out.push({ type: M.WIN, player: h.duel.winner, reason: 0 }); if (h.duel.over) h.won = true; return out; },
    duelSetResponse(h, r) {
      const { duel } = h; const before = duel.js;
      if (r.choice !== undefined) { duel.choose(r.choice); h.trail += `${r.choice},`; ask(); return; }
      const m = h.ask; const multi = r.type === R.SELECT_CARD || r.type === R.SELECT_TRIBUTE; const rest = (multi && r.indicies ? r.indicies : []).map((i) => m.selects[i]);
      const saved = { ...before }; const { trail } = h;
      do { // Mehrfachauswahl Klick für Klick, bis die Engine die nächste Frage stellt. Erst der letzte Klick verändert das Duell.
        const i = rest.includes(undefined) ? -1 : click(duel.prompt.options, m, r, rest);
        if (i < 0) { duel.js = saved; h.trail = trail; h.out.push({ type: M.RETRY }); return; }
        h.ask = null; duel.choose(i); h.trail += `${i},`; h.ask ??= m;
      } while (multi && h.ask === m && !duel.over);
      ask();
    },
    duelQueryLocation(h, { controller, location }) {
      const { a } = h.duel.state(); const field = location === L.MZONE || location === L.SZONE; const out = field ? Array(location === L.MZONE ? 5 : 6).fill(null) : [];
      for (let i = HEAD_INTS; i < HEAD_INTS + h.duel.state().n * CARD_INTS; i += CARD_INTS) {
        if (a[i + CARD.CON] !== controller || a[i + CARD.LOC] !== location) continue;
        const position = a[i + CARD.POS]; out[a[i + CARD.SEQ]] = { code: a[i + CARD.CODE], position, attack: a[i + CARD.ATK], defense: a[i + CARD.DEF], isPublic: !!(position & P.FACEUP) };
      }
      return out;
    },
    duelQuery: (h, { controller, sequence }) => h.graves.get(`${controller}:${sequence}`) ?? null,
    duelQueryCount: (h, controller, location) => h.duel.state().list(controller, location).length,
    destroyDuel() {}
  };
}

const SIMS = 40; // Probespiele je Frage, rund 0,1 s am Rechner. Feste Zahl statt Zeit: Rückgängig und gespeicherte Combos spielen dasselbe nach.

/**
 * Der Edison-Bot für das Bot-Duell. coreCards, scripts = data/core-cards.json, data/core-scripts.json.
 * Rückgabe { lib, hook(deck, seed) }: lib statt ocgcore in newGame, hook = botHook für dieses Deck der Website.
 */
export async function loadEdison(core, coreCards, scripts) {
  const [json, decks, net] = await Promise.all([assetJson('pool.json'), assetJson('decks.json'), asset('net.bin')]);
  const pool = websitePool(json, decks, coreCards, scripts); const lib = edisonEngine(core, await loadEngine(pool)); const search = new Search({ net: new Net(net), decks });
  return {
    lib,
    hook(name, seed) {
      const deck = nearestDeck(name); const known = new Map(); // Verlauf -> Entscheidung: Rückgängig rechnet nichts neu
      return () => {
        const { trail } = lib;
        if (!known.has(trail)) {
          const rng = new Rng([...`${seed}|${trail}`].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 0x01000193), 0x811c9dc5)); // FNV-1a
          known.set(trail, lib.probe((duel) => decide(search.run(duel, deck, { ms: 1e9, sims: SIMS, rng }), rng).choice));
        }
        return { choice: known.get(trail) };
      };
    }
  };
}
