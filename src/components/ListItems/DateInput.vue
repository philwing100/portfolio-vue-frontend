<template>
  <div class="date-picker" @focusout="onFocusOut">
    <div class="input-wrapper">
      <input ref="input" type="text" v-model="formattedDate" @click="showCalendar(formattedDate)" class="date-input" readonly
        :aria-label="ariaLabel"
        aria-haspopup="dialog"
        @keydown="onInputKeydown"/>
      <span class="dropdown-arrow" aria-hidden="true">&#9660;</span>
    </div>
    <!-- T-077: keyboard calendar (WAI-ARIA date picker grid): arrows move a day / a week, PageUp/PageDown a
         month (with Shift a year), Home/End the start/end of the week, Enter/Space picks, Escape closes. -->
    <div v-if="isCalendarVisible" class="calendar" role="dialog" :aria-label="`Choose ${ariaLabel.toLowerCase()}`" @keydown="onCalendarKeydown">
      <div class="calendar-header">
        <button type="button" class="calendar-nav-btn" aria-label="Previous month" title="Previous month" @click="prevMonth">&lt;</button>
        <div class="month-year-display">
          <span aria-live="polite">{{ monthNames[currentMonth] }}</span>
          <Dropdown
            :options="yearOptions"
            v-model="currentYear"
            aria-label="Year"
            @update:modelValue="onYearChange"
            class="year-dropdown"
          />
        </div>
        <button type="button" class="calendar-nav-btn" aria-label="Next month" title="Next month" @click="nextMonth">&gt;</button>
      </div>
      <div ref="grid" class="calendar-grid" role="grid" :aria-label="`${monthNames[currentMonth]} ${currentYear}`">
        <div class="calendar-row" role="row">
          <div class="day weekday" role="columnheader" v-for="(day, index) in weekDays" :key="index" :aria-label="weekDayNames[index]">{{ day }}</div>
        </div>
        <div v-for="(week, w) in displayedWeeks" :key="w" class="calendar-row" role="row">
          <div
            v-for="(date, d) in week"
            :key="date.dateString || `blank-${w}-${d}`"
            class="day"
            :class="{ 'hover': date.isHover, 'selected': date.isSelected, 'today': date.isToday, 'blank': !date.dateString }"
            role="gridcell"
            :data-date="date.dateString || null"
            :tabindex="date.dateString ? (date.dateString === tabbableDate ? 0 : -1) : null"
            :aria-selected="date.dateString ? (date.isSelected ? 'true' : 'false') : null"
            :aria-current="date.isToday ? 'date' : null"
            :aria-label="date.dateString ? date.label : null"
            @mouseover="date.dateString && hoverDate(date.dateString)"
            @mouseleave="clearHover"
            @click="date.dateString && handleDateClick(date.dateString)"
          >
            {{ date.day }}
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script>
import Dropdown from '@/components/GeneralComponents/Dropdown.vue';

const FIRST_YEAR = 1930;
const YEARS_AHEAD = 10; // T-077: plan dates up to 10 years ahead (it stopped at the current year)

const pad = (n) => String(n).padStart(2, '0');
/** Local YYYY-MM-DD of a Date. */
const toYmd = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
/** Local Date (midnight) of a YYYY-MM-DD string, or null. */
const fromYmd = (ymd) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(ymd || '');
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
};

