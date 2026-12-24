// Dashboard day saves (T-039): which days' local copies haven't reached the backend yet, sending
// them (one save per date at a time, newest copy only, retried with back-off), and matching a
// local copy against the backend's when a day loads, so an edit made offline or during an API
// error is never silently replaced by an older backend copy.
//
// Used by the dayLists mixin (Dashboard, Board) and started at app start (`startDaySync()` in
// main.js), so days left unsaved by an earlier visit are sent too.
//
// Stored day (`dashboard-list-object:<date>`):
//   { parent_page, date, lists, timestamp,   // timestamp: when this copy was made
//     synced, baseTimestamp, userId }        // T-039
//   - synced: false = edited on this device and not yet confirmed by the backend. Only `userId`'s
//     login sends it. Missing (copies stored before T-039) counts as synced.
//   - baseTimestamp: the backend timestamp of the copy this one was made from (null: never
//     matched against the backend, e.g. the default list created while the day was loading).
// When the backend copy wins over unsent edits that had content, the local copy is kept under
// `dashboard-list-conflict:<date>` (one per day) and `daySyncState.conflictDate` is set.
//
// Sending: right after the debounced edit (the mixin), when the day is opened (after its load),
// on a back-off timer (5 s doubling to 60 s) after a failure, on `online`, when the tab becomes
// visible, at app start, after logging in, and from the status pill's Retry button.

import { reactive } from 'vue';
import store from './store';
import { getList, createList } from './api.js';
import { DEFAULT_ITEM_COLOR } from '@/theme';

export const DASHBOARD_LIST_STORAGE_PREFIX = 'dashboard-list-object:';
export const DASHBOARD_CONFLICT_PREFIX = 'dashboard-list-conflict:';
export const RETRY_DELAYS = [5000, 10000, 20000, 40000, 60000];
const SAVING_VISIBLE_AFTER_MS = 1000;

export const daySyncState = reactive({
  online: typeof navigator === 'undefined' ? true : navigator.onLine !== false,
  unsynced: 0,        // days of the current user not yet on the backend
  failed: false,      // the last save (or load) attempt failed; a retry is scheduled
  saving: false,      // a save has been in flight for more than ~1 s
  conflictDate: null, // a day whose unsent edits were kept aside (notice shown)
});

// ── stored days ───────────────────────────────────────────────────────────

export function dayStorageKey(date) {
  return `${DASHBOARD_LIST_STORAGE_PREFIX}${date}`;
}

export function conflictStorageKey(date) {
  return `${DASHBOARD_CONFLICT_PREFIX}${date}`;
}

/** The stored list object for `date` from localStorage, or null. */
export function readStoredDay(date) {
  try {
    const raw = localStorage.getItem(dayStorageKey(date));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.lists)) return null;
    return parsed;
  } catch (error) {
    console.warn('Failed to read stored dashboard list:', error);
    return null;
  }
}

export function readConflict(date) {
  try {
    const parsed = JSON.parse(localStorage.getItem(conflictStorageKey(date)) || 'null');
    return parsed && Array.isArray(parsed.lists) ? parsed : null;
  } catch (error) {
    return null;
  }
}

export function normalizeLists(lists) {
  return (Array.isArray(lists) ? lists : []).map((list, index) => ({
    title: list.title || `List ${index + 1}`,
    items: Array.isArray(list.items) ? list.items : [],
    visible: list.visible !== false,
    color: list.color || DEFAULT_ITEM_COLOR,
  }));
}

export function buildListObject(date, lists, timestamp) {
  return {
    parent_page: 'dashboard',
    date,
    lists,
    timestamp: timestamp || new Date().toISOString(),
  };
}

function writeDay(obj) {
  localStorage.setItem(dayStorageKey(obj.date), JSON.stringify(obj));
}

/** A stored copy without the T-039 marker fields (what the backend gets). */
function withoutMarker(obj) {
  const { synced, baseTimestamp, userId, ...rest } = obj; // eslint-disable-line no-unused-vars
  return rest;
}

