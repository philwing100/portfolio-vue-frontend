// The backup file format (T-035) and the browser half of restoring one (T-042). No imports, so the
// Node unit spec (e2e/backup-unit.spec.js) can load it; src/backup.js adds the network calls.
//
// File: { format: 'portfolio-backup', version: 1, exportedAt, account: { email } | null,
//         lists, streaks, flashcards: { folders, sets, cards }, googleCalendar,   (server part, logged in)
//         device: { localStorage: { key: value } } }                               (this browser)

export const BACKUP_FORMAT = 'portfolio-backup';
export const BACKUP_VERSION = 1;
export const LAST_EXPORTED_KEY = 'backup:lastExportedAt';
export const DAY_KEY_PREFIX = 'dashboard-list-object:';
export const CONFLICT_KEY_PREFIX = 'dashboard-list-conflict:';

// Keys left out of device.localStorage: the session token (and anything credential-like) and our
// own bookkeeping.
const EXCLUDED_KEYS = new Set(['token', LAST_EXPORTED_KEY]);
const SECRET_KEY_RE = /token|secret|password|credential/i;

export const isExcludedKey = (key) => EXCLUDED_KEYS.has(key) || SECRET_KEY_RE.test(key);

// Never written back by a restore, even if a file has them: an old review queue would send old
// reviews again, and the offline-deck index points at cards in IndexedDB that aren't in the file.
const NEVER_RESTORED = new Set(['study-review-queue', 'study-offline-decks']);
// Device copies of server data. Signed in, the server's data wins, so these aren't restored.
const SERVER_CACHE_KEYS = new Set(['backlog', 'recurring-tasks', 'streaks']);
export const isServerCacheKey = (key) => SERVER_CACHE_KEYS.has(key)
  || key.startsWith(DAY_KEY_PREFIX) || key.startsWith(CONFLICT_KEY_PREFIX);

function parseMaybeJson(raw) {
  try { return JSON.parse(raw); } catch (e) { return raw; }
}

/** { localStorage: { key: value } } for every key this app keeps on this device, sorted by key. */
export function readDeviceData(storage) {
  const keys = [];
  for (let i = 0; i < storage.length; i += 1) {
    const key = storage.key(i);
    if (key != null && !isExcludedKey(key)) keys.push(key);
  }
  const out = {};
  keys.sort().forEach((key) => { out[key] = parseMaybeJson(storage.getItem(key)); });
  return { localStorage: out };
}

// ── validation ─────────────────────────────────────────────────────────────
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export const RESTORE_MESSAGES = {
  not_json: "This file isn't a Portfolio backup (it isn't JSON).",
  not_backup: "This isn't a Portfolio backup.",
  newer_version: 'This backup was made by a newer version of the app. Reload the page and try again.',
  bad_shape: 'This backup file is damaged',
  empty: 'This backup is empty: there is nothing to restore.',
};

const fail = (reason, path) => ({
  ok: false, reason, path: path || null,
  message: reason === 'bad_shape' ? `${RESTORE_MESSAGES.bad_shape} (${path}).` : RESTORE_MESSAGES[reason],
});

/**
 * Check a parsed file before anything is sent: { ok: true } or { ok: false, reason, path, message }.
 * The backend validates every row again; this catches the wrong file and a newer format early.
 */
export function validateBackupFile(backup) {
  if (!isObj(backup) || backup.format !== BACKUP_FORMAT) return fail('not_backup', 'format');
  if (!Number.isInteger(backup.version) || backup.version < 1) return fail('not_backup', 'version');
  if (backup.version > BACKUP_VERSION) return fail('newer_version', 'version');

  if (backup.lists != null) {
    if (!Array.isArray(backup.lists)) return fail('bad_shape', 'lists');
    for (let i = 0; i < backup.lists.length; i += 1) {
      const e = backup.lists[i];
      if (!isObj(e)) return fail('bad_shape', `lists[${i}]`);
      if (e.parent_page != null) { // legacy title rows (no parent_page) are skipped by the backend
        if (typeof e.parent_page !== 'string' || !e.parent_page) return fail('bad_shape', `lists[${i}].parent_page`);
        if (typeof e.date !== 'string' || !DATE_RE.test(e.date)) return fail('bad_shape', `lists[${i}].date`);
        if (!Array.isArray(e.lists)) return fail('bad_shape', `lists[${i}].lists`);
      }
    }
  }
  if (backup.streaks != null && !Array.isArray(backup.streaks)) return fail('bad_shape', 'streaks');
  if (backup.flashcards != null) {
    if (!isObj(backup.flashcards)) return fail('bad_shape', 'flashcards');
    for (const part of ['folders', 'sets', 'cards']) {
      if (backup.flashcards[part] != null && !Array.isArray(backup.flashcards[part])) return fail('bad_shape', `flashcards.${part}`);
    }
  }
  if (backup.device != null) {
    if (!isObj(backup.device) || (backup.device.localStorage != null && !isObj(backup.device.localStorage))) {
      return fail('bad_shape', 'device.localStorage');
    }
  }
  const hasServer = ['lists', 'streaks', 'flashcards'].some((k) => backup[k] != null);
  const hasDevice = isObj(backup.device?.localStorage) && Object.keys(backup.device.localStorage).length > 0;
  if (!hasServer && !hasDevice) return fail('empty');
  return { ok: true };
}

