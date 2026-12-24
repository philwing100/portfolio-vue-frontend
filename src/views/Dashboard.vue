<template>
  <div>
    <!-- Top row: Hero text and navigation buttons -->
    <div class="top-row" :style="{ 'background-color': 'var(--primaryColor)' }">
      <div class="button-container">
        <!-- <MultiplayerToggle v-model="isChecked" label="Multiplayer"/>-->
        <!--Need to put these in a v-if is bound to the emits of multiplayer toggle-->
        <div class="bigButton" id="previousDay" @click="previousPeriod" :title="`Previous ${periodLabel}`"
          :style="{ 'background-color': 'var(--primaryColor)' }">&lt;&lt;</div>
        <DateInput aria-label="Day" :style="{ margin: '0rem', color: 'white' }" @date-selected="handleDateChange" v-model="currentDate" />
        <div class="bigButton" id="nextDay" @click="nextPeriod" :title="`Next ${periodLabel}`" :style="{ 'background-color': 'var(--primaryColor)' }">
          >>
        </div>
      </div>
      <DaySyncStatus />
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

    <DaySyncNotice :currentDate="currentDate" />

    <div class="page-container" :style="{ 'background-color': 'var(--primaryColor)' }">
      <div
        class="lists-container"
        @touchstart="handleTouchStart"
        @touchend="handleTouchEnd"
      >
        <!-- Pomodoro is only visible on non-mobile layouts -->
        <Pomodoro v-if="!isMobile && calendarView === 'day'" :currentTask="currentInProgressTask" />

        <!-- Week / month: read-only overview; clicking a day opens it in day view -->
        <!-- (phones: a 3-day window from the selected date, T-026) -->
        <WeekCalendar
          v-if="calendarView === 'week'"
          :dates="isMobile ? weekWindowDates : rangeDates"
          :listsByDate="rangeLists"
          :googleItems="googleItems"
          :compact="isMobile"
          @select-date="openDay"
        />
        <MonthCalendar
          v-else-if="calendarView === 'month'"
          :anchorDate="currentDate"
          :dates="rangeDates"
          :listsByDate="rangeLists"
          :googleItems="googleItems"
          :compact="isMobile"
          @select-date="openDay"
        />

        <!-- Desktop / tablet: show calendar and list side by side -->
        <template v-else-if="!isMobile">
          <DailyCalendar v-model:lists="dailyLists" :date="currentDate" :googleItems="googleItems[currentDate]" />
          <ListElement
            listName="Daily List"
            v-model="dailyLists"
            :initialDate="currentDate"
            v-bind="dayActionProps"
            @move-to-backlog="moveItemToBacklog"
            @roll-over="rollOverUnfinished"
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
            v-bind="dayActionProps"
            @move-to-backlog="moveItemToBacklog"
            @roll-over="rollOverUnfinished"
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
import DateInput from '@/components/ListItems/DateInput.vue';
import './cssViews/Dashboard.css';
import MultiplayerToggle from '@/components/DashboardComponents/MultiplayerToggle.vue';
import Pomodoro from '@/components/LearnComponents/Pomodoro.vue';
import DaySyncStatus from '@/components/DashboardComponents/DaySyncStatus.vue';
import DaySyncNotice from '@/components/DashboardComponents/DaySyncNotice.vue';
import { getTodayDate, addDays, addMonths, weekDates, monthGridDates } from '../date.js'
import { getList } from '../api.js';
import dayLists from '../mixins/dayLists.js';
import { isUnsynced, backendCopy } from '../daySync.js';
import { googleEventsMixin } from '../googleCalendarEvents.js'; // T-009: Google events (googleItems)
import { createExportSync, reloadChangedDays } from '../googleCalendarExport.js';

const CALENDAR_VIEW_STORAGE_KEY = 'dashboard:calendarView';
// (the kanban board moved to its own page, /board, in T-011; a stored 'board' falls back to 'day')
const CALENDAR_VIEWS = ['day', 'week', 'month'];
const RANGE_FETCH_CONCURRENCY = 6;
const MOBILE_QUERY = '(max-width: 768px)';
const MOBILE_WEEK_DAYS = 3; // phones show a 3-day window of the week view (T-026)

/**
 * T-053: `/?date=YYYY-MM-DD|today` and `/?view=day|week|month` open the dashboard on that day / in
 * that view (the command menu and its "View" toast use them). The query is removed once applied.
 */