export function currentUserId() {
  if (!store.state.isAuthenticated) return null;
  const u = store.state.user || {};
  return u.id ?? u.email ?? null;
}

const sameUser = (a, b) => a != null && b != null && String(a) === String(b);
const sameInstant = (a, b) => {
  const x = Date.parse(a);
  return !Number.isNaN(x) && x === Date.parse(b);
};
const listsJson = (lists) => JSON.stringify(normalizeLists(lists));

/** True when `stored` holds `uid`'s edits that the backend hasn't confirmed yet. */
export function isUnsynced(stored, uid = currentUserId()) {
  return !!stored && stored.synced === false && sameUser(stored.userId, uid);
}

/** Lists with at least one item the user wrote (a lone empty default row doesn't count). */
export function hasContent(lists) {
  return normalizeLists(lists).some((l) => l.items.some((i) => i && String(i.textString || '').trim()));
}

/**
 * The copy to store for a local edit of `date`: marked unsynced for the logged-in user, based on
 * whatever backend copy the stored one was based on. Logged out, an edit is local only (no
 * marker), unless it lands on a copy someone's login still has to send.
 */
export function localEditCopy(date, lists) {
  const stored = readStoredDay(date);
  const copy = buildListObject(date, lists);
  const uid = currentUserId();
  if (uid != null) {
    let base = null;
    if (stored && stored.synced === false) base = sameUser(stored.userId, uid) ? stored.baseTimestamp || null : null;
    else if (stored) base = stored.baseTimestamp || stored.timestamp || null;
    return { ...copy, synced: false, baseTimestamp: base, userId: uid };
  }
  if (stored && stored.synced === false) {
    return { ...copy, synced: false, baseTimestamp: stored.baseTimestamp || null, userId: stored.userId ?? null };
  }
  return copy;
}

/** The copy to store for the backend's version of a day (or one the backend just confirmed). */
export function backendCopy(date, lists, timestamp) {
  return { ...buildListObject(date, lists, timestamp), synced: true, baseTimestamp: timestamp || null };
}

/**
 * Which copy of a day wins, given the stored local copy and the backend's response data:
 *   'none'     backend has nothing and there is nothing to send
 *   'same'     same lists on both sides
 *   'backend'  show and store the backend copy (the local one was synced, or had nothing in it)
 *   'local'    keep the unsent local copy and send it: the backend has nothing, or still has the
 *              copy the local one was based on, or an older one
 *   'conflict' the backend copy wins (changed elsewhere after this copy's base, and newer, or the
 *              local copy was never matched against the backend); the local copy is kept aside
 *   'aside'    like 'conflict' for another user's unsent copy (kept aside without a notice)
 */
export function reconcileDay(stored, data, uid = currentUserId()) {
  const remote = data && Array.isArray(data.lists) ? normalizeLists(data.lists) : null;
  const unsynced = isUnsynced(stored, uid);
  if (!remote) return unsynced ? 'local' : 'none';
  if (stored && listsJson(stored.lists) === JSON.stringify(remote)) return 'same';
  if (!unsynced) return stored && stored.synced === false && hasContent(stored.lists) ? 'aside' : 'backend';
  const remoteTs = data.timestamp || null;
  const base = stored.baseTimestamp || null;
  if (base && (!remoteTs || sameInstant(base, remoteTs) || Date.parse(stored.timestamp) > Date.parse(remoteTs))) {
    return 'local';
  }
  return hasContent(stored.lists) ? 'conflict' : 'backend';
}

/**
 * Store the outcome of reconcileDay for `date`. Returns the backend lists to show, or null when
 * the local copy stays.
 */
