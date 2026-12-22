// Bekannte Combo-Muster als Daten (data/combos/patterns.json) und Rückwärtsplanung: Welche Voraussetzung einer Auszahlung ist
// erfüllt, welche fehlt, welche Aktion bringt eine fehlende näher? Ein Muster führt nie selbst eine Aktion aus. Es liefert
// (1) Combo-Wert = Bereitschaft der Muster, deren Auszahlung verfügbar ist, für die Bewertung (evaluate.js),
// (2) fehlende Voraussetzungen und geschützte Ressourcen für Suche und Erklärung (search.js, index.js).
// Schema eines Musters: { id, name, decks: [deck|'*'], ziel, wert, auszahlung: { karte, in: [zonen] } | { extraSynchro: true },
//   braucht: [{ id, in: zone, passt?: Filter, mindestens | genau | hoechstens | stufenSumme }], ergebnis, unterbrechungen, alternativen, tests }
// Zonen: hand, gy, banished, feldOffen, deckBekannt, eigeneZauberFallen (Anzahl), normalbeschwoerung (0/1).
// Filter: monster, attribut (DARK, WATER, ...), rasse (MACHINE, PLANT, ...), namePrefix, nichtName, stufeMax, empfaenger, keinEmpfaenger.
const ATTR = { EARTH: 0x1, WATER: 0x2, FIRE: 0x4, WIND: 0x8, LIGHT: 0x10, DARK: 0x20, DIVINE: 0x40 };
const RACE = { WARRIOR: 0x1n, SPELLCASTER: 0x2n, FAIRY: 0x4n, FIEND: 0x8n, ZOMBIE: 0x10n, MACHINE: 0x20n, AQUA: 0x40n, PYRO: 0x80n, ROCK: 0x100n, WINGEDBEAST: 0x200n, PLANT: 0x400n, INSECT: 0x800n, DRAGON: 0x2000n };
const TYPE_MONSTER = 1; const TYPE_TUNER = 0x1000; const TYPE_SYNCHRO = 0x2000;

export function loadPatterns(json, deck) {
  return json.muster.filter((p) => p.decks.includes('*') || !deck || p.decks.includes(deck));
}

/** Filter -> Prädikat über Passcodes. */
function matcher(f = {}, table) {
  return (code) => {
    const d = table.data.get(code); const name = table.name(code);
    if (!d) return false;
    if (f.monster && !(d.type & TYPE_MONSTER)) return false;
    if (f.attribut && !(d.attribute & ATTR[f.attribut])) return false;
    if (f.rasse && !(d.race & RACE[f.rasse])) return false;
    if (f.namePrefix && !name.startsWith(f.namePrefix)) return false;
    if (f.nichtName && name === f.nichtName) return false;
    if (f.stufeMax != null && d.level > f.stufeMax) return false;
    if (f.empfaenger && !(d.type & TYPE_TUNER)) return false;
    if (f.keinEmpfaenger && d.type & TYPE_TUNER) return false;
    return true;
  };
}

/**
 * Eigene Lage als Mengen von Passcodes, nur aus dem Wissen des Bots: eigene Seite (volle Sicht) und eigene Decklist minus alles,
 * was außerhalb des Decks liegt. view = Ansicht (echt oder Probewelt), own = Spielerindex, mainDeck/extraDeck = eigene Listen.
 * normalSummon: true/false/null (null = unbekannt, zählt als nicht frei).
 */
export function ownState(view, own, { mainDeck = [], normalSummon = null } = {}) {
  const v = view[own];
  const codes = (l) => l.filter(Boolean).map((c) => c.code);
  const outside = [...codes(v.hand), ...codes(v.mz), ...codes(v.st), ...codes([v.field]), ...codes(v.gy), ...codes(v.banished)];
  const deck = [...mainDeck];
  for (const c of outside) { const i = deck.indexOf(c); if (i >= 0) deck.splice(i, 1); }
  const up = (c) => c && !(c.position & 0xa); // 0x2|0x8 = verdeckt
  return {
    hand: codes(v.hand), gy: codes(v.gy), banished: codes(v.banished), feldOffen: v.mz.filter(up).map((c) => c.code),
    deckBekannt: deck, extra: codes(v.extra), eigeneZauberFallen: v.st.filter(Boolean).length + (v.field ? 1 : 0),
    normalbeschwoerung: normalSummon ? 1 : 0, stOpen: [...v.st, v.field].filter(up).map((c) => c.code)
  };
}

