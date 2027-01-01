// All choices refer to indices in a live OCGCore prompt. No deck order or opponent hand is used.
import { OcgLocation as L, OcgPosition as P, OcgMessageType as M, OcgResponseType as R,
  SelectIdleCMDAction as IDLE, SelectBattleCMDAction as BATTLE } from '../vendor/ocgcore/index.js';
import { comboHook } from './combo-plan.js';

const SHURA = 'Blackwing - Shura the Blue Flame', BORA = 'Blackwing - Bora the Spear';
const GALE = 'Blackwing - Gale the Whirlwind', KALUT = 'Blackwing - Kalut the Moon Shadow';
const BLIZZARD = 'Blackwing - Blizzard the Far North', SIROCCO = 'Blackwing - Sirocco the Dawn';
const VAYU = 'Blackwing - Vayu the Emblem of Honor', DAD = 'Dark Armed Dragon';
const FF = 'Future Fusion', FORT = 'Machina Fortress', GEAR = 'Machina Gearframe', FORCE = 'Machina Force';
const RETURNER = 'Jinzo - Returner', CYBER = 'Cyber Dragon', CHIMERA = 'Chimeratech Overdragon';
const LONE = 'Lonefire Blossom', GIGA = 'Gigaplant', COPY = 'Copy Plant', TYT = 'Tytannial, Princess of Camellias';
const DDR = 'D.D.R. - Different Dimension Reincarnation', SUPER = 'Supervise', DANDY = 'Dandylion';
const SWAP = 'Swap Frog', DES = 'Des Frog', SUB = 'Substitoad', TREE = 'Treeborn Frog', FISH = 'Fishborg Blaster';
const DUP = 'Dupe Frog', BRIO = 'Brionac, Dragon of the Ice Barrier', GOYO = 'Goyo Guardian';
const MARK = 'Mark of the Rose', FERT = 'Miracle Fertilizer', SOLAR = 'Super Solar Nutrient', VALLEY = 'Cyber Valley';
const WHEEL = 'Black Whirlwind', POWER = 'Power Tool Dragon', ROSE = 'Black Rose Dragon';
const STARDUST = 'Stardust Dragon', BRUT = 'Black Brutdrago', WURM = 'Mist Wurm';
const CATASTOR = 'Ally of Justice Catastor', RDA = 'Red Dragon Archfiend', THOUGHT = 'Thought Ruler Archfiend';
export function strategyHint(names) {
  const style = deckStyle(names);
  if (style === 'Frog OTK') return 'Substitoad tauscht Spielmarken gegen Des Frog. Fishborg Blaster ermöglicht Goyo Guardian und Brionac.';
  if (style === 'Gigavise') return 'Lonefire Blossom holt Gigaplant. Supervise bringt ihn nach der Synchrobeschwörung zurück.';
  if (style === 'Jinzo OTK') return names.includes('Armageddon Knight')
    ? 'Armageddon Knight bereitet den Friedhof vor. Future Fusion und Jinzo - Returner öffnen den Weg für Jinzo.'
    : 'Machina Gearframe sucht die fehlende Maschine. Future Fusion und Limiter Removal ermöglichen einen Sieg in einem Zug.';
  if (style === 'Blackwing') return 'Black Whirlwind sucht Verstärkung. Der Bot kombiniert Shura, Bora und Gale und hält Kalut für den Kampf bereit.';
  return 'Der Bot bewertet verfügbare Beschwörungen, Angriffe und Fallen anhand der aktuellen Spielsituation.';
}
const profiles = [[SUB, 'Frog OTK'], [LONE, 'Gigavise'], [RETURNER, 'Jinzo OTK'], [SHURA, 'Blackwing']];
export function deckStyle(names) {
  return profiles.find(([card]) => names.includes(card))?.[1] ?? 'Edison';
}
const value = c => c.position & P.FACEDOWN ? 1500 : c.position & P.DEFENSE ? c.defense : c.attack;
const rank = (cards, score) => cards.map((c, i) => ({ i, score: score(c, i) }))
  .sort((a, b) => b.score - a.score);
const priority = (n, order) => order.includes(n) ? order.length - order.indexOf(n) : 0;
const idle = (action, index = null) => ({ type: R.SELECT_IDLECMD, action, index });
const attack = (action, index = null) => ({ type: R.SELECT_BATTLECMD, action, index });
const inPlay = c => c && !(c.position & P.FACEDOWN);
const hidden = c => !c || inPlay(c) ? c : { position: c.position };
const spells = new Set(['Book of Moon', 'Mystical Space Typhoon', 'Scapegoat']);
// Monster unter 1900 ATK, auf denen ein Deck aufbaut: für sie lohnt sich Solemn Judgment trotzdem.
const engines = new Set([LONE, GIGA, SUB, RETURNER, GEAR, SHURA, 'Armageddon Knight', 'Dark Grepher']);
// Diese Monster wirken aus der Hand oder dem Friedhof und werden nicht als Mauer gesetzt.
const noWall = new Set([KALUT, VAYU, FISH, SUB, GALE, 'Necro Gardna', FORT, FORCE]);
const plants = [LONE, GIGA, TYT, COPY, DANDY, 'Nettles'];
const flips = ['Ryko, Lightsworn Hunter', 'Dekoichi the Battlechanted Locomotive', 'Super-Nimble Mega Hamster'];

// Find the least expensive valid payment, including the minimal-sum constraint on Fortress.
function payment(m, cost) {
  const target = m.amount & 65535;
  const base = m.selects_must.reduce((n, c) => n + (c.amount & 65535), 0);
  let best = Infinity, indices;
  function visit(i, total, smallest, price, picks) {
    if (total >= target) {
      if ((m.select_max ? total - smallest < target : total === target) && price < best) {
        best = price; indices = picks;
      }
      return;
    }
    for (let j = i; j < m.selects.length; j++) {
      const c = m.selects[j], amount = c.amount & 65535;
      if (amount) visit(j + 1, total + amount, Math.min(smallest, amount), price + cost(c), [...picks, j]);
    }
  }
  visit(0, base, Infinity, 0, []);
  return indices && { type: R.SELECT_SUM, indicies: indices };
}

