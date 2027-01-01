// Was ein Spieler sehen darf. JEDE Entscheidung des Bots geht durch diese Klasse: verdeckte Karten des Gegners
// haben hier code 0. So kann weder Heuristik noch Netz noch Suche versehentlich schummeln (Test: test/leak.test.js).
import { L, POS, PHASE, CARD, HEAD, HEAD_INTS, CARD_INTS } from '../engine/const.js';

/** Karte aus Sicht des Spielers. code 0 = unbekannt. */
class Card {
  constructor(a, i, me, known, pool) {
    this.cid = a[i]; this.own = a[i + CARD.OWNER]; this.con = a[i + CARD.CON]; this.loc = a[i + CARD.LOC]; this.seq = a[i + CARD.SEQ]; this.pos = a[i + CARD.POS];
    const field = this.loc & L.FIELD; this.up = field ? !(this.pos & POS.DOWN) : true;
    const see = this.con === me || (field ? this.up : !!(this.loc & (L.GRAVE | L.REMOVED))) || known.has(this.cid);
    this.code = see ? a[i + CARD.CODE] : 0; this.c = see ? pool.get(this.code) ?? null : null;
    this.type = see ? a[i + CARD.TYPE] : 0; this.atk = see ? a[i + CARD.ATK] : -1; this.def = see ? a[i + CARD.DEF] : -1; this.lvl = see ? a[i + CARD.LEVEL] : 0;
    this.turn = a[i + CARD.TURN]; this.eq = a[i + CARD.EQUIP]; this.cnt = a[i + CARD.COUNTERS]; this.attacked = a[i + CARD.ATTACKED]; this.st = a[i + CARD.STATUS];
  }
  /** offen in Angriff / verdeckt / Wirkung annulliert */
  get atkPos() { return !!(this.pos & POS.ATK); }
  get down() { return !this.up; }
  get off() { return !!(this.st & 1); }
}

export class View {
  constructor(duel, me = duel.prompt.player) {
    const st = duel.state(); const a = st.a; const pool = duel.e.pool;
    this.me = me; this.opp = 1 - me; this.pool = pool; this.js = duel.js; this.prompt = duel.prompt; this.duel = duel;
    this.turn = st.turn; this.myTurn = st.turnPlayer === me; this.phase = st.phase;
    this.lp = [st.lp(0), st.lp(1)]; this.myLp = this.lp[me]; this.opLp = this.lp[1 - me];
    this.deckN = [st.deck(0), st.deck(1)];
    this.attacker = a[HEAD.ATTACKER]; this.attackTarget = a[HEAD.ATTACK_TARGET];
    this.summons = [a[HEAD.SUMMONS], a[HEAD.SUMMONS + 1]];
    // je Spieler: mon, st (Zauber/Fallen), hand, grave, ban; dazu eigenes deck (Reihenfolge bedeutungslos!) und extra
    const z = () => ({ mon: [], st: [], hand: [], grave: [], ban: [], deck: [], extra: [] });
    const p = [z(), z()]; const known = duel.js.known[me]; this.byCid = new Map();
    for (let i = HEAD_INTS; i < st.end; i += CARD_INTS) {
      const loc = a[i + CARD.LOC]; const con = a[i + CARD.CON];
      if (con !== me && (loc & (L.DECK | L.EXTRA))) continue;
      const c = new Card(a, i, me, known, pool);
      this.byCid.set(c.cid, c);
      p[con][loc === L.MZONE ? 'mon' : loc === L.SZONE ? 'st' : loc === L.HAND ? 'hand' : loc === L.GRAVE ? 'grave' : loc === L.REMOVED ? 'ban' : loc === L.DECK ? 'deck' : 'extra'].push(c);
    }
    p[me].deck.sort((x, y) => x.code - y.code || x.cid - y.cid);
    this.my = p[me]; this.op = p[1 - me];
    this.chain = st.chain;
  }
  card(cid) { return this.byCid.get(cid) ?? null; }
  /** Passcode einer Option, wie ihn der Spieler sehen darf (0 = verdeckt) */
  code(o) {
    if (!o.loc || o.cid === undefined || o.con === this.me) return o.code ?? 0;
    const c = this.byCid.get(o.cid); return c ? c.code : 0;
  }
  has(list, code) { return list.some((c) => c.code === code); }
  count(list, code) { let n = 0; for (const c of list) if (c.code === code) n++; return n; }
  get main() { return this.phase === PHASE.MAIN1 || this.phase === PHASE.MAIN2; }
  get battle() { return this.phase >= PHASE.BATTLE_START && this.phase <= PHASE.BATTLE; }
}
