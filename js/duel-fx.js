// Bot Duel, Animationen aus den Schritten von animationSteps (js/duel-view.js): Phasen-Banner, LP-Kreis, wandernde Karten,
// Beschwörungs-Show, Effekt-Aktivierung, Angriff mit Wackeln. Läuft in einer Ebene (.dl-fx) außerhalb des Spielfelds, denn render()
// ersetzt das Feld bei jeder Antwort. Das Feld zeigt dabei schon den Endzustand; die Karten am Ziel bleiben bis zur Landung unsichtbar.
// Der Aufrufer sperrt währenddessen die Eingaben; skip() beendet alles sofort.
import { lpRing, zoneKey } from './duel-view.js';
import { createEffects, effectFor, SHOTS, STRIKES } from './duel-effects.js';

// ms bei vollem Tempo: Banner (ein, halten, aus), LP-Zählen, schwebende Zahl, Flug, Aktivierung (groß, halten, aus), Angriff (hin, zurück), Show, Wackeln
const MS = { banner: [100, 350, 120], lp: 600, pop: 1000, fly: 250, chain: [300, 600, 200], attack: [200, 300], show: [150, 700, 200], shake: 260, shot: 300, storm: 1500, typhoon: 750, soul: 420, blade: 200, judgment: [500, 800, 300] };
const POP_COLOR = { damage: '#ff5a4d', pay: '#ff9933', heal: '#66ff80' };
const CARD = { w: 64, h: 93 }; // Größe einer Karte, wenn nur die Hand als Ganzes da ist

/** Tempo-Faktor aus der Einstellung „Animationen“ und dem System: 1 = voll, 0,5 = reduziert, 0 = aus. */
export function speed() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return 0;
  const mode = document.documentElement.dataset.animMode;
  return mode === 'off' ? 0 : mode === 'reduced' ? 0.5 : 1;
}

