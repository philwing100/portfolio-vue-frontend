<template>
  <div class="week-calendar" :class="{ compact }" data-testid="week-calendar">
    <div class="week-scroll">
      <!-- Day headers -->
      <div class="week-row week-header">
        <div class="time-gutter"></div>
        <button
          v-for="day in columns"
          :key="day.date"
          type="button"
          class="day-header"
          :class="{ today: day.date === today }"
          :data-date="day.date"
          :title="`Open ${day.date} in day view`"
          @click="$emit('select-date', day.date)"
        >
          <span class="weekday">{{ day.weekday }}</span>
          <span class="daynum">{{ day.day }}</span>
        </button>
      </div>

      <!-- Untimed items -->
      <div v-if="hasUntimed" class="week-row all-day">
        <div class="time-gutter label">All day</div>
        <div v-for="day in columns" :key="day.date" class="all-day-cell" :data-date="day.date">
          <component
            :is="item.google && item.htmlLink ? 'a' : 'div'"
            v-for="item in day.untimed"
            :key="item.key"
            v-bind="itemAttrs(item)"
            class="week-event untimed"
            :class="{ 'event-complete': item.complete, 'gcal-event': item.google }"
            :style="item.google ? googleBlockStyle(item.color) : { backgroundColor: item.color }"
            :title="item.title || item.text"
            @click="onUntimedClick(item, day.date, $event)"
            @keydown.enter="onUntimedClick(item, day.date, $event)"
          ><span v-if="item.google" class="gcal-mark" aria-hidden="true">G</span>{{ item.text }}</component>
        </div>
      </div>

      <!-- Hourly grid -->
      <div ref="grid" class="week-grid">
        <div class="week-row" :style="{ height: hourHeight * 24 + 'px' }">
          <div class="time-gutter">
            <div v-for="h in 24" :key="h" class="hour-label" :style="{ top: (h - 1) * hourHeight + 'px' }">
              {{ hourLabel(h - 1) }}
            </div>
          </div>
          <div
            v-for="day in columns"
            :key="day.date"
            class="day-column"
            :class="{ today: day.date === today }"
            :data-date="day.date"
          >
            <div v-for="h in 24" :key="h" class="hour-line" :style="{ top: (h - 1) * hourHeight + 'px' }"></div>
            <component
              :is="item.google && item.htmlLink ? 'a' : 'div'"
              v-for="item in day.timed"
              :key="item.key"
              v-bind="itemAttrs(item)"
              class="week-event"
              :class="{ 'event-complete': item.complete, 'gcal-event': item.google, 'gcal-short': item.google && item.end - item.start < 45 }"
              :style="eventStyle(item)"
              :title="item.title || `${item.timeLabel} ${item.text}`"
              :data-start="item.start"
              @click="onTimedClick(item, day.date, $event)"
              @keydown.enter="!item.google && onTimedClick(item, day.date, $event)"
            >
              <span v-if="item.google" class="gcal-mark" aria-hidden="true">G</span>
              <span class="event-time">{{ item.timeLabel }}</span>
              <span class="event-text">{{ item.text }}</span>
            </component>
          </div>
        </div>
      </div>
    </div>

    <!-- compact (phone): a tap on a task opens its details instead of jumping to the day -->
    <EventSheet
      v-if="sheet"
      :item="sheet.item"
      :date="sheet.date"
      @close="sheet = null"
      @open-day="openDayFromSheet"
    />
  </div>
</template>

<script>
import { describeDate, getTodayDate } from '../../date.js';
import { itemsByDate, layoutLanes } from './calendarItems.js';
import { mergeDayItems, googleBlockStyle } from './googleCalendarItems.js';
import EventSheet from './EventSheet.vue';

// compact (phone) layout, T-026: taller hours, and every block at least 40 px tall so it can be
// tapped (blocks that would then overlap get their own lanes).
const COMPACT_HOUR_HEIGHT = 48;
const COMPACT_MIN_BLOCK_PX = 40;

