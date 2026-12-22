// Zeichnet ein Trainingsduell als kleine Bilderfolge für das Zuschauer-Fenster auf (zuschauen.mjs) und schickt es an den
// Elternprozess. Ohne Elternprozess (train.mjs direkt gestartet) ist recorder() null, das Training läuft wie immer.
import { PHASE } from '../../js/duel-core.js';
import { choices, same } from './student.mjs';

const SHOW = /^(idle|bat|kette:ja)/; // Wahl von Zielen, Positionen, „Nicht anketten“ … nur zeigen, wenn dabei etwas gelernt wird

export function recorder(env, label, kopf) {
  if (!process.send) return null;
  const bilder = []; let lern = null;
  const bild = (g, mehr) => {
    const v = g.view();
    const seite = (s) => ({
      hand: s.hand.length, zf: s.st.filter(Boolean).length,
      mon: s.mz.map((c) => c && { name: env.table.name(c.code), atk: c.attack, zu: !!(c.position & 0xa), def: !!(c.position & 0xc) })
    });
    bilder.push({ zug: g.turn, dran: g.active, phase: PHASE[g.phase] ?? '', lp: [g.lp[0], g.lp[1]], feld: [seite(v[0]), seite(v[1])], ...mehr });
  };
  return {
    /** Was der Schüler an der nächsten Entscheidung lernt: { art: richtig|lehrer|richter|selbst|offen, text }. */
    lern(x) { lern = x; },
    onDecision(i, m, ctx, seat, out) {
      const x = choices(m, seat, env.table)?.list.find((c) => same(c.resp, out.resp));
      const zeigen = x && SHOW.test(x.tok[0]);
      if (zeigen || (lern && lern.art !== 'richtig')) bild(ctx, { wer: seat, tut: x ? label(env, m, x) : 'Karten wählen', lern });
      lern = null;
    },
    /** Schlussbild und abschicken. schueler: 'A' | 'B'. Das await lässt Node die Nachricht wirklich senden. */
    async ende(r, schueler) {
      if (!r.g || r.failure) return;
      bild(r.g, {});
      if (process.connected) process.send({ ...kopf, ich: schueler === 'A' ? r.g.me : r.g.bot, sieg: r.winner === null || r.winner === 'draw' ? null : r.winner === schueler, bilder });
      await new Promise(setImmediate);
      if (!process.connected) process.exit(0); // Zuschauer-Programm beendet: nicht unsichtbar weiterrechnen
    }
  };
}