export function applyReconcile(date, outcome, stored, data) {
  const remoteTs = (data && data.timestamp) || null;
  if (outcome === 'same') {
    if (stored.synced === false || !stored.timestamp || stored.baseTimestamp !== remoteTs) {
      writeDay({ ...withoutMarker(stored), timestamp: stored.timestamp || remoteTs || new Date().toISOString(), synced: true, baseTimestamp: remoteTs });
    }
    recount();
    return null;
  }
  if (outcome === 'backend' || outcome === 'conflict' || outcome === 'aside') {
    const remote = normalizeLists(data.lists);
    if (outcome !== 'backend') {
      localStorage.setItem(conflictStorageKey(date), JSON.stringify({
        ...stored, keptAt: new Date().toISOString(), backendTimestamp: remoteTs,
      }));
      if (outcome === 'conflict') daySyncState.conflictDate = date;
      console.info('[dashboard] backend copy is newer; unsent local edits kept aside', { date });
    }
    writeDay(backendCopy(date, remote, remoteTs));
    recount();
    return remote;
  }
  return null;
}

// ── status ────────────────────────────────────────────────────────────────

const unsyncedMarker = '"synced":false';

/** Dates with unsent edits of `uid`, oldest first. */
export function unsyncedDates(uid = currentUserId()) {
  if (uid == null) return [];
  const dates = [];
  for (let i = 0; i < localStorage.length; i += 1) {
    const key = localStorage.key(i);
    if (!key || !key.startsWith(DASHBOARD_LIST_STORAGE_PREFIX)) continue;
    const raw = localStorage.getItem(key);
    if (!raw || !raw.includes(unsyncedMarker)) continue;
    const date = key.slice(DASHBOARD_LIST_STORAGE_PREFIX.length);
    if (isUnsynced(readStoredDay(date), uid)) dates.push(date);
  }
  return dates.sort();
}

/** Update `daySyncState.unsynced` (after an edit, a save, a load, another tab's change). */
export function recount() {
  daySyncState.unsynced = unsyncedDates().length;
  if (!daySyncState.unsynced) daySyncState.failed = false;
}

/** Unsent edits of the logged-in user (the "leave site?" prompt). */
export function hasUnsavedEdits() {
  return unsyncedDates().length > 0;
}

let retryTimer = null;
let retryStep = 0;

export function retryDelay(step) {
  return RETRY_DELAYS[Math.min(step, RETRY_DELAYS.length - 1)];
}

function scheduleRetry() {
  if (retryTimer || !daySyncState.online || !daySyncState.unsynced) return;
  const delay = retryDelay(retryStep);
  retryStep += 1;
  retryTimer = setTimeout(() => {
    retryTimer = null;
    flushUnsynced({ reason: 'retry' });
  }, delay);
}

function resetRetry() {
  clearTimeout(retryTimer);
  retryTimer = null;
  retryStep = 0;
}

/** A save or a day load failed: show "Not saved yet" (if anything is unsent) and retry later. */
export function noteFailure({ scheduleRetry: retry = true } = {}) {
  recount();
  daySyncState.failed = true; // (after recount: a failed load with nothing unsent yet still counts)
  if (retry) scheduleRetry();
}

function noteSuccess() {
  recount();
  if (!daySyncState.unsynced) resetRetry();
}

let savingCount = 0;
let savingTimer = null;

function beginSaving() {
  savingCount += 1;
  if (savingTimer || daySyncState.saving) return;
  savingTimer = setTimeout(() => {
    savingTimer = null;
    if (savingCount > 0) daySyncState.saving = true;
  }, SAVING_VISIBLE_AFTER_MS);
}

function endSaving() {
  savingCount = Math.max(0, savingCount - 1);
  if (savingCount) return;
  clearTimeout(savingTimer);
  savingTimer = null;
  daySyncState.saving = false;
}

// ── listeners (open pages) ────────────────────────────────────────────────

const listeners = new Set();

/**
 * Hear about days saved (`onSaved(date)`), days whose stored copy was replaced by the backend's
 * (`onReplaced(date)`), and "try again now" moments (`onWake()`: online, tab visible, Retry).
 * Returns the unsubscribe function.
 */
export function subscribeDaySync(handlers) {
  listeners.add(handlers);
  return () => listeners.delete(handlers);
}

