<template>
  <div class="life-calendar-root" :class="{ compact }">
    <p v-if="selected" class="calendar-selection" aria-live="polite">{{ selectedText }}</p>

    <!-- Phones: one row per year, 52 small squares across, so the whole grid fits the width. -->
    <div v-if="compact" class="compact-calendar">
      <div class="compact-header">
        <div class="compact-age-label">Age &#8595;</div>
        <div class="compact-weeks">
          <div class="compact-weeks-title">Weeks &#8594;</div>
          <div class="compact-week-numbers">
            <span v-for="week in weekMarks" :key="week" class="compact-week-number"
              :style="{ left: `calc(${(week - 1) / 52 * 100}% + ${(week - 1) / 52}px)` }"
              :class="{ last: week === 52 }">{{ week }}</span>
          </div>
        </div>
      </div>
      <div v-for="row in rows" :key="row" class="compact-row" :data-row="row"
        :class="{ 'calendar-row-gap': isDecadeRow(row) }">
        <div class="compact-row-label">
          <span v-if="row % 10 === 0">{{ row === 0 ? 'Birth' : row }}</span>
        </div>
        <div v-for="week in 52" :key="week" class="calendar-cell"
          :class="cellClass(row, week)" @click="select(row, week)">
          <div v-if="isLastFilled(row, week, 1)" class="fire-effect">
            <div class="flame flame-1"></div>
            <div class="flame flame-2"></div>
            <div class="flame flame-3"></div>
          </div>
        </div>
      </div>
    </div>

    <div v-else class="singleColumn">
      <div class="calendar-weeks-label">
        <div>Weeks</div>
        <span class="arrow">&#8594;</span>
      </div>
      <div class="calendar-columns">
        <div class="calendar-age-label">
          <span>A</span>
          <span>g</span>
          <span>e</span>
          <span style="font-size: 2rem;">&#8595;</span>
        </div>
        <div class="calendar-grid-wrapper">
          <div class="calendar-grid">
            <div class="header-row-cells">
              <div v-for="week in 26" :key="week" class="header-row-cell">
                {{ week }}
              </div>
            </div>

            <div v-for="row in rows" :key="row" class="calendar-row" :data-row="row">
              <div class="calendar-row-label">
                {{ row === 0 ? 'Birth' : row }}
              </div>
              <div v-for="cell in 26" :key="cell" class="calendar-cell"
                :class="[cellClass(row, cell), { 'calendar-row-gap': isDecadeRow(row) }]"
                @click="select(row, cell)">
                <div v-if="isLastFilled(row, cell, 1)" class="fire-effect">
                  <div class="flame flame-1"></div>
                  <div class="flame flame-2"></div>
                  <div class="flame flame-3"></div>
                </div>
              </div>
            </div>

          </div>
        </div>
        <div class="calendar-grid-wrapper">
          <div class="calendar-grid">
            <div class="header-row-cells">
              <div v-for="week in 26" :key="week" class="header-row-cell">
                {{ week + 26 }}
              </div>
            </div>

            <div v-for="row in rows" :key="row" class="calendar-row" :data-row="row">
              <div class="calendar-row-label"></div>
              <div v-for="cell in 26" :key="cell" class="calendar-cell"
                :class="[cellClass(row, cell + 26), { 'calendar-row-gap': isDecadeRow(row) }]"
                @click="select(row, cell + 26)">
                <div v-if="isLastFilled(row, cell, 2)" class="fire-effect">
                  <div class="flame flame-1"></div>
                  <div class="flame flame-2"></div>
                  <div class="flame flame-3"></div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script>
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const YEARS = 91; // rows: age 0 ("Birth") to 90; Stats.vue counts weeks remaining over the same 91 * 52
// Same breakpoint as the 600px media queries in Stats.vue.
const COMPACT_QUERY = '(max-width: 37.5rem)';

