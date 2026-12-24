// Data backup (T-035): Settings → Your data → Download backup.
//
// One JSON file with everything the app holds for the user:
//   logged in:  the backend's GET /export body (lists of every page, streaks, flashcard folders/
//               sets/cards with SM-2 state, Google Calendar settings) + a `device` block
//   logged out: { format, version, exportedAt, account: null, device } - works with no backend
// `device.localStorage` is this browser's localStorage (day caches `dashboard-list-object:<date>`,
// `backlog`, `recurring-tasks`, `study-data`, `siteColors`, ...), values JSON-parsed when they are
// JSON. The login token and anything that looks like a credential are never included.
// `format` + `version` let a later restore (follow-up ticket) validate the file.

import { instance as axios } from './axios';
import { getTodayDate } from './date.js';

export const BACKUP_FORMAT = 'portfolio-backup';
export const BACKUP_VERSION = 1;
export const LAST_EXPORTED_KEY = 'backup:lastExportedAt';
export const DAY_KEY_PREFIX = 'dashboard-list-object:';

// Keys left out of device.localStorage: the session token (and anything credential-like) and our
// own bookkeeping.
const EXCLUDED_KEYS = new Set(['token', LAST_EXPORTED_KEY]);
const SECRET_KEY_RE = /token|secret|password|credential/i;

export const isExcludedKey = (key) => EXCLUDED_KEYS.has(key) || SECRET_KEY_RE.test(key);

function parseMaybeJson(raw) {
  try { return JSON.parse(raw); } catch (e) { return raw; }
}

/** { localStorage: { key: value } } for every key this app keeps on this device, sorted by key. */
export function readDeviceData(storage = window.localStorage) {
  const keys = [];
  for (let i = 0; i < storage.length; i += 1) {
    const key = storage.key(i);
    if (key != null && !isExcludedKey(key)) keys.push(key);
  }
  const out = {};
  keys.sort().forEach((key) => { out[key] = parseMaybeJson(storage.getItem(key)); });
  return { localStorage: out };
}

/** Fetch the server half. Throws on any error, so a failed request never becomes a partial file. */
export async function fetchServerBackup() {
  const { data } = await axios.get('/export');
  if (!data || data.format !== BACKUP_FORMAT) throw new Error('Unexpected backup response');
  return data;
}

/** The whole backup object. `loggedIn` decides whether the backend is asked. */
export async function buildBackup({ loggedIn, storage = window.localStorage, fetchServer = fetchServerBackup } = {}) {
  const device = readDeviceData(storage);
  if (!loggedIn) {
    return {
      format: BACKUP_FORMAT, version: BACKUP_VERSION, exportedAt: new Date().toISOString(), account: null, device,
    };
  }
  const server = await fetchServer();
  return { ...server, device };
}

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Counts for the summary line: days (server + device, unique dates), habits, decks, cards. */
export function summarizeBackup(backup) {
  const dates = new Set();
  (backup.lists || []).forEach((l) => { if (l.parent_page === 'dashboard' && l.date) dates.add(l.date); });
  const local = backup.device?.localStorage || {};
  Object.keys(local).forEach((k) => { if (k.startsWith(DAY_KEY_PREFIX)) dates.add(k.slice(DAY_KEY_PREFIX.length)); });

  let decks;
  let cards;
  if (backup.flashcards) {
    decks = (backup.flashcards.sets || []).length;
    cards = (backup.flashcards.cards || []).length;
  } else {
    const sets = Array.isArray(local['study-data']?.sets) ? local['study-data'].sets : [];
    decks = sets.length;
    cards = sets.reduce((n, s) => n + (Array.isArray(s.cards) ? s.cards.length : 0), 0);
  }
  // Habits: the server's rows when logged in, else this device's copy (localStorage 'streaks', T-036).
  const habits = Array.isArray(backup.streaks)
    ? backup.streaks.length
    : (Array.isArray(local.streaks?.habits) ? local.streaks.habits.length : 0);
  return { days: dates.size, habits, decks, cards };
}

export function summaryText({ days, habits, decks, cards }) {
  return `Saved ${plural(days, 'day')}, ${plural(habits, 'habit')}, ${plural(decks, 'deck')} (${plural(cards, 'card')})`;
}

export const backupFileName = (date = getTodayDate()) => `portfolio-backup-${date}.json`;

/** Save `backup` as a JSON file through a Blob download. */
export function downloadBackup(backup, fileName = backupFileName()) {
  const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000); // after the browser has picked the file up
}

export function getLastExportedAt(storage = window.localStorage) {
  return storage.getItem(LAST_EXPORTED_KEY);
}

export function setLastExportedAt(iso, storage = window.localStorage) {
  storage.setItem(LAST_EXPORTED_KEY, iso);
}