function routeRequest(query = {}) {
  const view = CALENDAR_VIEWS.includes(query.view) ? query.view : null;
  let date = null;
  if (query.date === 'today') date = getTodayDate();
  else if (/^\d{4}-\d{2}-\d{2}$/.test(query.date || '')) date = query.date;
  return { view, date };
}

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
  // dailyLists / currentDate and their loading + saving come from the dayLists mixin
  mixins: [dayLists, googleEventsMixin],
  components: {
    Pomodoro,
    ListElement,
    DailyCalendar,
    WeekCalendar,
    MonthCalendar,
    DateInput,
    MultiplayerToggle,
    DaySyncStatus,
    DaySyncNotice,
  },
  data() {
    const request = routeRequest(this.$route && this.$route.query);
    if (request.view) localStorage.setItem(CALENDAR_VIEW_STORAGE_KEY, request.view);
    return {
      // T-053: a ?date= request replaces the mixin's default (today) before the first load
      ...(request.date ? { currentDate: request.date } : {}),
      colors: colors,
      isChecked: false,
      isMobile: window.matchMedia(MOBILE_QUERY).matches,
      activeMobileView: 'list', // 'list' or 'calendar' when on mobile
      touchStartX: 0,
      touchStartY: 0,
      calendarView: request.view || (CALENDAR_VIEWS.includes(localStorage.getItem(CALENDAR_VIEW_STORAGE_KEY))
        ? localStorage.getItem(CALENDAR_VIEW_STORAGE_KEY)
        : 'day'),
      calendarViews: [
        { key: 'day', label: 'Day' },
        { key: 'week', label: 'Week' },
        { key: 'month', label: 'Month' },
      ],
      rangeLists: {},   // date -> lists, for the week/month views
      rangeLoadId: 0,
    };
  },
  computed: {
    // T-012: "Backlog" in the item editor, "Move to today" on past days (dayLists mixin)
    dayActionProps() {
      return {
        backlogEnabled: true,
        pastDay: this.currentDate < getTodayDate(),
        dayActionBusy: this.dayActionBusy,
        dayActionError: this.dayActionError,
      };
    },

    // The days loaded for week/month (and asked of Google). Phones load the whole week too, plus
    // any days of a 3-day window that run into the next week.
    rangeDates() {
      if (this.calendarView === 'week') {
        const week = weekDates(this.currentDate);
        if (!this.isMobile) return week;
        const extra = this.weekWindowDates.filter((d) => d > week[6]);
        return [...week, ...extra];
      }
      if (this.calendarView === 'month') return monthGridDates(this.currentDate);
      return [];
    },

    weekWindowDates() {
      return Array.from({ length: MOBILE_WEEK_DAYS }, (_, i) => addDays(this.currentDate, i));
    },
    periodLabel() {
      if (this.calendarView === 'week' && this.isMobile) return `${MOBILE_WEEK_DAYS} days`;
      return this.calendarView;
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
    // T-053: already on the dashboard when the command menu asks for a day or a view
    '$route.query'(query) {
      if (this.$route.name !== 'dashboard') return;
      const request = routeRequest(query);
      if (request.view) this.setCalendarView(request.view);
      if (request.date) this.currentDate = request.date;
      this.clearRouteRequest();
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
      if (this.calendarView === 'week') this.currentDate = addDays(this.currentDate, (this.isMobile ? MOBILE_WEEK_DAYS : 7) * direction);
      else if (this.calendarView === 'month') this.currentDate = addMonths(this.currentDate, direction);
      else this.currentDate = addDays(this.currentDate, direction);
    },
    clearRouteRequest() {
      const { date, view, ...rest } = this.$route.query;
      if (date === undefined && view === undefined) return;
      this.$router.replace({ query: rest, hash: this.$route.hash });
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
        const stored = this.getStoredList(date);
        if (isUnsynced(stored)) { // unsent edits (T-039): show them; daySync sends them
          merged[date] = this.normalizeLists(stored.lists);
          return;
        }
        const normalized = this.normalizeLists(data.lists);
        merged[date] = normalized;
        if (!stored || !this.areListsEqual(normalized, this.normalizeLists(stored.lists))) {
          const listObject = backendCopy(date, normalized, this.extractTimestamp(data));
          localStorage.setItem(this.getStorageKey(date), JSON.stringify(listObject));
        }
      });
      this.rangeLists = merged;
    },
    onEventClicked({ event, listType, index }) {
      console.log(`Event clicked:`, event);
    },
    updateIsMobile() {
      this.isMobile = window.matchMedia(MOBILE_QUERY).matches;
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

      // Week / month: swipe left for the next window or month, right for the previous one (T-026)
      if (this.calendarView === 'week' || this.calendarView === 'month') {
        this.shiftPeriod(deltaX < 0 ? 1 : -1);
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
  },
  mounted() {
    // (the mixin's mounted hook already started loading currentDate)
    this.updateIsMobile();
    window.addEventListener('resize', this.updateIsMobile);
    this.clearRouteRequest(); // T-053: data() already applied ?date= / ?view=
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
  }
};
</script>

<style scoped>
button {
  background-color: var(--accentColor);
  color: inherit; /* was var(--primary), which isn't defined, so it already inherited */
  border: 0.0625rem solid var(--secondaryColor);
  padding: 0.5rem 1rem;
  border-radius: 0.25rem;
  cursor: pointer;
}
</style>