export default {
  name: 'LifeCalendar',
  props: {
    startDate: {
      type: String,
      required: true,
    },
  },
  data() {
    return {
      compact: false,
      selected: null, // { row, week } of the last tapped/clicked square
      rows: Array.from({ length: YEARS }, (_, i) => i),
      weekMarks: [1, 10, 20, 30, 40, 52],
    };
  },
  computed: {
    weeksSinceStart() {
      const now = new Date();
      const start = new Date(this.startDate);
      const diffMs = now - start;
      return Math.floor(diffMs / WEEK_MS);
    },
    lastFilledWeek() {
      return this.weeksSinceStart - 1;
    },
    selectedText() {
      if (!this.selected) return '';
      const { row, week } = this.selected;
      const index = this.weekIndex(row, week);
      const start = new Date(this.startDate).getTime();
      if (Number.isNaN(start)) return '';
      const fmt = (ms) => new Date(ms).toLocaleDateString(undefined, {
        year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC',
      });
      const from = start + index * WEEK_MS;
      const to = from + 6 * DAY_MS;
      let when = 'ahead';
      if (index < this.lastFilledWeek) when = 'lived';
      else if (index === this.lastFilledWeek) when = 'this week';
      return `Age ${row}, week ${week}: ${fmt(from)} – ${fmt(to)} (${when})`;
    },
  },
  watch: {
    startDate() {
      this.selected = null;
    },
  },
  mounted() {
    if (typeof window !== 'undefined' && window.matchMedia) {
      this.mediaQuery = window.matchMedia(COMPACT_QUERY);
      this.onMediaChange = () => { this.compact = this.mediaQuery.matches; };
      this.onMediaChange();
      this.mediaQuery.addEventListener('change', this.onMediaChange);
    }
  },
  beforeUnmount() {
    if (this.mediaQuery) this.mediaQuery.removeEventListener('change', this.onMediaChange);
  },
  methods: {
    // Row = age in years (row 0 is the year from birth), week = 1..52 within that year.
    weekIndex(row, week) {
      return row * 52 + week - 1;
    },
    isFilled(row, week) {
      return this.weekIndex(row, week) < this.weeksSinceStart;
    },
    isLastFilled(row, week, col = 1) {
      // col 2 = the desktop right-hand half (weeks 27-52), whose cells count 1..26
      const w = col === 2 ? week + 26 : week;
      return this.weekIndex(row, w) === this.lastFilledWeek;
    },
    isDecadeRow(row) {
      return row !== 0 && row % 10 === 0;
    },
    cellClass(row, week) {
      const s = this.selected;
      return {
        filled: this.isFilled(row, week),
        'on-fire': this.isLastFilled(row, week),
        selected: !!s && s.row === row && s.week === week,
      };
    },
    select(row, week) {
      this.selected = { row, week };
    },
  },
};
</script>

<style scoped>
.life-calendar-root {
  width: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  background: var(--primaryColor);
  padding: 2rem 0;
}

.calendar-labels {
  display: flex;
  width: 100%;
  align-items: flex-start;
  margin-bottom: 1rem;
  max-width: 60rem;
  position: relative;
}

.calendar-age-label {
  padding-top: 2.5rem;
  display: flex;
  flex-direction: column;
  align-items: center;
  font-size: 1.1rem;
  color: var(--accentColor);
}

.calendar-weeks-label {
  display: flex;
  flex-direction: row;
  align-items: center;
  font-size: 1.1rem;
  color: var(--accentColor);
  width: 100%;
  margin-bottom: 1rem;
  justify-content: flex-start;
  /* Remove position, left, top */
}

.arrow {
  font-size: 2rem;
  margin-bottom: 0.25rem;
  margin-left: 0.5rem;
}

.calendar-columns {
  display: flex;
  gap: 2rem;
  justify-content: center;
  width: 100%;
  max-width: 60rem;
}

.calendar-grid-wrapper {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
}

.calendar-grid {
  display: flex;
  flex-direction: column;
  background: transparent; /* was var(--secondaryColor) -> make transparent */
  border-radius: 0.5rem;
  padding: 0.5rem 0.25rem;
  box-shadow: none; /* remove shadow so it sits directly on page background */
}

.calendar-row {
  display: flex;
  align-items: center;
  margin-bottom: 0.4rem; /* increased vertical spacing between rows */
}

.calendar-row-label {
  width: 2.2rem;
  min-width: 1.75rem;
  max-width: 2.375rem;
  text-align: right;
  font-size: 0.85rem;
  color: var(--accentColor);
  margin-right: 0.5rem;
  font-weight: 600;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  height: 1.2rem;
  min-height: 1.125rem;
  max-height: 2rem;
}

.calendar-cell {
  width: 1.2rem;
  height: 1.2rem;
  min-width: 1.125rem;
  min-height: 1.125rem;
  max-width: 2rem;
  max-height: 2rem;
  background: transparent; /* make unfilled cells transparent */
  border-radius: 0.2rem;
  border: 0.0625rem solid var(--secondaryColor);
  margin-right: 0.3rem; /* increased horizontal spacing between cells */
  transition: all 0.3s ease;
  cursor: pointer;
  position: relative;
}

