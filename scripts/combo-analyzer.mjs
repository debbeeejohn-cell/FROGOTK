// Combo-Analyse einer festen Stellung, ohne Partie: beste gefundene Kombinationen, Schaden, Gewinnlinien, Choke Points,
// kleinste nötige Handkarten und deren Startwahrscheinlichkeit.
//   node --no-warnings scripts/combo-analyzer.mjs stellung.json [budget=normal] [--min]
// stellung.json: { "bot": "blackwing", "gegner": "frogOtk", "lp": { "me": 8000, "bot": 8000 },
//                  "karten": [{ "seite": "bot"|"me", "karte": "Name", "ort": "hand"|"mz"|"st"|"gy"|"deck"|"extra", "platz": 0, "lage": "offenAngriff"|"verdeckt"|... }] }
// Fehlende Decks werden aus den Decklisten aufgefüllt (Reihenfolge fest per Seed). Der Bot analysiert seine Hauptphase 1 von Zug 2;
// der Gegner (me) passt in Zug 1. Ergebnis: Text und eine JSON-Zeile. Begriffe: „beste gefundene Kombination“ = bestes Ergebnis
// innerhalb des Budgets, kein Beweis der Optimalität.
// --min: kleinste Handkarten-Menge, mit der Gewinnklasse und Schaden gleich bleiben (gierig: je Karte weglassen und neu suchen),
// und die Chance, diese Karten in der Starthand zu haben (exakt hypergeometrisch, js/calc.js).
import fs from 'node:fs';
import { loadCore, cardTable, newGame, seededRandom, seedWords, botAnswer, L, P, M, R } from '../js/duel-core.js';
import { comboHook } from '../js/combo/index.js';
import { chance } from '../js/calc.js';

const json = (f) => JSON.parse(fs.readFileSync(new URL(`../data/${f}`, import.meta.url)));
const POS = { offenAngriff: P.FACEUP_ATTACK, offenVerteidigung: P.FACEUP_DEFENSE, verdeckt: P.FACEDOWN, verdecktVerteidigung: P.FACEDOWN_DEFENSE };
const LOC = { hand: L.HAND, mz: L.MZONE, st: L.SZONE, deck: L.DECK, gy: L.GRAVE, extra: L.EXTRA };

export async function analyzer() {
  const table = cardTable(json('core-cards.json')); const { scripts } = json('core-scripts.json');
  const id = new Map(json('cards.json').cards.map((c) => [c.name, c.id])); const decks = json('decks.json');
  const list = (d, part) => (d[part] || []).flatMap((c) => Array(c.count).fill(id.get(c.card)));
  return { lib: await loadCore(), table, scripts, id, decks, list, profiles: json('combo-profiles.json'), patterns: json('combos/patterns.json') };
}

/** Startstellung bauen: angegebene Karten, Rest der Decklisten als Deck; die letzte Handkarte des Bots liegt oben (Zug-2-Ziehung). */
export function position(A, spec) {
  const code = (name) => A.id.get(name) ?? (() => { throw new Error(`Karte unbekannt: ${name}`); })();
  const cards = spec.karten.map((k) => ({ side: k.seite, code: code(k.karte), location: LOC[k.ort], sequence: k.platz ?? 0, position: POS[k.lage] ?? P.FACEDOWN }));
  for (const [side, deckName] of [['bot', spec.bot], ['me', spec.gegner]]) {
    for (const [part, loc] of [['main', L.DECK], ['extra', L.EXTRA]]) {
      const mine = cards.filter((c) => c.side === side && (loc === L.EXTRA) === (c.location === L.EXTRA));
      if (mine.some((c) => c.location === loc)) continue; // Deck bzw. Extra Deck selbst angegeben
      const rest = [...A.list(A.decks[deckName], part)];
      for (const c of mine) { const i = rest.indexOf(c.code); if (i >= 0) rest.splice(i, 1); }
      const rand = seededRandom(seedWords(7, side === 'bot' ? 1 : 2));
      for (let i = rest.length - 1; i > 0; i -= 1) { const j = Math.floor(rand() * (i + 1)); [rest[i], rest[j]] = [rest[j], rest[i]]; }
      rest.forEach((c) => cards.push({ side, code: c, location: loc, sequence: 0, position: P.FACEDOWN_DEFENSE }));
    }
  }
  const hand = cards.filter((c) => c.side === 'bot' && c.location === L.HAND);
  if (hand.length) { const top = hand[hand.length - 1]; cards.splice(cards.indexOf(top), 1); cards.push({ ...top, location: L.DECK }); }
  return { lp: spec.lp ?? { me: 8000, bot: 8000 }, cards };
}

