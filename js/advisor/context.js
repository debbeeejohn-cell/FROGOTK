// Kontext-Wissen über Karten (data/card-context.json): Rollen, Bedrohungen gegen Aktionen des Gegners, was eine Karte
// rückgängig macht, grober Wert, Bombs und ihre Voraussetzungen. Reine Daten, keine Engine. Werte zu Monstern
// (ATK, Stufe, Attribut, Typ) kommen aus table.data (cardTable aus js/duel-core.js), nicht aus der JSON.
//
// Schema je Eintrag (nur gefüllte Felder):
//   id, roles[], threat[{ on, does, if?, scope?, hits?, count?, from?, speed? }], does[], hits, scope, answers[], value 0..3,
//   needs{...}, protects["zone:was"], enables["Kartenname"|"otk"|"swing"], synergy["Kartenname"], notes
// threat.on darf ein Wert oder eine Liste sein. 'summon' passt auf normal/special/flip, 'activate' auf alle activate_*.
// Fehlt dem Ereignis eine Angabe, die eine Bedingung braucht (direct, targets, minHand, trigger), zählt die Bedingung
// als erfüllt: lieber eine Bedrohung zu viel als eine übersehen.

export const ROLES = ['starter', 'extender', 'beater', 'removal', 'protection', 'draw', 'search', 'recursion', 'floater', 'tech',
  'wincon', 'handtrap', 'bomb', 'lock', 'disruption', 'stall', 'tuner', 'enabler', 'control', 'burn', 'material'];
export const ONS = ['summon', 'normal', 'special', 'flip', 'attack', 'activate', 'activate_spell', 'activate_trap', 'activate_monster', 'any'];
export const DOES = ['banish', 'destroy', 'negate', 'bounce', 'control', 'spin', 'burn', 'lock', 'stop_attack', 'facedown', 'special',
  'pump', 'halve', 'send_gy'];
export const ANSWERS = [...DOES, 'trap', 'spell', 'summon', 'special', 'target', 'attack'];
export const FROM = ['set', 'hand', 'field', 'gy', 'set_monster'];
export const HITS = ['monster', 'spelltrap', 'any', 'hand', 'gy'];
export const IF_KEYS = ['minAtk', 'maxAtk', 'type', 'attribute', 'notAttribute', 'race', 'notRace', 'direct', 'effect', 'minCount', 'targets', 'minHand', 'trigger'];
export const NEEDS_KEYS = ['gyAttribute', 'gyRace', 'gyCount', 'exact', 'banishedMonsters', 'fieldLevelSum', 'tuner', 'fieldRace',
  'fieldAttribute', 'fieldMinAtk', 'fieldCount', 'foeFaceUpMonster', 'foeMonsters', 'lp', 'handCost', 'have'];
export const PROTECT_ZONES = ['hand', 'gy', 'field', 'banished'];

export const ATTRIBUTE = { EARTH: 0x1, WATER: 0x2, FIRE: 0x4, WIND: 0x8, LIGHT: 0x10, DARK: 0x20, DIVINE: 0x40 };
export const RACE = {
  Warrior: 0x1, Spellcaster: 0x2, Fairy: 0x4, Fiend: 0x8, Zombie: 0x10, Machine: 0x20, Aqua: 0x40, Pyro: 0x80, Rock: 0x100,
  'Winged Beast': 0x200, Plant: 0x400, Insect: 0x800, Thunder: 0x1000, Dragon: 0x2000, Beast: 0x4000, 'Beast-Warrior': 0x8000,
  Dinosaur: 0x10000, Fish: 0x20000, 'Sea Serpent': 0x40000, Reptile: 0x80000, Psychic: 0x100000
};
const TYPE = { monster: 0x1, spell: 0x2, trap: 0x4 };
const TUNER = 0x1000;

const list = (x) => (Array.isArray(x) ? x : [x]);
const onMatches = (on, kind) => list(on).some((o) => o === 'any' || o === kind
  || (o === 'summon' && ['normal', 'special', 'flip'].includes(kind)) || (o === 'activate' && kind.startsWith('activate_')));

