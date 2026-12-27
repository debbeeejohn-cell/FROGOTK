// Bot Duel, Leuchteffekte mit Effekseer (vendor/effekseer, WebGL): welcher Effekt zu welchem Schritt passt (effectFor, ohne DOM) und
// ein Abspieler auf einer eigenen Leinwand über dem Feld (createEffects). Die Effekte liegen in assets/effects (CC-0).
// Reines Beiwerk: fehlt WebGL oder eine Datei, laufen die Animationen in js/duel-fx.js ohne Leuchteffekte weiter.

/**
 * Rezepte: file (assets/effects), unit = Durchmesser des Effekts in seinen eigenen Einheiten, size = gewünschter Durchmesser in
 * Kartenhöhen, start = so viele Bilder überspringen (Vorlauf, greller Anfangsblitz), end = letztes Bild, speed = Tempo.
 */
export const EFFECTS = {
  fire: { file: 'AndrewFM01/fire.efk', unit: 10, size: 2.4, start: 0, end: 60, speed: 0.8 },
  water: { file: 'NextSoft01/MagicWater.efk', unit: 11, size: 2, start: 25, end: 130, speed: 1.6 },
  wind: { file: 'NextSoft01/MagicTornade.efk', unit: 11, size: 2.2, start: 14, end: 110, speed: 1.4 },
  earth: { file: 'Pierre01/HolySandstorm.efk', unit: 24, size: 1.5, start: 92, end: 170, speed: 1.3 },
  light: { file: 'Pierre02/Benediction.efk', unit: 14, size: 0.9, start: 34, end: 120, speed: 1.3 },
  dark: { file: 'Pierre02/BloodLance.efk', unit: 14, size: 1.8, start: 8, end: 60, speed: 1 },
  thunder: { file: 'NextSoft01/MagicThunder.efk', unit: 9, size: 1.6, start: 0, end: 60, speed: 1 },
  feathers: { file: 'Pierre02/FeatherBomb.efk', unit: 20, size: 1.5, start: 8, end: 110, speed: 1.3 },
  slash: { file: 'NextSoft01/Sword2.efk', unit: 6, size: 1.8, start: 8, end: 60, speed: 1 },
  spell: { file: 'Pierre02/CosmicMist.efk', unit: 14, size: 0.9, start: 45, end: 125, speed: 1 },
  trap: { file: 'Pierre01/LightningStrike.efk', unit: 26, size: 0.8, start: 50, end: 110, speed: 0.8 },
  summon: { file: 'Tktk03/Light.efk', unit: 9, size: 1.8, start: 66, end: 200, speed: 1.6 },
  synchro: { file: 'NextSoft01/MagicHeal2.efk', unit: 10, size: 2.4, start: 40, end: 160, speed: 1.4 },
  destroy: { file: 'Tktk03/ToonHit.efk', unit: 9, size: 1.7, start: 12, end: 70, speed: 1 },
  damage: { file: 'AndrewFM01/hit_eff.efk', unit: 7, size: 1.6, start: 0, end: 40, speed: 0.6 }
};

// Karten, deren Name ein eigenes Bild verlangt; alle anderen richten sich nach Kartenart, Typ und Eigenschaft.
const BY_CARD = {
  'Heavy Storm': 'wind', 'Giant Trunade': 'wind', 'Mystical Space Typhoon': 'wind', 'Dust Tornado': 'wind',
  'Icarus Attack': 'feathers', 'Black Whirlwind': 'feathers',
  'Torrential Tribute': 'water', Salvage: 'water', 'Moray of Greed': 'water',
  'Lightning Vortex': 'thunder', 'Raigeki Break': 'thunder',
  'Mirror Force': 'light', 'Starlight Road': 'light', 'Solemn Judgment': 'light',
  Fissure: 'earth', 'Bottomless Trap Hole': 'dark', 'Allure of Darkness': 'dark', 'Deck Devastation Virus': 'dark'
};
const BY_RACE = { 'Winged Beast': 'feathers', Thunder: 'thunder', Warrior: 'slash', 'Beast-Warrior': 'slash' };
const BY_ATTRIBUTE = { FIRE: 'fire', WATER: 'water', WIND: 'wind', EARTH: 'earth', LIGHT: 'light', DARK: 'dark' };
const monster = (info) => BY_RACE[info.race] ?? BY_ATTRIBUTE[info.attribute] ?? null;

/** Name des Effekts zu einem Animationsschritt (animationSteps) oder null. info: Kartendaten { name, type, race, attribute } der handelnden Karte. */
export function effectFor(step, info = {}) {
  switch (step.kind) {
    case 'attack': return monster(info) ?? 'slash';
    case 'chain':
      if (BY_CARD[info.name]) return BY_CARD[info.name];
      if (/Spell/.test(info.type)) return 'spell';
      return /Trap/.test(info.type) ? 'trap' : monster(info);
    case 'show': return /Synchro|Fusion/.test(info.type) ? 'synchro' : 'summon';
    case 'fly': return step.destroyed ? 'destroy' : null;
    case 'lp': return step.change === 'damage' ? 'damage' : null;
    default: return null;
  }
}

