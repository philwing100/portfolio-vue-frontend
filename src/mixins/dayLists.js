// Loading and saving one day's lists (`dailyLists` for `currentDate`), shared by the
// Dashboard and the Board page (T-011).
//
// - localStorage cache per day (`dashboard-list-object:<date>`), shown immediately
// - backend refresh when logged in. A synced local copy is replaced by the backend's when they
//   differ. A copy with unsent edits (`synced: false`, T-039) stays and is re-sent if the backend
//   still has the copy it was based on (or an older one); if the backend's is newer it wins and
//   the local copy is kept under `dashboard-list-conflict:<date>` (rules: `reconcileDay` in
//   ../daySync.js)
// - backend saves are debounced per date and held until that date's backend data has
//   loaded, so a default/empty list created while loading can't overwrite it (T-007). A failed
//   load keeps them held and is retried with back-off (5 s -> 60 s); the day stays editable
// - a failed save is retried by ../daySync.js (back-off, online, tab visible, app start, day
//   opened); only the newest copy of a day is sent. The status pill shows what isn't saved yet
// - recurring-task instances are added once the day has loaded (T-006)
// - items get stable ids, and a host with `exportSync` is told about each backend save (T-010)
// - items get `createdAt` (T-012); recurring-rule stats follow the day's instances; unfinished
//   tasks can be moved to the backlog or rolled over from a past day to today
//
// The host component provides nothing extra; it gets `dailyLists`, `currentDate` and
// `dayLoad` (a promise for the current day's load) plus the methods below.

import { mapState } from 'vuex';
import { getTodayDate } from '../date.js';
import { getList } from '../api.js';
import { loadRules, loadLocal, applyRules, saveRules, recordCreated, reconcileOutcomes } from '../recurring.js';
import { ensureItemIds } from '../itemIds.js';
import { ensureCreatedAt, leaveDay } from '../taskMeta.js';
// (backlog.js imports this module too; the cycle is fine: only functions are used, at call time)
import { loadBacklog, saveBacklog, backlogItemFromDayItem, appendItemsToDay } from '../backlog.js';
import {
  DASHBOARD_LIST_STORAGE_PREFIX, dayStorageKey, readStoredDay, normalizeLists, buildListObject,
  localEditCopy, reconcileDay, applyReconcile, saveDay, waitForSave, markVerified, setLoadPending,
  subscribeDaySync, noteFailure, recount, flushUnsynced, retryDelay, isUnsynced,
} from '../daySync.js';
import { registerDayPage, unregisterDayPage } from '../openDayPages.js';

// (re-exported: backlog.js, googleCalendarExport.js and older code import them from here)
export { DASHBOARD_LIST_STORAGE_PREFIX, dayStorageKey, readStoredDay, normalizeLists, buildListObject };

const BACKEND_SAVE_DELAY_MS = 1500;

