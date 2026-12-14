// Frog OTK, Linie „Colossal-Arm“ (docs/ai/frog-otk.md, data/Forgs_Lines_OTK.csv): Hat der Gegner ein offenes Monster mit
// mindestens 1900 ATK in Angriffsposition, rüstet der Bot Armory Arm an DIESES Monster (+1000 ATK) und rennt mit Colossal Fighter
// absichtlich hinein. Armory Arm fügt dem Gegner dann die ATK des zerstörten Colossal zu, Colossal holt sich als Krieger selbst
// aus dem Friedhof zurück und greift erneut an. Drei Angriffe ≈ 8400 Schaden.
// Der Plan antwortet nur, solange die Linie passt; sonst undefined, und die Faustregeln aus js/decide.js entscheiden.
// ponytail: nur diese eine Linie, ohne Zählen der Materialien vorab; die anderen Linien aus der CSV kommen als eigene Pläne dazu.
import { OcgLocation as L, OcgPosition as P, OcgMessageType as M, OcgResponseType as R, SelectIdleCMDAction as IDLE, SelectBattleCMDAction as BATTLE } from '../vendor/ocgcore/index.js';

const MIN_ATK = 1900; // laut Video: darunter reicht der Schaden nicht
const ARM = 'Armory Arm', COLOSSAL = 'Colossal Fighter', FISHBORG = 'Fishborg Blaster';
const act = (action, index) => ({ type: R.SELECT_IDLECMD, action, index });

/** Das Gegnermonster, in das der Bot rennen will, mit Angabe, ob Armory Arm schon daran hängt (ATK ≥ Grundwert + 1000). */
export function crashTarget(g, table) {
  const foe = g.view()[g.me].mz;
  const up = foe.map((c, seq) => (c && !(c.position & P.FACEDOWN) && c.position & P.ATTACK ? { c, seq } : null)).filter(Boolean);
  const best = up.filter((x) => x.c.attack >= MIN_ATK).sort((a, b) => b.c.attack - a.c.attack)[0];
  if (!best) return null;
  return { ...best, armed: best.c.attack - (table.data.get(best.c.code)?.attack ?? 0) >= 1000 };
}

export function frogPlan(m, table, g) {
  const name = (c) => table.name(c.code);
  const own = g.view()[g.bot];
  const has = (n) => [...own.extra, ...own.mz, ...own.gy].some((c) => c && name(c) === n);
  const t = crashTarget(g, table);
  if (g.active !== g.bot) return undefined; // nur im eigenen Zug
  // Nur im Frog-Deck: Gigavise hat Arm und Colossal auch im Extra Deck, spielt die Linie aber schlechter als seine Faustregeln
  if (![...own.hand, ...own.mz, ...own.gy].some((c) => c && /Frog|Fishborg/.test(name(c)))) return undefined;
  if (!t || !has(COLOSSAL) || !(t.armed || has(ARM))) return undefined; // ein ausgerüstetes Arm liegt in der Zauberzone
  if (m.type === M.SELECT_IDLECMD) {
    const find = (list, n, loc) => m[list].findIndex((c) => name(c) === n && (loc == null || c.location === loc));
    const mine = g.view()[g.bot].mz;
    if (!t.armed) {
      const equip = find('activates', ARM, L.MZONE);
      if (equip >= 0) return act(IDLE.SELECT_ACTIVATE, equip);
      const arm = find('special_summons', ARM);
      if (arm >= 0) return act(IDLE.SELECT_SPECIAL_SUMMON, arm);
    } else {
      if (mine.some((c) => c && name(c) === COLOSSAL) && m.to_bp) return act(IDLE.TO_BP, null);
      const col = find('special_summons', COLOSSAL);
      if (col >= 0) return act(IDLE.SELECT_SPECIAL_SUMMON, col);
    }
    const fish = find('activates', FISHBORG, L.GRAVE);
    if (fish >= 0 && !mine.some((c) => c && name(c) === FISHBORG)) return act(IDLE.SELECT_ACTIVATE, fish);
    return undefined;
  }
  // Solange Armory Arm noch nicht hängt, keine freiwilligen Ketten (Swap Frog würde sonst Material wegbouncen)
  if (m.type === M.SELECT_CHAIN && !m.forced && !t.armed) return { type: R.SELECT_CHAIN, index: null };
  // Nach dem Rammen den Trigger von Colossal annehmen (botAnswer kettet nie an die eigene Kette). Armory Arm ist ein Pflicht-Trigger
  // und trifft dank Edison-Skript (data/edison-scripts.json) auch dann, wenn Colossal den Friedhof schon wieder verlassen hat.
  if (m.type === M.SELECT_CHAIN && t.armed) {
    const i = m.selects.findIndex((c) => name(c) === COLOSSAL);
    if (i >= 0) return { type: R.SELECT_CHAIN, index: i };
  }
  if (m.type === M.SELECT_BATTLECMD && t.armed) {
    const i = m.attacks.findIndex((c) => name(c) === COLOSSAL);
    if (i >= 0) return { type: R.SELECT_BATTLECMD, action: BATTLE.SELECT_BATTLE, index: i };
  }
  // Angriffsziel und Ausrüstungsziel: immer das Monster aus crashTarget
  if (m.type === M.SELECT_CARD && m.min <= 1 && (g.botHint === 518 || g.botHint === 549)) { // HINTMSG_EQUIP, Angriffsziel
    const i = m.selects.findIndex((c) => c.controller === g.me && c.location === L.MZONE && c.sequence === t.seq);
    if (i >= 0) return { type: R.SELECT_CARD, indicies: [i] };
  }
  return undefined;
}
