// Bruecke zur Regel-Engine (ygopro-core als WebAssembly).
// Ein Duel hat immer genau EINE offene Frage (duel.prompt) mit einer Liste erlaubter Antworten (prompt.options).
// duel.choose(i) beantwortet sie. Mehrfachauswahl wird in einzelne Klicks zerlegt, damit Bot, Suche und Oberflaeche
// ueberall dasselbe einfache Schema haben: "waehle eine von n Optionen".
//
// Der ganze Spielstand (inklusive Lua) liegt im linearen WASM-Speicher. snapshot()/restore() kopieren diesen Speicher;
// so kann die Suche von jeder Stelle aus beliebig oft weiterspielen.
import createModule from '../../engine/ocgcore.mjs';
import { L, POS, K, CARD, HEAD, CHAIN_INTS, CARD_INTS, HEAD_INTS } from './const.js';

const FLAGS = 0x100n | 0x200n | 0x400n | 0x10000n | 0x40000n | 0x80000n // Master Rule 1 (2010)
  | 0x400000000n   // Edison-Prioritaet: Zuendeffekte von ueberall nach eigener Beschwoerung (Core dafuer gepatcht)
  | 0x200000000n   // frueherer Ausloeser zuerst auf die Kette
  | 0x10000000n    // zwei Angreifer mit 0 ATK zerstoeren einander (Regelbuch bis 2011; edisonrulings.org, "0 ATK Monsters")
  | 0x80000000n;   // Positionswechsel nur fuer den gesperrt, der in diesem Zug beschworen hat (ebenda, "Changing Control")
const M = {
  RETRY: 1, HINT: 2, WIN: 5, BATTLECMD: 10, IDLECMD: 11, EFFECTYN: 12, YESNO: 13, OPTION: 14, CARD: 15, CHAIN: 16, PLACE: 18,
  POSITION: 19, TRIBUTE: 20, SORT_CHAIN: 21, COUNTER: 22, SUM: 23, DISFIELD: 24, SORT_CARD: 25, UNSELECT: 26,
  CONFIRM_CARDS: 31, NEW_TURN: 40, NEW_PHASE: 41, MOVE: 50, POS_CHANGE: 53, SET: 54, SUMMONING: 60,
  SPSUMMONING: 62, FLIPSUMMONING: 64, CHAINING: 70, CHAIN_SOLVING: 72, CHAIN_END: 74, CHAIN_NEGATED: 75, CHAIN_DISABLED: 76,
  BECOME_TARGET: 83, DRAW: 90, DAMAGE: 91, RECOVER: 92, EQUIP: 93, LPUPDATE: 94, PAY_LPCOST: 100, ATTACK: 110, BATTLE: 111,
  COIN: 130, DICE: 131, RACE: 140, ATTRIB: 141, ANNOUNCE_CARD: 142, NUMBER: 143
};
const SELECTS = new Set([10, 11, 12, 13, 14, 15, 16, 18, 19, 20, 21, 22, 23, 24, 25, 26, 140, 141, 142, 143]);
const PILE = L.HAND | L.DECK | L.GRAVE | L.EXTRA | L.REMOVED;