/** Eine Analyse: erste Entscheidung des Bots in Zug 2 mit allen Modulen (Unterbrechungen an). */
export function analyze(A, spec, profile = 'turnier', override = {}) {
  const opts = { lib: A.lib, table: A.table, scripts: A.scripts, me: { main: A.list(A.decks[spec.gegner], 'main'), extra: A.list(A.decks[spec.gegner], 'extra') },
    bot: { main: A.list(A.decks[spec.bot], 'main'), extra: A.list(A.decks[spec.bot], 'extra') }, start: position(A, spec), seed: seedWords(7), botPlays: true, stopTurn: 3 };
  const hook = comboHook(opts, { profiles: A.profiles, patterns: A.patterns, profile, deck: spec.bot, flags: { interruptions: true }, budget: override });
  let entry = null;
  opts.botHook = (m, g) => { const r = hook(m, g); entry ??= g.comboLog?.find((e) => e.kind === 'search') ?? null; return r; };
  const g = newGame(opts);
  for (let i = 0; g.prompt && !entry && i < 400; i += 1) {
    const m = g.prompt; // Gegner passt in Zug 1
    g.respond(m.type === M.SELECT_CHAIN && !m.forced ? { type: R.SELECT_CHAIN, index: null } : botAnswer(m, A.table, Object.assign(Object.create(g), { bot: g.me, me: g.bot })));
  }
  g.close();
  return entry;
}

const val = (e) => Math.max(...e.candidates.map((c) => c.score));
/** Schaden der gewählten Kombination (Karten-Einheiten, 1 = 2000 LP). */
const dmg = (e) => (e.candidates.find((c) => c.plan === e.chosen) ?? e.candidates[0]).features.damage ?? 0;

if (import.meta.url === `file://${process.argv[1]}`) {
  const [file, budget = 'normal'] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
  const spec = JSON.parse(fs.readFileSync(file, 'utf8'));
  const A = await analyzer();
  const prof = Object.entries(A.profiles.profiles).find(([, p]) => p.budget === budget)?.[0] ?? 'turnier';
  const e = analyze(A, spec, prof);
  if (!e) { console.log('Keine Entscheidung des Bots erreicht (Stellung prüfen).'); process.exit(1); }
  console.log(`Budget ${budget} (Profil ${prof}): ${e.stats.nodes} Pläne, ${e.stats.dedup} Duplikate verworfen, Tiefe ${e.stats.depthReached}, Ende: ${e.stats.stop}, ${e.ms} ms`);
  console.log('Beste gefundene Kombinationen (je erste Aktion, Wert über Probewelten):');
  for (const c of [...e.candidates].sort((a, b) => b.score - a.score).slice(0, 6)) console.log(`  ${c.score.toFixed(2).padStart(7)}  Siege ${c.wins}/${c.n}  Schaden ~${Math.round((c.features.damage ?? 0) * 2000)} LP  ${c.plan}`);
  console.log(`Gewinnprüfung: ${e.lethal.status}`); for (const l of e.lethal.lines) console.log(`  ${l.cls} ${l.wins}/${l.n} (Untergrenze ${l.low}) ${l.plan}`);
  for (const c of e.chokepoints ?? []) {
    console.log(`Choke Points für ${c.plan} (erwarteter Verlust ${c.expectedLoss}):`);
    for (const x of c.cards) console.log(`  ${x.name}: ${x.legal ? `Antwort möglich, schlimmste Stelle ${x.worst}, Verlust ${x.loss}, danach ${x.recovery}${x.stillWins ? ', gewinnt trotzdem' : ''}` : x.legal === false ? 'keine legale Antwort' : `nicht messbar (${x.reason})`}`);
  }
  const out = { file, budget, chosen: e.chosen, value: val(e), lethal: e.lethal.status, candidates: e.candidates.length };
  if (process.argv.includes('--min')) {
    // Gierig: Handkarten einzeln weglassen; bleiben Gewinnklasse und Schaden der besten Kombination (± 100 LP), ist die Karte nicht nötig.
    let keep = spec.karten.filter((k) => k.seite === 'bot' && k.ort === 'hand');
    const others = spec.karten.filter((k) => !(k.seite === 'bot' && k.ort === 'hand'));
    for (const k of [...keep]) {
      const trial = keep.filter((x) => x !== k);
      const t = analyze(A, { ...spec, karten: [...others, ...trial] }, prof);
      if (t && dmg(t) >= dmg(e) - 0.05 && t.lethal.status === e.lethal.status) keep = trial;
    }
    const deck = A.list(A.decks[spec.bot], 'main');
    const groups = [...new Set(keep.map((k) => k.karte))].map((name) => ({ copies: deck.filter((c) => c === A.id.get(name)).length, min: keep.filter((k) => k.karte === name).length }));
    out.minimum = keep.map((k) => k.karte);
    out.consistency = { first: chance(deck.length, 5, groups), second: chance(deck.length, 6, groups) };
    console.log(`Kleinste gefundene Handkarten-Menge für denselben Schaden und dieselbe Gewinnklasse: ${out.minimum.join(', ') || '(keine)'}; Chance in der Starthand: ${(out.consistency.first * 100).toFixed(2)} % (5 Karten), ${(out.consistency.second * 100).toFixed(2)} % (6 Karten)`);
  }
  console.log(JSON.stringify(out));
}
