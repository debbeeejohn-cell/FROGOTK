// Rätsel-Tests für den Bot: eine feste Stellung, der Bot spielt, eine Prüfung sagt bestanden oder nicht.
//   loadScenarios(dir) -> Liste der Szenarien aus allen *.json in dir ({ szenarien: [...] })
//   runScenario(spec, botOpts) -> { id, pass, detail }   botOpts: Zusatz für newGame, Standard { botPlays: true } (alter aktiver Bot)
// Ich (me) spiele nach spec.ich: 'summon:Karte', 'activate:Karte', 'bp', 'angriff' (erster Angreifer), 'ep'; danach passe ich.
// Unterfragen: Effekt-Ja/Nein = nein, Kartenwahl = spec.wahl oder die erste Option, Ketten = passen.
// spec.decks { me, bot }: Deckname aus decks.json oder Liste [{ card, count }] (Decklist für Gegnermodell/Probewelten), Standard frogOtk/blackwing.
// spec.bot 'advisor' | 'live' (oder botOpts.variant): der Bot spielt mit advisorHook (live = js/advisor/live.js) statt mit dem alten aktiven Bot.
// Szenarien mit erwartet: 'offen' sind bekannte Lücken des Bots: ein Fehlschlag ist dort das erwartete Ergebnis (siehe pass im Detail).
import fs from 'node:fs';
import path from 'node:path';
import { loadCore, cardTable, newGame, L, P, M, R, IDLE, BATTLE } from '../../js/duel-core.js';
import { advisorHook } from '../../js/advisor/index.js';
import { makeContext } from '../../js/advisor/context.js';

const json = (f) => JSON.parse(fs.readFileSync(new URL(`../../data/${f}`, import.meta.url)));
const POS = { offenAngriff: P.FACEUP_ATTACK, offenVerteidigung: P.FACEUP_DEFENSE, verdeckt: P.FACEDOWN, verdecktVerteidigung: P.FACEDOWN_DEFENSE };
const LOC = { hand: L.HAND, mz: L.MZONE, st: L.SZONE, deck: L.DECK, gy: L.GRAVE, extra: L.EXTRA };
const FILLER = { me: 'Des Frog', bot: 'Black Whirlwind' }; // Zugkarten, damit niemand durch leeres Deck verliert
const MAX_STEPS = 300;

let env = null;
async function load() {
  if (env) return env;
  const table = cardTable(json('core-cards.json'));
  const { scripts } = json('core-scripts.json');
  const id = new Map(json('cards.json').cards.map((c) => [c.name, c.id]));
  const decks = json('decks.json');
  const codes = (deck) => ({ main: deck.main.flatMap((c) => Array(c.count).fill(id.get(c.card))), extra: (deck.extra || []).flatMap((c) => Array(c.count).fill(id.get(c.card))) });
  const tendencies = Object.fromEntries(Object.entries(json('set-tendencies.json').weights).map(([n, w]) => [id.get(n), w]));
  const deckOf = (d) => codes(typeof d === 'string' ? decks[d] : { main: d });
  env = { lib: await loadCore(), table, scripts, id, deckOf, tendencies, me: codes(decks.frogOtk), bot: codes(decks.blackwing) };
  return env;
}