export class Rng { // mulberry32
  constructor(seed) { this.a = seed | 0; }
  next() { this.a = (this.a + 0x6d2b79f5) | 0; let t = Math.imul(this.a ^ (this.a >>> 15), 1 | this.a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return (t ^ (t >>> 14)) >>> 0; }
  float() { return this.next() / 4294967296; }
  int(n) { return Math.floor(this.float() * n); }
  shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = this.int(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; }
}

/** Kartenpool: Stammdaten je Passcode. */
export class Pool {
  /** decks: { name: {main, extra, builds?} }, mit denen der Gegner rechnen laesst */
  constructor(json, decks = {}) { this.decks = decks; this.scripts = json.scripts; this.cards = new Map(json.cards.map((c) => [c.code, c])); }
  get(code) { return this.cards.get(code); }
  name(code) { return this.cards.get(code)?.name ?? (code ? `#${code}` : 'verdeckte Karte'); }
}

/** Laedt eine Engine-Instanz. Jede Instanz haelt genau ein laufendes Duell. */
export async function loadEngine(pool, moduleOpts = {}) {
  const m = await createModule(moduleOpts);
  // Skripttexte aendern sich nie: ein Block direkt hinter dem Stapel (noch vor dem ersten malloc), den snapshot() mit ihm ueberspringt
  const enc = new TextEncoder(); const files = Object.entries(pool.scripts).map((f) => f.map((s) => enc.encode(`${s}\0`)));
  const size = files.reduce((s, [n, src]) => s + n.length + src.length, 0); let at = m._sbrk((size + 15) & ~15); const lo = m._emscripten_stack_get_end(); const hi = m._sbrk(0);
  if (at !== m._emscripten_stack_get_base()) throw new Error('Skriptblock liegt nicht hinter dem Stapel');
  const put = (b) => { m.HEAPU8.set(b, at); at += b.length; return at - b.length; };
  for (const [n, src] of files) m._bot_add_script(put(n), put(src), src.length - 1);
  const p = m._malloc(256);
  for (const c of pool.cards.values()) {
    m.HEAP32.set([c.code, c.alias, c.type, c.level, c.attr, c.race % 4294967296 | 0, Math.floor(c.race / 4294967296), c.atk, c.def, c.sets.length, ...c.sets], p >> 2);
    m._bot_add_card(p);
  }
  m._free(p);
  return { m, pool, lo, hi, buf: m._malloc(4096) };
}

/** Momentaufnahme des Bretts: flaches Zahlenfeld a, Zugriff ueber Konstanten aus const.js. "Offset" = Index der Karte in a. */
export class State {
  constructor(a) { this.a = a; this.n = a[HEAD.NCARDS]; this.end = HEAD_INTS + this.n * CARD_INTS; }
  get turn() { return this.a[HEAD.TURN]; }
  get turnPlayer() { return this.a[HEAD.TP]; }
  get phase() { return this.a[HEAD.PHASE]; }
  lp(p) { return this.a[HEAD.LP + p]; }
  deck(p) { return this.a[HEAD.DECK + p]; }
  summonsUsed(p) { return this.a[HEAD.SUMMONS + p]; }
  /** Offset der Karte an diesem Ort oder -1 */
  find(con, loc, seq) {
    const a = this.a;
    for (let i = HEAD_INTS; i < this.end; i += CARD_INTS) if (a[i + CARD.SEQ] === seq && a[i + CARD.LOC] === loc && a[i + CARD.CON] === con) return i;
    return -1;
  }
  byId(cid) {
    const a = this.a;
    for (let i = HEAD_INTS; i < this.end; i += CARD_INTS) if (a[i] === cid) return i;
    return -1;
  }
  /** Offsets aller Karten eines Spielers an einem Ort (loc darf eine Maske sein) */
  list(con, loc) {
    const a = this.a; const out = [];
    for (let i = HEAD_INTS; i < this.end; i += CARD_INTS) if (a[i + CARD.CON] === con && (a[i + CARD.LOC] & loc)) out.push(i);
    return out;
  }
  codes(con, loc) { return this.list(con, loc).map((i) => this.a[i + CARD.CODE]); }
  get chain() {
    const out = []; let i = this.end;
    for (let k = 0; k < this.a[HEAD.CHAIN]; k++, i += CHAIN_INTS) out.push({ code: this.a[i], player: this.a[i + 1], cid: this.a[i + 2], desc: this.a[i + 3] & 0xfffff, loc: this.a[i + 4] });
    return out;
  }
}

export class Duel {
  /**
   * opts: { decks: [{main, extra}, {main, extra}], seed, record (Ereignisse sammeln),
   *         hands: [codes, codes] (feste Starthaende), shuffle: false (Deckreihenfolge wie angegeben; letzte Karte oben),
   *         position: { lp: [a, b], cards: [{p, code, loc, seq, pos, owner?}] } (freie Stellung, niemand zieht eine Starthand),
   *         tap: bekommt jede rohe Engine-Nachricht (fuer fremde Oberflaechen)
   *         cancel: Spieler, der angefangene Aktionen abbrechen darf (Mensch). Fuer Bots waere das nur eine Endlosschleife }
   * Spieler 0 beginnt immer: wer anfangen soll, steht in decks[0].
   */
  constructor(engine, opts) {
    this.e = engine; this.m = engine.m; this.opts = opts;
    const { m } = this; const rng = new Rng(opts.seed ?? 1); const draw = opts.position || opts.hands ? 0 : 5; const leer = (engine.leer ??= {});
    if (leer[draw]) this._load(leer[draw]); else { // leeres Duell mit uebersetzten Grundskripten: nur beim ersten Mal anlegen, danach kopieren
      m.HEAPU8.fill(1, engine.buf, engine.buf + 32); const r = m._bot_create(engine.buf, Number(FLAGS & 0xffffffffn), Number(FLAGS >> 32n), 8000, draw, 1);
      if (r) throw new Error(`Duell konnte nicht angelegt werden (${r}): ${this.log()}`);
      this._save((leer[draw] = {}));
    }
    this.reseed(rng.next(), rng.next());
    this.record = !!opts.record; this.events = []; this._state = null;
    // known/loose: oeffentliches Wissen, siehe _track. Alle Werte werden nur ersetzt, nie veraendert: snapshot() kopiert flach.
    this.js = { prompt: null, hint: [0, 0], src: 0, winner: -1, reason: 0, turn: 0, acts: 0, known: [new Set(), new Set()], loose: [[], []], chain: [], quiet: {} };
    const hands = opts.hands ?? [[], []]; const placed = opts.position?.cards ?? [];
    for (let p = 0; p < 2; p++) {
      const main = [...opts.decks[p].main]; const ex = [...(opts.decks[p].extra ?? [])];
      const take = (list, c) => { const i = list.indexOf(c); if (i >= 0) list.splice(i, 1); return i >= 0; };
      hands[p].forEach((c) => take(main, c));
      for (const c of placed) if ((c.owner ?? c.p) === p) take(main, c.code) || take(ex, c.code);
      if (opts.shuffle !== false) rng.shuffle(main);
      for (const c of main) m._bot_new_card(p, c, p, L.DECK, 0, POS.DOWN_DEF);
      for (const c of ex) m._bot_new_card(p, c, p, L.EXTRA, 0, POS.DOWN_DEF);
      for (const c of hands[p]) m._bot_new_card(p, c, p, L.HAND, 0, POS.DOWN_DEF);
    }
    for (const c of placed) m._bot_new_card(c.owner ?? c.p, c.code, c.p, c.loc, c.seq ?? 0, c.pos ?? (c.loc & (L.HAND | L.DECK | L.EXTRA) ? POS.DOWN_DEF : POS.UP_ATK));
    if (opts.position?.lp) m._bot_set_lp(...opts.position.lp);
    m._bot_start(); m._bot_gc(1);
    this._run();
  }