function emit(name, ...args) {
  listeners.forEach((l) => {
    try {
      if (typeof l[name] === 'function') l[name](...args);
    } catch (error) {
      console.warn(`Day sync listener ${name} failed:`, error);
    }
  });
}

// Dates an open page is still loading: their load decides what is sent, so the retry loop
// leaves them alone (T-007: a default list made while loading must not be sent).
const loadPending = new Map(); // date -> count

export function setLoadPending(date, pending) {
  const n = (loadPending.get(date) || 0) + (pending ? 1 : -1);
  if (n > 0) loadPending.set(date, n);
  else loadPending.delete(date);
}

// ── sending ───────────────────────────────────────────────────────────────

// date -> promise of the save (or check) in flight for it. Shared by every page using the
// mixin, so a page that opens a day right after another page saved it waits for that save
// instead of loading the older backend copy.
const inFlight = new Map();
// Dates matched against the backend this visit (loaded or saved): their unsent copy is sent as is.
const verified = new Set();

function chain(date, task) {
  const previous = inFlight.get(date) || Promise.resolve();
  const run = previous.then(task).catch((error) => {
    console.warn('Day sync failed:', error);
    return false;
  });
  inFlight.set(date, run);
  run.then(() => {
    if (inFlight.get(date) === run) inFlight.delete(date);
  });
  return run;
}

/** Resolves when the save in flight for `date` (if any) has finished. */
export function waitForSave(date) {
  return inFlight.get(date) || Promise.resolve();
}

/** The day's backend copy was loaded and matched against the local one (dayLists mixin). */
export function markVerified(date) {
  verified.add(date);
}

/**
 * Send the newest stored copy of `date` if it has unsent edits. Saves of one date run one after
 * another. Resolves true when nothing is left to send, false when it stays unsent.
 */
export function saveDay(date) {
  return chain(date, () => sendNewest(date));
}

async function sendNewest(date) {
  const uid = currentUserId();
  if (!isUnsynced(readStoredDay(date), uid)) return true;
  if (!daySyncState.online) {
    noteFailure(); // the `online` event sends it
    return false;
  }
  beginSaving();
  try {
    await store.dispatch('checkAuth');
    if (!sameUser(currentUserId(), uid)) return false; // logged out meanwhile: stays local
    const stored = readStoredDay(date); // newest copy (an edit may have landed meanwhile)
    if (!isUnsynced(stored, uid)) return true;
    const payload = withoutMarker(stored);
    const response = await createList({ ...payload, parent_page: payload.parent_page || 'dashboard' });
    const savedTs = (response && response.data && response.data.timestamp) || stored.timestamp;
    const now = readStoredDay(date);
    if (now && now.timestamp === stored.timestamp && listsJson(now.lists) === listsJson(stored.lists)) {
      writeDay({ ...withoutMarker(now), synced: true, baseTimestamp: savedTs });
    } else if (isUnsynced(now, uid)) {
      writeDay({ ...now, baseTimestamp: savedTs }); // a newer edit, made on top of what was just saved
    }
    verified.add(date);
    console.info('[dashboard] saved lists to backend', { date, timestamp: stored.timestamp });
    emit('onSaved', date);
    daySyncState.failed = false;
    noteSuccess();
    return true;
  } catch (error) {
    console.warn('Failed to persist dashboard state to backend:', error);
    noteFailure();
    return false;
  } finally {
    endSaving();
  }
}

/** For a day not loaded this visit: load the backend copy, settle who wins, send if local does. */
async function checkAndSend(date) {
  const uid = currentUserId();
  if (!isUnsynced(readStoredDay(date), uid)) return true;
  if (!daySyncState.online) {
    noteFailure();
    return false;
  }
  let data;
  try {
    await store.dispatch('checkAuth');
    if (!sameUser(currentUserId(), uid)) return false;
    const response = await getList({ parent_page: 'dashboard', date });
    data = response && response.data;
  } catch (error) {
    console.warn('Failed to load a dashboard day before saving it:', error);
    noteFailure();
    return false;
  }
  const stored = readStoredDay(date);
  const outcome = reconcileDay(stored, data, uid);
  const shown = applyReconcile(date, outcome, stored, data);
  verified.add(date);
  if (shown) emit('onReplaced', date);
  if (outcome === 'local') return sendNewest(date);
  noteSuccess();
  return true;
}

