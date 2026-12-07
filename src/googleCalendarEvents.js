// T-009: Google Calendar events on the dashboard (Google -> app). Owned by T-009.
//
// The backend keeps a synced cache of the user's Google events
// (GET /api/google-calendar/import/events, see the backend's routes/googleCalendarImport.js).
// This module:
//   - calls the import endpoints (events, Sync now, state),
//   - caches events per local day in localStorage (`gcal-events:<YYYY-MM-DD>`) so the
//     dashboard paints them immediately and refreshes in the background
//     (stale-while-revalidate); the cache is dropped on disconnect, on logout and when
//     the status says Google isn't connected,
//   - decides when to refresh (dashboard open / visible range change, tab visible again
//     after > 5 min, every 10 min, Sync now) and de-duplicates requests,
//   - exports `googleEventsMixin`, which gives the dashboard `googleItems` (date -> items).
// Logged out, not connected or import turned off: no import requests and nothing shown.
import store from './store';
import { instance as axios } from './axios';
import { getGoogleStatus } from './googleCalendar';
import { addDays, startOfWeek, getTodayDate } from './date';
import { eventsByLocalDate, googleItemsByDate } from './components/CalendarComponents/googleCalendarItems';

export const CACHE_PREFIX = 'gcal-events:';
const STATUS_TTL_MS = 5 * 60 * 1000;
const RANGE_MEMO_MS = 30 * 1000;           // same range again within 30 s: cache only
const VISIBLE_REFRESH_MS = 5 * 60 * 1000;  // tab visible again and data older than this
const POLL_MS = 10 * 60 * 1000;            // while the dashboard is open
const STALE_RETRY_MS = 30 * 1000;          // backend answered stale (slow Google): ask again once
const CACHE_KEEP_PAST_DAYS = 70;

const rangeMemo = new Map(); // `${from}|${to}` -> time of the last successful fetch
const inflight = new Map();  // `${from}|${to}|${force}` -> promise of the request in flight
const listeners = new Set(); // controllers repaint when the cache is cleared
let statusMemo = { at: 0, status: null, promise: null };

// ── localStorage cache ──────────────────────────────────────────────────────

const cacheKey = (date) => `${CACHE_PREFIX}${date}`;

/** { syncedAt, fetchedAt, events } for a local date, or null. */
export function readCachedDay(date) {
  try {
    const parsed = JSON.parse(localStorage.getItem(cacheKey(date)) || 'null');
    return parsed && Array.isArray(parsed.events) ? parsed : null;
  } catch (e) {
    return null;
  }
}

function writeCachedDays(dates, events, syncedAt) {
  const byDate = eventsByLocalDate(events, dates);
  const fetchedAt = new Date().toISOString();
  try {
    dates.forEach((d) => localStorage.setItem(cacheKey(d), JSON.stringify({ syncedAt, fetchedAt, events: byDate[d] })));
  } catch (e) {
    // Storage full: the cache is only an optimisation.
    console.warn('Google events cache not written:', e);
  }
}

let pruned = false;
function pruneCache() {
  if (pruned) return;
  pruned = true;
  const oldest = addDays(getTodayDate(), -CACHE_KEEP_PAST_DAYS);
  cacheKeys().forEach((k) => { if (k.slice(CACHE_PREFIX.length) < oldest) localStorage.removeItem(k); });
}

function cacheKeys() {
  const keys = [];
  for (let i = 0; i < localStorage.length; i += 1) {
    const k = localStorage.key(i);
    if (k && k.startsWith(CACHE_PREFIX)) keys.push(k);
  }
  return keys;
}

/** Drop every cached Google event in this browser (disconnect, logout, import off). */
export function clearGoogleEventsCache() {
  cacheKeys().forEach((k) => localStorage.removeItem(k));
  rangeMemo.clear();
  listeners.forEach((fn) => fn());
}

// ── is the import active? (connected + import enabled) ──────────────────────

const importEnabled = (status) => !!status && status.connected === true && status.settings?.import?.enabled !== false;

function rememberStatus(status) {
  statusMemo = { at: Date.now(), status, promise: null };
  if (!status || status.connected !== true) clearGoogleEventsCache();
}

async function importActive() {
  if (!store.state.isAuthenticated) return false;
  if (statusMemo.status && Date.now() - statusMemo.at < STATUS_TTL_MS) return importEnabled(statusMemo.status);
  if (!statusMemo.promise) {
    statusMemo.promise = getGoogleStatus()
      .then((status) => { rememberStatus(status); return status; })
      .catch(() => { statusMemo.promise = null; return null; });
  }
  const status = await statusMemo.promise;
  return importEnabled(status);
}

/** Forget the remembered status and recent ranges (after settings changes or Sync now). */
export function invalidateGoogleImport() {
  statusMemo = { at: 0, status: null, promise: null };
  rangeMemo.clear();
}

// Keep the cache honest whatever page talks to the API: a disconnect, or a status saying
// Google isn't connected, drops the cache; logging out drops it too.
axios.interceptors.response.use((response) => {
  const url = String(response?.config?.url || '');
  if (/\/google-calendar\/disconnect$/.test(url)) {
    invalidateGoogleImport();
    clearGoogleEventsCache();
  } else if (/\/google-calendar\/status$/.test(url) && response.data && typeof response.data === 'object') {
    rememberStatus(response.data);
  }
  return response;
});
store.subscribe((mutation) => {
  if (mutation.type === 'LOGOUT') {
    invalidateGoogleImport();
    clearGoogleEventsCache();
  }
});

// ── API ─────────────────────────────────────────────────────────────────────