.calendar-cell:hover {
  transform: scale(1.2);
  background: var(--accentColor);
  border-color: var(--accentColor);
  box-shadow: 0 0.25rem 0.75rem rgba(255, 255, 255, 0.3);
  z-index: 10;
  animation: pulse 0.6s ease-out;
}

@keyframes pulse {
  0% {
    transform: scale(1);
    box-shadow: 0 0 0 0 rgba(255, 255, 255, 0.7);
  }

  50% {
    transform: scale(1.15);
    box-shadow: 0 0 0 0.5rem rgba(255, 255, 255, 0.3);
  }

  100% {
    transform: scale(1.2);
    box-shadow: 0 0.25rem 0.75rem rgba(255, 255, 255, 0.3);
  }
}

.calendar-cell.filled {
  background: var(--accentColor); /* filled cells remain highlighted */
  border: 0.0625rem solid var(--accentColor);
}

.calendar-cell.on-fire {
  position: relative;
  overflow: visible;
  z-index: 5;
}

.fire-effect {
  position: absolute;
  top: -0.25rem;
  left: 50%;
  transform: translateX(-50%);
  width: 100%;
  height: 150%;
  pointer-events: none;
}

.flame {
  position: absolute;
  bottom: 0;
  left: 50%;
  transform: translateX(-50%);
  border-radius: 50% 50% 50% 50% / 60% 60% 40% 40%;
}