export default {
  components: {
    Dropdown,
  },
  props: {
    modelValue: {
      type: String,
      default: null,
    },
    // accessible name of the date field (T-041); pass aria-label="…" on the component
    ariaLabel: {
      type: String,
      default: 'Date',
    },
  },
  data() {
    return {
      isCalendarVisible: false,
      currentYear: new Date().getFullYear(),
      currentMonth: new Date().getMonth(),
      selectedDate: this.modelValue,
      hoveredDate: null,
      focusedDate: null, // the day the keyboard is on (T-077)
      lastSelectedBeforeOpen: null, // Track last selected date before opening picker
    };
  },
  computed: {
    formattedDate() {
      return this.hoveredDate || this.formatDate(this.incrementDate(this.selectedDate));
    },
    monthNames() {
      return [
        'January', 'February', 'March', 'April', 'May', 'June',
        'July', 'August', 'September', 'October', 'November', 'December',
      ];
    },
    weekDays() {
      return ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
    },
    weekDayNames() {
      return ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    },
    yearOptions() {
      // newest first; always includes the year on screen and the selected one
      const selected = fromYmd(this.selectedDate);
      const years = [new Date().getFullYear() + YEARS_AHEAD, this.currentYear];
      if (selected) years.push(selected.getFullYear());
      const last = Math.max(...years);
      const first = Math.min(FIRST_YEAR, ...years);
      const out = [];
      for (let year = last; year >= first; year--) {
        out.push(year);
      }
      return out;
    },
    todayYmd() {
      return toYmd(new Date());
    },
    displayedDates() {
      const dates = [];
      const firstDayOfMonth = new Date(this.currentYear, this.currentMonth, 1);
      const lastDayOfMonth = new Date(this.currentYear, this.currentMonth + 1, 0);

      // Fill in the days leading up to the first day of the month
      for (let i = 0; i < firstDayOfMonth.getDay(); i++) {
        dates.push({ day: '', dateString: '' });
      }

      // Fill in the days of the month
      for (let day = 1; day <= lastDayOfMonth.getDate(); day++) {
        const date = new Date(this.currentYear, this.currentMonth, day);
        // Format date as YYYY-MM-DD in local time, without timezone offset
        const dateString = toYmd(date);

        dates.push({
          day,
          dateString,
          label: date.toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }),
          isSelected: dateString === this.selectedDate,
          isHover: dateString === this.hoveredDate,
          isToday: dateString === this.todayYmd,
        });
      }

      // complete the last week
      while (dates.length % 7) dates.push({ day: '', dateString: '' });
      return dates;
    },
    displayedWeeks() {
      const weeks = [];
      for (let i = 0; i < this.displayedDates.length; i += 7) weeks.push(this.displayedDates.slice(i, i + 7));
      return weeks;
    },
    /** The one day of the shown month that Tab reaches: the keyboard's day, else the selected day, today, the 1st. */
    tabbableDate() {
      const prefix = `${this.currentYear}-${pad(this.currentMonth + 1)}-`;
      const inMonth = (ymd) => typeof ymd === 'string' && ymd.startsWith(prefix);
      if (inMonth(this.focusedDate)) return this.focusedDate;
      if (inMonth(this.selectedDate)) return this.selectedDate;
      if (inMonth(this.todayYmd)) return this.todayYmd;
      return `${prefix}01`;
    },
  },
  methods: {
    formatDate(date) {
      const options = { year: 'numeric', month: 'short', day: 'numeric' };
      return date ? new Date(date).toLocaleDateString(undefined, options) : '';
    },
    showCalendar() {
      if(!this.isCalendarVisible){
        this.lastSelectedBeforeOpen = this.selectedDate; // Save current selection
        this.focusedDate = null;
        this.isCalendarVisible = true;
      } else{
        // If clicking the already selected date, close and revert
        this.selectedDate = this.lastSelectedBeforeOpen;
        this.hoveredDate = null;
        this.isCalendarVisible = false;
        this.$emit('update:modelValue', this.selectedDate);
      }

    },
    /** Open the calendar from the keyboard and put focus on its day. */
    openWithKeyboard() {
      if (!this.isCalendarVisible) this.showCalendar();
      this.focusDay(this.tabbableDate);
    },
    /** Close without choosing; focus goes back to the field when `returnFocus`. */
    closeCalendar(returnFocus) {
      this.hoveredDate = null;
      this.focusedDate = null;
      this.isCalendarVisible = false;
      if (returnFocus && this.$refs.input) this.$refs.input.focus();
    },
    onInputKeydown(event) {
      const { key } = event;
      if (key === 'Enter' || key === ' ') {
        event.preventDefault();
        if (this.isCalendarVisible) this.showCalendar(); // toggles it closed, as a click does
        else this.openWithKeyboard();
      } else if (key === 'ArrowDown' || key === 'ArrowUp') {
        event.preventDefault();
        this.openWithKeyboard();
      }
    },
    // One keydown handler for the whole calendar (nested Vue handlers of one event are skipped when the
    // clock is frozen, as in tests with page.clock.setFixedTime).
    onCalendarKeydown(event) {
      if (event.key === 'Escape') {
        // stop here so a sheet or dialog around the picker stays open (dialog.js rule)
        event.preventDefault();
        event.stopPropagation();
        this.closeCalendar(true);
        return;
      }
      const day = event.target && event.target.closest && event.target.closest('[role="gridcell"][data-date]');
      if (day) this.onDayKeydown(event, day.getAttribute('data-date'));
    },
    /** Keys on the focused day `ymd`. */
    onDayKeydown(event, ymd) {
      const from = fromYmd(ymd);
      if (!from) return;
      let next = null;
      switch (event.key) {
        case 'ArrowLeft': next = this.shiftDays(from, -1); break;
        case 'ArrowRight': next = this.shiftDays(from, 1); break;
        case 'ArrowUp': next = this.shiftDays(from, -7); break;
        case 'ArrowDown': next = this.shiftDays(from, 7); break;
        case 'Home': next = this.shiftDays(from, -from.getDay()); break;
        case 'End': next = this.shiftDays(from, 6 - from.getDay()); break;
        case 'PageUp': next = this.shiftMonths(from, event.shiftKey ? -12 : -1); break;
        case 'PageDown': next = this.shiftMonths(from, event.shiftKey ? 12 : 1); break;
        case 'Enter':
        case ' ':
          event.preventDefault();
          event.stopPropagation(); // a form around it must not submit
          this.handleDateClick(toYmd(from));
          return;
        default:
          return;
      }
      event.preventDefault();
      if (next.getFullYear() < FIRST_YEAR) return;
      this.focusDay(toYmd(next));
    },
    shiftDays(date, days) {
      return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
    },
    shiftMonths(date, months) {
      const target = new Date(date.getFullYear(), date.getMonth() + months, 1);
      const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
      target.setDate(Math.min(date.getDate(), lastDay));
      return target;
    },
    /** Show `ymd`'s month and move focus onto that day. */
    focusDay(ymd) {
      const date = fromYmd(ymd);
      if (!date) return;
      this.focusedDate = ymd;
      this.currentYear = date.getFullYear();
      this.currentMonth = date.getMonth();
      this.$nextTick(() => {
        const cell = this.$refs.grid && this.$refs.grid.querySelector(`[data-date="${ymd}"]`);
        if (cell) cell.focus();
      });
    },
    onFocusOut(event) {
      // Tab out of the picker closes the calendar (nothing chosen)
      if (this.isCalendarVisible && event.relatedTarget && !this.$el.contains(event.relatedTarget)) {
        this.closeCalendar(false);
      }
    },
    hoverDate(dateString) {
      this.hoveredDate = dateString;
    },
    clearHover() {
      this.hoveredDate = null;
    },
    handleDateClick(dateString) {
      if (dateString === this.selectedDate && this.isCalendarVisible) {
        // If clicking the already selected date, close and revert
        this.selectedDate = this.lastSelectedBeforeOpen;
        this.closeCalendar(this.calendarHasFocus());
        this.$emit('update:modelValue', this.selectedDate);
      } else {
        this.selectDate(dateString);
      }
    },
    selectDate(dateString) {
      const refocus = this.calendarHasFocus();
      this.selectedDate = dateString;
      this.closeCalendar(refocus);
      this.$emit('update:modelValue', this.selectedDate);
    },
    /** Focus is inside the open calendar (then it goes back to the field when the calendar closes). */
    calendarHasFocus() {
      const calendar = this.$el.querySelector('.calendar');
      return !!calendar && calendar.contains(document.activeElement);
    },
    prevMonth() {
      if (this.currentMonth === 0) {
        this.currentMonth = 11;
        this.currentYear--;
      } else {
        this.currentMonth--;
      }
    },
    nextMonth() {
      if (this.currentMonth === 11) {
        this.currentMonth = 0;
        this.currentYear++;
      } else {
        this.currentMonth++;
      }
    },
    getCurrentDate() {
      return toYmd(new Date());
    },
    incrementDate(dateString) {
      let date;
      if (!dateString) {
        date = new Date(this.getCurrentDate());
      } else {
        date = new Date(dateString);
      }
      date.setDate(date.getDate() + 1);
      return date.toISOString().split('T')[0];
    },
    onYearChange(newYear) {
      this.currentYear = newYear;
    }
  },
  watch: {
    modelValue(newValue) {
      this.selectedDate = newValue;
    },
  },
};
</script>

