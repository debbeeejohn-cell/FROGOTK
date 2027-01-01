// Rechen-Worker: bekommt eine Stellung, rechnet und meldet Zwischenstaende. Gestartet von brain.js.
import { Duel, Pool, Rng, loadEngine } from '../engine/core.js';
import { Net } from './net.js';
import { Search } from './search.js';
import { asset, assetJson, serveWorker } from './assets.js';
const ready = (async () => { const [p, decks, net] = await Promise.all([assetJson('pool.json'), assetJson('decks.json'), asset('net.bin')]); return { engine: await loadEngine(new Pool(p, decks)), search: new Search({ net: new Net(net), decks, params: { worlds: 12 } }), decks }; })();
serveWorker(async ({ id, flag, snap, deck, ms, seed }, post) => {
  try {
    const { engine, search, decks } = await ready; const shared = !(flag.buffer instanceof ArrayBuffer); const halt = () => shared && Atomics.load(flag, 0) !== id;
    if (halt()) { post({ id, done: true, n: snap.js.prompt.options.map(() => 0), w: snap.js.prompt.options.map(() => 0), prior: snap.js.prompt.options.map(() => 0), sims: 0 }); return; }
    const duel = Duel.from(engine, { decks: [Object.values(decks)[0], Object.values(decks)[0]] }, snap); let last = performance.now();
    const r = search.run(duel, deck, { ms, rng: new Rng(seed), halt, onTick: (x) => { if (performance.now() - last > 200) { last = performance.now(); post({ id, n: [...x.n], w: [...x.w], prior: x.prior, sims: x.sims }); } } });
    post({ id, done: true, n: r.n, w: r.w, prior: r.prior, sims: r.sims, bad: r.bad });
  } catch (e) { post({ id, error: String(e?.stack ?? e) }); }
});
