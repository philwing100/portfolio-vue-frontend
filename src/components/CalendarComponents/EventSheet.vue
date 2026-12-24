<template>
  <div class="event-sheet-overlay" data-testid="event-sheet-overlay" @click.self="$emit('close')">
    <div
      ref="sheet"
      class="event-sheet"
      role="dialog"
      aria-modal="true"
      :aria-label="item.text"
      data-testid="event-sheet"
      tabindex="-1"
      @keydown.esc="$emit('close')"
    >
      <div class="event-sheet-bar" :style="{ backgroundColor: item.color }"></div>
      <h2 class="event-sheet-title" :class="{ 'event-complete': item.complete }">{{ item.text }}</h2>
      <dl class="event-sheet-details">
        <dt>When</dt>
        <dd data-testid="event-sheet-when">{{ whenLabel }}</dd>
        <template v-if="item.listTitle">
          <dt>List</dt>
          <dd>{{ item.listTitle }}</dd>
        </template>
        <dt>Status</dt>
        <dd>{{ item.complete ? 'Done' : 'Not done' }}</dd>
      </dl>
      <div class="event-sheet-actions">
        <button type="button" class="event-sheet-button" data-testid="event-sheet-close" @click="$emit('close')">Close</button>
        <button
          type="button"
          class="event-sheet-button primary"
          data-testid="event-sheet-open-day"
          @click="$emit('open-day', date)"
        >Open day</button>
      </div>
    </div>
  </div>
</template>

<script>
// Bottom sheet with a calendar task's details (T-026): what a tap on an event opens on a phone,
// where week-view blocks are too small to read. "Open day" goes to the day view to edit it.
import { describeDate } from '../../date.js';
import { formatMinutes } from './calendarItems.js';

export default {
  name: 'EventSheet',
  props: {
    item: { type: Object, required: true }, // a calendarItems.js item (text, start, end, color, …)
    date: { type: String, required: true }, // the day it is shown on
  },
  emits: ['close', 'open-day'],
  computed: {
    whenLabel() {
      const d = describeDate(this.date);
      const day = `${d.weekday} ${d.day} ${d.month}`;
      if (this.item.start == null) return `${day}, no time set`;
      return `${day}, ${formatMinutes(this.item.start)} – ${formatMinutes(this.item.end)}`;
    },
  },
  mounted() {
    this.$refs.sheet.focus();
  },
};
</script>

<style scoped>
.event-sheet-overlay {
  position: fixed;
  inset: 0;
  z-index: 1000;
  background: rgba(0, 0, 0, 0.5);
  display: flex;
  align-items: flex-end;
  justify-content: center;
}
.event-sheet {
  box-sizing: border-box;
  width: 100%;
  max-width: 32rem;
  background-color: var(--primaryColor);
  color: var(--accentColor);
  border: 1px solid var(--secondaryColor);
  border-bottom: none;
  border-radius: 0.75rem 0.75rem 0 0;
  padding: 0.75rem 1rem 1rem;
  box-shadow: 0 -0.25rem 0.75rem rgba(0, 0, 0, 0.3);
  outline: none;
}
.event-sheet-bar {
  height: 0.3rem;
  width: 3rem;
  border-radius: 999px;
  margin: 0 auto 0.75rem;
}
.event-sheet-title {
  margin: 0 0 0.75rem;
  font-size: 1.15rem;
  word-break: break-word;
}
.event-sheet-details {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 0.35rem 0.75rem;
  margin: 0 0 1rem;
  font-size: 0.95rem;
}
.event-sheet-details dt { opacity: 0.7; }
.event-sheet-details dd { margin: 0; }
.event-sheet-actions {
  display: flex;
  justify-content: flex-end;
  gap: 0.5rem;
}
.event-sheet-button {
  min-height: 2.75rem;
  min-width: 5.5rem;
  padding: 0.5rem 1rem;
  border-radius: 0.375rem;
  border: 0.0625rem solid var(--accentColor);
  background: var(--primaryColor);
  color: var(--accentColor);
  font: inherit;
  cursor: pointer;
}
.event-sheet-button.primary {
  background: var(--accentColor);
  color: var(--primaryColor);
}
.event-sheet-button:hover { opacity: 0.85; }
.event-complete { text-decoration: line-through; opacity: 0.7; }
</style>
