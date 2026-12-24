// T-010: put scheduled tasks on Google Calendar (app -> Google, with edits made in Google
// flowing back). The backend does the work (routes/googleCalendarExport.js); this module has
// the API calls, the dashboard's sync scheduler and the reload of days changed by a pull.
//
// No event data is kept in the browser: the backend reads the *stored* day lists, so the
// dashboard only tells it which days were saved (debounced 5 s, batched) and pulls every 10 min.
import { instance as axios } from './axios';
import { getGoogleStatus } from './googleCalendar';
import { getList } from './api';
import { readStoredDay, isUnsynced, backendCopy } from './daySync';

export const SYNC_DEBOUNCE_MS = 5000;
export const PULL_INTERVAL_MS = 10 * 60 * 1000;
const MAX_FOLLOW_UPS = 10; // "more" (write budget used up) follow-up calls in a row

/** The browser's IANA time zone (events are created at the tasks' local times in it). */
export function browserTimeZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch (e) {
    return 'UTC';
  }
}

// ── API ──────────────────────────────────────────────────────────────────

/** Turn the export on (creates the "Portfolio tasks" calendar if needed) and reconcile. */
export async function enableExport() {
  const { data } = await axios.post('/google-calendar/export/enable', { timeZone: browserTimeZone() });
  return data;
}

/** Turn the export off; removeCalendar also deletes the calendar (and its events) in Google. */
export async function disableExport(removeCalendar = false) {
  const { data } = await axios.post('/google-calendar/export/disable', { removeCalendar: !!removeCalendar });
  return data;
}

/** Pull Google changes and push the given saved days (full: the whole window, "Sync now"). */
export async function syncExport({ dates = [], full = false } = {}) {
  const { data } = await axios.post('/google-calendar/export/sync', { dates, timeZone: browserTimeZone(), full });
  return data;
}

/** Keep reconciling while the backend says its per-request write budget ran out. */
async function finishReconcile(result) {
  let r = result;
  for (let i = 0; i < MAX_FOLLOW_UPS && r && r.ok && r.more; i += 1) {
    // eslint-disable-next-line no-await-in-loop
    r = await syncExport({ full: true });
  }
  return r;
}

/** "Sync now": full reconcile of the window. */
export async function syncAll() {
  return finishReconcile(await syncExport({ full: true }));
}

/** Turn the export on and finish the initial reconcile. */
export async function enableAll() {
  return finishReconcile(await enableExport());
}

// ── dashboard scheduler ──────────────────────────────────────────────────

const STOP_CODES = ['not_connected', 'revoked', 'export_disabled', 'calendar_deleted'];

/**
 * Sync scheduler for the dashboard. Does nothing unless logged in, connected and export enabled.
 * @param {object} opts
 * @param {() => boolean} opts.isAuthenticated
 * @param {() => Promise} [opts.beforeRequest]  e.g. refresh the login token
 * @param {(dates: string[]) => any} opts.onChangedDates  days the backend changed (pulled from Google)
 */
export function createExportSync({ isAuthenticated, beforeRequest, onChangedDates }) {
  let enabled = false;
  let stopped = false;
  let timer = null;
  let pullTimer = null;
  let running = null;
  let followUps = 0;
  const pending = new Set();

  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(flush, SYNC_DEBOUNCE_MS);
  };

  function flush() {
    timer = null;
    const dates = [...pending];
    pending.clear();
    return run(dates);
  }

  async function run(dates, { quiet = false } = {}) {
    if (!enabled || !isAuthenticated()) return;
    if (running) {
      // one request at a time; queue the days for right after
      dates.forEach((d) => pending.add(d));
      if (!stopped) schedule();
      return;
    }
    running = (async () => {
      try {
        if (beforeRequest) await beforeRequest();
        if (!isAuthenticated()) return;
        const result = await syncExport({ dates });
        if (!quiet && !stopped && result && Array.isArray(result.changedDates) && result.changedDates.length) {
          await onChangedDates(result.changedDates);
        }
        if (result && result.more && !stopped && followUps < MAX_FOLLOW_UPS) {
          followUps += 1;
          dates.forEach((d) => pending.add(d));
          schedule();
        } else {
          followUps = 0;
        }
      } catch (error) {
        const code = error && error.response && error.response.data && error.response.data.error;
        if (STOP_CODES.includes(code)) {
          enabled = false; // turned off / disconnected elsewhere: stop calling
          clearInterval(pullTimer);
        }
        console.warn('[gcal-export] sync failed:', code || (error && error.message));
      } finally {
        running = null;
      }
    })();
    await running;
  }

  return {
    /** Check whether export is on; if so start the 10-minute pull (and pull once now). */
    async start() {
      if (!isAuthenticated()) return;
      try {
        const status = await getGoogleStatus();
        const exp = status && status.connected && status.settings && status.settings.export;
        enabled = !!(exp && exp.enabled);
      } catch (e) {
        enabled = false;
      }
      if (!enabled || stopped) return;
      pullTimer = setInterval(() => run([]), PULL_INTERVAL_MS);
      if (pending.size) flush(); // saves made while checking, plus the opening pull
      else run([]);
    },
    /** A day was saved to the backend. */
    notifySaved(date) {
      if (stopped || !date) return;
      pending.add(date);
      if (enabled) schedule();
    },
    pullNow: () => run([]),
    /** Dashboard closed: send what is still waiting, then stop. */
    stop() {
      stopped = true;
      clearTimeout(timer);
      clearInterval(pullTimer);
      if (enabled && pending.size) {
        const dates = [...pending];
        pending.clear();
        run(dates, { quiet: true });
      }
    },
    get enabled() { return enabled; },
  };
}

/**
 * Reload days whose stored lists the backend changed (Google edits pulled in), so the dashboard
 * shows them and doesn't save an older copy over them (T-007/T-008 guards). A day with a local
 * save pending is skipped: that save wins (conflict policy "app wins") and is pushed next.
 * @param vm the Dashboard component instance
 */
export async function reloadChangedDays(vm, dates) {
  // T-039: a day with unsent local edits keeps them (daySync sends them)
  const savePending = (date) => !!((vm.backendSaveTimers && vm.backendSaveTimers[date]) || (vm.heldSaves && vm.heldSaves[date]))
    || isUnsynced(readStoredDay(date));
  for (const date of dates) {
    if (savePending(date)) continue;
    let data = null;
    try {
      // eslint-disable-next-line no-await-in-loop
      const response = await getList({ parent_page: 'dashboard', date });
      data = response && response.data;
    } catch (e) {
      continue;
    }
    if (!data || !Array.isArray(data.lists) || savePending(date)) continue; // edited meanwhile: local wins

    const normalized = vm.normalizeLists(data.lists);
    // cache first, so the dailyLists watcher sees "unchanged" and doesn't save it back
    localStorage.setItem(vm.getStorageKey(date), JSON.stringify(backendCopy(date, normalized, vm.extractTimestamp(data))));
    if (date === vm.currentDate) vm.dailyLists = JSON.parse(JSON.stringify(normalized));
    if (Array.isArray(vm.rangeDates) && vm.rangeDates.includes(date)) vm.rangeLists = { ...vm.rangeLists, [date]: normalized };
  }
}
