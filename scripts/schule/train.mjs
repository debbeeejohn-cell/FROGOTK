#!/usr/bin/env node
// Die Schule: Der Schüler (student.mjs, ohne Yu-Gi-Oh!-Wissen) lernt vom Lehrer (teacher.mjs, der bisherige aktive Bot).
// Der Richter (judge.mjs) passt auf, dass der Lehrer keinen Unfug erzählt. Ablauf je Runde:
//   1. Lektionen: Schüler spielt gegen den Lehrer. Bei jeder seiner Fragen sagt der Lehrer, was er tun würde (Lektion).
//      Weicht der Schüler ab oder ist er unsicher, fragt er „Warum a und nicht b?“. Der Lehrer begründet oder sagt „weiß ich nicht“.
//      Der Richter prüft Stichproben der Begründungen und jede Frage ohne Begründung in der echten Partie (beide Antworten
//      ausspielen). Klar besser → der Richter antwortet beiden (Schüler lernt es, der Lehrer bekommt eine Korrektur).
//      Kein klarer Unterschied und keine Begründung → Eintrag in data/schule/unklarheiten.json für Leope.
//   2. Eigenständig: der Schüler fragt den Richter direkt nach seinen zwei besten Antworten (ohne Lehrer).
//   3. Prüfung: Schüler gegen Lehrer und Lehrer gegen den Lehrer ohne Korrekturen (lehrer-v0), gleiche Seeds,
//      jeder Bot auf beiden Plätzen, gleiche Decks auf beiden Seiten. Ratings mit scripts/arena/rating.mjs.
// Leopes Korrekturen: in unklarheiten.json bei einem Eintrag "wahl" auf einen Text aus "optionen" setzen (oder alt:
// "korrektur": "a"/"b"); der nächste Lauf lernt beide Bots daraus und verschiebt den Eintrag in korrekturen.json.
//   node --no-warnings scripts/schule/train.mjs [--runden 3] [--lektionen 30] [--pruefung 6] [--decks a,b] [--neu] [--ordner /tmp/x] [--selbstspiel]
import fs from 'node:fs';
import zlib from 'node:zlib';
import { parseArgs } from 'node:util';
import { botAnswer, seededRandom, PHASE } from '../../js/duel-core.js';
import { OcgPosition as P } from '../../vendor/ocgcore/index.js';
import { setup } from '../audit-leak.mjs';
import { rateGames } from '../arena/rating.mjs';
import { wilson } from '../arena/stats.mjs';
import { Student, observe, choices, same } from './student.mjs';
import { teacher, explain, fixKey, desc } from './teacher.mjs';
import { judge } from './judge.mjs';
import { play } from './match.mjs';

let DIR = new URL('../../data/schule/', import.meta.url);
const file = (name) => new URL(name, DIR);
const load = (name, fallback) => (fs.existsSync(file(name)) ? JSON.parse(fs.readFileSync(file(name), 'utf8')) : fallback);
const save = (name, value) => { fs.mkdirSync(DIR, { recursive: true }); fs.writeFileSync(file(name), `${JSON.stringify(value, null, 1)}\n`); };
const today = () => new Date().toISOString().slice(0, 10);

export const ALL_DECKS = ['frogOtk', 'gigavise', 'gigaviseDamien', 'jinzoOtk', 'jinzoOtkCyberdueler', 'blackwing', 'blackwingLotario'];
const KIND = {
  'idle:summons': 'Normalbeschwören', 'idle:special_summons': 'Spezialbeschwören', 'idle:pos_changes': 'Position ändern', 'idle:monster_sets': 'Monster setzen',
  'idle:spell_sets': 'Setzen', 'idle:activates': 'Aktivieren', 'idle:bp': 'Battle Phase', 'idle:ep': 'Zug beenden', 'bat:direkt': 'Direkt angreifen',
  'bat:angriff': 'Angreifen', 'bat:effekt': 'Aktivieren', 'bat:m2': 'Main Phase 2', 'bat:ep': 'Zug beenden', 'kette:ja': 'Anketten', 'kette:nein': 'Nicht anketten',
  wahl: 'Wählen', tribut: 'Als Tribut'
};