export default {
  name: 'WeekCalendar',
  components: { EventSheet },
  props: {
    dates: { type: Array, required: true },          // the days shown: Mon–Sun, or a 3-day window on phones
    listsByDate: { type: Object, required: true },   // date -> lists
    googleItems: { type: Object, default: () => ({}) }, // date -> read-only Google items (T-009)
    compact: { type: Boolean, default: false },      // phone layout (T-026)
  },
  emits: ['select-date'],
  data() {
    return { today: getTodayDate(), sheet: null };
  },
  computed: {
    hourHeight() {
      return this.compact ? COMPACT_HOUR_HEIGHT : 40;
    },
    columns() {
      const byDate = itemsByDate(this.listsByDate, this.dates);
      return this.dates.map((date) => {
        const { weekday, day } = describeDate(date);
        const items = mergeDayItems(byDate[date], this.googleItems[date]);
        return {
          date, weekday, day,
          timed: this.layout(items),
          untimed: items.filter((i) => i.start == null),
        };
      });
    },
    hasUntimed() {
      return this.columns.some((c) => c.untimed.length);
    },
  },
  methods: {
    googleBlockStyle,
    // Google items are links to the event in Google Calendar (new tab); tasks are plain blocks.
    itemAttrs(item) {
      if (!item.google) return { 'data-testid': 'week-event', role: 'button', tabindex: '0' };
      const attrs = { 'data-testid': 'gcal-event', 'data-google': 'true', draggable: 'false' };
      if (item.htmlLink) Object.assign(attrs, { href: item.htmlLink, target: '_blank', rel: 'noopener noreferrer' });
      return attrs;
    },
    // Lanes and block heights. `boxEnd` is where the block is drawn to; `end` stays the real end.
    layout(items) {
      if (!this.compact) return layoutLanes(items).map((i) => ({ ...i, boxEnd: i.end }));
      const minMinutes = (COMPACT_MIN_BLOCK_PX / this.hourHeight) * 60;
      const boxed = items.map((i) => (i.start == null ? i : { ...i, realEnd: i.end, end: Math.max(i.end, i.start + minMinutes) }));
      return layoutLanes(boxed).map(({ realEnd, ...i }) => ({ ...i, boxEnd: i.end, end: realEnd }));
    },
    onTimedClick(item, date, event) {
      if (item.google) { event.stopPropagation(); return; } // the link opens Google Calendar
      if (this.compact) this.sheet = { item, date };
      else this.$emit('select-date', date);
    },
    onUntimedClick(item, date, event) {
      if (item.google) { event.stopPropagation(); return; }
      if (this.compact) this.sheet = { item, date };
      else this.$emit('select-date', date);
    },
    openDayFromSheet(date) {
      this.sheet = null;
      this.$emit('select-date', date);
    },
    hourLabel(h) {
      if (h === 0) return '12am';
      if (h === 12) return '12pm';
      return h < 12 ? `${h}am` : `${h - 12}pm`;
    },
    eventStyle(item) {
      const top = (item.start / 60) * this.hourHeight;
      const height = Math.max(((item.boxEnd - item.start) / 60) * this.hourHeight, 18);
      const width = 100 / item.lanes;
      return {
        top: `${top}px`,
        height: `${height}px`,
        left: `calc(${item.lane * width}% + 1px)`,
        width: `calc(${width}% - 2px)`,
        ...(item.google ? googleBlockStyle(item.color) : { backgroundColor: item.color }),
      };
    },
    scrollToMorning() {
      const grid = this.$refs.grid;
      if (!grid) return;
      const first = Math.min(...this.columns.flatMap((c) => c.timed.map((i) => i.start)), 7 * 60);
      grid.scrollTop = Math.max(0, (first / 60) * this.hourHeight - this.hourHeight / 2);
    },
  },
  mounted() {
    this.scrollToMorning();
  },
};
</script>