<style scoped>
.date-picker {
  position: relative;
}

.input-wrapper {
  position: relative;
  display: inline-block;
}

.date-input {
  background-color: var(--secondaryColor);
  color: var(--accentColor);
  border: 0.0625rem solid var(--secondaryColor);
  border-radius: 0.25rem;
  padding: 0.5rem 2rem 0.5rem 0.75rem;
  width: 9.375rem;
  cursor: text;
}

.dropdown-arrow {
  position: absolute;
  right: 0.5rem;
  top: 50%;
  transform: translateY(-50%);
  color: var(--accentColor);
  font-size: 0.75rem;
  pointer-events: none;
}

.date-input:focus {
  outline: none;
  border-color: var(--accentColor);
  box-shadow: 0 0 0 0.125rem rgba(255, 255, 255, 0.2);
}

.calendar {
  position: absolute;
  top: 40px;
  left: -10%;
  background-color: var(--primaryColor);
  border: 1px solid var(--accentColor);
  color: var(--accentColor);
  border-radius: 4px;
  padding-left: 2px;
  padding-right: 2px;
  z-index: 1;
  box-shadow: 0 4px 10px rgba(0, 0, 0, 0.3);
  min-width: 18rem; /* Ensures consistent width */
  width: 18rem;     /* Fixed width for all months */
  max-width: 100%;
}

