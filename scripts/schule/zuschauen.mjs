#!/usr/bin/env node
// Dem Schüler beim Lernen zusehen: startet das Training (train.mjs, Runde für Runde) und öffnet ein kleines Fenster, das die
// Duelle des Trainings stark vereinfacht in Zeitlupe zeigt (zuschauen.html). Das Training wartet nicht auf das Fenster:
// Ist ein Duell zu Ende gezeigt, kommt das neueste. Der Lernstand wird nach jeder Runde gespeichert, Strg+C beendet alles.
//   node --no-warnings scripts/schule/zuschauen.mjs            # der echte Schüler lernt weiter (data/schule)
//   node --no-warnings scripts/schule/zuschauen.mjs --neu      # Probe-Schüler, der bei null anfängt (.data/schule-neu)
// Weitere Schalter gehen an train.mjs (--decks, --lektionen, --pruefung, --ordner …). Unter Windows: Lernen-zuschauen.bat
// ponytail: läuft ohne Ende, verlauf.json wächst je Runde um ~10 KB; alte „partien“ kürzen, falls das je stört.
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import { fork, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const PORT = 8132;
const page = new URL('./zuschauen.html', import.meta.url);
const neu = process.argv.includes('--neu');
const args = process.argv.slice(2).filter((x) => x !== '--neu');
const given = args.indexOf('--ordner');
const dir = given >= 0 ? args[given + 1] : fileURLToPath(new URL(neu ? '../../.data/schule-neu' : '../../data/schule', import.meta.url));
if (given < 0 && neu) args.push('--ordner', dir);

let duell = null; let fehler = null; let nr = 0;
/** Siege gegen den Lehrer je Runde in Prozent, die letzten sechs. */
function verlauf() {
  try {
    return JSON.parse(fs.readFileSync(`${dir}/verlauf.json`, 'utf8')).slice(-6)
      .map((r) => ({ runde: r.runde, quote: Math.round((100 * r.schueler.gegenLehrer.siege) / r.schueler.gegenLehrer.partien) }));
  } catch { return []; } // noch keine Runde fertig oder wird gerade geschrieben
}

const server = http.createServer((req, res) => {
  if (req.url === '/') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return res.end(fs.readFileSync(page)); }
  if (req.url !== '/stand') { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  return res.end(JSON.stringify({ duell, fehler, verlauf: verlauf(), neu }));
});

/** Kleines Fenster ohne Adressleiste (Edge ist auf jedem Windows); sonst nur die Adresse nennen. */
function fenster() {
  const url = `http://127.0.0.1:${PORT}/`;
  console.log(`Fenster: ${url}`);
  if (process.platform === 'win32') spawn('cmd', ['/c', 'start', '', 'msedge', `--app=${url}`, '--window-size=400,640'], { stdio: 'ignore' });
}

/** Eine Runde Training in einem eigenen Prozess, danach die nächste. So gelten neue Korrekturen ab der nächsten Runde. */
function runde(erste) {
  const child = fork(fileURLToPath(new URL('./train.mjs', import.meta.url)), ['--lektionen', '40', '--pruefung', '20', ...args, '--runden', '1', ...(neu && erste ? ['--neu'] : [])], { execArgv: ['--no-warnings'] });
  try { os.setPriority(child.pid, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch { /* nur Komfort: der Rechner bleibt flott */ }
  child.on('message', (d) => { duell = { ...d, id: nr += 1 }; });
  child.on('exit', (code) => {
    if (code === 0) return runde(false);
    fehler = 'Das Training ist abgebrochen. Der Grund steht im schwarzen Fenster.';
    return console.error('Training abgebrochen, Code', code);
  });
}

server.on('error', (e) => { // läuft schon: kein zweites Training, nur das Fenster noch einmal
  if (e.code !== 'EADDRINUSE') throw e;
  fenster();
});
server.listen(PORT, '127.0.0.1', () => {
  console.log(`Der Bot lernt (${dir}). Dieses Fenster offen lassen, Strg+C beendet das Training.`);
  runde(true); fenster();
});
