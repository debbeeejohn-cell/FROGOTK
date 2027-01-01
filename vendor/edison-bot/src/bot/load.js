// Laedt Karten, Decks und Engine in Node (Oberflaeche und Werkzeuge nutzen dasselbe).
import fs from 'node:fs';
import { Pool, loadEngine } from '../engine/core.js';
const json = (f) => JSON.parse(fs.readFileSync(new URL(`../../data/${f}`, import.meta.url)));
export const decks = json('decks.json');
export const pool = new Pool(json('pool.json'), decks);
export { DECK_NAMES } from './decknames.js';
export const engine = () => loadEngine(pool);