/** GET /import/events for local dates from..to; concurrent identical requests share one call. */
export function fetchGoogleEvents(from, to, { force = false } = {}) {
  const key = `${from}|${to}|${force}`;
  if (!inflight.has(key)) {
    const params = { from, to };
    if (force) params.force = 1;
    const p = axios.get('/google-calendar/import/events', { params })
      .then(({ data }) => data)
      .finally(() => inflight.delete(key));
    inflight.set(key, p);
  }
  return inflight.get(key);
}

/** Sync now: POST /import/sync -> { synced, throttled, backingOff, stale, syncedAt, lastError, calendars } */
export async function syncGoogleEventsNow() {
  const { data } = await axios.post('/google-calendar/import/sync');
  invalidateGoogleImport();
  return data;
}

/** Sync status for settings (no Google calls): { enabled, syncedAt, lastError, backoffUntil, calendars } */
export async function getGoogleImportState() {
  const { data } = await axios.get('/google-calendar/import/state');
  return data;
}

// ── refresh controller ─────────────────────────────────────────────────────

/** The range to fetch for the visible dates: a single day fetches its whole week. */
function fetchRange(dates) {
  if (dates.length === 1) {
    const from = startOfWeek(dates[0]);
    return { from, to: addDays(from, 6) };
  }
  const sorted = [...dates].sort();
  return { from: sorted[0], to: sorted[sorted.length - 1] };
}

function rangeDates(from, to) {
  const out = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

/**
 * Keeps Google items for the visible dates fresh.
 * onChange(itemsByDate) receives date -> Google items for the current dates ({} = nothing).
 */
export function createGoogleEventsController({ onChange }) {
  let dates = [];
  let lastSuccessAt = 0;
  let pollTimer = null;
  let retryTimer = null;
  let generation = 0;
  let destroyed = false;

  const emitFromCache = () => {
    if (!dates.length || !store.state.isAuthenticated) { onChange({}); return; }
    const events = [];
    const seen = new Set();
    dates.forEach((d) => (readCachedDay(d)?.events || []).forEach((ev) => {
      if (!seen.has(ev.id)) { seen.add(ev.id); events.push(ev); }
    }));
    onChange(googleItemsByDate(events, dates));
  };

  async function load({ force = false, useMemo = false } = {}) {
    if (destroyed || !dates.length) return;
    const gen = ++generation;
    if (!(await importActive())) {
      if (gen === generation) onChange({});
      return;
    }
    const { from, to } = fetchRange(dates);
    const memoKey = `${from}|${to}`;
    if (useMemo && !force && Date.now() - (rangeMemo.get(memoKey) || 0) < RANGE_MEMO_MS) return;
    try {
      const data = await fetchGoogleEvents(from, to, { force });
      if (destroyed) return;
      if (data && data.enabled === false) {
        clearGoogleEventsCache();
        if (gen === generation) onChange({});
        return;
      }
      writeCachedDays(rangeDates(from, to), data?.events || [], data?.syncedAt || null);
      pruneCache();
      rangeMemo.set(memoKey, Date.now());
      lastSuccessAt = Date.now();
      if (gen === generation) emitFromCache();
      if (data?.stale && !retryTimer) {
        retryTimer = setTimeout(() => { retryTimer = null; load(); }, STALE_RETRY_MS);
      }
    } catch (err) {
      const status = err?.response?.status;
      if (status === 409) {
        // not connected / revoked meanwhile
        rememberStatus({ connected: false, status: err.response.data?.error || null });
        if (gen === generation) onChange({});
      }
      // network / server errors: keep showing the cache
    }
  }

  const onVisible = () => {
    if (document.visibilityState === 'visible' && Date.now() - lastSuccessAt > VISIBLE_REFRESH_MS) load();
  };
  const onCacheCleared = () => { if (!destroyed) emitFromCache(); };
  document.addEventListener('visibilitychange', onVisible);
  listeners.add(onCacheCleared);
  pollTimer = setInterval(() => load(), POLL_MS);

  return {
    /** Show these dates (the dashboard's visible range); [] hides Google events. */
    setDates(next, { initial = false } = {}) {
      dates = [...(next || [])];
      emitFromCache(); // paint the cache first
      return load({ useMemo: !initial });
    },
    refresh(opts) { return load(opts); },
    destroy() {
      destroyed = true;
      clearInterval(pollTimer);
      clearTimeout(retryTimer);
      document.removeEventListener('visibilitychange', onVisible);
      listeners.delete(onCacheCleared);
    },
  };
}

/**
 * Dashboard mixin: provides `googleItems` (date -> read-only Google items) for the visible dates.
 * Expects the component to have `calendarView`, `currentDate` and `rangeDates`.
 */
export const googleEventsMixin = {
  data() {
    return { googleItems: {} };
  },
  computed: {
    googleDates() {
      if (this.calendarView === 'day') return [this.currentDate];
      if (this.calendarView === 'week' || this.calendarView === 'month') return this.rangeDates;
      return []; // board: tasks only
    },
  },
  watch: {
    googleDates(next, prev) {
      if (this.$_gcal && next.join() !== (prev || []).join()) this.$_gcal.setDates(next);
    },
    '$store.state.isAuthenticated'(now) {
      if (this.$_gcal) this.$_gcal.setDates(now ? this.googleDates : [], { initial: true });
    },
  },
  mounted() {
    this.$_gcal = createGoogleEventsController({ onChange: (items) => { this.googleItems = items; } });
    this.$_gcal.setDates(this.googleDates, { initial: true });
  },
  beforeUnmount() {
    if (this.$_gcal) this.$_gcal.destroy();
    this.$_gcal = null;
  },
};