  /** Setzt ein Duell aus einer Momentaufnahme fort, auch in einer anderen Engine-Instanz (anderer Worker). */
  static from(engine, opts, snap) {
    const d = Object.create(Duel.prototype); d.e = engine; d.m = engine.m; d.opts = opts; d.record = false; d.events = [];
    const need = snap.top - engine.m._sbrk(0); if (need > 0) engine.m._sbrk(need);
    d.restore(snap); return d;
  }

  get prompt() { return this.js.prompt; }
  /** -1 laeuft, 0/1 Sieger, 2 unentschieden */
  get winner() { return this.js.winner; }
  get over() { return this.js.winner >= 0; }
  get turn() { return this.js.turn; }
  log() { return this.m.UTF8ToString(this.m._bot_log()); }

  state() {
    if (this._state) return this._state;
    const p = this.m._bot_dump(1) >> 2;
    return (this._state = new State(this.m.HEAP32.slice(p, p + this.m._bot_dump_len())));
  }

  /** Beantwortet die offene Frage mit Option i. */
  choose(i) {
    const { js } = this; const p = js.prompt; const o = p.options[i];
    if (!o) throw new Error(`Option ${i} gibt es nicht (${p.options.length})`);
    if (++js.acts > 2000) { js.winner = 2; js.prompt = null; return; } // Endlosschleife ohne Fortschritt: unentschieden
    if (o.k === K.ACTIVATE || o.k === K.CHAIN || o.k === K.SUMMON || o.k === K.SPSUMMON || o.k === K.ATTACK) js.src = o.code;
    if (p.multi) { // Mehrfachauswahl Klick fuer Klick
      const picked = o.k === K.PICK ? [...p.multi.picked, o.i] : p.multi.picked;
      const next = o.k === K.PICK ? multiPrompt(p.multi, picked) : null;
      if (next) {
        js.prompt = { ...p, ...next };
        if (next.options.length === 1) this.choose(0);
        return;
      }
      this._respondCards(o.k === K.CANCEL ? null : picked);
    } else this._respond(o.r);
    this._run();
  }

  _respond(r) {
    const { m, e } = this;
    if (typeof r === 'number') { m.HEAP32[e.buf >> 2] = r; m._bot_respond(e.buf, 4); } else { m.HEAPU8.set(r, e.buf); m._bot_respond(e.buf, r.length); }
  }
  _respondCards(list) { this._respond(list ? listBytes(list) : -1); }

  /** Laesst die Engine laufen, bis eine echte Entscheidung (mehr als eine Option) offen ist oder das Duell endet. */
  _run() {
    const { m, js } = this; js.prompt = null;
    for (let guard = 0; guard < 20000; guard++) {
      const status = m._bot_process(); this._state = null; const len = m._bot_msg_len(); let ask = null;
      if (len) {
        const ptr = m._bot_msg_ptr(); const msg = m.HEAPU8.slice(ptr, ptr + len); this.opts.tap?.(msg); const r = new Reader(msg, 0);
        while (r.o < len) {
          const end = r.u32() + r.o; const type = r.u8();
          if (SELECTS.has(type)) ask = parseSelect(type, r, this);
          else if (type === M.RETRY) throw new Error(`Engine lehnt Antwort ab (Frage ${this.lastAsk}). ${this.log()}`);
          else this._event(type, r);
          r.o = end;
        }
      }
      if (js.winner >= 0) return;
      if (status === 0) { js.winner = 2; return; }
      if (!ask) { if (status === 1) throw new Error('Engine wartet ohne Frage'); continue; }
      this.lastAsk = ask.type;
      if (ask.auto !== undefined) { this._respond(ask.auto); continue; }
      js.prompt = ask;
      if (ask.options.length > 1) return;
      this.choose(0); return; // einzige Moeglichkeit
    }
    throw new Error('Engine laeuft endlos');
  }

