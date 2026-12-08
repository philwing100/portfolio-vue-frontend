<template>
  <section class="backlog" data-testid="backlog">
    <header class="backlog-header">
      <h2 class="backlog-title">
        Backlog <span class="backlog-count" data-testid="backlog-count">{{ items.length }}</span>
      </h2>
      <form class="backlog-add" @submit.prevent="add">
        <input
          v-model="newText"
          type="text"
          class="backlog-input"
          placeholder="Add a task to the backlog"
          aria-label="New backlog task"
          maxlength="500"
          data-testid="backlog-input"
        />
        <button type="submit" class="backlog-btn primary" :disabled="!newText.trim()" data-testid="backlog-add">Add</button>
      </form>
      <p v-if="error" class="backlog-error" role="alert" data-testid="backlog-error">{{ error }}</p>
      <p v-else-if="notice" class="backlog-notice" role="status" data-testid="backlog-notice">{{ notice }}</p>
    </header>

    <ul v-if="sortedItems.length" class="backlog-items">
      <li
        v-for="item in sortedItems"
        :key="item.id"
        class="backlog-item"
        :class="{ busy: busyId === item.id }"
        data-testid="backlog-item"
        :data-text="item.textString"
      >
        <span class="backlog-item-text">{{ item.textString }}</span>
        <div class="backlog-item-actions">
          <button
            type="button"
            class="backlog-btn"
            :disabled="!!busyId"
            :aria-label="`Move '${item.textString}' to today`"
            data-testid="backlog-today"
            @click="$emit('schedule', item, today)"
          >Today</button>
          <select
            class="backlog-select"
            :disabled="!!busyId"
            :aria-label="`Move '${item.textString}' to a day this week`"
            data-testid="backlog-day"
            value=""
            @change="onPickDay(item, $event)"
          >
            <option value="" disabled>This week…</option>
            <option v-for="day in weekDays" :key="day.date" :value="day.date">{{ day.label }}</option>
          </select>
          <button
            type="button"
            class="backlog-btn danger"
            :disabled="!!busyId"
            :aria-label="`Delete '${item.textString}'`"
            data-testid="backlog-delete"
            @click="$emit('delete', item)"
          >✕</button>
        </div>
      </li>
    </ul>
    <p v-else class="backlog-empty" data-testid="backlog-empty">
      Nothing in the backlog. Add tasks here that don't belong to a day yet.
    </p>
  </section>
</template>

<script>
import { getTodayDate, weekDates, describeDate } from '@/date.js';

export default {
  name: 'BacklogView',
  props: {
    items: { type: Array, required: true },   // backlog items { id, textString, createdAt }
    busyId: { type: String, default: null },  // item being moved/deleted right now
    error: { type: String, default: '' },
    notice: { type: String, default: '' },
  },
  emits: ['add', 'delete', 'schedule'],
  data() {
    return { newText: '' };
  },
  computed: {
    today() {
      return getTodayDate();
    },
    sortedItems() {
      // newest first; items created in the same instant keep "added later = higher"
      return this.items
        .map((item, index) => ({ item, index }))
        .sort((a, b) => String(b.item.createdAt || '').localeCompare(String(a.item.createdAt || '')) || b.index - a.index)
        .map(({ item }) => item);
    },
    weekDays() {
      return weekDates(this.today).map((date) => {
        const d = describeDate(date);
        return { date, label: `${d.weekday} ${d.day} ${d.month}${date === this.today ? ' (today)' : ''}` };
      });
    },
  },
  methods: {
    add() {
      const text = this.newText.trim();
      if (!text) return;
      this.$emit('add', text);
      this.newText = '';
    },
    onPickDay(item, event) {
      const date = event.target.value;
      event.target.value = '';
      if (date) this.$emit('schedule', item, date);
    },
  },
};
</script>

<style scoped>
.backlog {
  flex: 1;
  align-self: stretch;
  min-width: 0;
  height: 100%;
  display: flex;
  flex-direction: column;
  padding: 0.75rem;
  box-sizing: border-box;
  background-color: var(--primaryColor);
  color: var(--accentColor);
  overflow: hidden;
}
.backlog-header { max-width: 48rem; width: 100%; margin: 0 auto; }
.backlog-title {
  display: flex;
  align-items: baseline;
  gap: 0.5rem;
  margin: 0 0 0.5rem;
  font-size: 0.85rem;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  opacity: 0.85;
}
.backlog-count { opacity: 0.7; }
.backlog-add { display: flex; gap: 0.5rem; }
.backlog-input {
  flex: 1;
  min-width: 0;
  padding: 0.5rem 0.6rem;
  border-radius: 0.45rem;
  border: 1px solid var(--secondaryColor);
  background-color: var(--secondaryColor);
  color: var(--accentColor);
  font: inherit;
}
.backlog-error {
  margin: 0.5rem 0 0;
  padding: 0.4rem 0.6rem;
  border-radius: 0.4rem;
  background: rgba(229, 57, 53, 0.2);
  border: 1px solid #e53935;
  font-size: 0.85rem;
}
.backlog-notice { margin: 0.5rem 0 0; font-size: 0.85rem; opacity: 0.8; }
.backlog-items {
  list-style: none;
  margin: 0.75rem auto 0;
  padding: 0;
  max-width: 48rem;
  width: 100%;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}
.backlog-item {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  background-color: var(--secondaryColor);
  border-radius: 0.45rem;
  padding: 0.5rem 0.6rem;
}
.backlog-item.busy { opacity: 0.6; }
.backlog-item-text { flex: 1; min-width: 0; word-break: break-word; }
.backlog-item-actions { display: flex; gap: 0.35rem; align-items: center; flex-shrink: 0; }
.backlog .backlog-btn,
.backlog .backlog-select {
  background: transparent;
  color: var(--accentColor);
  border: 1px solid var(--primaryColor);
  border-radius: 0.3rem;
  padding: 0.3rem 0.55rem;
  min-height: 2rem;
  font: inherit;
  font-size: 0.8rem;
  cursor: pointer;
}
.backlog .backlog-select { background-color: var(--secondaryColor); max-width: 9rem; }
.backlog .backlog-btn.primary { border-color: var(--secondaryColor); background-color: var(--secondaryColor); }
.backlog .backlog-btn:hover:not(:disabled) { background-color: var(--primaryColor); }
.backlog .backlog-btn.danger:hover:not(:disabled) { background-color: #e53935; border-color: #e53935; color: #fff; }
.backlog .backlog-btn:disabled,
.backlog .backlog-select:disabled { opacity: 0.5; cursor: default; }
.backlog-empty { text-align: center; opacity: 0.65; font-size: 0.9rem; margin-top: 2rem; }

@media (max-width: 768px) {
  .backlog-item { flex-wrap: wrap; }
  .backlog-item-text { flex-basis: 100%; }
  .backlog-item-actions { width: 100%; justify-content: flex-end; }
}
</style>