export function createFx(root) {
  const layer = root.querySelector('.dl-fx');
  const stops = new Set(); // laufende Animationen: jede Funktion beendet ihre sofort
  const hidden = new Set(); // Karten am Ziel, die bis zur Landung unsichtbar sind
  const glow = createEffects(root.querySelector('.dl-glow')); // Leuchteffekte, laufen neben den Schritten her
  let running = false;
  let skipped = false;

  // ---------- Bausteine ----------
  const pause = (ms) => new Promise((done) => {
    if (skipped) return done();
    let timer;
    const stop = () => { clearTimeout(timer); stops.delete(stop); done(); };
    timer = setTimeout(stop, ms);
    stops.add(stop);
  });
  const go = (el, frames, ms, easing = 'ease-out') => new Promise((done) => {
    if (skipped) return done();
    const a = el.animate(frames, { duration: Math.max(1, ms), easing, fill: 'forwards' });
    const stop = () => { stops.delete(stop); a.finish(); done(); };
    stops.add(stop);
    a.onfinish = stop;
  });
  const tween = (ms, step, ease = (t) => 1 - (1 - t) ** 3) => new Promise((done) => {
    if (skipped) { step(1); return done(); }
    const t0 = performance.now();
    const stop = () => { if (!stops.delete(stop)) return; step(1); done(); };
    stops.add(stop);
    const frame = (now) => {
      if (!stops.has(stop)) return;
      const t = Math.min(1, (now - t0) / ms);
      step(ease(t));
      if (t < 1) requestAnimationFrame(frame); else stop();
    };
    requestAnimationFrame(frame);
  });
  const hide = (el) => { if (el) { el.style.visibility = 'hidden'; hidden.add(el); } };
  const reveal = (el) => { if (el) { el.style.visibility = ''; hidden.delete(el); } };

  // ---------- Elemente finden (data-z: Spieler:Ort:Platz oder Spieler:Stapel) ----------
  const at = (key) => (key ? root.querySelector(`[data-z="${key}"]`) : null);
  const cardIn = (el) => (el?.matches('.dl-card, .dl-back') ? el : el?.querySelector('.dl-card'));
  const ring = (side) => root.querySelector(`.dl-lp[data-lp="${side}"] .dl-ring`);
  function rectOf(key, side) {
    const el = at(key);
    if (el) return el.getBoundingClientRect();
    if (key.split(':')[1] === '2') { // Handplatz, den es nach dem Zug nicht mehr gibt: Mitte der Hand
      const hand = root.querySelector(side === 'me' ? '.dl-hand' : '.dl-handrow')?.getBoundingClientRect();
      if (hand) return new DOMRect(hand.left + hand.width / 2 - CARD.w / 2, hand.top + hand.height / 2 - CARD.h / 2, CARD.w, CARD.h);
    }
    return null;
  }
  /** Bild der Karte für einen Geist: Kopie der fertigen Karte am Ziel, sonst Name aus den Kartendaten, sonst Rückseite. */
  function ghostOf(real, name, c) {
    if (real) {
      const copy = real.cloneNode(true);
      copy.style.visibility = '';
      copy.removeAttribute('data-key'); copy.removeAttribute('data-z'); copy.tabIndex = -1;
      return copy.outerHTML;
    }
    return name ? `<div class="dl-card">${c.cardFace(name)}</div>` : '<div class="dl-card down"></div>';
  }

  /** Spielt einen Leuchteffekt am Fensterpunkt; nur bei vollen Animationen (die Effekte blitzen). Ergebnis: { move, stop } oder null. */
  function light(effect, x, y, card, behind = false) {
    if (speed() !== 1 || skipped || !effect) return null;
    const mat = root.querySelector('.dl-mat').getBoundingClientRect(); // nur über dem Spielfeld leuchten (seitlich 80 px mehr, dort ragen die LP-Kreise heraus), nie über der Kopfzeile
    root.querySelector('.dl-glow').style.clipPath = `inset(${topOf(mat)}px ${innerWidth - mat.right - 80}px ${Math.max(0, innerHeight - mat.bottom)}px ${mat.left - 80}px)`;
    return glow.play(effect, x, y, card, behind);
  }
  const topOf = (mat) => Math.max(mat.top, document.querySelector('.topbar')?.getBoundingClientRect().bottom ?? 0);
  const center = (box) => [box.left + box.width / 2, box.top + box.height / 2];

  /** Leuchteffekt, der in gerader Linie von a nach b wandert (Fensterpunkte); ohne Leuchteffekte keine Wartezeit. */
  async function shoot(effect, a, b, card, ms) {
    const shot = light(effect, ...a, card);
    if (!shot) return;
    await tween(ms, (t) => shot.move(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t), (t) => t * t);
    shot.stop();
  }

  /** Passender Leuchteffekt zum Schritt in der Mitte eines Rechtecks. */
  function shine(s, info, box, { card = box?.height, behind = false } = {}) {
    if (!box) return;
    const [x, y] = center(box);
    light(effectFor(s, info), x, Math.max(topOf(root.querySelector('.dl-mat').getBoundingClientRect()) + card, y), card, behind); // eine verdeckte Bot-Hand trifft es am sichtbaren Rand
  }

  /** Zahl, Bogen und Farbe des Kreises auf einen LP-Wert setzen. */
  function setRing(side, lp) {
    const el = ring(side);
    if (!el) return;
    const { ratio, hue } = lpRing(lp);
    el.style.setProperty('--ratio', ratio);
    el.style.setProperty('--hue', hue);
    el.querySelector('strong').textContent = Math.round(lp);
  }
  const shake = (f, power = 1) => {
    const stage = root.querySelector('.dl-stage');
    const p = 6 * power;
    return stage && go(stage, [{ transform: 'translate(0, 0)' }, { transform: `translate(${-p}px, ${p / 2}px)` }, { transform: `translate(${p}px, ${-p / 2}px)` }, { transform: `translate(${-p / 2}px, ${p / 3}px)` }, { transform: 'translate(0, 0)' }], MS.shake * f, 'linear');
  };

  /** Ein Geist fliegt in einem Bogen von src nach dst (Rechtecke im Fenster); er hat die Größe des Ziels. */
  async function glide(html, src, dst, f, tint = '') {
    const ghost = Object.assign(document.createElement('div'), { className: `dl-ghost ${tint}`, innerHTML: html });
    const [sx, sy] = [src.left + src.width / 2, src.top + src.height / 2];
    const [dx, dy] = [dst.left + dst.width / 2 - sx, dst.top + dst.height / 2 - sy];
    ghost.style.cssText = `left:${sx - dst.width / 2}px;top:${sy - dst.height / 2}px;width:${dst.width}px;height:${dst.height}px`;
    layer.append(ghost);
    await go(ghost, [{ transform: 'translate(0, 0) scale(1)' }, { transform: `translate(${dx / 2}px, ${dy / 2 - 36}px) scale(1.12)`, offset: 0.5 }, { transform: `translate(${dx}px, ${dy}px) scale(1)` }], MS.fly * f, 'ease-in-out');
    ghost.remove();
  }

  /** Nimmt eine Karte vom Feld: ein Geist mit ihrem Bild an ihrer Stelle; das Original bleibt bis zum nächsten render() unsichtbar. */
  function lift(card) {
    const ghost = Object.assign(document.createElement('div'), { className: 'dl-ghost', innerHTML: card.html });
    ghost.style.cssText = `left:${card.box.left}px;top:${card.box.top}px;width:${card.box.width}px;height:${card.box.height}px`;
    if (card.el) card.el.style.visibility = 'hidden';
    layer.append(ghost);
    return ghost;
  }

  // ---------- Inszenierungen einzelner Karten (STRIKES): cards = [{ el, box, html }], src = Platz der Karte, gy = ihr Friedhof ----------
  const strikes = {
    /** Schwerer Sturm: ein großer Wirbel zieht über das Feld und reißt jede Karte hoch, die er erreicht. */
    async storm({ cards, f }) {
      const mat = root.querySelector('.dl-mat').getBoundingClientRect();
      const [h, y] = [cards[0].box.height, mat.top + mat.height * 0.55];
      const pos = (t) => mat.left + mat.width * t;
      const wind = light('storm', pos(0), y, h);
      const ms = MS.storm * f;
      const travel = tween(ms, (t) => wind?.move(pos(t), y), (t) => t);
      await Promise.all([travel, ...cards.map(async (card) => {
        const [x, cy] = center(card.box);
        const t = Math.max(0, Math.min(1, (x - mat.left) / mat.width));
        await pause(ms * t * 0.85);
        const ghost = lift(card);
        const [dx, dy] = [pos(Math.min(1, t * 0.85 + 0.25)) - x, y - h - cy];
        shake(f, 0.4);
        await go(ghost, [{ transform: 'translate(0, 0) rotate(0) scale(1)' }, { transform: `translate(${dx * 0.2}px, ${dy * 0.5 - 30}px) rotate(200deg) scale(1.1)`, offset: 0.45 }, { transform: `translate(${dx}px, ${dy}px) rotate(620deg) scale(0.35)` }], 420 * f, 'ease-in');
        ghost.remove();
        light('destroy', x + dx, cy + dy, h * 0.7);
      })]);
      wind?.stop();
    },

    /** Mystischer Raum-Taifun: ein enger Wirbel mit Blitzen genau auf der Karte, er zieht sich zusammen und reißt sie weg. */
    async typhoon({ cards, f }) {
      await Promise.all(cards.map(async (card) => {
        const [x, y] = center(card.box);
        const h = card.box.height;
        const wind = light('typhoon', x, y + h * 0.3, h);
        await pause(MS.typhoon * f * 0.4);
        light('thunder', x, y, h);
        const ghost = lift(card);
        await go(ghost, [{ transform: 'rotate(0) scale(1)' }, { transform: 'translateY(-14px) rotate(320deg) scale(0.9)', offset: 0.5 }, { transform: 'translateY(-40px) rotate(1080deg) scale(0)' }], MS.typhoon * f, 'ease-in');
        ghost.remove();
        wind?.stop();
        light('thunder', x, y - 40, h * 0.7);
        await shake(f, 0.6);
      }));
    },

    /** Dark Armed Dragon: eine dunkle Seele fliegt aus dem Friedhof in den Drachen, dann schlägt eine dunkle Klinge die Karte entzwei. */
    async darkblade({ cards, src, gy, f }) {
      const h = src.height;
      await shoot('shadow', center(gy), center(src), h * 0.8, MS.soul * f);
      light('dark', ...center(src), h * 0.8);
      await pause(120 * f);
      for (const card of cards) {
        await shoot('shadow', center(src), center(card.box), h * 1.2, MS.blade * f);
        light('blade', ...center(card.box), h);
        const halves = [['polygon(0 0, 100% 0, 0 100%)', -1], ['polygon(100% 0, 100% 100%, 0 100%)', 1]].map(([cut, way]) => {
          const ghost = lift(card);
          ghost.style.clipPath = cut;
          return go(ghost, [{ transform: 'translate(0, 0)', opacity: 1 }, { transform: `translate(${way * 8}px, ${way * 6}px)`, opacity: 1, offset: 0.4 }, { transform: `translate(${way * 26}px, ${way * 22}px) rotate(${way * 14}deg)`, opacity: 0 }], 420 * f).then(() => ghost.remove());
        });
        await Promise.all([shake(f), ...halves]);
      }
    },

    /** Judgment Dragon: das Feld wird dunkel, über dem Drachen geht eine Sonne auf, Lichtsäulen lösen alle anderen Karten auf. */
    async judgment({ cards, src, self, f }) {
      const [riseMs, fallMs, outMs] = MS.judgment.map((ms) => ms * f);
      const mat = root.querySelector('.dl-mat').getBoundingClientRect();
      const dim = Object.assign(document.createElement('div'), { className: 'dl-dim' });
      dim.style.cssText = `left:${mat.left}px;top:${mat.top}px;width:${mat.width}px;height:${mat.height}px`;
      layer.append(dim);
      if (self) { // der Drache bleibt hell stehen
        const dragon = Object.assign(document.createElement('div'), { className: 'dl-ghost', innerHTML: ghostOf(self) });
        dragon.style.cssText = `left:${src.left}px;top:${src.top}px;width:${src.width}px;height:${src.height}px`;
        layer.append(dragon);
      }
      const ghosts = cards.map(lift);
      const top = topOf(mat);
      const sun = light('sun', src.left + src.width / 2, Math.max(top + src.height, src.top - src.height * 0.6), src.height);
      await go(dim, [{ opacity: 0 }, { opacity: 1 }], riseMs);
      const order = cards.map((card, i) => ({ card, ghost: ghosts[i], far: Math.hypot(center(card.box)[0] - center(src)[0], center(card.box)[1] - center(src)[1]) })).sort((a, b) => a.far - b.far);
      await Promise.all([shake(f, 1.4), ...order.map(async ({ card, ghost }, i) => {
        await pause((fallMs * 0.45 * i) / order.length); // von innen nach außen
        const pillar = Object.assign(document.createElement('div'), { className: 'dl-pillar' });
        pillar.style.cssText = `left:${card.box.left}px;top:${top}px;width:${card.box.width}px;height:${Math.max(0, card.box.bottom - top)}px`;
        layer.append(pillar);
        go(pillar, [{ transform: 'scaleX(0)', opacity: 1 }, { transform: 'scaleX(1)', opacity: 1, offset: 0.3 }, { transform: 'scaleX(0.1)', opacity: 0 }], fallMs * 0.55).then(() => pillar.remove());
        await go(ghost, [{ filter: 'brightness(1)', opacity: 1, transform: 'translateY(0)' }, { filter: 'brightness(2.6) sepia(0.6)', opacity: 1, transform: 'translateY(0)', offset: 0.35 }, { filter: 'brightness(3) sepia(0.6)', opacity: 0, transform: 'translateY(-24px)' }], fallMs * 0.55, 'ease-in');
        ghost.remove();
      })]);
      await go(dim, [{ opacity: 1 }, { opacity: 0 }], outMs);
      sun?.stop();
    }
  };

  // ---------- die Schritte ----------
  const run = {
    async banner(s, f) {
      const [inMs, holdMs, outMs] = MS.banner.map((ms) => ms * f);
      const el = Object.assign(document.createElement('div'), { className: 'dl-banner', textContent: s.text });
      const stage = root.querySelector('.dl-stage')?.getBoundingClientRect(); // mittig über dem Spielfeld, nicht über dem Fenster
      if (stage) el.style.cssText = `left:${stage.left + stage.width / 2}px;top:${stage.top + stage.height / 2}px`;
      layer.append(el);
      const total = inMs + holdMs + outMs;
      await go(el, [{ opacity: 0 }, { opacity: 1, offset: inMs / total }, { opacity: 1, offset: (inMs + holdMs) / total }, { opacity: 0 }], total);
      el.remove();
    },

    async lp(s, f) {
      const el = ring(s.side);
      if (!el) return;
      const from = Number(el.querySelector('strong').textContent);
      const box = el.getBoundingClientRect();
      const pop = Object.assign(document.createElement('div'), { className: 'dl-pop', textContent: `${s.change === 'heal' ? '+' : '−'}${s.amount}` });
      pop.style.cssText = `left:${box.left - 8}px;top:${box.top + box.height / 2 - 16}px;color:${POP_COLOR[s.change]}`; // links neben dem Kreis, die Zahl im Kreis bleibt lesbar
      layer.append(pop);
      const float = go(pop, [{ transform: 'translate(-100%, 0)', opacity: 1 }, { transform: 'translate(-100%, -36px)', opacity: 1, offset: 0.6 }, { transform: 'translate(-100%, -48px)', opacity: 0 }], MS.pop * f);
      if (s.change === 'damage') { shake(f, 0.6); shine(s, null, box); }
      await tween(MS.lp * f, (t) => setRing(s.side, from + (s.lp - from) * t));
      await float;
      pop.remove();
    },

    async fly(s, f, c) {
      const [fromKey, toKey] = [zoneKey(s.from, c.me, c.bot), zoneKey(s.to, c.me, c.bot)];
      if (!fromKey || !toKey || fromKey === toKey) return;
      const [src, dst] = [rectOf(fromKey, s.from.side), rectOf(toKey, s.to.side)];
      if (!src || !dst) return;
      shine(s, null, src);
      const real = cardIn(at(toKey));
      await glide(ghostOf(real, s.name, c), src, dst, f, { gy: 'to-gy', banished: 'to-removed' }[s.to.zone]);
      reveal(real);
    },

    /** Karten mit eigener Inszenierung: alles, was sie vom Feld nehmen, verschwindet in einer Szene. */
    async strike(s, f, c) {
      const cards = s.cards.map(({ name, from }) => {
        const key = zoneKey(from, c.me, c.bot);
        const el = cardIn(at(key));
        const box = key && rectOf(key, from.side);
        return box && { el, box, html: ghostOf(el, name, c) };
      }).filter(Boolean);
      const key = zoneKey(s.source, c.me, c.bot);
      const src = (key && rectOf(key, s.source.side)) ?? cards[0]?.box;
      const gy = rectOf(`${s.source.side === 'me' ? c.me : c.bot}:gy`, s.source.side) ?? src;
      if (cards.length) await strikes[STRIKES[s.by]]({ cards, src, gy, self: s.source.zone === 'mz' ? cardIn(at(key)) : null, f });
    },

    async draw(s, f, c) {
      const p = s.side === 'me' ? c.me : c.bot;
      const [src, dst] = [rectOf(`${p}:deck`, s.side), rectOf(`${p}:2:99`, s.side)]; // die neue Karte hat im Brett davor noch keinen Platz: Mitte der Hand
      if (!src || !dst) return;
      for (let i = 0; i < s.count; i += 1) await glide(ghostOf(null, null, c), src, dst, f); // gezogen wird verdeckt
    },

    /** Beschwörungs-Show (Vorlage summon_show.gd): Blende, Kartenbild, Name, rundes ATK/DEF-Wappen mit Stufe. */
    async show(s, f, c) {
      const m = c.meta(s.name);
      const el = Object.assign(document.createElement('div'), { className: 'dl-show' });
      const art = Object.assign(document.createElement('div'), { className: 'art' });
      if (m.img) art.style.backgroundImage = `url(assets/cards-small/${Number(m.code)}.jpg)`;
      const def = s.pos === 'def';
      const badge = Object.assign(document.createElement('div'), { className: `badge ${def ? 'def' : 'atk'}` });
      badge.innerHTML = `<small>${def ? 'DEF' : 'ATK'}</small><strong>${Number(def ? s.def : s.atk)}</strong>${m.level ? `<small>LV ${Number(m.level)}</small>` : ''}`;
      el.append(art, Object.assign(document.createElement('h2'), { textContent: s.name }), badge);
      layer.append(el);
      const [inMs, holdMs, outMs] = MS.show.map((ms) => ms * f);
      const total = inMs + holdMs + outMs;
      go(art, [{ transform: 'scale(0.6)' }, { transform: 'scale(1)' }], 300 * f, 'cubic-bezier(.34, 1.56, .64, 1)');
      go(badge, [{ transform: 'translateX(-90px)', opacity: 0 }, { transform: 'translateX(0)', opacity: 1 }], 300 * f);
      await go(el, [{ opacity: 0 }, { opacity: 1, offset: inMs / total }, { opacity: 1, offset: (inMs + holdMs) / total }, { opacity: 0 }], total, 'linear');
      el.remove();
      const key = zoneKey(s, c.me, c.bot);
      shine(s, m, key && rectOf(key, s.side));
    },

    /** Effekt-Aktivierung: die Karte wird groß in der Mitte gezeigt (Handkarten und gesetzte Karten drehen sich auf), mit Kettennummer; Monster bekommen einen Ring. */
    async chain(s, f, c) {
      const stage = root.querySelector('.dl-stage')?.getBoundingClientRect();
      if (!stage) return;
      const key = zoneKey(s, c.me, c.bot);
      const src = key && rectOf(key, s.side);
      const [W, H] = [168, 245];
      const [cx, cy] = [stage.left + stage.width / 2, stage.top + stage.height / 2];
      const hero = Object.assign(document.createElement('div'), { className: 'dl-hero' });
      hero.style.cssText = `left:${cx - W / 2}px;top:${cy - H / 2}px;width:${W}px;height:${H}px`;
      hero.innerHTML = `<div class="face"><div class="dl-card">${c.cardFace(s.name)}</div></div><div class="face back"><div class="dl-card down"></div></div><span class="dl-link">${Number(s.link)}</span>`;
      layer.append(hero);
      shine(s, c.meta(s.name), stage, { card: H, behind: true });
      const flip = s.zone !== 'mz';
      if (!flip && src) {
        const ringFx = Object.assign(document.createElement('div'), { className: 'dl-ringfx' });
        ringFx.style.cssText = `left:${src.left + src.width / 2 - 30}px;top:${src.top + src.height / 2 - 30}px`;
        layer.append(ringFx);
        go(ringFx, [{ transform: 'scale(0.6)', opacity: 0.9 }, { transform: 'scale(2.6)', opacity: 0 }], 700 * f).then(() => ringFx.remove());
      }
      const from = src ? `translate(${src.left + src.width / 2 - cx}px, ${src.top + src.height / 2 - cy}px) scale(${Math.max(0.2, src.width / W)})` : 'scale(0.4)';
      await go(hero, [{ transform: `perspective(900px) ${from} rotateY(${flip ? 180 : 0}deg)` }, { transform: 'perspective(900px) translate(0, 0) scale(1) rotateY(0deg)' }], MS.chain[0] * f, 'cubic-bezier(.2, .8, .2, 1)');
      await pause(MS.chain[1] * f);
      await go(hero, [{ opacity: 1 }, { opacity: 0 }], MS.chain[2] * f, 'ease-in');
      hero.remove();
    },

    /** Angriff: ein Geist des Angreifers stößt zum Ziel vor (Monster, bei einem direkten Angriff die Hand des Gegners), das Feld wackelt, er kehrt zurück. */
    async attack(s, f, c) {
      const attacker = cardIn(at(zoneKey(s.from, c.me, c.bot)));
      const aim = s.to ? at(zoneKey(s.to, c.me, c.bot)) : root.querySelector(s.from.side === 'me' ? '.dl-handrow' : '.dl-hand');
      if (!attacker || !aim) return;
      const [src, dst] = [attacker.getBoundingClientRect(), aim.getBoundingClientRect()];
      const [dx, dy] = [(dst.left + dst.width / 2 - src.left - src.width / 2) * 0.85, (dst.top + dst.height / 2 - src.top - src.height / 2) * 0.85];
      const ghost = Object.assign(document.createElement('div'), { className: 'dl-ghost', innerHTML: ghostOf(attacker, null, c) });
      ghost.style.cssText = `left:${src.left}px;top:${src.top}px;width:${src.width}px;height:${src.height}px`;
      hide(attacker);
      layer.append(ghost);
      const info = c.meta(s.name);
      const shot = speed() === 1 && SHOTS[effectFor(s, info)];
      const reach = shot ? 0.12 : 1; // mit Geschoss nur ein kurzer Ruck nach vorn
      const hit = `translate(${dx * reach}px, ${dy * reach}px) scale(1.15)`;
      await go(ghost, [{ transform: 'translate(0, 0) scale(1)' }, { transform: hit }], MS.attack[0] * f, 'ease-in');
      if (shot) await shoot(shot, center(src), center(dst), src.height, MS.shot * f);
      shine(s, info, dst, { card: src.height });
      await shake(f, info.attribute === 'EARTH' ? 1.8 : 1);
      await go(ghost, [{ transform: hit }, { transform: 'translate(0, 0) scale(1)' }], MS.attack[1] * f);
      ghost.remove();
      reveal(attacker);
    }
  };

  return {
    glow, // für die Vorschauseite docs/duel-ui/effekte.html
    busy: () => running,
    /** Beginn einer ganzen Abfolge (mehrere Abschnitte): ab jetzt gilt ein Überspringen für alle Abschnitte. */
    start() { skipped = false; },
    skipped: () => skipped,
    skip() { skipped = true; [...stops].forEach((stop) => stop()); glow.stop(); },
    preload() { if (speed() === 1) glow.preload(); },
    /** Pause zwischen zwei Bot-Aktionen (ms bei vollem Tempo). */
    wait: (ms) => pause(ms * speed()),
    /**
     * Spielt die Schritte eines Abschnitts nacheinander auf dem gerade gezeigten Brett.
     * c: { lpBefore, lpAfter: { me, bot }, me, bot (Spielerindizes), cardFace(name), meta(name) → { code, level, img } }.
     * Ein Fehler in einem Schritt bricht nur diesen Schritt ab, das Spiel bleibt bedienbar.
     */
    async play(steps, c) {
      const f = speed();
      if (!f || !steps.length) return;
      running = true;
      setRing('me', c.lpBefore.me); setRing('bot', c.lpBefore.bot); // erst der alte Stand, der Kreis zählt dann herunter
      try {
        for (const s of steps) {
          if (skipped) break;
          try { await run[s.kind](s, f, c); } catch (error) { console.warn('Animation:', error); }
        }
      } finally {
        setRing('me', c.lpAfter.me); setRing('bot', c.lpAfter.bot);
        hidden.forEach((el) => { el.style.visibility = ''; }); hidden.clear();
        layer.replaceChildren(); stops.clear(); running = false;
      }
    }
  };
}