export default {
  data() {
    return {
      dailyLists: [],
      currentDate: getTodayDate(),
      dayLoad: Promise.resolve(),
      backendSaveTimers: {},   // date -> timer id
      pendingSaves: {},        // date -> list object waiting for its timer
      // Backend saves are held per date until that date's backend data has loaded, so the
      // default list the UI creates while loading can't overwrite the real saved lists.
      backendLoaded: {},  // date -> true once refreshFromBackend succeeded for it
      heldSaves: {},      // date -> list object waiting for the backend load
      loadRetryTimers: {}, // date -> timer retrying a failed backend load (T-039)
      loadRetrySteps: {},  // date -> failed loads in a row (back-off step)
      loadsInFlight: {},   // date -> true while refreshFromBackend runs for it
      loadHeld: {},        // date -> true while daySync leaves the date's unsent copy to this page
      recurringSynced: false, // recurring-task rules fetched from the backend this visit (T-006)
      recurringStatsKey: null, // what the recurring stats were last reconciled for (T-012)
      dayActionBusy: false,    // a move to the backlog / roll-over is running (T-012)
      dayActionError: '',
    };
  },
  computed: {
    ...mapState(['isAuthenticated', 'user']),
  },
  watch: {
    dailyLists: {
      deep: true,
      handler() {
        ensureItemIds(this.dailyLists); // stable ids for the Google Calendar export (T-010)
        if (this.currentDate) {
          this.persistDateState(this.currentDate);
        }
        this.syncRecurringStats();
      },
    },
    async currentDate(newDate, oldDate) {
      if (oldDate && newDate !== oldDate) {
        this.dayActionError = '';
        await this.persistDateState(oldDate);
        this.clearDashboardState();
        this.releaseDayLoad(oldDate);
      }

      if (newDate) {
        this.dayLoad = this.loadDateState(newDate);
      }
    },
  },
  methods: {
    getStorageKey(date) {
      return dayStorageKey(date);
    },
    getStoredList(date) {
      return readStoredDay(date);
    },
    extractTimestamp(listObject) {
      if (!listObject) return null;
      return listObject.timestamp || listObject.updated_at || null;
    },
    areListsEqual(a, b) {
      if (!Array.isArray(a) || !Array.isArray(b)) return false;
      return JSON.stringify(a) === JSON.stringify(b);
    },
    buildListObject(date, lists, timestamp) {
      return buildListObject(date, lists, timestamp);
    },
    normalizeLists(lists) {
      return normalizeLists(lists);
    },
    /** Send the day's newest unsent copy now (../daySync.js; serialised per date). */
    sendBackendSave(listObject) {
      return saveDay(listObject.date);
    },
    scheduleBackendSave(listObject) {
      // If the user is not authenticated, we still persist to
      // localStorage but we skip any backend calls. This ensures
      // offline/unauthenticated usage works purely from cache.
      if (!this.isAuthenticated) {
        return;
      }

      try {
        if (!listObject || !listObject.date) return;

        const dateKey = listObject.date;

        if (!this.backendLoaded[dateKey]) {
          this.heldSaves[dateKey] = listObject;
          return;
        }

        const existingTimer = this.backendSaveTimers[dateKey];
        if (existingTimer) {
          clearTimeout(existingTimer);
        }

        this.pendingSaves[dateKey] = listObject;
        this.backendSaveTimers[dateKey] = setTimeout(() => {
          delete this.backendSaveTimers[dateKey];
          const pending = this.pendingSaves[dateKey];
          delete this.pendingSaves[dateKey];
          if (pending) this.sendBackendSave(pending);
        }, BACKEND_SAVE_DELAY_MS);
      } catch (error) {
        console.warn('Failed to schedule backend save:', error);
      }
    },
    /** Send debounced saves now (on leaving the page) instead of dropping them. */
    flushBackendSaves() {
      Object.entries(this.backendSaveTimers).forEach(([dateKey, timerId]) => {
        clearTimeout(timerId);
        const pending = this.pendingSaves[dateKey];
        if (pending) this.sendBackendSave(pending);
      });
      this.backendSaveTimers = {};
      this.pendingSaves = {};
    },
    async persistDateState(date) {
      try {
        const normalized = this.normalizeLists(
          Array.isArray(this.dailyLists) ? this.dailyLists : []
        );
        const stored = this.getStoredList(date);
        const storedLists = stored && Array.isArray(stored.lists)
          ? this.normalizeLists(stored.lists)
          : null;

        // If we have never stored anything for this date on this device
        // and the current normalized lists are empty, treat this as
        // "no data yet" and avoid persisting an empty payload.
        // This prevents a brand-new device (or tab) from overwriting
        // an existing non-empty list in the backend with an empty one
        // before the backend data has finished loading.
        if ((!storedLists || storedLists.length === 0) && normalized.length === 0) {
          return;
        }

        if (storedLists && this.areListsEqual(normalized, storedLists) && this.extractTimestamp(stored)) {
          return;
        }

        // Saving anyway: older items get `createdAt` now (T-012). The items are the ones in
        // dailyLists, so the watcher sees the change; its persist then finds nothing new.
        ensureCreatedAt(normalized);
        // marked unsent (T-039) until the backend confirms it
        const listObject = localEditCopy(date, normalized);

        localStorage.setItem(this.getStorageKey(date), JSON.stringify(listObject));
        console.info('[dashboard] saved lists to localStorage', {
          date,
          timestamp: listObject.timestamp,
        });
        recount();

        this.scheduleBackendSave(listObject);
      } catch (error) {
        console.warn('Failed to persist dashboard state:', error);
      }
    },
    clearDashboardState() {
      this.dailyLists = [];
    },
    hydrateFromLocalStorage(date) {
      try {
        const parsed = this.getStoredList(date);
        if (!parsed) return false;

        if (Array.isArray(parsed.lists)) {
          this.dailyLists = JSON.parse(JSON.stringify(parsed.lists));
          console.info('[dashboard] loaded lists from localStorage', {
            date,
            timestamp: this.extractTimestamp(parsed),
          });
          return true;
        }
      } catch (error) {
        console.warn('Failed to hydrate dashboard state:', error);
      }

      return false;
    },
    // Called when a date's backend load succeeded. A save held during loading is dropped: the
    // stored copy is what counts now. If the unsent local copy won (or the backend had nothing
    // and there is an unsent copy), it is saved like any edit (debounced, newest copy).
    finishBackendLoad(date, outcome) {
      this.backendLoaded[date] = true;
      delete this.heldSaves[date];
      markVerified(date);
      this.setDayHeld(date, false);
      if (outcome === 'local') this.scheduleBackendSave(this.getStoredList(date) || { date });
    },
    /** Loads `date` from the backend (logged in). Resolves true when it loaded. */
    async refreshFromBackend(date) {
      // When the user is not authenticated, we rely solely on
      // localStorage and skip backend calls.
      if (!this.isAuthenticated) {
        return false;
      }
      if (this.loadsInFlight[date]) return false;
      this.loadsInFlight[date] = true;
      // until it loads, the retry loop in daySync leaves this day to us (T-007)
      if (!this.backendLoaded[date]) this.setDayHeld(date, true);

      let data;
      try {
        await waitForSave(date); // a save of this day still in flight (e.g. from another page)
        await this.$store.dispatch('checkAuth');
        const response = await getList({ parent_page: 'dashboard', date });
        data = response && response.data;
      } catch (error) {
        // T-039: not loaded. Held saves stay held (the default list must not replace the day);
        // the day stays editable from the local copy and the load is retried.
        console.warn('Failed to refresh dashboard lists:', error);
        this.loadsInFlight[date] = false;
        noteFailure({ scheduleRetry: false });
        this.scheduleLoadRetry(date);
        return false;
      }
      this.loadsInFlight[date] = false;
      clearTimeout(this.loadRetryTimers[date]);
      delete this.loadRetryTimers[date];
      delete this.loadRetrySteps[date];

      const stored = this.getStoredList(date);
      const outcome = reconcileDay(stored, data);
      const shown = applyReconcile(date, outcome, stored, data);
      if (shown && date === this.currentDate) {
        this.dailyLists = shown;
        console.info('[dashboard] loaded lists from backend', { date, timestamp: this.extractTimestamp(data) });
      } else if (outcome === 'local') {
        console.info('[dashboard] kept unsent local lists (newer than the backend copy)', { date });
      }
      this.finishBackendLoad(date, outcome);
      return true;
    },
    /** Retry a failed load of the open day: 5 s, doubling to 60 s (and on online / tab visible). */
    scheduleLoadRetry(date) {
      clearTimeout(this.loadRetryTimers[date]);
      delete this.loadRetryTimers[date];
      if (this.dayListsUnmounted || !this.isAuthenticated || date !== this.currentDate) return;
      const step = this.loadRetrySteps[date] || 0;
      this.loadRetrySteps[date] = step + 1;
      this.loadRetryTimers[date] = setTimeout(() => {
        delete this.loadRetryTimers[date];
        this.retryDayLoad(date);
      }, retryDelay(step));
    },
    retryDayLoad(date) {
      clearTimeout(this.loadRetryTimers[date]);
      delete this.loadRetryTimers[date];
      if (this.dayListsUnmounted || date !== this.currentDate || this.backendLoaded[date] || this.loadsInFlight[date]) return;
      this.dayLoad = this.refreshFromBackend(date).then((loaded) => {
        if (loaded) return this.applyRecurringTasks(date);
        return undefined;
      });
    },
    setDayHeld(date, held) {
      if (!!this.loadHeld[date] === held) return;
      if (held) this.loadHeld[date] = true;
      else delete this.loadHeld[date];
      setLoadPending(date, held);
    },
    /** Stop loading `date` (left the day or the page); daySync sends its unsent copy from now on. */
    releaseDayLoad(date) {
      clearTimeout(this.loadRetryTimers[date]);
      delete this.loadRetryTimers[date];
      delete this.loadRetrySteps[date];
      if (!this.loadHeld[date]) return;
      this.setDayHeld(date, false);
      delete this.heldSaves[date];
      if (isUnsynced(this.getStoredList(date))) flushUnsynced({ reason: 'left-day' });
    },
    async loadDateState(date) {
      this.hydrateFromLocalStorage(date);
      const loaded = await this.refreshFromBackend(date);
      // Logged in, recurring instances wait for the day's backend data (a failed load retries and
      // adds them then), so they can't be mixed into a default list saved over the real day.
      if (loaded || !this.isAuthenticated) await this.applyRecurringTasks(date);
    },
    // Add today's/future recurring-task instances to the day once its data has loaded (T-006).
    async applyRecurringTasks(date) {
      try {
        // Sync with the backend once per visit; afterwards the local copy is always current
        // (every save writes it), including rules created from the item editor meanwhile.
        const state = this.recurringSynced ? loadLocal() : await loadRules(this.isAuthenticated);
        this.recurringSynced = true;
        if (date !== this.currentDate) return;
        const { lists, created } = applyRules(this.dailyLists, date, state);
        if (!created.length) return;
        this.dailyLists = lists; // persisted (localStorage + backend) by the dailyLists watcher
        // the local copy is current (loadRules saved it) and may have new stats since
        await saveRules(recordCreated(loadLocal(), created, date), this.isAuthenticated);
      } catch (error) {
        console.warn('Failed to apply recurring tasks:', error);
      } finally {
        this.syncRecurringStats();
      }
    },
    // T-012: keep the recurring rules' completed/missed counts in line with the day's instances.
    // Waits until the rules were synced with the backend this visit and the day's backend data
    // has loaded, so a stale local copy never overwrites newer rules or counts a wrong outcome.
    syncRecurringStats() {
      try {
        if (!this.recurringSynced || !this.currentDate) return;
        if (this.isAuthenticated && !this.backendLoaded[this.currentDate]) return;
        const today = getTodayDate();
        const instances = [];
        (this.dailyLists || []).forEach((list) => (list && list.items ? list.items : []).forEach((item) => {
          if (item && item.recurringTaskId) instances.push([item.recurringTaskId, item.recurringDate, !!item.complete]);
        }));
        const key = JSON.stringify([this.currentDate, today, instances]);
        if (key === this.recurringStatsKey) return;
        this.recurringStatsKey = key;
        if (!instances.length) return;
        const { state, changed } = reconcileOutcomes(this.dailyLists, loadLocal(), today);
        if (changed) saveRules(state, this.isAuthenticated);
      } catch (error) {
        console.warn('Failed to update recurring task stats:', error);
      }
    },
    /** Find an item of the current day by its itemId: { listIndex, itemIndex, item } or null. */
    findDayItem(itemId) {
      for (let listIndex = 0; listIndex < this.dailyLists.length; listIndex += 1) {
        const items = (this.dailyLists[listIndex] && this.dailyLists[listIndex].items) || [];
        const itemIndex = items.findIndex((i) => i && i.itemId === itemId);
        if (itemIndex !== -1) return { listIndex, itemIndex, item: items[itemIndex] };
      }
      return null;
    },
    removeDayItems(itemIds) {
      const ids = new Set(itemIds);
      this.dailyLists = this.dailyLists.map((list) => ({
        ...list,
        items: (list.items || []).filter((i) => !(i && ids.has(i.itemId))),
      }));
    },
    /**
     * T-012: move one of the current day's tasks to the backlog, keeping its id, description,
     * attempts and history (an unfinished task on a past day counts one attempt).
     * @returns {Promise<object|null>} the backlog item, or null if nothing was moved
     */
    async moveItemToBacklog(itemId) {
      if (this.dayActionBusy) return null;
      const found = this.findDayItem(itemId);
      if (!found || !String(found.item.textString || '').trim()) return null;
      this.dayActionBusy = true;
      this.dayActionError = '';
      try {
        await this.dayLoad;
        const backlogItem = backlogItemFromDayItem(found.item, this.currentDate, getTodayDate());
        // load first (backend when logged in) so the save can't drop backlog tasks added elsewhere
        const backlog = await loadBacklog(this.isAuthenticated);
        const items = [...backlog.items.filter((i) => i.id !== backlogItem.id), backlogItem];
        const saved = await saveBacklog({ ...backlog, items }, this.isAuthenticated);
        this.removeDayItems([itemId]);
        if (typeof this.onBacklogChanged === 'function') this.onBacklogChanged(saved);
        return backlogItem;
      } catch (error) {
        console.warn('Failed to move a task to the backlog:', error);
        this.dayActionError = "Couldn't move the task to the backlog. It's still on this day.";
        return null;
      } finally {
        this.dayActionBusy = false;
      }
    },
    /** The current day's unfinished tasks that "Move to today" would take (not recurring instances). */
    unfinishedDayItems() {
      const out = [];
      (this.dailyLists || []).forEach((list) => (list && list.items ? list.items : []).forEach((item) => {
        if (item && !item.complete && !item.recurringTaskId && String(item.textString || '').trim()) {
          out.push({ item, list });
        }
      }));
      return out;
    },
    /**
     * T-012: move the unfinished tasks of a past day to today (same list titles). Each counts one
     * attempt. Today is loaded and saved first; if that fails nothing changes.
     * @returns {Promise<number>} how many tasks were moved
     */
    async rollOverUnfinished() {
      const today = getTodayDate();
      if (this.dayActionBusy || !this.currentDate || this.currentDate >= today) return 0;
      this.dayActionBusy = true;
      this.dayActionError = '';
      try {
        await this.dayLoad;
        const fromDate = this.currentDate;
        const picked = this.unfinishedDayItems();
        if (!picked.length) return 0;
        const entries = picked.map(({ item, list }) => ({
          item: { ...leaveDay(item, fromDate, today), scheduledDate: today },
          into: { title: list.title, color: list.color },
        }));
        await appendItemsToDay(today, entries, this.isAuthenticated);
        if (this.currentDate === fromDate) this.removeDayItems(picked.map(({ item }) => item.itemId));
        return picked.length;
      } catch (error) {
        console.warn('Failed to roll over unfinished tasks:', error);
        this.dayActionError = "Couldn't move the tasks to today (today couldn't be loaded or saved). Nothing was changed.";
        return 0;
      } finally {
        this.dayActionBusy = false;
      }
    },
  },
  mounted() {
    this.dayListsUnmounted = false;
    this.unsubscribeDaySync = subscribeDaySync({
      onSaved: (date) => {
        if (this.exportSync) this.exportSync.notifySaved(date); // T-010 (the Dashboard's export sync)
      },
      // the retry loop stored the backend's copy of a day (or a kept-aside copy was restored)
      onReplaced: (date) => {
        if (date === this.currentDate) this.hydrateFromLocalStorage(date);
      },
      // online again / tab visible / Retry: try a failed load of the open day now
      onWake: () => {
        const date = this.currentDate;
        if (date && this.isAuthenticated && !this.backendLoaded[date]) {
          delete this.loadRetrySteps[date];
          this.retryDayLoad(date);
        }
      },
    });
    this.dayLoad = this.loadDateState(this.currentDate);
    registerDayPage(this); // the command menu adds tasks for the open day here (T-053)
  },
  // `unmounted`, not `beforeUnmount`: child components (ListElement) send their last
  // (debounced) edit while they unmount, which is after the parent's beforeUnmount. Save it,
  // then send pending backend saves now instead of dropping them.
  unmounted() {
    this.dayListsUnmounted = true;
    unregisterDayPage(this);
    if (this.unsubscribeDaySync) this.unsubscribeDaySync();
    if (this.currentDate) this.persistDateState(this.currentDate);
    this.flushBackendSaves();
    Object.keys(this.loadRetryTimers).forEach((date) => clearTimeout(this.loadRetryTimers[date]));
    Object.keys(this.loadHeld).forEach((date) => this.releaseDayLoad(date));
  },
};