const WHERE = {
  'mein:hand': 'Hand', 'mein:mz': 'eigenes Feld', 'mein:st': 'eigene Zauber/Fallen', 'mein:gy': 'eigener Friedhof', 'mein:ban': 'eigene verbannte',
  'mein:deck': 'eigenes Deck', 'mein:extra': 'Extra Deck', 'fremd:mz': 'gegnerisches Feld', 'fremd:st': 'gegnerische Zauber/Fallen',
  'fremd:gy': 'gegnerischer Friedhof', 'fremd:ban': 'gegnerische verbannte', 'fremd:hand': 'gegnerische Hand', 'fremd:deck': 'gegnerisches Deck'
};
/** Lesbare Beschriftung einer Antwort (für Leope), z. B. „Normalbeschwören: Swap Frog“. */
function label(env, m, x) {
  const kind = x.tok[0]; const code = x.tok.find((t) => /:\d+$/.test(t) && t.includes('|'))?.match(/(\d+)$/)?.[1];
  if (kind.startsWith('jn:')) return kind.endsWith(':ja') ? 'Ja' : 'Nein';
  if (kind.startsWith('pos:')) return { 'pos:1': 'Offene Angriffsposition', 'pos:2': 'Verdeckte Angriffsposition', 'pos:4': 'Offene Verteidigungsposition', 'pos:8': 'Verdeckte Verteidigungsposition' }[kind];
  if (kind.startsWith('opt:')) return env.table.text(kind.slice(4)) || kind;
  const where = WHERE[x.tok[1]?.split('|')[1]];
  return `${KIND[kind] ?? kind}${code ? `: ${env.table.name(Number(code))}` : ''}${where ? ` (${where})` : ''}`;
}

/** Lage als Text aus Sicht von seat (nur was der Spieler sieht). */
function lage(env, ctx, seat) {
  const v = ctx.view(); const me = v[seat]; const foe = v[1 - seat]; const n = (c) => env.table.name(c.code);
  const field = (s, own) => s.mz.filter(Boolean).map((c) => (!own && c.position & 0xa ? 'verdecktes Monster' : `${n(c)} ${c.attack}`)).join(', ') || 'keine Monster';
  return `Zug ${ctx.turn} (${ctx.active === seat ? 'eigener' : 'gegnerischer'} Zug), LP ${ctx.lp[seat]} gegen ${ctx.lp[1 - seat]}. `
    + `Hand: ${me.hand.map(n).join(', ') || 'leer'}. Eigenes Feld: ${field(me, true)}, ${me.st.filter(Boolean).length} Zauber/Fallen. `
    + `Gegner: ${field(foe, false)}, ${foe.st.filter(Boolean).length} gesetzte Zauber/Fallen, ${foe.hand.length} Handkarten.`;
}

/**
 * Voller Spielstand aus Sicht von seat für Leopes Liste: alles, was der Spieler am Tisch sieht, mit Namen.
 * Eigene verdeckte Karten mit Namen, gegnerische verdeckte nur als Anzahl.
 */
function stand(env, ctx, seat) {
  const v = ctx.view(); const me = v[seat]; const foe = v[1 - seat]; const n = (c) => env.table.name(c.code);
  const down = (c) => c.position & P.FACEDOWN;
  const pos = (c) => `${down(c) ? 'verdeckt' : 'offen'} ${c.position & P.DEFENSE ? 'Verteidigung' : 'Angriff'}`;
  const mon = (c, own) => (!own && down(c) ? 'verdecktes Monster' : `${n(c)} (ATK ${c.attack} / DEF ${c.defense}, ${pos(c)})`);
  const st = (c, own) => (!own && down(c) ? 'gesetzte Karte' : `${n(c)} (${down(c) ? 'gesetzt' : 'offen'})`);
  const list = (xs, f) => xs.filter(Boolean).map(f).join('; ') || '–';
  const side = (s, own) => ({
    monster: list(s.mz, (c) => mon(c, own)), zauberFallen: list(s.st, (c) => st(c, own)), feldzauber: s.field ? st(s.field, own) : '–',
    friedhof: list(s.gy, n), verbannt: list(s.banished, (c) => (!own && down(c) ? 'verdeckte Karte' : n(c))), deck: s.deck
  });
  const where = (x) => (x ? `${x.controller === seat ? 'eigenes' : 'gegnerisches'} Monster ${v[x.controller].mz[x.sequence] ? mon(v[x.controller].mz[x.sequence], x.controller === seat) : '?'}` : 'direkt');
  return {
    zug: `${ctx.turn} (${ctx.active === seat ? 'eigener' : 'gegnerischer'} Zug)`, phase: PHASE[ctx.phase] ?? '–', lp: `${ctx.lp[seat]} gegen ${ctx.lp[1 - seat]}`,
    hand: me.hand.map(n).join('; ') || '–', ich: side(me, true), gegner: { ...side(foe, false), hand: foe.hand.length },
    kette: ctx.chainCode ? `${ctx.chainBy === seat ? 'Ich habe' : 'Gegner hat'} ${env.table.name(ctx.chainCode)} aktiviert (Kettenglied ${ctx.chainSize})` : '–',
    angriff: ctx.attackInfo ? `${where(ctx.attackInfo.from)} greift an: ${where(ctx.attackInfo.to)}` : '–'
  };
}

