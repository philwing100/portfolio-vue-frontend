<template>
  <div>
    <!-- Top row: Hero text and navigation buttons -->
    <div class="top-row" :style="{ 'background-color': 'var(--primaryColor)' }">
      <div class="button-container">
        <!-- <MultiplayerToggle v-model="isChecked" label="Multiplayer"/>-->
        <!--Need to put these in a v-if is bound to the emits of multiplayer toggle-->
        <div class="bigButton" id="previousDay" @click="previousPeriod" :title="`Previous ${calendarView}`"
          :style="{ 'background-color': 'var(--primaryColor)' }">&lt;&lt;</div>
        <DateInput :style="{ margin: '0rem', color: 'white' }" @date-selected="handleDateChange" v-model="currentDate" />
        <div class="bigButton" id="nextDay" @click="nextPeriod" :title="`Next ${calendarView}`" :style="{ 'background-color': 'var(--primaryColor)' }">
          >>
        </div>
      </div>
      <div class="view-switch" role="group" aria-label="Calendar view">
        <button
          v-for="view in calendarViews"
          :key="view.key"
          type="button"
          class="view-switch-button"
          :class="{ active: calendarView === view.key }"
          :aria-pressed="String(calendarView === view.key)"
          :data-testid="`view-${view.key}`"
          @click="setCalendarView(view.key)"
        >{{ view.label }}</button>
      </div>
    </div>

    <div class="page-container" :style="{ 'background-color': 'var(--primaryColor)' }">
      <div
        class="lists-container"
        @touchstart="handleTouchStart"
        @touchend="handleTouchEnd"
      >
        <!-- Pomodoro is only visible on non-mobile layouts -->
        <Pomodoro v-if="!isMobile && calendarView === 'day'" :currentTask="currentInProgressTask" />

        <!-- Week / month: read-only overview; clicking a day opens it in day view -->
        <WeekCalendar
          v-if="calendarView === 'week'"
          :dates="rangeDates"
          :listsByDate="rangeLists"
          :googleItems="googleItems"
          @select-date="openDay"
        />
        <KanbanBoard
          v-else-if="calendarView === 'board'"
          v-model:lists="dailyLists"
        />
        <MonthCalendar
          v-else-if="calendarView === 'month'"
          :anchorDate="currentDate"
          :dates="rangeDates"
          :listsByDate="rangeLists"
          :maxVisible="isMobile ? 2 : 3"
          :googleItems="googleItems"
          @select-date="openDay"
        />

        <!-- Desktop / tablet: show calendar and list side by side -->
        <template v-else-if="!isMobile">
          <DailyCalendar v-model:lists="dailyLists" :date="currentDate" :googleItems="googleItems[currentDate]" />
          <ListElement
            listName="Daily List"
            v-model="dailyLists"
            :initialDate="currentDate"
          />
        </template>

        <!-- Mobile: only one of calendar or list is visible at a time -->
        <template v-else>
          <DailyCalendar
            v-if="activeMobileView === 'calendar'"
            v-model:lists="dailyLists"
            :date="currentDate"
            :googleItems="googleItems[currentDate]"
          />
          <ListElement
            v-else
            listName="Daily List"
            v-model="dailyLists"
            :initialDate="currentDate"
          />
        </template>
      </div>
    </div>
  </div>
</template>

<script>
/* eslint-disable*/
//       <DailyCalendar/>
import colors from '@/assets/colors.json';
import ListElement from '@/components/ListItems/ListElement.vue';
import DailyCalendar from '@/components/CalendarComponents/DailyCalendar.vue';
import WeekCalendar from '@/components/CalendarComponents/WeekCalendar.vue';
import MonthCalendar from '@/components/CalendarComponents/MonthCalendar.vue';
import KanbanBoard from '@/components/KanbanComponents/KanbanBoard.vue';
import DateInput from '@/components/ListItems/DateInput.vue';
import './cssViews/Dashboard.css';
import MultiplayerToggle from '@/components/DashboardComponents/MultiplayerToggle.vue';
import Pomodoro from '@/components/LearnComponents/Pomodoro.vue';
import { getTodayDate, addDays, addMonths, weekDates, monthGridDates } from '../date.js'
import { mapState } from 'vuex';
import { getList, createList } from '../api.js';
import { loadRules, loadLocal, applyRules, saveRules, recordCreated } from '../recurring.js';
import { googleEventsMixin } from '../googleCalendarEvents.js'; // T-009: Google events (googleItems)
import { ensureItemIds } from '../itemIds.js';
import { createExportSync, reloadChangedDays } from '../googleCalendarExport.js';

