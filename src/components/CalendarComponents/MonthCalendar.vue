<template>
  <div class="month-calendar" data-testid="month-calendar">
    <div class="month-title">{{ title }}</div>
    <div class="month-grid">
      <div v-for="name in weekdayNames" :key="name" class="weekday-name">{{ name }}</div>
      <div
        v-for="cell in cells"
        :key="cell.date"
        class="month-cell"
        :class="{ outside: !cell.inMonth, today: cell.date === today }"
        :data-date="cell.date"
        data-testid="month-cell"
        role="button"
        tabindex="0"
        :aria-label="`${cell.date}: ${cell.items.length} item${cell.items.length === 1 ? '' : 's'}`"
        @click="$emit('select-date', cell.date)"
        @keydown.enter="$emit('select-date', cell.date)"
      >
        <div class="cell-day">{{ cell.day }}</div>
        <component
          :is="item.google && item.htmlLink ? 'a' : 'div'"
          v-for="item in cell.items.slice(0, maxVisible)"
          :key="item.key"
          v-bind="itemAttrs(item)"
          class="month-item"
          :class="{ 'event-complete': item.complete, 'gcal-event': item.google }"
          :title="item.title || `${item.timeLabel} ${item.text}`.trim()"
          @click="item.google && $event.stopPropagation()"
        >
          <span
            class="dot"
            :class="{ 'gcal-dot': item.google }"
            :style="item.google ? { borderColor: item.color } : { backgroundColor: item.color }"
          ></span>
          <span v-if="item.timeLabel" class="item-time">{{ item.timeLabel }}</span>
          <span class="item-text">{{ item.text }}</span>
        </component>
        <div v-if="cell.items.length > maxVisible" class="more" data-testid="month-more">
          +{{ cell.items.length - maxVisible }} more
        </div>
      </div>
    </div>
  </div>
</template>

<script>
import { describeDate, getTodayDate } from '../../date.js';
import { itemsByDate } from './calendarItems.js';
import { mergeDayItems } from './googleCalendarItems.js';

export default {
  name: 'MonthCalendar',
  props: {
    anchorDate: { type: String, required: true },   // any date in the month shown
    dates: { type: Array, required: true },         // 42 grid dates (Mon-start weeks)
    listsByDate: { type: Object, required: true },  // date -> lists
    maxVisible: { type: Number, default: 3 },       // items per cell before "+N more"
    googleItems: { type: Object, default: () => ({}) }, // date -> read-only Google items (T-009)
  },
  emits: ['select-date'],
  data() {
    return {
      today: getTodayDate(),
      weekdayNames: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
    };
  },
  computed: {
    title() {
      return describeDate(this.anchorDate).monthLong;
    },
    cells() {
      const month = this.anchorDate.slice(0, 7);
      const byDate = itemsByDate(this.listsByDate, this.dates);
      return this.dates.map((date) => ({
        date,
        day: describeDate(date).day,
        inMonth: date.slice(0, 7) === month,
        items: mergeDayItems(byDate[date], this.googleItems[date]),
      }));
    },
  },
  methods: {
    // Google items link to the event in Google Calendar (new tab) instead of opening the day.
    itemAttrs(item) {
      if (!item.google) return { 'data-testid': 'month-item' };
      const attrs = { 'data-testid': 'month-item', 'data-google': 'true', draggable: 'false' };
      if (item.htmlLink) Object.assign(attrs, { href: item.htmlLink, target: '_blank', rel: 'noopener noreferrer' });
      return attrs;
    },
  },
};
</script>

<style scoped>
.month-calendar {
  background-color: var(--primaryColor);
  align-self: stretch; /* fill the dashboard row/column instead of shrinking to content */
  max-width: 100%;
  flex: 1;
  min-width: 0;
  height: 100%;
  display: flex;
  flex-direction: column;
  color: var(--accentColor);
  padding: 0 0.5rem 0.5rem;
  box-sizing: border-box;
}
.month-title {
  font-size: 1.1rem;
  font-weight: 600;
  padding: 0.25rem 0 0.5rem;
}
.month-grid {
  flex: 1;
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  grid-template-rows: auto repeat(6, minmax(0, 1fr));
  gap: 1px;
  background-color: var(--secondaryColor);
  border: 1px solid var(--secondaryColor);
  min-height: 0;
}
.weekday-name {
  background-color: var(--primaryColor);
  text-align: center;
  font-size: 0.75rem;
  opacity: 0.8;
  padding: 0.2rem 0;
}
.month-cell {
  background-color: var(--primaryColor);
  padding: 0.2rem 0.25rem;
  overflow: hidden;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}
.month-cell:hover,
.month-cell:focus-visible { outline: 1px solid var(--accentColor); outline-offset: -1px; }
.month-cell.outside { opacity: 0.45; }
.cell-day { font-size: 0.8rem; font-weight: 600; }
.month-cell.today .cell-day {
  align-self: flex-start;
  background-color: var(--accentColor);
  color: var(--primaryColor);
  border-radius: 999px;
  padding: 0 0.4rem;
}
.month-item {
  display: flex;
  align-items: center;
  gap: 0.25rem;
  font-size: 0.72rem;
  white-space: nowrap;
  overflow: hidden;
}
.month-item .dot {
  flex: 0 0 0.5rem;
  width: 0.5rem;
  height: 0.5rem;
  border-radius: 50%;
}
.item-time { opacity: 0.8; }
/* Google Calendar events (T-009): hollow dot in the Google colour, read-only link */
.month-item.gcal-event { color: inherit; text-decoration: none; border-radius: 0.2rem; }
.month-item.gcal-event:hover { background-color: var(--secondaryColor); }
.month-item .dot.gcal-dot {
  box-sizing: border-box;
  border: 2px solid;
  background-color: transparent;
}
.item-text { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; color: var(--accentColor); }
.more { font-size: 0.7rem; opacity: 0.8; }
.event-complete { opacity: 0.55; text-decoration: line-through; }

@media (max-width: 768px) {
  .item-time { display: none; }
  .month-item { font-size: 0.65rem; }
}
</style>