const PITCH = 40 * Math.PI / 180; // Blick von schräg oben, passend zum gekippten Feld: Ringe am Boden liegen flach
const PX = 40; // Pixel je Welteinheit

/** Abspieler auf einer Leinwand. Die Laufzeit (1,6 MB) lädt erst preload(); play() vor dem Laden oder ohne WebGL tut nichts. */
export function createEffects(canvas, base = new URL('../', import.meta.url)) {
  const url = (path) => new URL(path, base).href;
  const loaded = new Map(); // Name → fertig geladener Effekt
  const active = new Set(); // { handle, speed, left: Bilder bis zum Ende }
  let context = null; let gl = null; let ready = null;
  let looping = false; let last = 0; let slow = 0;

  async function load() {
    gl = canvas.getContext('webgl2', { alpha: false }) ?? canvas.getContext('webgl', { alpha: false });
    if (!gl) throw new Error('kein WebGL');
    if (!window.effekseer) {
      await new Promise((done, fail) => {
        document.head.append(Object.assign(document.createElement('script'), { src: url('vendor/effekseer/effekseer.min.js'), onload: done, onerror: () => fail(new Error('Laufzeit fehlt')) }));
      });
    }
    await new Promise((done, fail) => { window.effekseer.initRuntime(url('vendor/effekseer/effekseer.wasm'), done, fail); });
    const made = window.effekseer.createContext();
    made.init(gl);
    made.setRestorationOfStatesFlag(false); // die Leinwand gehört Effekseer allein
    await Promise.all(Object.entries(EFFECTS).map(([name, { file }]) => new Promise((done) => {
      const effect = made.loadEffect(url(`assets/effects/${file}`), 1, () => { loaded.set(name, effect); done(); },
        (message, path) => { console.warn('Effekt fehlt:', message, path); done(); });
    })));
    context = made;
  }

  /** Leinwand auf Fenstergröße; Ursprung in der Fenstermitte. */
  function fit() {
    canvas.hidden = false;
    const [w, h] = [innerWidth, innerHeight];
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    gl.viewport(0, 0, w, h);
    const [cos, sin] = [Math.cos(PITCH), Math.sin(PITCH)];
    context.setProjectionMatrix(new Float32Array([2 * PX / w, 0, 0, 0, 0, 2 * PX / h, 0, 0, 0, 0, -1 / 500, 0, 0, 0, 0, 1]));
    context.setCameraMatrix(new Float32Array([1, 0, 0, 0, 0, cos, sin, 0, 0, -sin, cos, 0, 0, 0, 0, 1]));
  }

  function frame(now) {
    if (!active.size) { canvas.hidden = true; looping = false; return; } // die Schleife läuft nur, solange etwas spielt
    const ms = Math.max(0, now - last);
    slow = ms > 200 ? slow + 1 : 0;
    if (slow >= 5) { console.warn('Effekseer: Gerät zu langsam, Leuchteffekte aus'); context.stopAll(); active.clear(); context = null; canvas.hidden = true; return; }
    const delta = Math.min(15, ms * 0.06); // Effekseer rechnet in Bildern zu 1/60 s
    last = now;
    context.update(delta);
    for (const a of active) {
      a.left -= delta * a.speed;
      if (a.left <= 0) a.handle.stop();
      if (a.left <= 0 || !a.handle.exists) active.delete(a);
    }
    gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); // Schwarz ist unsichtbar (mix-blend-mode: screen)
    context.draw();
    requestAnimationFrame(frame);
  }

  return {
    preload: () => (ready ??= load().catch((error) => { console.warn('Effekseer:', error); })),
    /** Spielt den Effekt `name` am Fensterpunkt (x, y); card = Kartenhöhe in Pixeln, behind = hinter den fliegenden Karten. */
    play(name, x, y, card, behind = false) {
      const effect = context && loaded.get(name);
      if (!effect) return false;
      fit();
      canvas.classList.toggle('behind', behind);
      const { unit, size, start, end, speed } = EFFECTS[name];
      const [px, py] = [(x - innerWidth / 2) / PX, (innerHeight / 2 - y) / PX];
      const handle = context.play(effect, px, py * Math.cos(PITCH), -py * Math.sin(PITCH)); // Kamera-Drehung zurückgerechnet
      const scale = card * size / PX / unit;
      handle.setScale(scale, scale, scale);
      handle.setSpeed(speed);
      if (start) handle.setFrame(start);
      active.add({ handle, speed, left: end - start });
      if (!looping) { looping = true; last = performance.now(); requestAnimationFrame(frame); }
      return true;
    },
    /** Beendet alles sofort (Überspringen, neues Duell). */
    stop() { if (context) { context.stopAll(); active.clear(); } }
  };
}