.flame-1 {
  width: 0.8rem;
  height: 1.2rem;
  background: linear-gradient(45deg, #ff6b35, #ff8e35, #ffaa35);
  animation: flicker1 0.5s ease-in-out infinite alternate;
}

.flame-2 {
  width: 0.6rem;
  height: 1rem;
  background: linear-gradient(45deg, #ff8e35, #ffaa35, #ffd635);
  animation: flicker2 0.7s ease-in-out infinite alternate;
  z-index: 1;
}

.flame-3 {
  width: 0.4rem;
  height: 0.8rem;
  background: linear-gradient(45deg, #ffaa35, #ffd635, #ffff35);
  animation: flicker3 0.3s ease-in-out infinite alternate;
  z-index: 2;
}

@keyframes flicker1 {
  0% {
    transform: translateX(-50%) scale(1) rotate(-2deg);
    opacity: 0.9;
  }

  100% {
    transform: translateX(-50%) scale(1.1) rotate(2deg);
    opacity: 1;
  }
}

@keyframes flicker2 {
  0% {
    transform: translateX(-50%) scale(0.9) rotate(1deg);
    opacity: 0.8;
  }

  100% {
    transform: translateX(-50%) scale(1.2) rotate(-1deg);
    opacity: 1;
  }
}

@keyframes flicker3 {
  0% {
    transform: translateX(-50%) scale(0.8) rotate(-1deg);
    opacity: 0.7;
  }

  100% {
    transform: translateX(-50%) scale(1.3) rotate(1deg);
    opacity: 1;
  }
}

/* Tablet and below: stack columns and allow scroll where appropriate */
@media (max-width: 56.25rem) { /* 900px - slightly larger tablet breakpoint */
  .calendar-columns {
    flex-direction: column;
    gap: 1rem;
    align-items: center;
  }

  .calendar-grid-wrapper {
    width: 100%;
    overflow-x: auto;
    -webkit-overflow-scrolling: touch;
  }

  .calendar-grid {
    padding: 0.25rem;
    display: inline-block; /* allow horizontal scroll of grid content */
  }

  .header-row-cells {
    justify-content: flex-start;
    overflow-x: auto;
  }
}

.singleColumn {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  width: auto;
}

.header-row-cells {
  display: flex;
  flex-direction: row;
  justify-content: flex-end;
  margin-bottom: 0.25rem;
}

.header-row-cell {
  width: 1.2rem;
  height: 1.2rem;
  min-width: 1.125rem;
  min-height: 1.125rem;
  max-width: 2rem;
  max-height: 2rem;
  background: transparent !important;
  border-radius: 0.2rem;
  border: 0.0625rem solid transparent;
  margin-right: 0.3rem; /* match spacing with cells */
  font-size: 0.85rem;
  color: var(--accentColor);
  font-weight: 600;
  cursor: default !important;
  pointer-events: none;
  box-shadow: none !important;
  transition: none !important;
}

.calendar-row-gap {
  margin-top: 0.5rem;
}

/* ---- Desktop/tablet (two halves): the squares shrink to fit the width (T-040) ----
   At 1366 px with the sidebar open the halves (~1530 px at full size) were wider than the page and
   weeks 1-3, the row labels and weeks 46-52 were cut off. --cell is the square's size: full size
   (1.2rem) when there's room, else what fits. The calendar's fixed parts (age label, row labels,
   gaps, borders, padding) are ~290 px; every cell takes 1.25 * --cell + 2 px (border), 52 a row. */
.life-calendar-root {
  container-type: inline-size;
}

.singleColumn {
  --cell: clamp(0.5rem, calc((100cqi - 20rem) / 65), 1.2rem);
  max-width: 100%;
  overflow-x: auto; /* only when even the smallest squares don't fit (very wide sidebar) */
  overflow-y: hidden;
}

.singleColumn .calendar-columns {
  max-width: none;
  width: max-content;
  margin: 0 auto;
}

.singleColumn .calendar-cell,
.singleColumn .header-row-cell {
  width: var(--cell);
  height: var(--cell);
  min-width: 0;
  min-height: 0;
  margin-right: calc(var(--cell) / 4);
}

.singleColumn .header-row-cell {
  font-size: min(0.85rem, calc(var(--cell) * 0.7));
}

.singleColumn .calendar-row {
  margin-bottom: calc(var(--cell) / 3);
}

.singleColumn .calendar-row-label {
  height: var(--cell);
  min-height: 0;
}

/* Stacked halves (below 900 px): one half's width, ~105 px + 26 cells */
@media (max-width: 56.25rem) {
  .singleColumn {
    --cell: clamp(0.5rem, calc((100cqi - 8rem) / 32.5), 1.2rem);
  }

  .singleColumn .calendar-columns {
    width: auto;
  }
}

/* The square last clicked/tapped; its dates are shown in .calendar-selection */
.calendar-cell.selected {
  /* a dark ring inside a light one, visible on filled and empty squares */
  outline: 0.125rem solid var(--primaryColor);
  box-shadow: 0 0 0 0.25rem var(--accentColor);
  z-index: 6;
}

/* Stays at the top of the Stats page's scroll area, so it is visible wherever the square was. */
.calendar-selection {
  position: sticky;
  top: 0;
  z-index: 20;
  margin: 0 0 0.75rem;
  padding: 0.5rem 0.75rem;
  border-radius: 0.5rem;
  background: var(--secondaryColor);
  color: var(--accentColor);
  font-size: 0.9rem;
  text-align: center;
  max-width: calc(100% - 1.5rem);
  box-sizing: border-box;
}

/* ---- Phones (compact, below 600px): one row per year, 52 squares across ---- */
.life-calendar-root.compact {
  padding: 1rem 0.75rem;
  box-sizing: border-box;
}

.compact-calendar {
  --label-width: 2.25rem;
  width: 100%;
  max-width: 30rem;
}

.compact-header,
.compact-row {
  display: grid;
  grid-template-columns: var(--label-width) repeat(52, minmax(0, 1fr));
  column-gap: 1px;
}

.compact-header {
  grid-template-columns: var(--label-width) 1fr;
  align-items: end;
  margin-bottom: 0.25rem;
  color: var(--accentColor);
  font-size: 0.75rem;
  font-weight: 600;
}

.compact-age-label {
  white-space: nowrap;
}

.compact-weeks-title {
  margin-bottom: 0.125rem;
}

.compact-week-numbers {
  position: relative;
  height: 1rem;
}

.compact-week-number {
  position: absolute;
  bottom: 0;
}

.compact-week-number.last {
  left: auto !important;
  right: 0;
}

.compact-row {
  margin-bottom: 1px;
}

.compact-row.calendar-row-gap {
  margin-top: 0.25rem;
}

.compact-row-label {
  position: relative;
  color: var(--accentColor);
  font-size: 0.75rem;
  font-weight: 600;
}

.compact-row-label span {
  position: absolute;
  right: 0.25rem;
  top: 50%;
  transform: translateY(-50%);
  line-height: 1;
  white-space: nowrap;
}

.compact .calendar-cell {
  width: auto;
  height: auto;
  min-width: 0;
  min-height: 0;
  aspect-ratio: 1;
  margin: 0;
  border-radius: 1px;
}

.compact .flame-1 { width: 0.4rem; height: 0.6rem; }
.compact .flame-2 { width: 0.3rem; height: 0.5rem; }
.compact .flame-3 { width: 0.2rem; height: 0.4rem; }
</style>