/** Schüler als Entscheider. learnHook(info) bekommt jede Frage mit Bewertung, bevor er antwortet. */
function studentPlayer(env, stu, { temp = 0, rand = Math.random, onAsk } = {}) {
  return (m, ctx, seat, trace) => {
    const ch = choices(m, seat, env.table);
    if (!ch || ch.list.length < 2) return { resp: ch?.list.length === 1 && !ch.multi ? ch.list[0].resp : botAnswer(m, env.table, ctx), source: 'mechanisch' };
    // Reihenfolge mischen: Die Engine listet Beschwörungen vor „Zug beenden“; bei Gleichstand wäre „das Erste“ schon Wissen.
    const list = ch.list.map((x) => [rand(), x]).sort((x, y) => x[0] - y[0]).map(([, x]) => x);
    const scored = stu.look(observe(ctx, seat), list);
    let resp;
    if (ch.multi) {
      const order = scored.map((x, i) => [x.p, i]).sort((a, b) => b[0] - a[0]).slice(0, ch.count).map(([, i]) => scored[i].resp).sort((a, b) => a - b);
      resp = { type: ch.type, indicies: order };
    } else resp = stu.pick(scored, rand, temp).resp;
    onAsk?.({ m, ctx, seat, trace, ch: { ...ch, list }, scored, resp });
    return { resp };
  };
}