/** Wie weit ist eine Voraussetzung erfüllt (0..1)? have/need = Zahlen für die Erklärung. */
function need(req, s, table) {
  const pool = s[req.in];
  if (typeof pool === 'number') {
    if (req.hoechstens != null) return { sat: pool <= req.hoechstens ? 1 : 0, have: pool, want: `≤ ${req.hoechstens}` };
    return { sat: Math.min(1, pool / (req.mindestens ?? 1)), have: pool, want: `≥ ${req.mindestens ?? 1}` };
  }
  const ok = matcher(req.passt, table);
  const hits = pool.filter(ok);
  if (req.stufenSumme != null) {
    const sum = hits.reduce((t, c) => t + (table.data.get(c)?.level ?? 0), 0);
    return { sat: Math.min(1, sum / req.stufenSumme), have: sum, want: `Stufen ≥ ${req.stufenSumme}`, cards: hits };
  }
  const n = hits.length;
  if (req.genau != null) return { sat: n > req.genau ? 0 : n / req.genau, have: n, want: `= ${req.genau}`, cards: hits, over: n > req.genau };
  if (req.hoechstens != null) return { sat: n <= req.hoechstens ? 1 : 0, have: n, want: `≤ ${req.hoechstens}`, cards: hits };
  return { sat: Math.min(1, n / (req.mindestens ?? 1)), have: n, want: `≥ ${req.mindestens ?? 1}`, cards: hits };
}

/** Ist die Auszahlung verfügbar (Karte in einer der Zonen bzw. Synchro im Extra Deck)? */
function payoffReady(p, s, table) {
  if (p.auszahlung.extraSynchro) return s.extra.some((c) => table.data.get(c)?.type & TYPE_SYNCHRO);
  const zones = p.auszahlung.in.map((z) => (z === 'feldOffen' ? [...s.feldOffen, ...s.stOpen] : s[z] ?? []));
  return zones.some((list) => list.some((c) => table.name(c) === p.auszahlung.karte));
}

/** Analyse aller Muster in einer Lage: Bereitschaft, fehlende Voraussetzungen, Karten, die Voraussetzungen tragen. */
export function analyze(patterns, s, table) {
  return patterns.map((p) => {
    const active = payoffReady(p, s, table);
    const reqs = p.braucht.map((r) => ({ id: r.id, in: r.in, ...need(r, s, table) }));
    const readiness = reqs.reduce((t, r) => t * r.sat, 1);
    return { id: p.id, name: p.name, ziel: p.ziel, wert: p.wert, active, readiness, missing: reqs.filter((r) => r.sat < 1), reqs };
  });
}

/** Combo-Wert: Summe wert × Bereitschaft über aktive Muster (Skala: Karten). Fertig bereite Muster zählen voll. */
export const comboValue = (analysis) => analysis.reduce((t, a) => t + (a.active ? a.wert * a.readiness : 0), 0);

/**
 * Karten, die eine Voraussetzung eines aktiven Musters tragen (Friedhof, Hand): für die Bewertung „schützen“ und damit sie nicht
 * zusätzlich als Friedhofsoption zählen (keine Doppelbewertung).
 */
export const protectedCards = (analysis) => new Set(analysis.filter((a) => a.active).flatMap((a) => a.reqs.flatMap((r) => r.cards ?? [])));

/**
 * Rückwärtsplanung für eine Aktion: Vergleich der Analysen vorher/nachher. Liefert, welche fehlenden Voraussetzungen die Aktion
 * erfüllt oder näher bringt (progress), welche sie verschlechtert (damage) und welche Muster sie fertig macht.
 */
export function backward(before, after) {
  const progress = []; const damage = []; const completes = [];
  after.forEach((a, i) => {
    const b = before[i];
    if (!b.active && !a.active) return;
    a.reqs.forEach((r, k) => {
      const d = r.sat - b.reqs[k].sat;
      if (d > 1e-9) progress.push({ muster: a.id, voraussetzung: r.id, von: b.reqs[k].have, auf: r.have });
      if (d < -1e-9) damage.push({ muster: a.id, voraussetzung: r.id, von: b.reqs[k].have, auf: r.have });
    });
    if (a.active && a.readiness >= 1 && b.readiness < 1) completes.push(a.id);
  });
  return { progress, damage, completes };
}