  _event(type, r) {
    const { js } = this; const rec = this.record; const ev = (o) => { if (rec) this.events.push(o); };
    switch (type) {
      case M.HINT: { const t = r.u8(); const p = r.u8(); const lo = r.u32(); const hi = r.u32(); if (t === 3) js.hint = [lo, hi]; else ev({ t: 'hint', kind: t, p, v: lo }); break; }
      case M.WIN: js.winner = r.u8(); js.reason = r.u8(); ev({ t: 'win', p: js.winner, reason: js.reason }); break;
      case M.NEW_TURN: { const p = r.u8(); if (js.turn) this._quiet(1 - p, 2); js.turn++; js.acts = 0; js.src = 0; ev({ t: 'turn', p, turn: js.turn }); break; }
      case M.NEW_PHASE: ev({ t: 'phase', phase: r.u16() }); break;
      case M.CHAINING: {
        const code = r.u32(); const at = r.loc(); const p = r.u8(); r.o += 5; const d = r.desc(); const n = r.u32();
        js.src = code; js.chain = [...js.chain.slice(0, n - 1), code]; ev({ t: 'chain', p, code, at, n, ...d }); break;
      }
      case M.CHAIN_SOLVING: js.src = js.chain[r.u8() - 1] ?? js.src; ev({ t: 'solve', code: js.src }); break;
      case M.CHAIN_END: js.chain = []; ev({ t: 'chainEnd' }); break;
      case M.CHAIN_NEGATED: case M.CHAIN_DISABLED: { const n = r.u8(); ev({ t: 'negate', n, code: js.chain[n - 1] }); break; }
      case M.MOVE: { const code = r.u32(); const from = r.loc(); const to = r.loc(); const reason = r.u32(); this._track(code, from, to); ev({ t: 'move', code, from, to, reason }); break; }
      case M.CONFIRM_CARDS: { // Karten, die Spieler p gezeigt werden
        const p = r.u8(); const n = r.u32(); const cards = []; const st = this.state(); const known = new Set(js.known[p]);
        for (let i = 0; i < n; i++) { const code = r.u32(); const c = r.u8(); const l = r.u8(); const s = r.u32(); cards.push({ code, c, l, s }); const k = st.find(c, l, s); if (k >= 0 && c !== p && l !== L.DECK) known.add(st.a[k]); }
        js.known = p ? [js.known[0], known] : [known, js.known[1]];
        ev({ t: 'reveal', p, cards }); break;
      }
      case M.POS_CHANGE: { // offen -> verdeckt (Book of Moon): der Gegner weiss weiter, welche Karte dort liegt
        const at = r.o; r.u32(); const c = r.u8(); const l = r.u8(); const s = r.u8();
        if ((r.u8() & POS.UP) && (r.u8() & POS.DOWN)) { const st = this.state(); const i = st.find(c, l, s); const k = new Set(js.known[1 - c]).add(st.a[i]); js.known = c ? [k, js.known[1]] : [js.known[0], k]; }
        r.o = at; if (rec) this._record(type, r, ev); break;
      }
      case M.SUMMONING: case M.SPSUMMONING: { const o = r.o; const c = this.e.pool.get(r.u32()); const at = r.loc(); if (c?.atk >= 1500) this._quiet(1 - at.c, 0); r.o = o; if (rec) this._record(type, r, ev); break; }
      case M.ATTACK: { const o = r.o; this._quiet(1 - r.loc().c, 1); r.o = o; if (rec) this._record(type, r, ev); break; }
      case M.DAMAGE: { const o = r.o; this._quiet(r.u8(), 3); r.o = o; if (rec) this._record(type, r, ev); break; }
      case M.BATTLE: { const o = r.o; for (let i = 0; i < 2; i++) { const at = r.loc(); r.o += 8; if (r.u8()) this._quiet(at.c, 4); } r.o = o; if (rec) this._record(type, r, ev); break; }
      default: if (rec) this._record(type, r, ev);
    }
  }
  /**
   * Zaehlt oeffentlich sichtbare Gelegenheiten, bei denen verdeckte Karten von Spieler p stumm blieben, je Karten-id:
   * [Beschwoerung ab 1500 ATK, Angriff, eigenes Zugende, Schaden bei leerem Feld (Gorz), verlorener Kampf (Kalut)]. Siehe belief.js
   */
  _quiet(p, k) {
    const st = this.state(); const q = { ...this.js.quiet }; const loc = k < 2 ? L.SZONE : L.HAND | (k === 2 ? L.SZONE : 0);
    if (k === 3 && (st.turnPlayer === p || st.list(p, L.MZONE | L.SZONE).length)) return;
    for (const i of st.list(p, loc)) if (st.a[i + CARD.LOC] === L.HAND || st.a[i + CARD.POS] & POS.DOWN && (k === 2 || st.a[i + CARD.TURN] < st.turn)) { const id = st.a[i]; const w = [...(q[id] ?? [0, 0, 0, 0, 0])]; w[k]++; q[id] = w; }
    this.js.quiet = q;
  }
  /** Karte an Platz a und b vertauscht: was am Platz beobachtet wurde, bleibt am Platz */
  _moveQuiet(a, b) { const { [a]: x, [b]: y, ...q } = this.js.quiet; if (x) q[b] = x; if (y) q[a] = y; if (x || y) this.js.quiet = q; }
  /** Ereignisse, die nur Protokoll und Oberflaeche brauchen */
  _record(type, r, ev) {
    switch (type) {
      case M.DRAW: { const p = r.u8(); const n = r.u32(); const codes = []; for (let i = 0; i < n; i++) { codes.push(r.u32() & 0x7fffffff); r.u32(); } ev({ t: 'draw', p, codes }); break; }
      case M.SET: ev({ t: 'set', code: r.u32(), at: r.loc() }); break;
      case M.SUMMONING: ev({ t: 'summon', kind: 'normal', code: r.u32(), at: r.loc() }); break;
      case M.SPSUMMONING: ev({ t: 'summon', kind: 'special', code: r.u32(), at: r.loc() }); break;
      case M.FLIPSUMMONING: ev({ t: 'summon', kind: 'flip', code: r.u32(), at: r.loc() }); break;
      case M.POS_CHANGE: { const code = r.u32(); const c = r.u8(); const l = r.u8(); const s = r.u8(); const was = r.u8(); ev({ t: 'pos', code, at: { c, l, s, p: r.u8() }, was }); break; }
      case M.DAMAGE: ev({ t: 'damage', p: r.u8(), n: r.u32() }); break;
      case M.RECOVER: ev({ t: 'heal', p: r.u8(), n: r.u32() }); break;
      case M.PAY_LPCOST: ev({ t: 'pay', p: r.u8(), n: r.u32() }); break;
      case M.LPUPDATE: ev({ t: 'lp', p: r.u8(), n: r.u32() }); break;
      case M.ATTACK: { const from = r.loc(); const to = r.loc(); ev({ t: 'attack', from, to: to.l ? to : null }); break; }
      case M.BATTLE: { const from = r.loc(); const atk = r.u32(); r.u32(); const dead = r.u8(); const to = r.loc(); const tatk = r.u32(); const tdef = r.u32(); ev({ t: 'battle', from, atk, dead, to: to.l ? to : null, tatk, tdef, tdead: r.u8() }); break; }
      case M.BECOME_TARGET: { const n = r.u32(); const at = []; for (let i = 0; i < n; i++) at.push(r.loc()); ev({ t: 'target', at }); break; }
      case M.EQUIP: ev({ t: 'equip', at: r.loc(), to: r.loc() }); break;
      case M.COIN: case M.DICE: { const p = r.u8(); const n = r.u8(); const v = []; for (let i = 0; i < n; i++) v.push(r.u8()); ev({ t: type === M.COIN ? 'coin' : 'dice', p, v }); break; }
      default:
    }
  }