// Match attackers to visible blockers before committing to Limiter Removal.
// At most five slots per side. Unused attackers can hit directly once clear.
export function attackPlan(attackers, defenders) {
  if (defenders.some(c => c.position & P.FACEDOWN)) return { damage: 0 };
  const memo = new Map();
  function best(ours, theirs) {
    const key = (ours << 5) | theirs;
    if (memo.has(key)) return memo.get(key);
    let result = { damage: 0 };
    for (let i = 0; i < attackers.length; i++) {
      if (!(ours & (1 << i))) continue;
      const atk = attackers[i];
      if (!theirs) { result.damage += atk; continue; }
      for (let j = 0; j < defenders.length; j++) {
        const foe = defenders[j];
        if (!(theirs & (1 << j)) || atk <= value(foe)) continue;
        const hit = foe.position & P.ATTACK ? atk - foe.attack : 0;
        const damage = hit + best(ours ^ (1 << i), theirs ^ (1 << j)).damage;
        if (damage > result.damage) result = { damage, attacker: i, target: j };
      }
    }
    memo.set(key, result);
    return result;
  }
  return best((1 << attackers.length) - 1, (1 << defenders.length) - 1);
}

/** combos: aufgezeichnete Linien des Decks (data/combos/<deck>.json), ohne sie gelten nur die Kartenregeln. */
export function createStrategist(table, deck, bot, combos = null) {
  const name = c => table.name(c.code);
  const data = c => table.data.get(c.code) ?? {};
  const cards = deck.main.map(table.name);
  const style = deckStyle(cards);
  const plan = combos && comboHook({ table, deck, combos });
  const targets = new Set();
  const uses = new Map();
  let fusionPicks, source, chain, attacking, battle, acts, solving, interrupted;
  let attackTarget, powerSearched, normalUsed, summoning;
  const used = n => uses.get(n) ?? 0;
  function observe(m) {
    switch (m.type) {
      case M.NEW_TURN:
        acts = 0; uses.clear(); source = null; interrupted = powerSearched = normalUsed = false; break;
      case M.SUMMONING: case M.SPSUMMONING: case M.FLIPSUMMONING: summoning = m; break;
      case M.SUMMONED: normalUsed = true; break;
      case M.SET: if (m.controller === bot && m.location === L.MZONE) normalUsed = true; break;
      case M.NEW_PHASE: battle = attacking = attackTarget = null; break;
      case M.CHAINING:
        chain = m.triggering_controller ?? m.controller;
        if (chain === bot && name(m) === POWER) powerSearched = true;
        if (chain !== bot && m.chain_size > 1) interrupted = true;
        break;
      case M.CHAIN_SOLVING: solving = m.chain_size; break;
      case M.CHAIN_END: chain = solving = null; targets.clear(); break;
      case M.ATTACK: battle = m; break;
      case M.BATTLE: case M.ATTACK_DISABLED: battle = null; break;
    }
  }

  function choose(m, game, retries) {
    const view = game.view();
    const mine = view[bot], other = view[1 - bot];
    const myTurn = game.active === bot;
    const canFight = myTurn && game.turn > 1 && game.phase === 4;
    const unknownTrap = () => other.st.some(c => c?.position & P.FACEDOWN);
    // Keep a second body safe while testing an unknown back row. Only use
    // positions the engine offers. Gigaplant can still extend in Main Phase 2.
    if (canFight && m.type === M.SELECT_POSITION && (m.positions & P.FACEUP_DEFENSE) &&
        ((name(m) === GIGA && mine.mz.some(c => inPlay(c) && name(c) === POWER)) ||
         (name(m) === GALE && mine.mz.some(c => inPlay(c) && name(c) === SHURA)) ||
         (name(m) === DES && mine.mz.some(c => inPlay(c) && name(c) === DES) &&
          !mine.mz.some(c => inPlay(c) && name(c) === FISH) && !mine.gy.some(c => name(c) === FISH) &&
          mine.mz.reduce((sum,c) => sum + (inPlay(c) && c.position & P.ATTACK ? c.attack : 0), 1900) < game.lp[1 - bot]))
        && unknownTrap()) {
      return { type: R.SELECT_POSITION, position: P.FACEUP_DEFENSE };
    }
    if (plan && canFight && m.type === M.SELECT_IDLECMD && !retries && unknownTrap()) {
      const clear = m.activates.findIndex(c => ['Mystical Space Typhoon', 'Giant Trunade'].includes(name(c)) ||
        name(c) === 'Heavy Storm' && !mine.st.some(Boolean));
      if (clear >= 0 && !interrupted) {
        source = name(m.activates[clear]);
        return idle(IDLE.SELECT_ACTIVATE, clear);
      }
      const dragon = mine.mz.find(c => inPlay(c) && name(c) === POWER && c.position & P.ATTACK);
      if (powerSearched && dragon && m.to_bp && !other.mz.some(c => inPlay(c) && value(c) >= dragon.attack)) {
        interrupted = true;
        return idle(IDLE.TO_BP);
      }
    }
    // Opponent information reaching a recorded combo is limited to the public board.
    if (plan && !retries && !interrupted) {
      const answer = plan(m, { bot, active: game.active, turn: game.turn, phase: game.phase, lp: game.lp,
        view: () => {
          const foe = { mz: other.mz.map(hidden), gy: other.gy };
          return bot ? [foe, mine] : [mine, foe];
        }, log: [] });
      if (answer) return answer;
    }

    if (m.type === M.SELECT_POSITION) {
      // Lonefire greift nur an, wenn auf leerem Gegnerfeld neben einem starken Monster jeder Punkt für den Sieg zählt.
      const push = canFight && !other.mz.some(Boolean) && mine.mz.some(c => inPlay(c) && c.position & P.ATTACK && c.attack >= 2000);
      const defend = style === 'Gigavise' && !push && [LONE, 'Nettles'].includes(name(m)) || [TREE, DUP, FISH, COPY, 'Dandylion', 'Cyber Valley'].includes(name(m)) || (!myTurn && !battle);
      if (defend && m.positions & P.FACEUP_DEFENSE) return { type: R.SELECT_POSITION, position: P.FACEUP_DEFENSE };
      if (m.positions & P.FACEUP_ATTACK) return { type: R.SELECT_POSITION, position: P.FACEUP_ATTACK };
    }
    if (m.type === M.SELECT_EFFECTYN && ![ROSE, SWAP].includes(name(m))) {
      source = name(m);
      return { type: R.SELECT_EFFECTYN, yes: !retries };
    }
    const foe = { mz: other.mz.map(hidden), st: other.st.map(hidden), field: hidden(other.field) };
    const field = mine.mz.filter(inPlay), enemy = foe.mz.filter(Boolean);
    let handNames, graveNames, outside;
    const hand = () => handNames ??= mine.hand.map(name);
    const gy = () => graveNames ??= mine.gy.map(name);
    const board = field.map(name);
    const back = foe.st.filter(Boolean).length + Number(!!foe.field);
    const ownBack = mine.st.filter(Boolean).length;
    const threats = enemy.length + back;
    const has = n => hand().includes(n);
    const on = n => board.includes(n);
    const grave = n => gy().includes(n);
    const count = (list, n) => list.filter(x => x === n).length;
    const left = n => count(cards, n) - count(outside ??= [...hand(), ...gy(), ...board, ...mine.banished.map(name)], n);
    const open = !enemy.length;
    const damage = field.reduce((n, c) => n + (c.position & P.ATTACK ? Math.max(0, c.attack) : 0), 0);
    // Turned face-down or to defense, but able to attack directly or beat the weakest enemy.
    const turnUp = c => canFight && c?.position & (P.FACEDOWN | P.DEFENSE) && c.attack >= 1000 && (open || c.attack > Math.min(...enemy.map(value)));
    // Ein Monster in Angriffsposition, das nichts schlägt und selbst geschlagen würde, geht in Verteidigung.
    const outclassed = c => c && inPlay(c) && c.position & P.ATTACK && enemy.length && c.attack <= Math.min(...enemy.map(value)) &&
      enemy.some(x => inPlay(x) && x.attack > c.attack);
    // Zwei Dupe Frogs sperren jeden Angriff. Auf dem Feld heißt Dupe Frog "Des Frog", die DEF verrät ihn.
    const frogLock = enemy.filter(c => inPlay(c) && [DUP, DES].includes(name(c)) && c.defense === 2000).length > 1;
    // Catastor zerstört jedes offene Monster, das nicht FINSTERNIS ist, auch ein stärkeres.
    const prey = style === 'Gigavise' && !frogLock ? enemy.filter(c => inPlay(c) && data(c).attribute !== 32).sort((a, b) => value(b) - value(a))[0] : null;
    const walls = style === 'Gigavise' && !frogLock ? enemy.filter(c => c.position & P.DEFENSE && value(c) < 3000).sort((a, b) => value(b) - value(a)) : [];
    const lethal = canFight && open && damage >= game.lp[1 - bot];
    // A replayed Blizzard revives another monster. An active Whirlwind can be replayed for free.
    const poorBounce = c => inPlay(c) && (name(c) === WHEEL ||
      name(c) === BLIZZARD && damage < game.lp[1 - bot] && field.some(x => x.position & P.ATTACK && x.attack > value(c)));
    const src = game.chain[solving - 1]?.label ?? source;
    const canUse = (n, max = 1) => used(n) < max;
    const opposingSpell = chain === 1 - bot && !game.chainEnded ? game.chain.at(-1)?.label : null;
    // Removing a resolving normal Spell/Trap won't negate it. A face-up
    // continuous card, equip or field spell can still be worth destroying.
    const usefulBack = c => c && opposingSpell !== 'Heavy Storm' &&
      (!inPlay(c) || name(c) !== opposingSpell || (data(c).type & 0xe0000));
    // Was eine Falle wegräumt, gegen das, was sie mich kostet: ATK der offenen Monster, verdeckte geschätzt, Spielmarken nichts.
    const worth = (list) => list.reduce((sum, c) => sum + (c.position & P.FACEDOWN ? 1500 : data(c).type & 0x4000 ? 0 : engines.has(name(c)) ? 1900 : Math.max(c.attack, 0)), 0);
    const incoming = enemy.reduce((sum, c) => sum + (inPlay(c) && c.position & P.ATTACK ? c.attack : 0), 0);
    const strong = (c) => c.attack >= 1900 || !!(c.type & 0x2040) || engines.has(table.name(c.code)); // 0x2040 = Fusion, Synchro
    const atRiskAfterSolemn = () => enemy.reduce((sum, c) =>
      sum + (inPlay(c) && c.position & P.ATTACK ? c.attack : 0), 0) >= Math.ceil(game.lp[bot] / 2);
    const protectFromStorm = () => {
      const covered = [...mine.st, mine.field].filter(c => c && name(c) !== 'Solemn Judgment');
      const wing = mine.mz.some(c => c && data(c).race === 512n && (c.attack < 2000 || field.length > 1));
      const live = covered.filter(c => name(c) !== 'Icarus Attack' || wing);
      const defense = live.some(c => ['Mirror Force', 'Dimensional Prison', 'Torrential Tribute',
        'Bottomless Trap Hole', 'Book of Moon', 'Icarus Attack', 'Royal Oppression'].includes(name(c)));
      if (atRiskAfterSolemn()) return defense;
      if (live.length < 2) return false;
      return defense || (field.length && live.length > back - 1);
    };
    const tributeValue = c => mine.mz[c.sequence]?.attack ?? 0;
    const cost = c => {
      const n = name(c);
      if ([DANDY, FORCE, TREE, FISH, 'Necro Gardna', 'Plaguespreader Zombie'].includes(n)) return 1;
      if ([VAYU, FORT, 'Jinzo'].includes(n)) return 3;
      if ([SUPER, LONE, SUB, SWAP, FF, 'Limiter Removal', KALUT, DAD].includes(n)) return 16;
      if (style === 'Gigavise') {
        if ([GIGA, TYT, 'Nettles', VALLEY].includes(n)) return 3; // im Friedhof weiter nutzbar oder entbehrlich
        if (n === COPY && has(SOLAR)) return 16;
      }
      return count(hand(), n) > 1 ? 4 : 7;
    };
    const safeName = c => c.controller !== bot && c.location & (L.MZONE | L.SZONE) ? '' : name(c);
    if (m.type === M.SELECT_IDLECMD) {
      attackTarget = attacking = battle = null;
      const end = () => m.to_ep ? idle(IDLE.TO_EP) : idle(IDLE.TO_BP);
      if (++acts > 32 || retries) return end();
      const offered = (list, n) => list.some(c => name(c) === n);
      const viable = n => offered(m.summons, n) || offered(m.special_summons, n);
      const available = n => offered(m.activates, n);
      const choices = [];
      function add(list, cmd, evaluate) {
        list.forEach((c, i) => {
          const n = name(c), score = evaluate(n, c);
          if (score > 0) choices.push({ score, n, response: idle(cmd, i) });
        });
      }
      const clear = back > ownBack;
      const power = field.some(c => c.attack >= 2000);
      const protection = foe.st.some(c => c?.position & P.FACEDOWN);
      const comp = field.length >= 3 && protection && back >= 2;
      const probe = canFight && protection && on(SHURA) && !on('Jinzo') &&
        field.some(c => c.position & P.ATTACK && (open || enemy.some(e => value(e) < c.attack)));
      const canBounce = canFight && on(BRIO) && available(BRIO) && threats && canUse(BRIO, 4);
      const readyFish = field.some(c => data(c).attribute === 2 && data(c).level <= 3);
      const supplies = hand().length > 0;
      const spentTuners = on(GOYO) && on(BRIO);
      const attackNow = lethal && m.to_bp;
      const pierce = canFight && on(SIROCCO) && on(BORA) && enemy.length === 1 &&
        (enemy[0].position & P.DEFENSE || value(enemy[0]) >= Math.max(...field.map(c => c.attack)));
      if (attackNow && !clear && !(canBounce && protection)) return idle(IDLE.TO_BP);
      // Spend the recovered cards on clearing the path before using Swap Frog.
      if (canBounce && style === 'Frog OTK' && threats > 1 && hand().length <= threats && available('Salvage')) {
        source = 'Salvage';
        return idle(IDLE.SELECT_ACTIVATE, m.activates.findIndex(c => name(c) === source));
      }
      // Super Solar Nutrient macht aus Copy Plant oder Nettles eine Lonefire Blossom.
      const solar = has(SOLAR) && left(LONE) > 0;
      // Mark of the Rose verbannt eine Pflanze. Die letzte Lonefire Blossom bleibt für Miracle Fertilizer liegen.
      const lastLonefire = has(FERT) && grave(LONE) && gy().filter(x => plants.includes(x)).length < 2;
      add(m.activates, IDLE.SELECT_ACTIVATE, (n, c) => {
        if (n === 'Heavy Storm') return clear ? 130 : 0;
        if (n === 'Giant Trunade') return back ? 129 : 0;
        if (n === 'Mystical Space Typhoon') return back ? 131 : 0;
        if (n === WHEEL) return 118;
        if (n === FF) return canFight ? 121 : 0;
        if (n === 'Limiter Removal') {
          if (!canFight || !m.to_bp || (protection && !on('Jinzo'))) return 0;
          const attackers = field.filter(x => x.position & P.ATTACK && x.attack > 0);
          const base = attackers.map(x => x.attack);
          const boost = attackers.map(x => x.attack * (data(x).race === 32n ? 2 : 1));
          const life = game.lp[1 - bot];
          return attackPlan(base, enemy).damage < life && attackPlan(boost, enemy).damage >= life ? 39 : 0;
        }
        if (n === GEAR && c.location === L.MZONE && on(FORT) && protection && canFight &&
            !on('Jinzo') && !lethal && canUse(GEAR, 2)) return 82;
        if (n === MARK && lastLonefire) return 0;
        if (n === 'Brain Control' || n === MARK) return !open && canFight ? 111 : 0;
        if (n === 'Lightning Vortex') return enemy.filter(inPlay).length >= 2 ? 110 : 0;
        if (n === 'Reinforcement of the Army') return 110;
        if (n === 'Foolish Burial') return 109;
        if (n === 'Mind Control' && !open && (field.some(c => data(c).type & 0x1000) || has(COPY))) return 91;
        if (n === 'One for One' && style === 'Gigavise') {
          if (has(DANDY) || solar && left(COPY) > 0 && hand().some(h => [GIGA, TYT, 'Nettles', 'Sangan', VALLEY].includes(h))) return 106;
          return field.length ? 0 : 47;
        }
        if (n === 'One for One') return (style === 'Frog OTK' && !on(SUB) && left(SUB) > 0 || has(DANDY)) ? 106 : 0;
        if (n === 'Allure of Darkness') return mine.hand.some(h => data(h).attribute === 32) ? 65 : 0;
        if (n === 'Pot of Avarice') return style === 'Frog OTK' && left(DES) === 0 ? 93 : 47;
        if (n === 'Moray of Greed') {
          if (has(DES) && hand().filter(h => [DES, DUP, TREE, 'Unifrog', 'Flip Flop Frog'].includes(h)).length >= 2) return 113;
          return !has(SUB) && !on(SUB) ? 73 : 0;
        }
        if (n === 'Salvage') return 75;
        if (n === 'Reckless Greed' && mine.deck >= 4 && myTurn) return 86;
        if (n === 'Gold Sarcophagus') return has(DDR) ? 103 : 48;
        if (n === DDR) return mine.banished.some(c => name(c) === LONE) ? 102 : 52;
        if (n === SOLAR) return field.some(c => data(c).type & 0x4000) || on(COPY) || on('Nettles') ? solar && !on(LONE) ? 104 : 94 : 0;
        if (n === 'Hidden Armory') {
          // Sie verbietet die Normalbeschwörung. Mit Lonefire aus Friedhof oder Verbannung stört das nicht.
          if (!has(SUPER) && !normalUsed && (has(FERT) && grave(LONE) || has(DDR) && mine.banished.some(x => name(x) === LONE))) return 107;
          if (has(SUPER)) return !has(MARK) && !viable(LONE) && !field.length ? 41 : 0;
          return !viable(LONE) && !(viable(GIGA) && on(GIGA)) ? 58 : 0;
        }
        if (n === SUPER) return on(GIGA) && !mine.st.some(x => inPlay(x) && name(x) === SUPER) ? 101 : 0;
        if (n === FERT) return !normalUsed && (grave(LONE) || grave(GIGA) || grave(TYT)) && !viable(LONE) && canUse(n, 2) ? 91 : 0;
        if (n === 'Overload Fusion') return canFight && !power && grave(CYBER) && mine.gy.filter(x => data(x).race === 32n).length >= 4 ? 61 : 0;
        if (n === 'Emergency Teleport') return field.length && canFight ? 60 : 0;
        if (n === LONE) return canUse(n, 4) ? 99 : 0;
        if (n === GIGA) return 98;
        if (n === POWER) return 97;
        if (n === BRUT) return back ? 87 : 0;
        if (n === VALLEY) return on('Fluff Token') && mine.deck > 2 && (BigInt(c.description ?? 0) & 0xfffffn) === 1n ? 90 : 0;
        if (n === BRIO && ![...enemy, ...foe.st, foe.field].some(x => x && !poorBounce(x))) return 0;
        if (n === BRIO && canBounce && style === 'Frog OTK' && hand().length >= threats) return 114;
        if (n === DAD || n === BRIO) return threats && canUse(n, 4) ? 95 : 0;
        if (n === GALE) return enemy.some(inPlay) ? 100 : 0;
        if (n === SIROCCO) return pierce ? 87 : 0;
        if (n === 'Dark End Dragon') return !open ? 96 : 0;
        if (n === 'Flip Flop Frog') return myTurn && game.phase === 256 && canUse(n) ? 49 : 0;
        if (n === VAYU && c.location === L.GRAVE) return 89;
        if (n === SUB) {
          if (open && canFight && damage + 900 >= game.lp[1 - bot] && left(SWAP) > 0) return 112;
          if (!canUse(SUB, 6)) return 0;
          // Blaster can pay Substitoad's cost, then revive again beside the level-one enabler.
          if (on(FISH) && left(DES) > 0 && (!on(DES) || spentTuners)) return 95;
          if (left(DES) === 0 && left(SWAP) > 0 && !on(SWAP) && !available(FISH) && canFight) return 50;
          if (left(DES) > 0 && field.some(x => name(x) !== SUB && name(x) !== FISH && x.attack < 1800)) return 94;
          if (field.length === 1 && !viable(SWAP) && !available(FISH)) return 53;
          if (canFight && !available(FISH) && !viable(SWAP) && left(DES) > 0) return 50;
          return 0;
        }
        if (n === FISH && c.location === L.GRAVE) return supplies && readyFish && canUse(FISH, 5) && (on(DES) && !spentTuners || has(DANDY) || on(SUB) && left(DES) > 0) ? 90 : 0;
        if (n === 'Plaguespreader Zombie' && c.location === L.GRAVE) return field.length && canUse(n) ? 57 : 0;
        if (n === 'Card Trooper') return mine.deck > 5 ? 87 : 0;
        if (n === 'Armory Arm') return field.length > 1 && canUse(n) ? 48 : 0;
        return 0;
      });
      add(m.summons, IDLE.SELECT_SUMMON, (n, c) => {
        if (n === VALLEY && style === 'Gigavise') return on('Fluff Token') ? 92 : 66; // offen, sonst greift ihr Schutz beim Angriff nicht
        if ((n === COPY || n === 'Nettles') && solar) return 99;
        if (n === SUB) return 108;
        if (n === LONE) return 100;
        if (n === GIGA && c.location === L.MZONE) return 105;
        if (n === GEAR) return 97;
        if (n === BLIZZARD && mine.gy.some(x => name(x).startsWith('Blackwing -') && data(x).level <= 4)) return 101;
        if (n === SIROCCO && !field.length || n === SHURA || n === 'Armageddon Knight') return 96;
        if (n === 'Black Salvo' && mine.gy.some(x => data(x).race === 32n && data(x).level === 4)) return 98;
        if (n === 'Caius the Shadow Monarch' && threats) return 93;
        if (n === SWAP) return 88;
        if (flips.includes(n) || n === VAYU || n === FORT || n === FORCE || n === DAD) return 0;
        if (data(c).level > 4 && (!field.some(x => x.attack < 1500) || data(c).level > 6)) return 0;
        if (n === FISH && (has(SWAP) || grave(FISH))) return 0;
        if (n === KALUT && on(SHURA)) return 0;
        if (n === 'Sangan' && !open && enemy.every(x => value(x) >= data(c).attack)) return 0;
        return data(c).attack >= 1000 ? 70 + data(c).attack / 200 : 0;
      });
      add(m.special_summons, IDLE.SELECT_SPECIAL_SUMMON, (n, c) => {
        if (n === CYBER) return 120;
        if (n === DAD) return 117;
        if (n === SWAP) return !on(SWAP) && (has(FISH) || has(SUB) || on(SUB)) ? 105 : 0;
        if (n === FORT) return !comp ? 85 : 0;
        if (n === GALE || n === BORA) return comp || (probe && damage + data(c).attack < game.lp[1 - bot]) ? 0 : 89;
        if (n === GOYO && on(FISH) && on(DES)) return 104;
        if (n === BRIO && on(FISH) && on(DES)) return 103;
        if (n === POWER && on(GIGA)) return 96;
        if (style === 'Blackwing' && canFight && (open || used(SIROCCO) || probe)) return 0;
        if (n === ROSE && threats > field.length + ownBack) return 101;
        if (n === ROSE || n === CHIMERA || n === 'Chimeratech Fortress Dragon') return 0;
        if (c.location !== L.EXTRA) return 45;
        if (style === 'Frog OTK' && (on(SUB) || on(DES))) return 0;
        if (on('Jinzo') && damage >= 4800) return 0;
        if (n === BRIO && threats && hand().length) return 84;
        if (n === GOYO) return 82;
        if (style === 'Gigavise') {
          if (n === WURM && threats > 2) return 88;
          if (n === CATASTOR && canFight && prey && value(prey) >= 2500) return 86;
          if (n === RDA && canFight && walls.length && field.length < 4) return 85; // zerstört in der End Phase eigene Monster ohne Angriff
          if (n === THOUGHT && canFight && !frogLock && game.lp[bot] <= 4000 && enemy.some(x => value(x) < 2700)) return 84;
        }
        if (n === BRUT && (enemy.some(x => value(x) >= 2500) || back && has(GIGA))) return 82;
        if (n === 'Blackwing Armor Master' || n === STARDUST) return 81;
        return data(c).attack >= 2000 ? 50 + data(c).attack / 200 : 0;
      });
      add(m.monster_sets, IDLE.SELECT_MONSTER_SET, (n, c) => style === 'Gigavise' && !mine.mz.some(Boolean) && [DANDY, COPY].includes(n) ? n === DANDY ? 45 : 42 : flips.includes(n) || n === 'Sangan' || n === VALLEY && style !== 'Gigavise' ? 65 :
        field.length < 2 && !noWall.has(n) && data(c).level <= 4 && (data(c).attack < 1000 || !open && enemy.every(x => value(x) >= data(c).attack)) ? 20 : 0);
      add(m.pos_changes, IDLE.SELECT_POS_CHANGE, (n, c) => mine.mz[c.sequence]?.position & P.FACEDOWN && (flips.includes(n) || n === 'Flip Flop Frog' && !open) ? 115 : turnUp(mine.mz[c.sequence]) ? 40 : outclassed(mine.mz[c.sequence]) ? 20 : 0);
      if (ownBack < 3 && !on('Jinzo') && !(grave(TREE) && !field.length)) {
        add(m.spell_sets, IDLE.SELECT_SPELL_SET, (n, c) => data(c).type & 4 ? 36 : spells.has(n) ? 30 : 0);
      }
      const best = choices.sort((a, b) => b.score - a.score)[0];
      if (!best) return m.to_bp && field.some(c => c.attack > 0) ? idle(IDLE.TO_BP) : end();
      source = best.n; fusionPicks = []; uses.set(source, used(source) + 1);
      return best.response;
    }

    if (m.type === M.SELECT_BATTLECMD) {
      battle = attacking = attackTarget = null;
      if (used('Limiter Removal') && enemy.length && !retries) {
        const hits = m.attacks.map(c => mine.mz[c.sequence]?.attack ?? 0);
        const plan = attackPlan(hits, enemy);
        if (plan.attacker != null) {
          attacking = hits[plan.attacker];
          attackTarget = foe.mz.indexOf(enemy[plan.target]);
          return attack(BATTLE.SELECT_BATTLE, plan.attacker);
        }
      }
      const weakest = Math.min(...enemy.map(value));
      const aim = c => name(c) === CATASTOR ? prey : name(c) === RDA ? walls[0] : null;
      const next = m.attacks.map((c, i) => ({ i, c, atk: mine.mz[c.sequence]?.attack ?? 0 }))
        .filter(({ c, atk }) => atk > 0 && (c.can_direct || atk > weakest ||
          has(KALUT) && name(c).startsWith('Blackwing') && atk + 1400 > weakest || aim(c)))
        .sort((a, b) => !!aim(b.c) - !!aim(a.c) || a.atk - b.atk)[0];
      if (!next || retries) return attack(m.to_m2 ? BATTLE.TO_M2 : BATTLE.TO_EP);
      attacking = next.atk;
      if (aim(next.c)) attackTarget = foe.mz.indexOf(aim(next.c));
      return attack(BATTLE.SELECT_BATTLE, next.i);
    }
    if (m.type === M.SELECT_CHAIN) {
      const rate = c => {
        const n = name(c);
        if (n === RETURNER) return 100;
        // Don't answer our own effect, except with a trigger of the same moment (Dupe Frog after Dandylion).
        // spe_count 127 marks a trigger window. A small number only counts quick answers, which would negate our own cards.
        if (chain === bot && m.spe_count !== 127) return 0;
        if (n === ROSE) return threats > field.length + ownBack ? 8 : 0;
        // Tytannial opfert sich nicht selbst, um eine Kleinigkeit zu annullieren.
        if (n === TYT && !field.some(x => name(x) !== TYT && data(x).race === data(c).race) &&
            ['Mystical Space Typhoon', 'Book of Moon', GALE].includes(game.chain.at(-1)?.label)) return 0;
        // Don't tribute our only X-Saber for a random discard in the priority window.
        if (n === 'XX-Saber Gottoms' && !board.some(x => x !== n && x.includes('X-Saber'))) return 0;
        if (n === GEAR || n === 'Armory Arm' || n === 'Cyber Valley' && myTurn) return 0;
        if (c.ignition) {
          // Effects from the hand or Graveyard can wait for the menu, where all options are compared.
          if (c.location !== L.MZONE) return 0;
          // Use a removal effect before a set card can answer the summon. Frog OTK first refills its hand with Salvage.
          if (unknownTrap() && n === GALE && enemy.some(inPlay)) return 8;
          if (unknownTrap() && n === BRIO && mine.hand.length > (style === 'Frog OTK' ? threats : 0) && canUse(BRIO, 4) &&
              [...enemy, ...foe.st, foe.field].some(x => x && !poorBounce(x))) return 8;
        }
        if (n === COPY) return 0; // die geänderte Stufe würde Power Tool Dragon verhindern
        if (n === LONE && myTurn && chain == null && canUse(n, 4)) return 8;
        if (n === SUB && left(DES) > 0 && !lethal && myTurn && chain == null && field.some(x => name(x) !== SUB && name(x) !== FISH && x.attack < 1800) && canUse(SUB, 6)) return 8;
        if (n === DAD && myTurn && chain == null && threats) return 8;
        if (n === 'Torrential Tribute') {
          const gain = worth(enemy) - worth(mine.mz.filter(Boolean));
          return gain >= 1500 || gain > 0 && (enemy.length > field.length + 1 || incoming >= game.lp[bot]) ? 7 : 0;
        }
        if (n === 'Solemn Judgment' || n === 'Seven Tools of the Bandit') {
          if (['Legacy of Yata-Garasu', 'Gold Sarcophagus', 'Reckless Greed'].includes(opposingSpell)) return 0;
          if (n === 'Solemn Judgment' && opposingSpell === 'Heavy Storm' && !protectFromStorm()) return 0;
          // Whirlwind itself doesn't remove a threat. Keep Judgment for the summon under pressure.
          if (n === 'Solemn Judgment' && opposingSpell === 'Black Whirlwind' && atRiskAfterSolemn()) return 0;
          // Die Hälfte der LP für eine Beschwörung nur, wenn das Monster stark ist oder ein Deck darauf aufbaut.
          if (n === 'Solemn Judgment' && chain == null && summoning && !strong(data(summoning))) return 0;
          return !myTurn || chain === 1 - bot ? 6 : 0;
        }
        if (n === 'Icarus Attack') {
          const useful = enemy.length + foe.st.filter(usefulBack).length + Number(!!usefulBack(foe.field));
          return useful >= 2 && (chain === 1 - bot || battle) ? 8 : 0;
        }
        if (n === 'Royal Oppression') return !myTurn ? 4 : 0;
        if (n === 'Raigeki Break') {
          const target = enemy.length || foe.st.some(usefulBack) || usefulBack(foe.field);
          return target && !myTurn && (battle || chain === 1 - bot) ? 3 : 0;
        }
        if (n === 'Book of Moon') return !myTurn && battle ? 3 : 0;
        if (n === KALUT && battle) {
          const own = mine.mz[(myTurn ? battle.card : battle.target)?.sequence];
          const target = foe.mz[(myTurn ? battle.target : battle.card)?.sequence];
          if (!own || !(own.position & P.ATTACK)) return 0;
          const diff = own.attack - (target ? value(target) : 0);
          if (target && diff <= 0 && diff + 1400 * count(hand(), KALUT) > 0) return 8;
          return myTurn && diff < game.lp[1 - bot] && diff + 1400 >= game.lp[1 - bot] ? 8 : 0;
        }
        if (n === 'Mirror Force' && incoming < Math.min(1000, game.lp[bot])) return 0;
        if (n === 'Mirror Force' || n === 'Dimensional Prison' || n === 'Bottomless Trap Hole') return 9;
        if (n === 'Call of the Haunted') return (myTurn && game.phase === 4 || battle && !myTurn) && mine.gy.some(x => data(x).attack > 1500) ? 4 : 0;
        if (n === 'Legacy of Yata-Garasu') return mine.deck >= 3 ? 2 : 0;
        if (n === 'Scapegoat') return !myTurn && (battle || game.phase === 512) ? 2 : 0;
        if (n === 'Mystical Space Typhoon') return !myTurn && game.phase === 512 && back ? 2 : 0;
        if (n === 'Limiter Removal' && battle && myTurn && (game.phase & 96)) {
          const own = mine.mz[battle.card.sequence], target = battle.target && foe.mz[battle.target.sequence];
          if (!own || data(own).race !== 32n || target && !(target.position & P.FACEUP_ATTACK)) return 0;
          const needed = game.lp[1 - bot] + (target?.attack ?? 0);
          return own.attack < needed && own.attack * 2 >= needed ? 8 : 0;
        }
        if (n === 'Limiter Removal') return 0;
        if (n === 'Reckless Greed') {
          const losingTrap = opposingSpell === 'Heavy Storm' && mine.hand.length <= 2;
          return mine.deck >= 4 && (losingTrap || myTurn && game.phase === 4) ? 2 : 0;
        }
        if (n === 'Emergency Teleport') return 0;
        if ([SUB, SWAP, LONE, GIGA, DAD, BRIO, GALE, FISH, SIROCCO, VAYU].includes(n)) return 0;
        return 1;
      };
      const next = rank(m.selects, rate)[0];
      if (m.forced || next?.score > 0 && !retries) {
        source = name(m.selects[next.i]);
        uses.set(source, used(source) + 1);
        return { type: R.SELECT_CHAIN, index: next.i };
      }
      return { type: R.SELECT_CHAIN, index: null };
    }
    if (m.type === M.SELECT_EFFECTYN) {
      source = name(m);
      const yes = source === ROSE ? threats > field.length + ownBack
        : !on(SUB) || left(TREE) > 0;
      return { type: R.SELECT_EFFECTYN, yes };
    }
    if (m.type === M.SELECT_YESNO) {
      return { type: R.SELECT_YESNO, yes: src === flips[0] ? threats > 0 : !retries };
    }
    // Gigaplant wartet auf einen Empfänger: Copy Plant für Power Tool Dragon, danach Nettles für einen Synchro der Stufe 8.
    const extra = n => mine.extra.some(c => name(c) === n);
    const superviseUp = () => mine.st.some(c => inPlay(c) && name(c) === SUPER);
    const secure = (!canFight || enemy.length) && superviseUp();
    const tuner = !on(GIGA) ? null : left(COPY) > 0 && !on(COPY) && extra(POWER) ? COPY
      : secure && left('Nettles') > 0 && !on('Nettles') && (extra(STARDUST) || extra(BRUT)) ? 'Nettles' : null;
    if (m.type === M.SELECT_SUM) return payment(m, cost);
    if (m.type === M.SELECT_TRIBUTE) {
      return { type: R.SELECT_TRIBUTE, indicies: rank(m.selects, c => -tributeValue(c)).slice(0, Math.max(1, m.min)).map(x => x.i) };
    }
    if (m.type === M.SELECT_UNSELECT_CARD) {
      const cards = m.select_cards;
      const stop = { type: R.SELECT_UNSELECT_CARD, index: null };
      if (src === SUB || src === LONE || src === SWAP || src === 'Icarus Attack') {
        const prefer = src === SUB && canFight && open && damage + 900 >= game.lp[1 - bot] ? [SUB] : src === SUB ? ['Fluff Token', 'Sheep Token', SWAP, TREE, DUP, FISH, SUB] :
          src === LONE ? [!(tuner === 'Nettles' && threats > 2 && extra(WURM)) && 'Fluff Token', !tuner && on(GIGA) && superviseUp() && GIGA, LONE] :
          src === SWAP ? [FISH, TREE, DES, DUP] : [];
        if (m.can_finish) return stop;
        if (cards.length) return { type: R.SELECT_UNSELECT_CARD, index: rank(cards, c =>
          priority(name(c), prefer) * 10000 - (c.location === L.MZONE ? tributeValue(c) : cost(c)))[0].i };
      }
      if (src === FF || src === 'Overload Fusion') {
        const option = rank(cards, c => priority(name(c), [!fusionPicks?.includes(CYBER) && CYBER, 'Jinzo', RETURNER]))[0];
        if (m.can_finish && (src === FF && !option?.score || !cards.length)) return stop;
        if (option) {
          fusionPicks?.push(name(cards[option.i]));
          return { type: R.SELECT_UNSELECT_CARD, index: option.i };
        }
      }
      if (m.can_finish || !cards.length) return stop;
      const best = rank(cards, c => priority(safeName(c), [FISH, DES, COPY, GIGA, BLIZZARD, GALE, VAYU, BORA, SHURA]) || -tributeValue(c))[0];
      return { type: R.SELECT_UNSELECT_CARD, index: best.i };
    }
    if (m.type !== M.SELECT_CARD) return undefined;
    let amount = Math.max(1, m.min);
    const all = loc => m.selects.every(c => c.controller === bot && c.location === loc);
    let order = [];
    if (src === FF && all(L.DECK)) amount = Math.min(m.max, Math.max(amount, m.selects.filter(c => ['Jinzo', RETURNER].includes(name(c))).length));
    if (src === 'Overload Fusion' && all(L.GRAVE)) amount = Math.min(m.max, m.selects.length);
    if (src === WURM) amount = Math.min(m.max, threats);
    if (src === 'Card Trooper') amount = Math.min(3, m.max);
    if (src === SIROCCO) order = [BORA, SHURA, SIROCCO];
    if (src === WHEEL) order = [!has(BORA) && BORA, !has(GALE) && GALE, KALUT, BLIZZARD, VAYU];
    if (src === SHURA) order = [VAYU, GALE, KALUT];
    if (src === BLIZZARD) order = [SHURA, BORA, KALUT];
    if (src === 'Trap Dustshoot' && m.selects.every(c => c.controller !== bot && c.location === L.HAND)) {
      // Only the choices that Dustshoot explicitly reveals may be evaluated.
      const pick = rank(m.selects, c => priority(name(c), [LONE, SUB, GEAR, SWAP, SHURA, DAD, KALUT]) * 4000 + data(c).attack)[0];
      if (pick) return { type: R.SELECT_CARD, indicies: [pick.i] };
    }
    if (src === GEAR) order = has(FORT) || grave(FORT) ? [FORCE, FORT] : [FORT, FORCE];
    if (src === 'Armageddon Knight' || src === 'Dark Grepher') order = [grave('Jinzo') && RETURNER, has(RETURNER) && 'Jinzo', 'Plaguespreader Zombie', 'Necro Gardna', 'Jinzo'];
    if (src === 'Reinforcement of the Army') order = ['Armageddon Knight', 'Dark Grepher'];
    if (src === 'Gold Sarcophagus') order = style === 'Gigavise' ? [!has(LONE) && left(LONE) > 1 && LONE, !has(SUPER) && SUPER, 'Miracle Fertilizer'] : [FF, 'Limiter Removal', 'Heavy Storm'];
    if (src === 'Foolish Burial') order = style === 'Gigavise' ? [has('Miracle Fertilizer') && left(LONE) > 1 && LONE, DANDY, LONE] : [(has(SUB) || on(SUB)) && !grave(FISH) && !(has(SWAP) && has(FISH)) && FISH, DANDY, TREE, FISH];
    if (src === 'One for One') order = style === 'Gigavise' ? [(has(SOLAR) && left(LONE) > 0 || on(LONE) || on(GIGA)) && COPY, VALLEY, COPY] : [SUB, COPY, FISH, 'Cyber Valley'];
    if (src === 'Hidden Armory' || src === POWER) {
      // Hidden Armory nimmt ein eben abgeworfenes Supervise. Power Tool Dragon zeigt nach Supervise Mark of the Rose, wenn es etwas zu holen gibt.
      const milled = mine.gy.length && name(mine.gy.at(-1)) === SUPER;
      const steal = enemy.some(inPlay) && !has(MARK) && mine.gy.some(c => plants.includes(name(c)));
      order = [src === 'Hidden Armory' && has(SUPER) && !milled && MARK, SUPER, src === POWER && !steal && DDR, MARK, DDR];
    }
    if (src === SOLAR) order = all(L.MZONE) ? ['Fluff Token', COPY, 'Nettles'] : ['Fluff Token', LONE, GIGA, DANDY];
    if (src === GIGA || src === DDR || src === 'Miracle Fertilizer' || src === 'Sangan') order = [(src !== 'Sangan' || left(LONE) > 1) && LONE, GIGA, COPY, DANDY];
    if (src === FERT) order = [LONE, has(SUPER) && GIGA, TYT, GIGA, COPY, DANDY];
    if (src === MARK && all(L.GRAVE) && has(FERT)) order = ['Nettles', DANDY, COPY, GIGA, TYT];
    if (src === SUPER) order = [GIGA];
    if (src === VALLEY) order = ['Fluff Token'];
    if (src === LONE) order = all(L.MZONE) ? ['Fluff Token', LONE] :
      [on(GIGA) && (tuner ?? COPY), (has(SUPER) || mine.st.some(c => inPlay(c) && name(c) === SUPER)) && GIGA, TYT, GIGA];
    if (src === SWAP) order = [TREE, !has(SUB) && !on(SUB) && has('Salvage') && SUB, DUP, 'Flip Flop Frog'];
    if (src === SUB) {
      // If the last tribute cannot finish the game, prefer a defensive searcher
      // over a second Des Frog with zero DEF against an unknown trap.
      const cover = canFight && !on(SUB) && on(DES) && !on(FISH) && !grave(FISH) &&
        damage + 1900 < game.lp[1 - bot] && unknownTrap();
      order = all(L.MZONE) ? ['Fluff Token', 'Sheep Token', SWAP, TREE, DUP, FISH, SUB] :
        [!on(SUB) && on(GOYO) && SWAP, cover && DUP, DES, SWAP, DUP];
    }
    if (src === 'Salvage' || src === DUP) order = [SUB, SWAP, FISH, DUP];
    if (src === FF || src === 'Overload Fusion') order = [CHIMERA, CYBER, 'Jinzo', RETURNER, FORCE, FORT];
    if (src === 'Black Salvo') order = [flips[1], GEAR];
    if (src === 'Super-Nimble Mega Hamster') order = [flips[0]];
    const selected = rank(m.selects, c => {
      if (c.controller !== bot) {
        if (c.location === L.MZONE) {
          if (attacking != null && chain == null && attackTarget === c.sequence) return 100000;
          const card = foe.mz[c.sequence];
          if (src === BRIO && attacking == null && poorBounce(card)) return 1;
          const v = card ? value(card) : 0;
          return attacking != null && chain == null && v >= attacking ? -v : 5000 + v;
        }
        if (c.location === L.SZONE) {
          const spell = c.sequence === 5 ? foe.field : foe.st[c.sequence];
          if (src === BRIO && poorBounce(spell)) return 1;
          if ((src === 'Raigeki Break' || src === 'Icarus Attack') && !usefulBack(spell)) return -100;
          return 6000;
        }
        return 0;
      }
      const n = name(c);
      if (c.location === L.HAND) {
        if (src === SWAP) return 100 * priority(n, [FISH, TREE, DES, DUP]) - cost(c);
        if (src === 'Moray of Greed') return priority(n, [DES, DUP, TREE, 'Unifrog', 'Flip Flop Frog', FISH]);
        if (src === GIGA) return 10 * priority(n, [LONE, COPY]);
        return -cost(c);
      }
      if (src === RETURNER && c.location === L.GRAVE) return targets.has(c.sequence) ? -100 : 100;
      if (src === SWAP && c.location === L.MZONE) return -100;
      if (src === 'Armory Arm' && c.location === L.MZONE) return 10000 + tributeValue(c);
      if ((src === 'Icarus Attack' || src === TYT) && all(L.MZONE)) return -tributeValue(c);
      if (src === 'Pot of Avarice') return n === DES ? 90 : cost(c);
      if (src === DAD && c.location === L.GRAVE) return n === VAYU || n === 'Plaguespreader Zombie' ? -10 : 1;
      if (src === 'Call of the Haunted') return data(c).attack;
      return priority(n, order) * 100 + (c.location === L.GRAVE ? 1 : 0);
    }).slice(0, amount).map(x => x.i);
    if (src === RETURNER) for (const i of selected) targets.add(m.selects[i].sequence);
    return { type: R.SELECT_CARD, indicies: selected.sort((a, b) => a - b) };
  }
  return { observe, choose };
}

