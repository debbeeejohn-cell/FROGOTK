// Der Lehrer: der bisherige aktive Bot (Combo-Pläne aus data/combos/<deck>.json über js/combo-plan.js, dann js/decide.js botPlay,
// sonst die Standardantwort botAnswer), plus Korrekturen, die er
// vom Richter oder von Leope bekommen hat (data/schule/korrekturen.json). Er kann jede seiner Entscheidungen begründen,
// soweit seine Regeln eine Begründung haben. Eine Standardantwort hat keine: dann sagt er „weiß ich nicht“.
import { botAnswer, M } from '../../js/duel-core.js';
import { botPlay, mainCandidates } from '../../js/decide.js';
import { comboHook } from '../../js/combo-plan.js';
import { same, choices } from './student.mjs';
import fs from 'node:fs';

// gigaviseDamien spielt dieselbe Engine wie gigavise; alle Plan-Karten sind in beiden Listen.
const PLAN_FILE = { gigaviseDamien: 'gigavise' };
const combosOf = new Map();
const combos = (deck) => {
  if (!combosOf.has(deck)) {
    const f = new URL(`../../data/combos/${PLAN_FILE[deck] ?? deck}.json`, import.meta.url);
    combosOf.set(deck, fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')).combos : null);
  }
  return combosOf.get(deck);
};

// Kategorien von js/decide.js WEIGHTS.kind; innerhalb einer Kategorie verschiebt die Bewertung den Wert um höchstens ~300.
const KINDS = [[4000, 'Zauber spielen'], [3000, 'Normalbeschwörung'], [2000, 'Spezialbeschwörung'], [1000, 'Monster-Effekt'], [500, 'Falle setzen'], [-Infinity, 'Battle Phase']];
const kindOf = (score) => KINDS.find(([base]) => score + 100 >= base)[1];

/** Kurzname einer Antwort ohne Index: Art, Ort und Karte (z. B. idle:summons|mein:hand:81278754). */
export const desc = (x) => x.tok[2] ?? x.tok[1] ?? x.tok[0];

/**
 * Schlüssel einer Korrektur „statt a lieber b“: Fragetyp, wessen Zug, ob der Gegner Monster hat, a und b.
 * Gilt in jeder Lage, in der der Lehrer a wählen würde und b auch möglich ist.
 * ponytail: grobe Lage (zwei Merkmale); feiner, wenn Korrekturen in anderen Lagen schaden.
 */
export function fixKey(m, ctx, a, b) {
  const foe = ctx.view()[1 - ctx.bot].mz.some(Boolean);
  return `${m.type}|${ctx.active === ctx.bot ? 'mein' : 'fremd'}|${foe ? 'gegnerMonster' : 'gegnerLeer'}|${desc(a)}>${desc(b)}`;
}

/** Lehrer-Entscheider mit Korrekturtabelle (Map fixKey → { von, grund }). Rückgabe { resp, source: 'plan'|'regel'|'standard'|'korrektur', why }.
 *  plans: false = ohne Combo-Pläne (Vergleich). */
export function teacher(env, korrekturen = new Map(), { plans = true } = {}) {
  // Combo-Plan-Haken je Partie und Platz: an dem Objekt der Kette, das deckName selbst trägt (match.mjs: g bzw. der Spiegel),
  // damit Hüllen wie Object.create(ctx) in train.mjs denselben Haken treffen.
  const hooks = new WeakMap();
  const plan = (m, ctx) => {
    let o = ctx; while (o && !Object.hasOwn(o, 'deckName')) o = Object.getPrototypeOf(o);
    if (!plans || !o) return null;
    if (!hooks.has(o)) {
      const list = combos(o.deckName); const log = [];
      hooks.set(o, list && { log, hook: comboHook({ table: env.table, deck: env.deck(o.deckName), combos: list, log }) });
    }
    const h = hooks.get(o); const resp = h?.hook(m, ctx);
    return resp ? { resp, source: 'plan', why: `Das ist ein Schritt meiner Combo ${h.log.findLast((l) => /Plan \S+/.test(l))?.match(/Plan (\S+)/)[1]}.` } : null;
  };
  return (m, ctx) => {
    const combo = plan(m, ctx); const rule = !combo && botPlay(m, env.table, ctx);
    const out = combo ?? (rule ? { resp: rule, source: 'regel' } : { resp: botAnswer(m, env.table, ctx), source: 'standard' });
    if (!korrekturen.size) return out;
    const ch = choices(m, ctx.bot, env.table);
    const a = ch && !ch.multi && ch.list.find((x) => same(x.resp, out.resp));
    for (const b of a ? ch.list : []) {
      const fix = b !== a && korrekturen.get(fixKey(m, ctx, a, b));
      if (fix) return { resp: b.resp, source: 'korrektur', why: `Korrektur (${fix.von}): ${fix.grund}` };
    }
    return out;
  };
}

/**
 * Antwort des Lehrers auf „Warum a und nicht b?“. Rückgabe { sicher, text }. sicher = false heißt: keine Begründung,
 * der Richter muss ran. Liest nur, ändert den Zustand nicht (mainCandidates ist rein).
 */
export function explain(env, m, ctx, decided, b) {
  if (decided.source === 'korrektur' || decided.source === 'plan') return { sicher: true, text: decided.why };
  if (decided.source === 'standard') return { sicher: false, text: 'Dafür habe ich keine Regel, ich nehme die Standardantwort.' };
  if (m.type === M.SELECT_IDLECMD) {
    const cands = mainCandidates(m, env.table, ctx);
    const ca = cands.find((c) => same(c.response, decided.resp)); const cb = cands.find((c) => same(c.response, b));
    if (ca && cb && Math.round(ca.score) !== Math.round(cb.score)) {
      return { sicher: true, text: `Meine Reihenfolge: ${kindOf(ca.score)} (Wert ${Math.round(ca.score)}) vor ${kindOf(cb.score)} (Wert ${Math.round(cb.score)}).` };
    }
    if (ca && !cb) return { sicher: false, text: `${kindOf(ca.score)} steht auf meiner Liste, die andere Aktion nicht. Warum, weiß ich nicht genau.` };
    return { sicher: false, text: 'Beide sind für mich gleich gut.' };
  }
  if (m.type === M.SELECT_BATTLECMD) return { sicher: true, text: 'Ich greife mit der kleinsten ATK an, die das schwächste Ziel noch schlägt, oder direkt.' };
  if (m.type === M.SELECT_CHAIN) return { sicher: true, text: 'Diese Karte kette ich nur in einer lohnenden Lage an (Kettenregel), und die Lage passt.' };
  if (m.type === M.SELECT_CARD) return { sicher: true, text: 'Als Ziel nehme ich das stärkste Monster, das ich noch schlage, oder gegnerische Karten vor eigenen.' };
  return { sicher: false, text: 'Dafür habe ich keine Regel.' };
}