  /**
   * Oeffentliches Wissen. known[p] = Karten-ids des Gegners auf Hand oder verdeckt, die Spieler p sicher kennt (offen auf die
   * Hand genommen oder gezeigt). Setzt der Gegner danach eine Karte, ist nicht mehr klar, welche es war: die Karten wandern
   * nach loose[p] = "liegt auf der Hand oder verdeckt auf dem Feld".
   */
  _track(code, from, to) {
    const { js } = this; const FLD = L.MZONE | L.SZONE;
    if (!code || !(to.l & (L.HAND | FLD)) && !(from.l & (L.HAND | FLD))) return;
    const pub = (from.l & (L.GRAVE | L.REMOVED)) || ((from.l & FLD) && !(from.p & POS.DOWN));
    const hidden = (to.l & FLD) && (to.p & POS.DOWN);
    const foe = 1 - to.c; const kn = js.known[foe]; const lo = js.loose[foe];
    if (!(to.l === L.HAND && pub) && !kn.size && !lo.length) return;
    const st = this.state(); const i = st.find(to.c, to.l, to.s); if (i < 0) return;
    const cid = st.a[i]; const set = (k, l) => { js.known = foe ? [js.known[0], k] : [k, js.known[1]]; js.loose = foe ? [js.loose[0], l] : [l, js.loose[1]]; };
    if (to.l === L.HAND) { if (pub) set(new Set(kn).add(cid), lo); return; }
    if (hidden && from.l === L.HAND) {
      const k = new Set(kn); const l = [...lo];
      for (const id of kn) {
        const j = st.byId(id); if (j < 0) { k.delete(id); continue; }
        if (!!(st.a[j + CARD.TYPE] & 1) === (to.l === L.MZONE) && (id === cid || st.a[j + CARD.LOC] === L.HAND)) { k.delete(id); l.push(id); }
      }
      set(k, l); return;
    }
    if (!hidden && (kn.has(cid) || lo.includes(cid))) { const k = new Set(kn); k.delete(cid); set(k, lo.filter((x) => x !== cid)); }
  }

