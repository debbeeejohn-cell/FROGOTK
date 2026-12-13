// Entscheidungs-Trace für den Bot: ein Eintrag je Bot-Frage, ohne verdeckte Informationen (nur Zahlen und Typnamen).
//   const log = []; newGame({ ..., botPlays: true, botHook: traceHook(lookahead(opts) /* oder undefined */, log) });
// Vertrag: js/duel-core.js:229 `opts.botHook?.(m, g) || botPlay || botAnswer`; ein falsy-Ergebnis heißt "alter Bot entscheidet".
// Grenze: Die Wahl des alten Bots ist im Hook nicht sichtbar. Sie liegt nur indirekt in g.events ab `evFrom` (bis zum nächsten Eintrag).
import { M } from '../../js/duel-core.js';

const NAME = Object.fromEntries(Object.entries(M).map(([k, v]) => [v, k]));
// Anzahl der Optionen je Frage (nur Zahlen, js/duel-core.js:357 listet die Felder)
const COUNT = (m) => m.selects?.length ?? m.select_cards?.length
  ?? (m.summons ? ['summons', 'special_summons', 'repositions', 'monster_sets', 'spell_sets', 'activates'].reduce((n, k) => n + (m[k]?.length ?? 0), 0) : null);

/** inner: Hook (m, g) -> Antwort | undefined, oder undefined. log: Array, das gefüllt wird. */
export function traceHook(inner, log) {
  return (m, g) => {
    const response = inner?.(m, g);
    log.push({
      turn: g.turn, phase: g.phase, prompt: NAME[m.type] ?? String(m.type), options: COUNT(m),
      by: response ? 'hook' : 'fallback', response: response || null,
      handBot: g.view()[g.bot].hand.length, evFrom: g.events.length // eigene Hand des Bots: nicht verdeckt für ihn
    });
    return response;
  };
}