<style scoped>
.week-calendar {
  background-color: var(--primaryColor);
  align-self: stretch; /* fill the dashboard row/column instead of shrinking to content */
  max-width: 100%;
  flex: 1;
  min-width: 0;
  height: 100%;
  color: var(--accentColor);
  overflow-x: auto;
}
.week-scroll {
  min-width: 46rem; /* phones scroll horizontally */
  height: 100%;
  display: flex;
  flex-direction: column;
}
.week-row {
  display: flex;
  position: relative;
}
.time-gutter {
  width: 3.25rem;
  flex: 0 0 3.25rem;
  position: relative;
  font-size: 0.7rem;
  opacity: 0.7;
}
.time-gutter.label {
  display: flex;
  align-items: center;
}
.day-header {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 0.35rem 0;
  border: none;
  border-bottom: 1px solid var(--secondaryColor);
  background: transparent;
  color: inherit;
  cursor: pointer;
  font: inherit;
}
.day-header:hover { background-color: var(--secondaryColor); }
.day-header .weekday { font-size: 0.75rem; opacity: 0.8; }
.day-header .daynum { font-size: 1.15rem; font-weight: 600; }
.day-header.today .daynum {
  background-color: var(--accentColor);
  color: var(--primaryColor);
  border-radius: 999px;
  padding: 0 0.45rem;
}
.all-day {
  border-bottom: 1px solid var(--secondaryColor);
}
.all-day-cell {
  flex: 1;
  min-width: 0;
  padding: 2px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.week-grid {
  flex: 1;
  overflow-y: auto;
}
.hour-label {
  position: absolute;
  right: 0.35rem;
  transform: translateY(-0.45rem);
}
.day-column {
  flex: 1;
  min-width: 0;
  position: relative;
  border-left: 1px solid var(--secondaryColor);
}
.day-column.today { background-color: rgba(255, 255, 255, 0.04); }
.hour-line {
  position: absolute;
  left: 0;
  right: 0;
  border-top: 1px solid var(--secondaryColor);
  opacity: 0.6;
}
.week-event {
  box-sizing: border-box;
  position: absolute;
  overflow: hidden;
  border-radius: 0.3rem;
  padding: 1px 4px;
  font-size: 0.72rem;
  line-height: 1.2;
  color: #fff;
  cursor: pointer;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.35);
}
.week-event.untimed {
  position: static;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.week-event .event-time { font-weight: 600; margin-right: 0.25rem; }
/* Google Calendar events (T-009): tinted with the Google colour, read-only links */
.week-event.gcal-event {
  display: block;
  color: var(--accentColor);
  text-decoration: none;
  box-shadow: none;
}
.week-event.gcal-event:hover { filter: brightness(1.25); }
.week-event.gcal-event:not(.untimed) .gcal-mark { float: right; margin: 1px 0 0 0.15rem; }
.week-event.gcal-short { white-space: nowrap; text-overflow: ellipsis; }
.gcal-mark {
  display: inline-block;
  font-size: 0.6rem;
  font-weight: 700;
  line-height: 0.85rem;
  width: 0.85rem;
  text-align: center;
  border-radius: 50%;
  background-color: rgba(255, 255, 255, 0.85);
  color: #1a73e8;
  margin-right: 0.2rem;
  vertical-align: 1px;
}
.event-complete {
  opacity: 0.55;
  text-decoration: line-through;
}

/* Phone (T-026): a 3-day window that fits the screen, readable text, tappable blocks. The day
   headers and the all-day row stay put while the hours scroll. */
.week-calendar.compact {
  overflow-x: hidden;
  touch-action: pan-y; /* sideways swipes page the window (handled by the dashboard) */
}
.compact .week-scroll { min-width: 0; }
.compact .time-gutter {
  width: 2.75rem;
  flex-basis: 2.75rem;
  font-size: 0.75rem;
}
.compact .day-header { min-height: 2.75rem; }
.compact .day-header .weekday { font-size: 0.8rem; }
.compact .all-day {
  max-height: 5.75rem;
  overflow-y: auto;
}
.compact .week-event { font-size: 0.75rem; }
.compact .week-event.untimed {
  min-height: 2.5rem;
  display: flex;
  align-items: center;
}
.compact .week-event.untimed.gcal-event { display: flex; }
.compact .gcal-mark {
  font-size: 0.75rem;
  line-height: 1rem;
  width: 1rem;
  flex: 0 0 1rem;
}
</style>