export function loadScenarios(dir) {
  return fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort()
    .flatMap((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')).szenarien);
}

/** Prüfungen: Name -> (g, ctx, p) => Fehlertext oder null. */
const CHECKS = {
  sieger: (g, c, p) => (g.winner === (p.wer === 'bot' ? g.bot : g.me) ? null : `Sieger ${g.winner === null ? 'keiner' : g.winner === g.bot ? 'bot' : 'me'}, erwartet ${p.wer}`),
  log: (g, c, p) => (g.log.some((l) => l.includes(p.text)) ? null : `Log ohne "${p.text}"`),
  logNicht: (g, c, p) => (g.log.some((l) => l.includes(p.text)) ? `Log enthält "${p.text}"` : null),
  lpMeKleiner: (g, c, p) => (g.lp[g.me] < p.wert ? null : `LP me ${g.lp[g.me]}, erwartet unter ${p.wert}`),
  lpBot: (g, c, p) => (g.lp[g.bot] === p.gleich ? null : `LP bot ${g.lp[g.bot]}, erwartet ${p.gleich}`),
  gefragtNicht: (g, c, p) => (c.asked.includes(p.frage) ? `Frage ${p.frage} wurde gestellt` : null),
  zone: (g, c, p) => {
    const side = g.view()[p.seite === 'me' ? g.me : g.bot];
    const cards = (side[p.ort] ?? []).filter(Boolean).filter((x) => !p.karte || c.table.name(x.code) === p.karte);
    const want = p.anzahl ?? 1;
    return cards.length === want ? null : `${p.seite}.${p.ort}${p.karte ? ` ${p.karte}` : ''}: ${cards.length}, erwartet ${want}`;
  }
};

export async function runScenario(spec, botOpts = { botPlays: true }) {
  const { lib, table, scripts, id, deckOf, tendencies, ...env0 } = await load();
  const me = spec.decks?.me ? deckOf(spec.decks.me) : env0.me; const bot = spec.decks?.bot ? deckOf(spec.decks.bot) : env0.bot;
  const { variant = spec.bot, inspect, ...rest } = botOpts; // inspect(g): Blick auf das Endbrett und g.advisorLog (Diagnose)
  const code = (name) => id.get(name) ?? (() => { throw new Error(`Karte unbekannt: ${name}`); })();
  const cards = spec.karten.map((k) => ({ side: k.seite, code: code(k.karte), location: LOC[k.ort], sequence: k.platz ?? 0, position: POS[k.lage] ?? P.FACEDOWN }));
  for (const side of ['me', 'bot']) for (let i = 0; i < 6; i += 1) cards.push({ side, code: code(FILLER[side]), location: L.DECK, sequence: 0, position: P.FACEDOWN_DEFENSE });
  const name = (c) => table.name(c.code);
  const steps = [...(spec.ich ?? [])];
  const ctx = { asked: [], table };
  let g = null;
  try {
    const opts = { lib, table, scripts, me, bot, start: { lp: spec.lp, cards }, seed: spec.seed.map(BigInt), stopTurn: spec.stopTurn, botPlays: true, ...rest };
    if (variant) {
      opts.tendencies = tendencies;
      opts.botHook = advisorHook(opts, json('advisor-weights.json'), { chain: true, live: variant === 'live', kb: makeContext(json('card-context.json'), table) });
    }
    g = newGame(opts);
    for (let i = 0; i < MAX_STEPS && g.prompt; i += 1) {
      const p = g.prompt; const step = steps[0] ?? 'ep'; const [verb, card] = step.split(':');
      ctx.asked.push(p.type === M.SELECT_EFFECTYN ? 'effectyn' : p.type === M.SELECT_CHAIN ? 'chain' : String(p.type));
      if (p.type === M.SELECT_IDLECMD) {
        steps.shift();
        const pick = (list, action) => ({ type: R.SELECT_IDLECMD, action, index: p[list].findIndex((c) => name(c) === card) });
        g.respond(verb === 'summon' ? pick('summons', IDLE.SELECT_SUMMON) : verb === 'activate' ? pick('activates', IDLE.SELECT_ACTIVATE)
          : verb === 'bp' || verb === 'angriff' ? { type: R.SELECT_IDLECMD, action: IDLE.TO_BP, index: null } : { type: R.SELECT_IDLECMD, action: IDLE.TO_EP, index: null });
        if (verb === 'angriff') steps.unshift('angriff');
      } else if (p.type === M.SELECT_BATTLECMD) {
        if (verb === 'angriff' && p.attacks.length) { steps.shift(); g.respond({ type: R.SELECT_BATTLECMD, action: BATTLE.SELECT_BATTLE, index: 0 }); }
        else g.respond({ type: R.SELECT_BATTLECMD, action: p.to_ep ? BATTLE.TO_EP : BATTLE.TO_M2, index: null });
      } else if (p.type === M.SELECT_CHAIN) g.respond({ type: R.SELECT_CHAIN, index: p.forced ? 0 : null });
      else if (p.type === M.SELECT_EFFECTYN) g.respond({ type: R.SELECT_EFFECTYN, yes: false });
      else if (p.type === M.SELECT_YESNO) g.respond({ type: R.SELECT_YESNO, yes: false });
      else if (p.type === M.SELECT_UNSELECT_CARD) g.respond({ type: R.SELECT_UNSELECT_CARD, index: p.select_cards.length ? Math.max(0, p.select_cards.findIndex((c) => name(c) === spec.wahl)) : null });
      else if (p.type === M.SELECT_CARD) g.respond({ type: R.SELECT_CARD, indicies: [Math.max(0, p.selects.findIndex((c) => name(c) === spec.wahl))] });
      else if (p.type === M.SELECT_POSITION) g.respond({ type: R.SELECT_POSITION, position: P.FACEUP_ATTACK });
      else throw new Error(`unbehandelte Frage ${p.type}`);
    }
    inspect?.(g);
    const fails = [...(g.errors.length ? [`Engine-Fehler: ${g.errors[0]}`] : []), ...spec.pruefung.map((p) => CHECKS[p.typ](g, ctx, p)).filter(Boolean)];
    return { id: spec.id, pass: fails.length === 0, detail: fails.join('; ') || 'ok' };
  } catch (e) {
    return { id: spec.id, pass: false, detail: `Ausnahme: ${e.message}` };
  } finally { g?.close(); }
}