  // ---- Suche ---------------------------------------------------------------------------------------------------------
  /** Speicher der Engine sichern/zurueckholen, ohne Stapel (zwischen Aufrufen leer) und Skripttexte: e.lo bis e.hi */
  _save(s) {
    const { m, e: { lo, hi } } = this; s.top = m._sbrk(0); s.len = lo + s.top - hi;
    if (!(s.mem?.length >= s.len)) s.mem = new Uint8Array(s.len + (2 << 20));
    s.mem.set(m.HEAPU8.subarray(0, lo)); s.mem.set(m.HEAPU8.subarray(hi, s.top), lo);
  }
  _load(s) { const { m, e: { lo, hi } } = this; m.HEAPU8.set(s.mem.subarray(0, lo)); m.HEAPU8.set(s.mem.subarray(lo, s.len), hi); }
  /** Kompletter Spielstand */
  snapshot(s = {}) { this._save(s); s.js = { ...this.js }; s.nev = this.events.length; s.state = this._state; return s; }
  restore(s) { this._load(s); this.js = { ...s.js }; this.events.length = s.nev; this._state = s.state; }
  /** Neuer Zufall fuer alles, was noch kommt (Muenzen, Mischen) */
  reseed(a, b) { this.m._bot_reseed(a, b); }
  /** Lua-Speicherbereinigung: 0 aus (in Simulationen), 1 an, 2 einmal aufraeumen */
  gc(mode) { this.m._bot_gc(mode); }
  /** Tauscht zwei Karten desselben Besitzers in Hand/Deck/Extra Deck (Karten-ids). 0 = nicht moeglich; Gesetztes nur per recode, dort zeigen Auswahl und Angriff auf die Karte */
  swap(a, b) { this._state = null; const ok = this.m._bot_swap(a, b); if (ok) this._moveQuiet(a, b); return ok; }
  /** Ersetzt eine verdeckte Karte durch eine mit anderem Passcode; liefert die neue Karten-id oder -1 */
  recode(cid, code) { this._state = null; const id = this.m._bot_recode(cid, code); if (id >= 0 && id !== cid) this._moveQuiet(cid, id); return id; }
  shuffleDeck(p) { this._state = null; this.m._bot_shuffle_deck(p); }
}

class Reader {
  constructor(b, o) { this.b = b; this.o = o; }
  u8() { return this.b[this.o++]; }
  u16() { const v = this.b[this.o] | (this.b[this.o + 1] << 8); this.o += 2; return v; }
  u32() { const { b, o } = this; this.o = o + 4; return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0; }
  loc() { return { c: this.u8(), l: this.u8(), s: this.u32(), p: this.u32() }; }
  /** Effekttext: dc = Karte, di = Nummer des Textes */
  desc() { const lo = this.u32(); const hi = this.u32(); return { dc: hi * 4096 + (lo >>> 20), di: lo & 0xfffff }; }
}
const bits = (mask) => { const out = []; for (let i = 0; i < 32; i++) if ((mask >>> i) & 1) out.push((1 << i) >>> 0); return out; };
const ints = (...v) => new Uint8Array(Int32Array.from(v).buffer);
const listBytes = (sel) => ints(0, sel.length, ...sel);

/** Naechster Klick fuer "waehle min..max Karten". null = Auswahl ist vollstaendig. */
function multiPrompt(mu, picked) {
  const { cards, min, max, cancel, weights } = mu;
  const have = weights ? picked.reduce((s, i) => s + weights[i], 0) : picked.length;
  if (picked.length && (picked.length >= max || (weights && have >= max) || picked.length === cards.length)) return null;
  const last = picked.length ? picked[picked.length - 1] : -1; const canStop = picked.length > 0 && have >= min;
  const options = []; const seen = new Set();
  // Reihenfolge ist egal: ueber dem Minimum nur noch hoehere Plaetze anbieten, sonst waechst der Suchbaum unnoetig
  for (let i = 0; i < cards.length; i++) {
    if (picked.includes(i) || (canStop && i < last)) continue;
    const c = cards[i]; const key = !c.loc || (c.loc & PILE) ? `${c.code},${c.con},${c.loc}` : `#${i}`;
    if (seen.has(key)) continue;
    seen.add(key); options.push({ k: K.PICK, i, ...c });
  }
  if (canStop) options.push({ k: K.DONE });
  if (!picked.length && cancel) options.push({ k: K.CANCEL });
  return options.length ? { options, multi: { ...mu, picked } } : null;
}

function parseSelect(type, r, duel) {
  const player = r.u8(); const { js } = duel; let st = null;
  const id = (c, l, s) => { st ??= duel.state(); const i = st.find(c, l, s); return i < 0 ? -1 : st.a[i]; };
  const base = { type, player, hint: { dc: js.hint[1] * 4096 + (js.hint[0] >>> 20), di: js.hint[0] & 0xfffff }, src: js.src };
  const card = (code, con, loc, seq) => ({ code: code & 0x7fffffff, con, loc, seq, cid: id(con, loc, seq) });
  const cardL = (code, l) => card(code, l.c, l.l, l.s);
  const dedupe = (options) => { // gleiche Karten auf der Hand / im Friedhof sind austauschbar
    const seen = new Set();
    return options.filter((o) => { if (!(o.loc & PILE)) return true; const key = `${o.k},${o.code},${o.con},${o.loc},${o.dc},${o.di}`; if (seen.has(key)) return false; seen.add(key); return true; });
  };
  switch (type) {
    case M.IDLECMD: {
      const options = [];
      const grab = (k, t, small) => { const n = r.u32(); for (let i = 0; i < n; i++) options.push({ k, ...card(r.u32(), r.u8(), r.u8(), small ? r.u8() : r.u32()), r: t | (i << 16) }); };
      grab(K.SUMMON, 0); grab(K.SPSUMMON, 1); grab(K.REPOS, 2, true); grab(K.MSET, 3); grab(K.SSET, 4);
      const n = r.u32();
      for (let i = 0; i < n; i++) { const c = card(r.u32(), r.u8(), r.u8(), r.u32()); const d = r.desc(); r.u8(); options.push({ k: K.ACTIVATE, ...c, ...d, r: 5 | (i << 16) }); }
      if (r.u8()) options.push({ k: K.BATTLE, r: 6 });
      if (r.u8()) options.push({ k: K.END, r: 7 });
      return { ...base, options: dedupe(options) };
    }
    case M.BATTLECMD: {
      const options = []; let n = r.u32();
      for (let i = 0; i < n; i++) { const c = card(r.u32(), r.u8(), r.u8(), r.u32()); const d = r.desc(); r.u8(); options.push({ k: K.ACTIVATE, ...c, ...d, r: i << 16 }); }
      n = r.u32();
      for (let i = 0; i < n; i++) { const c = card(r.u32(), r.u8(), r.u8(), r.u8()); options.push({ k: K.ATTACK, ...c, direct: r.u8(), r: 1 | (i << 16) }); }
      if (r.u8()) options.push({ k: K.MAIN2, r: 2 });
      if (r.u8()) options.push({ k: K.END, r: 3 });
      return { ...base, options: dedupe(options) };
    }
    case M.CHAIN: {
      r.u8(); const forced = r.u8(); r.u32(); r.u32(); const n = r.u32(); const options = [];
      if (!n) return { ...base, auto: -1 };
      for (let i = 0; i < n; i++) { const c = cardL(r.u32(), r.loc()); const d = r.desc(); r.u8(); options.push({ k: K.CHAIN, ...c, ...d, r: i }); }
      const out = dedupe(options); if (!forced) out.push({ k: K.PASS, r: -1 });
      return { ...base, forced, options: out };
    }
    case M.EFFECTYN: { const c = cardL(r.u32(), r.loc()); const d = r.desc(); return { ...base, options: [{ k: K.YES, ...c, ...d, r: 1 }, { k: K.NO, ...c, ...d, r: 0 }] }; }
    case M.YESNO: { const d = r.desc(); return { ...base, options: [{ k: K.YES, code: js.src, ...d, r: 1 }, { k: K.NO, code: js.src, ...d, r: 0 }] }; }
    case M.OPTION: { const n = r.u8(); const options = []; for (let i = 0; i < n; i++) options.push({ k: K.OPTION, code: js.src, ...r.desc(), v: i, r: i }); return { ...base, options }; }
    case M.POSITION: { const code = r.u32(); const mask = r.u8(); return { ...base, options: [1, 2, 4, 8].filter((p) => mask & p).map((p) => ({ k: K.POS, code, v: p, r: p })) }; }
    case M.CARD: case M.TRIBUTE: {
      const cancel = !!r.u8() && player === duel.opts.cancel; const min = r.u32(); const max = r.u32(); const n = r.u32(); const cards = []; const weights = type === M.TRIBUTE ? [] : null;
      for (let i = 0; i < n; i++) { const code = r.u32(); if (weights) { cards.push(card(code, r.u8(), r.u8(), r.u32())); weights.push(r.u8()); } else cards.push(cardL(code, r.loc())); }
      return { ...base, min, max, ...multiPrompt({ cards, min, max, cancel, weights, picked: [] }, []) };
    }
    case M.UNSELECT: {
      const fin = r.u8(); const cancel = r.u8(); const min = r.u32(); const max = r.u32(); const options = []; const n = r.u32(); const seen = new Set();
      for (let i = 0; i < n; i++) { const c = cardL(r.u32(), r.loc()); const key = c.loc & PILE ? `${c.code},${c.loc},${c.con}` : `#${i}`; if (seen.has(key)) continue; seen.add(key); options.push({ k: K.PICK, i, ...c, r: ints(1, i) }); }
      const un = r.u32(); const chosen = []; for (let i = 0; i < un; i++) chosen.push(cardL(r.u32(), r.loc()));
      if (fin) options.push({ k: K.DONE, r: -1 }); else if (cancel && !un && player === duel.opts.cancel) options.push({ k: K.CANCEL, r: -1 });
      if (!options.length) options.push(cancel ? { k: K.CANCEL, r: -1 } : { k: K.PICK, ...chosen[0], r: ints(1, n) });
      return { ...base, min, max, chosen, options };
    }
    case M.SUM: {
      const over = r.u8(); const acc = r.u32(); const min = r.u32(); const max = r.u32();
      const read = () => { const n = r.u32(); const out = []; for (let i = 0; i < n; i++) { const c = cardL(r.u32(), r.loc()); const v = r.u32(); out.push({ ...c, a: v & 0xffff, b: v >>> 16 }); } return out; };
      const must = read(); const cards = read(); const options = []; const seen = new Set();
      const totals = (list) => list.reduce((s, c) => { const o = new Set(); for (const x of s) { o.add(x + c.a); if (c.b) o.add(x + c.b); } return o; }, new Set([0]));
      const ok = (sel) => {
        const all = [...must, ...sel];
        if (!over) return sel.length >= min && sel.length <= Math.max(min, max) && totals(all).has(acc);
        const lo = all.map((c) => (c.b && c.b < c.a ? c.b : c.a)); const sum = lo.reduce((s, x) => s + x, 0);
        return all.reduce((s, c) => s + Math.max(c.a, c.b), 0) >= acc && sum - Math.min(...lo) < acc;
      };
      const walk = (i, sel) => {
        if (options.length >= 40) return;
        const cs = sel.map((j) => cards[j]);
        if (must.length + sel.length && ok(cs)) { const key = cs.map((c) => (c.loc & PILE ? c.code : -c.cid)).sort().join(); if (!seen.has(key)) { seen.add(key); options.push({ k: K.SUM, code: cs[0]?.code ?? 0, cards: cs, r: listBytes(sel) }); } }
        if (sel.length < 5) for (let j = i; j < cards.length; j++) walk(j + 1, [...sel, j]);
      };
      walk(0, []);
      if (!options.length) throw new Error('Keine gueltige Summe gefunden');
      return { ...base, options };
    }
    case M.PLACE: case M.DISFIELD: { // Zonen sind in Edison fast egal: feste Reihenfolge von der Mitte aus
      const count = r.u8(); const mask = r.u32(); const out = [];
      for (const side of [0, 1]) for (const [loc, off, seqs] of [[L.MZONE, 0, [2, 1, 3, 0, 4]], [L.SZONE, 8, [2, 1, 3, 0, 4, 5]]]) for (const s of seqs) {
        if (out.length < count * 3 && !((mask >>> (side * 16 + off + s)) & 1)) out.push(side ? 1 - player : player, loc, s);
      }
      return { ...base, auto: Uint8Array.from(out) };
    }
    case M.SORT_CHAIN: case M.SORT_CARD: return { ...base, auto: Uint8Array.of(255) };
    case M.COUNTER: {
      r.u16(); let need = r.u16(); const n = r.u32(); const v = new Uint16Array(n);
      for (let i = 0; i < n; i++) { r.o += 7; v[i] = Math.min(r.u16(), need); need -= v[i]; }
      return { ...base, auto: new Uint8Array(v.buffer) };
    }
    case M.NUMBER: { const n = r.u8(); const options = []; for (let i = 0; i < n; i++) { const v = r.u32(); r.u32(); options.push({ k: K.NUMBER, code: js.src, v, r: i }); } return { ...base, options }; }
    case M.ATTRIB: { r.u8(); return { ...base, options: bits(r.u32()).map((v) => ({ k: K.NUMBER, code: js.src, v, r: v | 0 })) }; }
    case M.RACE: { r.u8(); const lo = r.u32(); const hi = r.u32(); return { ...base, options: [...bits(lo).map((v) => ({ k: K.NUMBER, code: js.src, v, r: ints(v, 0) })), ...bits(hi).map((v) => ({ k: K.NUMBER, code: js.src, v: v * 4294967296, r: ints(0, v) }))] }; }
    case M.ANNOUNCE_CARD: return { ...base, options: [...new Set(duel.opts.decks.flatMap((d) => d.main))].map((c) => ({ k: K.NAME, code: c, r: c })) };
    default: throw new Error(`Unbekannte Frage ${type}`);
  }
}