export async function main(argv = process.argv.slice(2)) {
  const { values: a } = parseArgs({ args: argv, options: {
    runden: { type: 'string', default: '3' }, lektionen: { type: 'string', default: '30' }, pruefung: { type: 'string', default: '6' },
    decks: { type: 'string', default: ALL_DECKS.join(',') }, neu: { type: 'boolean', default: false }, richter: { type: 'string', default: '4' },
    stichprobe: { type: 'string', default: '0.2' }, ordner: { type: 'string' },
    selbstspiel: { type: 'boolean', default: false }
  } });
  if (a.ordner) DIR = new URL(`file://${a.ordner.replace(/\/?$/, '/')}`); // Versuche außerhalb von data/schule
  const env = await setup();
  const decks = a.decks.split(',');
  // Gewichte gepackt (gzip), sonst wären es mehrere MB Text
  const packed = file('schueler.json.gz');
  const stu = a.neu || !fs.existsSync(packed) ? new Student() : Student.from(JSON.parse(zlib.gunzipSync(fs.readFileSync(packed))));
  const verlauf = a.neu ? [] : load('verlauf.json', []);
  // Unklarheiten: lesbare Einträge für Leope (unklarheiten.json), die Lernspur je Eintrag getrennt (unklarheiten-lern.json).
  const unklar = load('unklarheiten.json', []); // bleiben auch bei --neu: darin stecken Leopes Korrekturen
  const spur = load('unklarheiten-lern.json', {});
  const korr = load('korrekturen.json', []);
  const fix = new Map(korr.map((k) => [k.key, k]));
  const lehrer = teacher(env, fix); const lehrer0 = teacher(env);
  const rand = seededRandom([7n, 7n, BigInt(verlauf.length), 1n]);
  const stats = { fragen: 0, lehrerSicher: 0, lehrerWeissNicht: 0, richterGeprueft: 0, unfug: 0, richterAntwort: 0, unklar: 0, eigenstaendig: 0, lektionen: 0, fehler: 0, richterUngueltig: 0 };
  // Richter-Korrekturen kommen erst auf Probe (neu): In der Prüfung spielt der Lehrer mit ihnen gegen sich selbst ohne sie.
  // Gewinnt er mehr Partien, gelten sie; sonst fallen sie weg. Leopes Korrekturen gelten sofort.
  const neu = new Map();
  // Beantwortet: „korrektur“ a/b (alte Form) oder „wahl“ = Text einer der „optionen“ (Leope wählt im Studio frei).
  const beantwortet = (x) => x.korrektur === 'a' || x.korrektur === 'b' || (typeof x.wahl === 'string' && x.wahl !== '');
  const wahlIndex = (u, s) => {
    const w = u.wahl ?? (u.korrektur === 'a' ? u.a : u.b);
    return w === u.a ? s.a : w === u.b ? s.b : (u.optionen ?? []).indexOf(w);
  };
  const addKorrektur = (key, von, grund) => {
    if (!key || fix.has(key) || neu.has(key)) return;
    const k = { key, von, grund, datum: today() };
    if (von === 'Leope') { korr.push(k); fix.set(key, k); } else neu.set(key, k);
  };

  // 0. Leopes Korrekturen: Der Schüler lernt sie (Gewicht 3). „b“ = der Lehrer soll künftig b statt a nehmen (Korrektur);
  //    „a“ = der Lehrer hatte recht, eine ältere Richter-Korrektur in die andere Richtung fällt weg.
  for (const u of unklar.filter(beantwortet)) {
    const paar = (sp, i) => `${u.key.split('|').slice(0, 3).join('|')}|${desc({ tok: sp.list[sp.a] })}>${desc({ tok: sp.list[i] })}`;
    const s = spur[u.id] && paar(spur[u.id], spur[u.id].b) === u.key ? spur[u.id] : null; // Spur passt nicht (Id doppelt vergeben): nicht nutzen
    const want = s ? wahlIndex(u, s) : -1;
    if (s && want >= 0) {
      const list = s.list.map((tok) => ({ tok }));
      for (let k = 0; k < 5; k += 1) stu.learn(stu.look(s.ctx, list), list.map((_, i) => (i === want ? 1 : 0)), 3);
    }
    const wahl = u.wahl ?? (u.korrektur === 'a' ? u.a : u.b);
    const grund = u.notiz || `Leope: ${wahl}`;
    if (s && want >= 0 && want !== s.a) { // anders als der Lehrer: Korrektur „statt a lieber die gewählte Aktion“
      const key = paar(s, want);
      fix.delete(key); addKorrektur(key, 'Leope', grund);
    } else if (!s && (u.korrektur === 'b' || u.wahl === u.b)) { fix.delete(u.key); addKorrektur(u.key, 'Leope', grund); } else if (fix.get(u.key)?.von === 'Richter') { fix.delete(u.key); }
    delete spur[u.id];
  }
  korr.splice(0, korr.length, ...fix.values());
  const offen = unklar.filter((x) => !beantwortet(x));

  // Lehrer-Notizen (botActs, botAtk) auf einer eigenen Ebene über dem Spiel des Schülers, je Zug zurückgesetzt.
  const notes = (ctx) => {
    const n = (ctx.schatten ??= Object.create(ctx));
    if (n.notizZug !== ctx.turn) { n.notizZug = ctx.turn; n.botActs = 0; }
    return n;
  };

  /** Weder Lehrer noch Richter wissen es: Eintrag für Leope (gleiche Frage = Zähler hoch). */
  function unklarheit({ m, ctx, seat, ch, game, trace }, ti, bi, answer, verdict) {
    stats.unklar += 1;
    const key = fixKey(m, ctx, ch.list[ti], ch.list[bi]);
    const old = offen.find((u) => u.key === key);
    if (old) { old.anzahl += 1; return; }
    const id = `${game.deckA}-${game.seed}-${trace.length}`;
    offen.push({
      id, anzahl: 1, datum: today(), deck: game.deckA, lage: lage(env, ctx, seat), stand: stand(env, ctx, seat),
      frage: `Warum „${label(env, m, ch.list[ti])}“ und nicht „${label(env, m, ch.list[bi])}“?`,
      a: label(env, m, ch.list[ti]), b: label(env, m, ch.list[bi]), optionen: ch.list.map((x) => label(env, m, x)),
      lehrer: answer.text, richter: verdict.text, korrektur: null, wahl: null, notiz: '', key
    });
    spur[id] = { ctx: observe(ctx, seat), list: ch.list.map((x) => x.tok), a: ti, b: bi };
  }

  /** Eine Frage beantworten lassen: Rückgabe { target (Index der Antwort, die gelernt wird, oder null), weight }. */
  function frage(q) {
    const { m, ctx, seat, trace, ch, scored, game, budget } = q;
    const shadow = notes(ctx);
    const t = lehrer(m, shadow, seat);
    const ti = ch.list.findIndex((x) => same(x.resp, t.resp));
    if (ch.multi || ti < 0) return { target: null };
    const order = scored.map((x, i) => [x.p, i]).sort((x, y) => y[0] - x[0]).map(([, i]) => i);
    if (order[0] === ti && scored[ti].p >= 0.6) return { target: ti, weight: 1 }; // einig und sicher: keine Frage nötig
    const bi = order[0] !== ti ? order[0] : order[1]; // „Warum a (Lehrer) und nicht b (mein Favorit bzw. meine zweite Wahl)?“
    if (desc(ch.list[ti]) === desc(ch.list[bi])) return { target: ti, weight: 1 }; // gleiche Karte am gleichen Ort: kein Unterschied
    stats.fragen += 1;
    const answer = explain(env, m, shadow, t, ch.list[bi].resp);
    if (answer.sicher) stats.lehrerSicher += 1; else stats.lehrerWeissNicht += 1;
    const check = budget.n > 0 && (!answer.sicher || rand() < Number(a.stichprobe));
    if (!check) return { target: ti, weight: answer.sicher ? 1 : 0.3 }; // ungeprüft ohne Begründung: nur leise lernen
    budget.n -= 1; stats.richterGeprueft += 1;
    const verdict = judge(env, { ...game, trace }, trace.length, seat, ch.list[ti].resp, ch.list[bi].resp, lehrer);
    if (verdict.ungueltig) { stats.richterUngueltig += 1; return { target: null }; } // Engine-Fehler: weder lernen noch Unklarheit
    if (verdict.besser === 'a') return { target: ti, weight: 2 };
    if (verdict.besser === 'b') { // Richter weiß es besser: er antwortet beiden
      if (answer.sicher) stats.unfug += 1; else stats.richterAntwort += 1;
      addKorrektur(fixKey(m, ctx, ch.list[ti], ch.list[bi]), 'Richter', verdict.text);
      return { target: bi, weight: 2 };
    }
    if (answer.sicher) return { target: ti, weight: 1 };
    unklarheit(q, ti, bi, answer, verdict);
    return { target: null };
  }

  /** Eigenständig: der Schüler fragt den Richter direkt nach seinen zwei besten Antworten, ohne Lehrer. */
  function selbst({ m, ctx, seat, trace, ch, scored, game, budget }) {
    if (ch.multi || budget.n <= 0) return;
    const order = scored.map((x, i) => [x.p, i]).sort((x, y) => y[0] - x[0]);
    if (order[0][0] > 0.8) return; // sicher genug
    budget.n -= 1; stats.eigenstaendig += 1;
    const [i, j] = [order[0][1], order[1][1]];
    if (desc(ch.list[i]) === desc(ch.list[j])) return;
    const v = judge(env, { ...game, trace }, trace.length, seat, ch.list[i].resp, ch.list[j].resp, lehrer);
    if (!v.klar) return;
    const [want, other] = v.besser === 'a' ? [i, j] : [j, i];
    stu.learn(scored, scored.map((_, k) => (k === want ? 1 : 0)), 2);
    // Hätte der Lehrer hier die schlechtere genommen, lernt er mit: der Schüler hat ihm etwas beigebracht.
    const t = lehrer(m, notes(ctx), seat);
    if (same(t.resp, ch.list[other].resp)) addKorrektur(fixKey(m, ctx, ch.list[other], ch.list[want]), 'Richter (Frage des Schülers)', v.text);
  }

  const seedOf = (k) => 100000 + verlauf.length * 1000 + k;
  for (let r = 0; r < Number(a.runden); r += 1) {
    const t0 = performance.now();
    // 1. Lektionen und 2. eigenständig (jede zweite Partie ab Runde 2)
    for (let k = 0; k < Number(a.lektionen); k += 1) {
      const deck = decks[k % decks.length]; const seed = seedOf(r * 100 + k); const game = { deckA: deck, deckB: deck, seed };
      const budget = { n: Number(a.richter) };
      const alone = a.selbstspiel || (verlauf.length + r > 0 && k % 2 === 1);
      const me = studentPlayer(env, stu, { temp: 1, rand, onAsk: (q) => {
        if (alone) return selbst({ ...q, game, budget });
        const { target, weight } = frage({ ...q, game, budget });
        if (target === null || target === undefined) return;
        stats.lektionen += 1;
        q.scored.length && stu.learn(q.scored, q.scored.map((_, i) => (i === target ? 1 : 0)), weight);
      } });
      // --selbstspiel: Schüler gegen sich selbst, gelernt wird nur über den Richter (keine Lektionen des Lehrers)
      const r1 = a.selbstspiel ? play(env, { ...game, A: me, B: me }) : k % 4 < 2 ? play(env, { ...game, A: me, B: lehrer }) : play(env, { ...game, A: lehrer, B: me });
      r1.g?.close(); if (r1.failure) { stats.fehler += 1; if (stats.fehler === 1) console.error(r1.failure); }
    }
    // 3. Prüfung
    const games = []; const pairs = { schueler: [], lehrer: [], probe: [] };
    const lehrerProbe = teacher(env, new Map([...fix, ...neu]));
    for (const deck of decks) {
      for (let s = 1; s <= Number(a.pruefung); s += 1) {
        const exam = studentPlayer(env, stu, { rand: seededRandom([BigInt(s), 99n, 0n, 0n]) }); // gleicher Zufall in jeder Runde
        const matches = [['schueler', exam, 'lehrer', lehrer], ['lehrer', lehrer, 'lehrer-v0', lehrer0], ...(neu.size ? [['probe', lehrerProbe, 'lehrer', lehrer]] : [])];
        for (const [name, x, other, y] of matches) {
          const sides = [play(env, { deckA: deck, seed: s, A: x, B: y }), play(env, { deckA: deck, seed: s, A: y, B: x })];
          sides.forEach((p) => { p.g?.close(); if (p.failure) stats.fehler += 1; });
          pairs[name].push([sides[0].winner === 'A', sides[1].winner === 'B'], [sides[0].winner === 'B', sides[1].winner === 'A']);
          if (name !== 'probe') sides.forEach((p, i) => games.push({ deckA: 'edison', deckB: 'edison', botA: i ? other : name, botB: i ? name : other, winner: p.winner }));
        }
      }
    }
    const unpack = (t) => { const [, botA, botB, w] = t.match(/^(.*)>(.*):(.*)$/); return { deckA: 'edison', deckB: 'edison', botA, botB, winner: w === '-' ? null : w }; };
    const allGames = [...verlauf.flatMap((x) => (x.partien ?? []).map(unpack)), ...games];
    const rating = rateGames(games, { ref: 'lehrer-v0', anchor: 1500 });
    const leope = rateGames(allGames, { ref: 'lehrer-v0', anchor: 1500 });
    // pairs[name]: abwechselnd [Siege von name je Platz], [Siege des Gegners je Platz]
    const wins = (name, side) => pairs[name].filter((_, i) => i % 2 === side).flat().filter(Boolean).length;
    const probe = neu.size ? { korrekturen: neu.size, siege: wins('probe', 0), gegen: wins('probe', 1) } : null;
    if (probe) { probe.angenommen = probe.siege > probe.gegen; if (probe.angenommen) for (const [key, k] of neu) { korr.push(k); fix.set(key, k); } neu.clear(); }
    const quote = (name) => { const won = wins(name, 0); const n = pairs[name].length; const w = wilson(won, n); return { siege: won, partien: n, lo: Math.round(w.lo * 100), hi: Math.round(w.hi * 100) }; };
    const row = {
      runde: verlauf.length + 1, datum: today(), sekunden: Math.round((performance.now() - t0) / 1000), lernschritte: stu.seen, ...stats,
      schueler: { rating: rating['edison@schueler']?.bt, se: rating['edison@schueler']?.btSe, leope: leope['edison@schueler']?.leope, gegenLehrer: quote('schueler') },
      lehrer: { rating: rating['edison@lehrer']?.bt, se: rating['edison@lehrer']?.btSe, leope: leope['edison@lehrer']?.leope, gegenV0: quote('lehrer'), korrekturen: korr.length, probe },
      partien: games.map(({ botA, botB, winner }) => `${botA}>${botB}:${winner ?? '-'}`) // kurz: Bot A > Bot B : Sieger
    };
    verlauf.push(row);
    const { partien, ...shown } = row;
    console.log(JSON.stringify(shown));
    Object.keys(stats).forEach((k) => { stats[k] = 0; });
    fs.writeFileSync(packed, zlib.gzipSync(JSON.stringify(stu))); save('verlauf.json', verlauf); save('unklarheiten.json', offen.sort((x, y) => y.anzahl - x.anzahl)); save('unklarheiten-lern.json', spur); save('korrekturen.json', korr);
  }
}

if (process.argv[1]?.replaceAll('\\', '/').endsWith('scripts/schule/train.mjs')) await main();