export function makeContext(json, table) {
  const byCode = new Map();
  const byName = new Map();
  for (const [name, entry] of Object.entries(json)) {
    byName.set(name, entry);
    if (entry.id) byCode.set(entry.id, entry);
  }
  const info = (code) => {
    if (!code) return null;
    if (byCode.has(code)) return byCode.get(code);
    const alias = table?.data.get(code)?.alias; // alternative Artworks
    if (alias && byCode.has(alias)) return byCode.get(alias);
    return byName.get(table?.name(code)) ?? null;
  };
  const card = (code) => table?.data.get(code) ?? {};
  const isMonster = (code) => (card(code).type ?? 0) & TYPE.monster;

  // Werte des Ereignisses: was das Ereignis mitbringt, sonst Kartendaten. ATK < 0 ('?') gilt als unbekannt.
  const fields = (event) => {
    const d = card(event.code);
    const typeBits = typeof event.type === 'string' ? TYPE[event.type] : event.type ?? d.type;
    return { atk: event.atk ?? d.attack, attribute: event.attribute ?? d.attribute, race: Number(event.race ?? d.race ?? 0), type: typeBits };
  };
  const passes = (cond = {}, event) => {
    const f = fields(event);
    const known = (v) => v !== undefined && v !== null && !(typeof v === 'number' && v < 0);
    for (const [k, v] of Object.entries(cond)) {
      if (k === 'minAtk' && known(f.atk) && f.atk < v) return false;
      if (k === 'maxAtk' && known(f.atk) && f.atk > v) return false;
      if (k === 'type' && f.type !== undefined && !(f.type & TYPE[v])) return false;
      if (k === 'attribute' && f.attribute && !(f.attribute & ATTRIBUTE[v])) return false;
      if (k === 'notAttribute' && f.attribute && f.attribute & ATTRIBUTE[v]) return false;
      if (k === 'race' && f.race && !(f.race & RACE[v])) return false;
      if (k === 'notRace' && f.race && f.race & RACE[v]) return false;
      if (k === 'direct' && event.direct !== undefined && event.direct !== v) return false;
      if (k === 'targets' && event.targets !== undefined && event.targets !== v) return false;
      if (k === 'minHand' && event.hand !== undefined && event.hand < v) return false;
      if (k === 'trigger' && event.trigger !== undefined && event.trigger !== v) return false;
      if (k === 'minCount' && event.count !== undefined && event.count < v) return false;
      if (k === 'effect') {
        const effects = event.effect ? list(event.effect) : info(event.code)?.does;
        if (effects && !effects.includes(v)) return false; // Karte ohne Eintrag: unbekannt, also möglich
      }
    }
    return true;
  };

  const hits = (threatCode, event) => (info(threatCode)?.threat ?? []).filter((t) => onMatches(t.on, event.kind) && passes(t.if, event));
  const answers = (code, effect) => (info(code)?.answers ?? []).includes(effect);
  const value = (code) => info(code)?.value ?? 1;
  const isBomb = (code) => (info(code)?.roles ?? []).includes('bomb');

  /**
   * Wie nah ist eine Bomb an ihrer Voraussetzung (needs)? 0..1, Mittel über die Bedingungen.
   * state = eigene Seite, nur öffentliche/eigene Infos: { gy, banished, field, hand } (Codes), optional foeField (offene
   * Gegnermonster), lp. Bedingungen ohne passende Angabe im state fallen weg. Ohne needs: 1.
   */
  const bombProgress = (code, state = {}) => {
    const needs = info(code)?.needs;
    if (!needs) return 1;
    const monsters = (codes = []) => codes.filter(isMonster);
    const has = (c, attr, race) => (!attr || card(c).attribute & ATTRIBUTE[attr]) && (!race || Number(card(c).race ?? 0) & RACE[race]);
    const part = (have, need) => Math.min(1, have / need);
    const parts = [];
    if (needs.gyCount !== undefined && state.gy) {
      const n = monsters(state.gy).filter((c) => has(c, needs.gyAttribute, needs.gyRace)).length;
      parts.push(needs.exact && n > needs.gyCount ? 0.5 : part(n, needs.gyCount)); // zu viele: erst eins verbannen
    }
    if (needs.banishedMonsters && state.banished) parts.push(part(monsters(state.banished).length, needs.banishedMonsters));
    if (needs.fieldLevelSum && state.field) {
      parts.push(part(monsters(state.field).reduce((s, c) => s + (card(c).level ?? 0), 0), needs.fieldLevelSum));
      if (needs.tuner) parts.push(monsters(state.field).some((c) => card(c).type & TUNER) ? 1 : 0);
    }
    if (needs.fieldCount && state.field) {
      const n = monsters(state.field).filter((c) => has(c, needs.fieldAttribute, needs.fieldRace) && (!needs.fieldMinAtk || card(c).attack >= needs.fieldMinAtk)).length;
      parts.push(part(n, needs.fieldCount));
    }
    if (needs.foeFaceUpMonster && state.foeField) parts.push(part(state.foeField.length, needs.foeFaceUpMonster));
    if (needs.foeMonsters && state.foeField) parts.push(part(state.foeField.length, needs.foeMonsters));
    if (needs.lp && state.lp !== undefined) parts.push(state.lp > needs.lp ? 1 : 0);
    if (needs.handCost && state.hand) parts.push(part(state.hand.length - (state.hand.includes(code) ? 1 : 0), needs.handCost));
    if (needs.have) {
      const seen = [...(state.field ?? []), ...(state.gy ?? []), ...(state.hand ?? [])].map((c) => table?.name(c));
      parts.push(part(needs.have.filter((n) => seen.includes(n)).length, needs.have.length));
    }
    return parts.length ? parts.reduce((a, b) => a + b, 0) / parts.length : 1;
  };

  return { info, hits, answers, value, isBomb, bombProgress };
}