.calendar-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 1.0em;
}

.calendar-nav-btn {
  background: var(--secondaryColor);
  color: var(--accentColor);
  border: none;
  border-radius: 0.25rem;
  padding: 0.25rem 0.75rem;
  font-size: 1rem;
  cursor: pointer;
  transition: background 0.2s, color 0.2s;
}
.calendar-nav-btn:hover {
  background: var(--accentColor);
  color: var(--primaryColor);
}

.month-year-display {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.year-dropdown {
  min-width: 4rem;
}

.year-dropdown select {
  background: var(--secondaryColor);
  color: var(--accentColor);
  border: 0.0625rem solid var(--accentColor);
  border-radius: 0.25rem;
  padding: 0.25rem;
  font-size: 0.875rem;
}

.calendar-grid {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.calendar-row {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  gap: 2px;
}

.day {
  padding: 1px;
  text-align: center;
  cursor: pointer;
  transition: background-color 0.3s;
  min-height: 5%;
}

.day.weekday,
.day.blank {
  cursor: default;
}

.day.hover {
  background-color: var(--accentColor);
}

.day.today {
  text-decoration: underline;
}

.day.selected {
  background-color: var(--accentColor);
  color: var(--primaryColor);
}

.day[tabindex]:focus-visible {
  outline: 0.125rem solid var(--color-focus);
  outline-offset: -0.125rem;
}
</style>
