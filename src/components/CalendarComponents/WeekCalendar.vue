<template>
  <div class="week-calendar" data-testid="week-calendar">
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
          <div
            v-for="item in day.untimed"
            :key="item.key"
            class="week-event untimed"
            :class="{ 'event-complete': item.complete }"
            :style="{ backgroundColor: item.color }"
            :title="item.text"
            data-testid="week-event"
          >{{ item.text }}</div>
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
            <div
              v-for="item in day.timed"
              :key="item.key"
              class="week-event"
              :class="{ 'event-complete': item.complete }"
              :style="eventStyle(item)"
              :title="`${item.timeLabel} ${item.text}`"
              data-testid="week-event"
              :data-start="item.start"
              @click="$emit('select-date', day.date)"
            >
              <span class="event-time">{{ item.timeLabel }}</span>
              <span class="event-text">{{ item.text }}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script>
import { describeDate, getTodayDate } from '../../date.js';
import { itemsByDate, layoutLanes } from './calendarItems.js';

export default {
  name: 'WeekCalendar',
  props: {
    dates: { type: Array, required: true },          // 7 YYYY-MM-DD strings (Mon–Sun)
    listsByDate: { type: Object, required: true },   // date -> lists
  },
  emits: ['select-date'],
  data() {
    return { hourHeight: 40, today: getTodayDate() };
  },
  computed: {
    columns() {
      const byDate = itemsByDate(this.listsByDate, this.dates);
      return this.dates.map((date) => {
        const { weekday, day } = describeDate(date);
        const items = byDate[date] || [];
        return {
          date, weekday, day,
          timed: layoutLanes(items),
          untimed: items.filter((i) => i.start == null),
        };
      });
    },
    hasUntimed() {
      return this.columns.some((c) => c.untimed.length);
    },
  },
  methods: {
    hourLabel(h) {
      if (h === 0) return '12am';
      if (h === 12) return '12pm';
      return h < 12 ? `${h}am` : `${h - 12}pm`;
    },
    eventStyle(item) {
      const top = (item.start / 60) * this.hourHeight;
      const height = Math.max(((item.end - item.start) / 60) * this.hourHeight, 18);
      const width = 100 / item.lanes;
      return {
        top: `${top}px`,
        height: `${height}px`,
        left: `calc(${item.lane * width}% + 1px)`,
        width: `calc(${width}% - 2px)`,
        backgroundColor: item.color,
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
.event-complete {
  opacity: 0.55;
  text-decoration: line-through;
}
</style>