let flushing = null;

/** Send every unsent day of the logged-in user (except days an open page is still loading). */
export function flushUnsynced({ reason = 'manual' } = {}) { // eslint-disable-line no-unused-vars
  if (flushing) return flushing;
  const run = (async () => {
    const uid = currentUserId();
    if (uid == null) return;
    for (const date of unsyncedDates(uid)) {
      if (loadPending.get(date)) continue;
      // eslint-disable-next-line no-await-in-loop
      if (verified.has(date)) await saveDay(date);
      // eslint-disable-next-line no-await-in-loop
      else await chain(date, () => checkAndSend(date));
    }
  })().catch((error) => console.warn('Sending unsaved dashboard days failed:', error));
  // (set after the run started: a run with nothing to await has already finished here)
  flushing = run;
  run.then(() => {
    if (flushing === run) flushing = null;
    recount();
  });
  return run;
}

/** The status pill's Retry: try open days' loads and every unsent day now. */
export function retryNow() {
  resetRetry();
  emit('onWake');
  return flushUnsynced({ reason: 'manual' });
}

// ── conflict copies ───────────────────────────────────────────────────────

/** Hide the "kept aside" notice (the copy stays under dashboard-list-conflict:<date>). */
export function dismissConflict() {
  daySyncState.conflictDate = null;
}

/**
 * Put the kept-aside copy of `date` back as the day's lists (an edit on top of the backend copy
 * now stored, so it wins on the next load) and send it. Returns the restored lists, or null.
 */
export function restoreConflict(date) {
  const kept = readConflict(date);
  if (!kept) return null;
  const current = readStoredDay(date);
  const lists = normalizeLists(kept.lists);
  const copy = localEditCopy(date, lists);
  if (current && current.synced !== false && copy.synced === false) {
    copy.baseTimestamp = current.baseTimestamp || current.timestamp || null;
  }
  writeDay(copy);
  localStorage.removeItem(conflictStorageKey(date));
  if (daySyncState.conflictDate === date) daySyncState.conflictDate = null;
  verified.add(date);
  recount();
  emit('onReplaced', date);
  saveDay(date);
  return lists;
}

// ── start-up ──────────────────────────────────────────────────────────────

let started = false;

/** Install listeners and send days left unsent by earlier visits. Safe to call more than once. */
export function startDaySync() {
  if (started) return flushUnsynced({ reason: 'start' });
  started = true;

  window.addEventListener('online', () => {
    daySyncState.online = true;
    resetRetry();
    emit('onWake');
    flushUnsynced({ reason: 'online' });
  });
  window.addEventListener('offline', () => {
    daySyncState.online = false;
    resetRetry();
  });
  // Another tab edited or saved a day.
  window.addEventListener('storage', (e) => {
    if (e.key === null || (e.key && e.key.startsWith(DASHBOARD_LIST_STORAGE_PREFIX))) recount();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    emit('onWake');
    if (daySyncState.unsynced) flushUnsynced({ reason: 'visible' });
  });
  window.addEventListener('beforeunload', (event) => {
    if (!hasUnsavedEdits()) return;
    event.preventDefault();
    event.returnValue = ''; // shows the browser's "leave site?" prompt
  });
  // logged in (or as someone else): that user's unsent days are sent. Watches the id, not the
  // user object, which every checkAuth replaces.
  store.watch(() => currentUserId(), () => {
    recount();
    flushUnsynced({ reason: 'login' });
  });

  recount();
  return flushUnsynced({ reason: 'start' });
}