const DASHBOARD_LIST_STORAGE_PREFIX = 'dashboard-list-object:';
const CALENDAR_VIEW_STORAGE_KEY = 'dashboard:calendarView';
const CALENDAR_VIEWS = ['day', 'week', 'month', 'board'];
const RANGE_FETCH_CONCURRENCY = 6;

/** Map over items with at most `limit` promises in flight. */
async function mapLimit(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

export default {
  name: 'DashboardWorld',
  mixins: [googleEventsMixin],
  components: {
    Pomodoro,
    ListElement,
    DailyCalendar,
    WeekCalendar,
    MonthCalendar,
    KanbanBoard,
    DateInput,
    MultiplayerToggle,
  },
  data() {
    return {
      colors: colors,
      dailyLists: [],
      currentDate: getTodayDate(),
      isChecked: false,
      isMobile: false,
      activeMobileView: 'list', // 'list' or 'calendar' when on mobile
      touchStartX: 0,
      touchStartY: 0,
      backendSaveTimers: {},
      calendarView: CALENDAR_VIEWS.includes(localStorage.getItem(CALENDAR_VIEW_STORAGE_KEY))
        ? localStorage.getItem(CALENDAR_VIEW_STORAGE_KEY)
        : 'day',
      calendarViews: [
        { key: 'day', label: 'Day' },
        { key: 'week', label: 'Week' },
        { key: 'month', label: 'Month' },
        { key: 'board', label: 'Board' },
      ],
      rangeLists: {},   // date -> lists, for the week/month views
      // Backend saves are held per date until that date's backend data has loaded, so the
      // default list the UI creates while loading can't overwrite the real saved lists.
      backendLoaded: {},  // date -> true once refreshFromBackend finished for it
      heldSaves: {},      // date -> list object waiting for the backend load
      recurringSynced: false, // recurring-task rules fetched from the backend this visit (T-006)
      rangeLoadId: 0,
    };
  },
  computed: {
    ...mapState(['isAuthenticated', 'user']),

    rangeDates() {
      if (this.calendarView === 'week') return weekDates(this.currentDate);
      if (this.calendarView === 'month') return monthGridDates(this.currentDate);
      return [];
    },

    currentInProgressTask() {
      const now = new Date();
      // Only relevant when viewing today
      if (this.currentDate !== getTodayDate()) return null;
      const currentMinutes = now.getHours() * 60 + now.getMinutes();

      for (const list of this.dailyLists) {
        if (list.visible === false) continue;
        for (const item of (list.items || [])) {
          if (item.complete) continue;
          if (!item.textString) continue;
          const startTime = item.scheduledStartTime || item.scheduledTime;
          if (!startTime) continue;
          const startMin = this._timeToMinutes(startTime);
          if (startMin === 0 && !startTime) continue;
          const endMin = item.scheduledEndTime
            ? this._timeToMinutes(item.scheduledEndTime)
            : startMin + (item.taskTimeEstimate || 60);
          if (currentMinutes >= startMin && currentMinutes < endMin) {
            return item.textString;
          }
        }
      }
      return null;
    },
  },
  watch: {
    dailyLists: {
      deep: true,
      handler() {
        ensureItemIds(this.dailyLists); // stable ids for the Google Calendar export (T-010)
        if (this.currentDate) {
          this.persistDateState(this.currentDate);
        }
      },
    },
    async currentDate(newDate, oldDate) {
      if (oldDate && newDate !== oldDate) {
        await this.persistDateState(oldDate);
        this.clearDashboardState();
      }

      if (newDate) {
        this.loadDateState(newDate);
      }
    },
    rangeDates(newDates, oldDates) {
      if (newDates.join() !== (oldDates || []).join()) this.loadRange();
    },
  },
  methods: {
    _timeToMinutes(time) {
      if (!time) return 0;
      const m = time.trim().match(/(\d{1,2}):(\d{2})(am|pm)/i);
      if (!m) return 0;
      let h = parseInt(m[1], 10);
      const min = parseInt(m[2], 10);
      const period = m[3].toLowerCase();
      if (period === 'pm' && h !== 12) h += 12;
      if (period === 'am' && h === 12) h = 0;
      return h * 60 + min;
    },
    handleDateChange(date) {
      this.currentDate = date;
    },
    // Prev/next move by the current view's period.
    previousPeriod() {
      this.shiftPeriod(-1);
    },
    nextPeriod() {
      this.shiftPeriod(1);
    },
    shiftPeriod(direction) {
      // (the board shows one day, so it moves by a day like the day view)
      if (this.calendarView === 'week') this.currentDate = addDays(this.currentDate, 7 * direction);
      else if (this.calendarView === 'month') this.currentDate = addMonths(this.currentDate, direction);
      else this.currentDate = addDays(this.currentDate, direction);
    },
    setCalendarView(view) {
      if (!CALENDAR_VIEWS.includes(view)) return;
      this.calendarView = view;
      localStorage.setItem(CALENDAR_VIEW_STORAGE_KEY, view);
    },
    openDay(date) {
      this.setCalendarView('day');
      this.currentDate = date;
    },
    // Load every day shown in the week/month view: cached days immediately, then the
    // backend for all of them in parallel (limited concurrency), updating the cache.
    async loadRange() {
      const dates = this.rangeDates;
      const loadId = ++this.rangeLoadId;
      if (!dates.length) {
        this.rangeLists = {};
        return;
      }

      const cached = {};
      dates.forEach((date) => {
        const stored = this.getStoredList(date);
        if (stored) cached[date] = this.normalizeLists(stored.lists);
      });
      this.rangeLists = cached;

      if (!this.isAuthenticated) return;
      try {
        await this.$store.dispatch('checkAuth');
      } catch (e) {
        return;
      }
      if (!this.isAuthenticated) return;

      const results = await mapLimit(dates, RANGE_FETCH_CONCURRENCY, (date) =>
        getList({ parent_page: 'dashboard', date })
          .then((response) => [date, response && response.data])
          .catch(() => [date, null])
      );
      if (loadId !== this.rangeLoadId) return; // a newer range was requested meanwhile

      const merged = { ...this.rangeLists };
      results.forEach(([date, data]) => {
        if (!data || !Array.isArray(data.lists)) return;
        const normalized = this.normalizeLists(data.lists);
        merged[date] = normalized;
        const stored = this.getStoredList(date);
        if (!stored || !this.areListsEqual(normalized, this.normalizeLists(stored.lists))) {
          const listObject = this.buildListObject(date, normalized, this.extractTimestamp(data));
          localStorage.setItem(this.getStorageKey(date), JSON.stringify(listObject));
        }
      });
      this.rangeLists = merged;
    },
    onEventClicked({ event, listType, index }) {
      console.log(`Event clicked:`, event);
    },
    updateIsMobile() {
      this.isMobile = window.innerWidth <= 768;
      // Ensure a valid default when switching into mobile view
      if (this.isMobile && !['list', 'calendar'].includes(this.activeMobileView)) {
        this.activeMobileView = 'list';
      }
    },
    handleTouchStart(event) {
      if (!this.isMobile || !event.changedTouches || event.changedTouches.length === 0) return;
      const touch = event.changedTouches[0];
      this.touchStartX = touch.screenX;
      this.touchStartY = touch.screenY;
    },
    handleTouchEnd(event) {
      if (!this.isMobile || !event.changedTouches || event.changedTouches.length === 0) return;

      const touch = event.changedTouches[0];
      const deltaX = touch.screenX - this.touchStartX;
      const deltaY = touch.screenY - this.touchStartY;

      const horizontalThreshold = 50; // minimum px to consider it a swipe

      // Ignore if swipe is too small or mostly vertical
      if (Math.abs(deltaX) < horizontalThreshold || Math.abs(deltaX) < Math.abs(deltaY)) {
        return;
      }

      // Swipe left from list -> calendar
      if (deltaX < 0 && this.activeMobileView === 'list') {
        this.activeMobileView = 'calendar';
      }
      // Swipe right from calendar -> list
      else if (deltaX > 0 && this.activeMobileView === 'calendar') {
        this.activeMobileView = 'list';
      }
    },
    getStorageKey(date) {
      return `${DASHBOARD_LIST_STORAGE_PREFIX}${date}`;
    },
    getStoredList(date) {
      try {
        const raw = localStorage.getItem(this.getStorageKey(date));
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (!parsed || !Array.isArray(parsed.lists)) return null;
        return parsed;
      } catch (error) {
        console.warn('Failed to read stored dashboard list:', error);
        return null;
      }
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
      return {
        parent_page: 'dashboard',
        date,
        lists,
        timestamp: timestamp || new Date().toISOString(),
      };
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

        if (!this.backendSaveTimers) {
          this.backendSaveTimers = {};
        }

        const existingTimer = this.backendSaveTimers[dateKey];
        if (existingTimer) {
          clearTimeout(existingTimer);
        }

        this.backendSaveTimers[dateKey] = setTimeout(async () => {
          try {
            await this.$store.dispatch('checkAuth');
            await createList(listObject);
            if (this.exportSync) this.exportSync.notifySaved(listObject.date); // T-010
            console.info('[dashboard] saved lists to backend (debounced)', {
              date: listObject.date,
              timestamp: listObject.timestamp,
            });
          } catch (error) {
            console.warn('Failed to persist dashboard state to backend:', error);
          } finally {
            if (this.backendSaveTimers && this.backendSaveTimers[dateKey]) {
              delete this.backendSaveTimers[dateKey];
            }
          }
        }, 1500);
      } catch (error) {
        console.warn('Failed to schedule backend save:', error);
      }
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
    normalizeLists(lists) {
      return lists.map((list, index) => ({
        title: list.title || `List ${index + 1}`,
        items: Array.isArray(list.items) ? list.items : [],
        visible: list.visible !== false,
        color: list.color || '#2196f3',
      }));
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
        await saveRules(recordCreated(state, created, date), this.isAuthenticated);
      } catch (error) {
        console.warn('Failed to apply recurring tasks:', error);
      }
    },
  },
  mounted() {
    this.updateIsMobile();
    window.addEventListener('resize', this.updateIsMobile);
    this.loadDateState(this.currentDate);
    if (this.calendarView !== 'day') this.loadRange();
    // T-010: push saved days to Google Calendar, pull edits made there (no-op unless enabled)
    this.exportSync = createExportSync({
      isAuthenticated: () => this.isAuthenticated,
      beforeRequest: () => this.$store.dispatch('checkAuth'),
      onChangedDates: (dates) => reloadChangedDays(this, dates),
    });
    this.exportSync.start();
  },
  beforeUnmount() {
    window.removeEventListener('resize', this.updateIsMobile);
    if (this.exportSync) this.exportSync.stop();
    if (this.backendSaveTimers) {
      Object.values(this.backendSaveTimers).forEach((timerId) => {
        clearTimeout(timerId);
      });
      this.backendSaveTimers = {};
    }
  }
};
</script>

<style scoped>
.signup-container {
  background-color: var(--primary);
  color: var(--accentColor);
  padding: 2rem;
  border-radius: 0.5rem;
}

button {
  background-color: var(--accentColor);
  color: var(--primary);
  border: 0.0625rem solid var(--secondaryColor);
  padding: 0.5rem 1rem;
  border-radius: 0.25rem;
  cursor: pointer;
}

.message {
  margin-top: 0.625rem;
  color: var(--accentColor);
}
</style>