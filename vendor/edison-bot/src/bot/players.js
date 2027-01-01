// Alle Spielertypen hinter einer Schnittstelle: decide(duel, deck, rng) -> Optionsnummer (darf ein Promise sein).
// Angabe als Text:  random | heur[:temperatur] | net[:datei[:temperatur]] | search[:ms[:datei[:json-parameter]]]  (ms negativ = feste Zahl Simulationen)
import { View } from './view.js';
import fs from 'node:fs';
import { heuristic, softmaxPick } from './heuristics.js';
import { Net } from './net.js';
import { Search, decide } from './search.js';
import { decks } from './load.js';
const NET = new URL('../../data/net.bin', import.meta.url);
export async function makePlayer(spec) {
  const [kind, arg, arg2, ...rest] = spec.split(':');
  if (kind === 'random') return { spec, decide: (d, _deck, rng) => rng.int(d.prompt.options.length) };
  if (kind === 'heur') { const t = arg === undefined ? 0.2 : +arg; return { spec, decide: (d, deck, rng) => softmaxPick(heuristic(new View(d), deck), rng, t) }; }
  if (kind === 'net') { const net = new Net(fs.readFileSync(arg || NET)); const t = arg2 === undefined ? 0.3 : +arg2; return { spec, decide: (d, deck, rng) => softmaxPick(net.policy(new View(d), deck), rng, t) }; }
  if (kind === 'search') {
    const net = new Net(fs.readFileSync(arg2 || NET)); const s = new Search({ net, decks, params: rest.length ? JSON.parse(rest.join(':')) : {} }); const x = +(arg || 300);
    return { spec, decide: (d, deck, rng) => decide(s.run(d, deck, x < 0 ? { ms: 1e9, sims: -x, rng } : { ms: x, rng }), rng).choice };
  }
  throw new Error(`Unbekannter Spieler: ${spec}`);
}
