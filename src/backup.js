// Data backup (T-035): Settings → Your data → Download backup.
//
// One JSON file with everything the app holds for the user:
//   logged in:  the backend's GET /export body (lists of every page, streaks, flashcard folders/
//               sets/cards with SM-2 state, Google Calendar settings) + a `device` block
//   logged out: { format, version, exportedAt, account: null, device } - works with no backend
// `device.localStorage` is this browser's localStorage (day caches `dashboard-list-object:<date>`,
// `backlog`, `recurring-tasks`, `study-data`, `siteColors`, ...), values JSON-parsed when they are
// JSON. The login token and anything that looks like a credential are never included.
// `format` + `version` let a restore (T-042, below and backupFormat.js) validate the file.

import { instance as axios } from './axios';
import { getTodayDate } from './date.js';

import {
  BACKUP_FORMAT, BACKUP_VERSION, DAY_KEY_PREFIX, CONFLICT_KEY_PREFIX, LAST_EXPORTED_KEY, readDeviceData as readDevice, serverPart,
} from './backupFormat.js';

// The format, validation and device-restore helpers live in backupFormat.js (no imports, so the Node
// unit spec can load them); re-exported here for the existing callers.
export {
  BACKUP_FORMAT, BACKUP_VERSION, LAST_EXPORTED_KEY, DAY_KEY_PREFIX, isExcludedKey,
} from './backupFormat.js';

/** { localStorage: { key: value } } for every key this app keeps on this device, sorted by key. */
export const readDeviceData = (storage = window.localStorage) => readDevice(storage);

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

// ── restore (T-042) ────────────────────────────────────────────────────────
/** POST /import?dryRun=1: what the server would add / skip / find different. Writes nothing. */
export async function previewRestore(backup, policy = 'keep') {
  const { data } = await axios.post('/import?dryRun=1', serverPart(backup, policy));
  if (!data || !data.plan) throw new Error('Unexpected import response');
  return data.plan;
}

/** POST /import: apply it (one transaction on the server). Returns { plan, applied }. */
export async function applyRestore(backup, policy = 'keep') {
  const { data } = await axios.post('/import', serverPart(backup, policy));
  if (!data || !data.applied) throw new Error('Unexpected import response');
  return data;
}

/**
 * After a restore changed server data: drop this device's copies of it, so the pages load the
 * restored rows. A day copy with edits not yet sent (synced: false, T-039) is left alone; the
 * newer-wins load keeps those edits aside for "Use my version".
 */
export function clearRestoredCaches({ dates = [], pages = [] }, storage = window.localStorage) {
  const cleared = [];
  dates.forEach((date) => {
    const key = `${DAY_KEY_PREFIX}${date}`;
    const raw = storage.getItem(key);
    if (raw == null) return;
    let copy = null;
    try { copy = JSON.parse(raw); } catch (e) { copy = null; }
    if (copy && copy.synced === false) return;
    storage.removeItem(key);
    storage.removeItem(`${CONFLICT_KEY_PREFIX}${date}`);
    cleared.push(key);
  });
  pages.forEach((page) => {
    if (page === 'backlog' || page === 'recurring-tasks') {
      if (storage.getItem(page) != null) { storage.removeItem(page); cleared.push(page); }
    }
  });
  return cleared;
}
