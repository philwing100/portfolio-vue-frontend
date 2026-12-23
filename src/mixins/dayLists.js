// Loading and saving one day's lists (`dailyLists` for `currentDate`), shared by the
// Dashboard and the Board page (T-011).
//
// - localStorage cache per day (`dashboard-list-object:<date>`), shown immediately
// - backend refresh when logged in; the backend copy wins when it differs
// - backend saves are debounced per date and held until that date's backend data has
//   loaded, so a default/empty list created while loading can't overwrite it (T-007)
// - recurring-task instances are added once the day has loaded (T-006)
// - items get stable ids, and a host with `exportSync` is told about each backend save (T-010)
// - items get `createdAt` (T-012); recurring-rule stats follow the day's instances; unfinished
//   tasks can be moved to the backlog or rolled over from a past day to today
//
// The host component provides nothing extra; it gets `dailyLists`, `currentDate` and
// `dayLoad` (a promise for the current day's load) plus the methods below.

import { mapState } from 'vuex';
import { getTodayDate } from '../date.js';
import { getList, createList } from '../api.js';
import { loadRules, loadLocal, applyRules, saveRules, recordCreated, reconcileOutcomes } from '../recurring.js';
import { ensureItemIds } from '../itemIds.js';
import { ensureCreatedAt, leaveDay } from '../taskMeta.js';
// (backlog.js imports this module too; the cycle is fine: only functions are used, at call time)
import { loadBacklog, saveBacklog, backlogItemFromDayItem, appendItemsToDay } from '../backlog.js';

export const DASHBOARD_LIST_STORAGE_PREFIX = 'dashboard-list-object:';
const BACKEND_SAVE_DELAY_MS = 1500;

// date -> promise of the backend save in flight for it. Shared by every page using this mixin,
// so a page that opens a day right after another page saved it (e.g. leaving the dashboard
// flushes its pending save, then the board page loads the same day) waits for that save
// instead of loading the older backend copy and replacing the newer local one with it.
const inFlightSaves = new Map();

export function dayStorageKey(date) {
  return `${DASHBOARD_LIST_STORAGE_PREFIX}${date}`;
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

export function normalizeLists(lists) {
  return (Array.isArray(lists) ? lists : []).map((list, index) => ({
    title: list.title || `List ${index + 1}`,
    items: Array.isArray(list.items) ? list.items : [],
    visible: list.visible !== false,
    color: list.color || '#2196f3',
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
      backendLoaded: {},  // date -> true once refreshFromBackend finished for it
      heldSaves: {},      // date -> list object waiting for the backend load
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
    sendBackendSave(listObject) {
      const date = listObject.date;
      const previous = inFlightSaves.get(date) || Promise.resolve();
      const run = previous.then(async () => {
        try {
          await this.$store.dispatch('checkAuth');
          await createList(listObject);
          if (this.exportSync) this.exportSync.notifySaved(date); // T-010 (the Dashboard's export sync)
          console.info('[dashboard] saved lists to backend (debounced)', {
            date,
            timestamp: listObject.timestamp,
          });
        } catch (error) {
          console.warn('Failed to persist dashboard state to backend:', error);
        }
      });
      inFlightSaves.set(date, run);
      run.then(() => {
        if (inFlightSaves.get(date) === run) inFlightSaves.delete(date);
      });
      return run;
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
        const listObject = this.buildListObject(date, normalized);

        localStorage.setItem(this.getStorageKey(date), JSON.stringify(listObject));
        console.info('[dashboard] saved lists to localStorage', {
          date,
          timestamp: listObject.timestamp,
        });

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
    // Called when a date's backend load is done. If the backend had lists for the date they
    // win (they were just applied), so a save held during loading is dropped; otherwise the
    // held save (e.g. a new list for an empty day) goes ahead.
    finishBackendLoad(date, backendHadLists) {
      this.backendLoaded[date] = true;
      const held = this.heldSaves[date];
      delete this.heldSaves[date];
      if (held && !backendHadLists) this.scheduleBackendSave(held);
    },
    async refreshFromBackend(date) {
      // When the user is not authenticated, we rely solely on
      // localStorage and skip backend calls.
      if (!this.isAuthenticated) {
        return;
      }

      let backendHadLists = false;
      try {
        await inFlightSaves.get(date); // see inFlightSaves
        await this.$store.dispatch('checkAuth');
        const response = await getList({ parent_page: 'dashboard', date });
        const data = response && response.data;

        if (data && Array.isArray(data.lists)) {
          backendHadLists = true;
          const normalized = this.normalizeLists(data.lists);
          const stored = this.getStoredList(date);
          const storedLists = stored && Array.isArray(stored.lists)
            ? this.normalizeLists(stored.lists)
            : null;

          if (storedLists && this.areListsEqual(normalized, storedLists)) {
            if (!this.extractTimestamp(stored)) {
              const listObject = this.buildListObject(
                date,
                storedLists,
                this.extractTimestamp(data)
              );
              localStorage.setItem(this.getStorageKey(date), JSON.stringify(listObject));
              console.info('[dashboard] saved lists to localStorage (timestamp backfill)', {
                date,
                timestamp: listObject.timestamp,
              });
            }
            return;
          }

          this.dailyLists = normalized;
          const listObject = this.buildListObject(
            date,
            normalized,
            this.extractTimestamp(data)
          );
          localStorage.setItem(this.getStorageKey(date), JSON.stringify(listObject));
          console.info('[dashboard] loaded lists from backend', {
            date,
            timestamp: listObject.timestamp,
          });
        }
      } catch (error) {
        console.warn('Failed to refresh dashboard lists:', error);
      } finally {
        this.finishBackendLoad(date, backendHadLists);
      }
    },
    async loadDateState(date) {
      this.hydrateFromLocalStorage(date);
      await this.refreshFromBackend(date);
      await this.applyRecurringTasks(date);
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
    this.dayLoad = this.loadDateState(this.currentDate);
  },
  // `unmounted`, not `beforeUnmount`: child components (ListElement) send their last
  // (debounced) edit while they unmount, which is after the parent's beforeUnmount. Save it,
  // then send pending backend saves now instead of dropping them.
  unmounted() {
    if (this.currentDate) this.persistDateState(this.currentDate);
    this.flushBackendSaves();
  },
};