/** Parse a file's text; JSON errors become a validation result. */
export function parseBackupText(text) {
  let backup;
  try { backup = JSON.parse(text); } catch (e) { return { backup: null, check: fail('not_json') }; }
  return { backup, check: validateBackupFile(backup) };
}

/** The part sent to POST /import: everything but the device block (the browser restores that). */
export function serverPart(backup, policy) {
  // eslint-disable-next-line no-unused-vars
  const { device, ...rest } = backup;
  return { ...rest, policy: { lists: policy === 'replace' ? 'replace' : 'keep' } };
}

// ── device part ────────────────────────────────────────────────────────────
const normalize = (v) => {
  if (Array.isArray(v)) return v.map(normalize);
  if (isObj(v)) return Object.keys(v).sort().reduce((acc, k) => { acc[k] = normalize(v[k]); return acc; }, {});
  return v;
};
const same = (a, b) => JSON.stringify(normalize(a)) === JSON.stringify(normalize(b));

/**
 * What restoring device.localStorage would do: { add, identical, conflict, skipped } (arrays of keys).
 * Never the token or other excluded keys; signed in, never the device copies of server data.
 */
export function planDeviceRestore(backup, storage, { loggedIn = false } = {}) {
  const plan = { add: [], identical: [], conflict: [], skipped: [] };
  const local = backup?.device?.localStorage;
  if (!isObj(local)) return plan;
  Object.keys(local).sort().forEach((key) => {
    if (isExcludedKey(key) || NEVER_RESTORED.has(key) || (loggedIn && isServerCacheKey(key))) {
      plan.skipped.push(key);
      return;
    }
    const raw = storage.getItem(key);
    if (raw == null) plan.add.push(key);
    else if (same(parseMaybeJson(raw), local[key])) plan.identical.push(key);
    else plan.conflict.push(key);
  });
  return plan;
}

/** Write the planned keys: added ones always, differing ones only with policy 'replace'. */
export function applyDeviceRestore(backup, plan, storage, policy = 'keep') {
  const local = backup.device.localStorage;
  const keys = [...plan.add, ...(policy === 'replace' ? plan.conflict : [])];
  keys.forEach((key) => {
    if (isExcludedKey(key)) return; // belt and braces: never the token
    const value = local[key];
    storage.setItem(key, typeof value === 'string' ? value : JSON.stringify(value));
  });
  return keys;
}

// ── text ───────────────────────────────────────────────────────────────────
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const PAGE_NAMES = { backlog: 'the backlog', 'recurring-tasks': 'the recurring tasks' };
const dayKeys = (keys) => keys.filter((k) => k.startsWith(DAY_KEY_PREFIX));

/** "Adds 12 days, 2 habits, 1 deck (40 cards). 3 days differ from what's here now." */
export function previewText({ serverPlan = null, devicePlan }) {
  if (serverPlan) {
    const { lists, streaks, flashcards } = serverPlan;
    const parts = [plural(lists.addDays ?? lists.add, 'day'), plural(streaks.add, 'habit'),
      `${plural(flashcards.sets.add, 'deck')} (${plural(flashcards.cards.add, 'card')})`];
    let text = `Adds ${parts.join(', ')}.`;
    const days = (lists.conflictDates || []).length;
    const pages = (lists.conflictPages || []).map((p) => PAGE_NAMES[p] || `the ${p} page`);
    const differ = [days ? plural(days, 'day') : null, ...pages].filter(Boolean);
    if (differ.length) {
      const list = differ.length > 1 ? `${differ.slice(0, -1).join(', ')} and ${differ[differ.length - 1]}` : differ[0];
      const one = differ.length === 1 && (days === 1 || !days);
      text += ` ${list.charAt(0).toUpperCase()}${list.slice(1)} ${one ? 'differs' : 'differ'} from what's here now.`;
    } else {
      text += ' Nothing here differs from the backup.';
    }
    const settings = devicePlan.add.length + devicePlan.conflict.length;
    if (settings) text += ` Also ${plural(settings, 'setting')} on this device.`;
    return text;
  }
  const addDays = dayKeys(devicePlan.add).length;
  const addOther = devicePlan.add.length - addDays;
  const differ = devicePlan.conflict.length;
  let text = `Adds ${plural(addDays, 'day')} and ${plural(addOther, 'other item')} on this device.`;
  if (differ) text += ` ${plural(differ, 'item')} ${differ === 1 ? 'differs' : 'differ'} from what's here now.`;
  else text += ' Nothing here differs from the backup.';
  return text;
}

/** "Restored: 12 days added, 3 replaced, 2 habits, 1 deck (40 cards)." */
export function restoredText({ applied = null, deviceKeys = [] }) {
  const parts = [];
  if (applied) {
    parts.push(`${plural(applied.lists.added, 'day')} added`);
    if (applied.lists.replaced) parts.push(`${applied.lists.replaced} replaced`);
    parts.push(plural(applied.streaks.added, 'habit'));
    parts.push(`${plural(applied.flashcards.sets.added, 'deck')} (${plural(applied.flashcards.cards.added, 'card')})`);
  }
  if (deviceKeys.length || !applied) parts.push(`${plural(deviceKeys.length, 'item')} on this device`);
  return `Restored: ${parts.join(', ')}.`;
}
