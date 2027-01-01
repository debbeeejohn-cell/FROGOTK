// Gemeinsame Zahlen von Engine, Bot und Oberflaeche.
export const L = { DECK: 1, HAND: 2, MZONE: 4, SZONE: 8, GRAVE: 16, REMOVED: 32, EXTRA: 64, FIELD: 12 };
export const POS = { UP_ATK: 1, DOWN_ATK: 2, UP_DEF: 4, DOWN_DEF: 8, UP: 5, DOWN: 10, ATK: 3, DEF: 12 };
export const PHASE = { DRAW: 1, STANDBY: 2, MAIN1: 4, BATTLE_START: 8, BATTLE_STEP: 16, DAMAGE: 32, DAMAGE_CAL: 64, BATTLE: 128, MAIN2: 256, END: 512 };
export const TYPE = { MONSTER: 1, SPELL: 2, TRAP: 4, EFFECT: 0x20, FUSION: 0x40, TOKEN: 0x4000, TUNER: 0x1000, SYNCHRO: 0x2000, QUICK: 0x10000, CONTINUOUS: 0x20000, EQUIP: 0x40000, FIELD: 0x80000, COUNTER: 0x100000, FLIP: 0x200000 };
export const ATTR = { EARTH: 1, WATER: 2, FIRE: 4, WIND: 8, LIGHT: 16, DARK: 32 };
export const STATUS = { DISABLED: 1, SET_TURN: 0x10, SUMMON_TURN: 0x800, FLIP_TURN: 0x20000000, SPSUMMON_TURN: 0x40000000 };
/** Art einer Option */
export const K = {
  SUMMON: 1, SPSUMMON: 2, REPOS: 3, MSET: 4, SSET: 5, ACTIVATE: 6, BATTLE: 7, END: 8, ATTACK: 9, MAIN2: 10, CHAIN: 11, PASS: 12,
  YES: 13, NO: 14, PICK: 15, DONE: 16, CANCEL: 17, POS: 18, OPTION: 19, SUM: 20, NUMBER: 21, NAME: 22
};
export const KNAME = Object.fromEntries(Object.entries(K).map(([k, v]) => [v, k]));
/** Fragearten (Engine-Nachrichten), prompt.type */
export const ASK = { BATTLECMD: 10, IDLECMD: 11, EFFECTYN: 12, YESNO: 13, OPTION: 14, CARD: 15, CHAIN: 16, POSITION: 19, TRIBUTE: 20, SUM: 23, UNSELECT: 26, NUMBER: 143, NAME: 142 };
/** Auswahl-Hinweise der Skripte (HINTMSG_*): prompt.hint.di, wenn prompt.hint.dc === 0 */
export const HINT = {
  RELEASE: 500, DISCARD: 501, DESTROY: 502, REMOVE: 503, TOGRAVE: 504, RTOHAND: 505, ATOHAND: 506, TODECK: 507, SUMMON: 508, SPSUMMON: 509,
  SET: 510, FMATERIAL: 511, SMATERIAL: 512, FACEUP: 514, FACEDOWN: 515, EQUIP: 518, CONTROL: 520, TRIBUTE: 531, ATTACKTARGET: 549, TARGET: 551
};
// Aufbau des Zahlenfelds aus engine/bot_api.cpp
export const HEAD = { TURN: 0, TP: 1, PHASE: 2, NCARDS: 3, LP: 4, DECK: 6, EXTRA: 8, SUMMONS: 10, CHAIN: 12, ATTACKER: 13, ATTACK_TARGET: 14, XSUMMON: 15 };
export const CARD = { ID: 0, CODE: 1, OWNER: 2, CON: 3, LOC: 4, SEQ: 5, POS: 6, ATK: 7, DEF: 8, LEVEL: 9, TYPE: 10, STATUS: 11, TURN: 12, EQUIP: 13, COUNTERS: 14, ATTACKED: 15 };
export const HEAD_INTS = 24; export const CARD_INTS = 16; export const CHAIN_INTS = 6;
