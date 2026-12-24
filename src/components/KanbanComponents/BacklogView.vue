<template>
  <section class="backlog" data-testid="backlog">
    <header class="backlog-header">
      <h2 class="backlog-title">
        Backlog <span class="backlog-count" data-testid="backlog-count">{{ filter ? `${shownCount} / ${items.length}` : items.length }}</span>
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
        <BaseButton variant="primary" size="sm" type="submit" :disabled="!newText.trim()" data-testid="backlog-add">Add</BaseButton>
      </form>
      <p v-if="error" class="backlog-error" role="alert" data-testid="backlog-error">{{ error }}</p>
      <p v-else-if="notice" class="backlog-notice" role="status" data-testid="backlog-notice">{{ notice }}</p>
    </header>

    <!-- T-058: drag (long press on phones) or Alt+Up/Down to reorder; the order is the array's -->
    <draggable
      v-if="items.length"
      :model-value="items"
      item-key="id"
      tag="ul"
      class="backlog-items"
      ghost-class="backlog-ghost"
      :delay="250"
      :delay-on-touch-only="true"
      filter="input, textarea, select"
      :prevent-on-filter="false"
      @update:model-value="(next) => $emit('reorder', next)"
      @start="dragging = true"
      @end="onDragEnd"
    >
      <template #item="{ element: item, index }">
      <li
        class="backlog-item"
        :class="{ busy: busyId === item.id }"
        v-show="!filter || filter(item)"
        data-testid="backlog-item"
        :data-text="item.textString"
        :data-id="item.id"
        tabindex="0"
        aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
        @keydown.alt.up.self.prevent="nudge(index, -1)"
        @keydown.alt.down.self.prevent="nudge(index, 1)"
      >
        <div class="backlog-item-main">
          <button
            type="button"
            class="backlog-item-text"
            :aria-label="`Open '${item.textString}'`"
            data-testid="backlog-open"
            @click="openItem(item)"
          >{{ item.textString }}</button>
          <span v-if="item.attempts" class="backlog-attempts" :title="`Missed ${item.attempts}×`" data-testid="backlog-attempts">↻{{ item.attempts }}</span>
          <div
            v-if="item.description && expandedId !== item.id"
            class="backlog-item-description"
            data-testid="backlog-description-preview"
          >{{ item.description }}</div>
        </div>
        <div class="backlog-item-actions">
          <BaseButton variant="secondary" size="sm"
            :aria-expanded="String(expandedId === item.id)"
            :aria-label="`${expandedId === item.id ? 'Close' : 'Edit'} the description of '${item.textString}'`"
            :title="expandedId === item.id ? 'Close' : 'Description'"
            data-testid="backlog-expand"
            @click="toggleExpanded(item)"
          >{{ expandedId === item.id ? 'Done' : 'Notes' }}</BaseButton>
          <BaseButton variant="secondary" size="sm"
            :disabled="!!busyId"
            :aria-label="`Move '${item.textString}' to today`"
            data-testid="backlog-today"
            @click="$emit('schedule', item, today)"
          >Today</BaseButton>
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
          <BaseButton variant="ghost" size="sm" class="backlog-delete"
            :disabled="!!busyId"
            :aria-label="`Delete '${item.textString}'`"
            data-testid="backlog-delete"
            @click="$emit('delete', item)"
          >✕</BaseButton>
        </div>
        <div v-if="expandedId === item.id" class="backlog-item-editor">
          <textarea
            v-model="draft"
            class="backlog-textarea"
            rows="3"
            maxlength="4000"
            placeholder="Notes, links, steps…"
            :aria-label="`Description of '${item.textString}'`"
            data-testid="backlog-description"
            @blur="commitDraft(item)"
          ></textarea>
          <div v-if="item.createdAt" class="backlog-meta" data-testid="backlog-meta">
            Added {{ shortDateTime(item.createdAt) }}<template v-if="item.attempts"> · Missed {{ item.attempts }}×</template>
          </div>
        </div>
      </li>
      </template>
    </draggable>
    <p v-else class="backlog-empty" data-testid="backlog-empty">
      Nothing in the backlog. Add tasks here that don't belong to a day yet.
    </p>
    <!-- T-059: rows the filter hides stay in the list (v-show), so their order is untouched -->
    <p v-if="filter && items.length && !shownCount" class="backlog-empty" data-testid="backlog-no-match">No matching tasks</p>
  </section>
</template>

<script>
import { getTodayDate, weekDates, describeDate } from '@/date.js';
import { shortDateTime } from '@/taskMeta.js';
import BaseButton from '@/components/GeneralComponents/BaseButton.vue';
import draggable from 'vuedraggable';

export default {
  name: 'BacklogView',
  components: { BaseButton, draggable },
  props: {
    items: { type: Array, required: true },   // backlog items { id, textString, createdAt, description?, attempts? }, shown in this order
    busyId: { type: String, default: null },  // item being moved/deleted right now
    error: { type: String, default: '' },
    notice: { type: String, default: '' },
    filter: { type: Function, default: null }, // T-059: (item) => show it?; null = show all
  },
  emits: ['add', 'delete', 'schedule', 'update-description', 'reorder', 'open'], // reorder: the items in their new order (T-058); open: T-056
  data() {
    return { newText: '', expandedId: null, draft: '', dragging: false };
  },
  computed: {
    today() {
      return getTodayDate();
    },
    weekDays() {
      return weekDates(this.today).map((date) => {
        const d = describeDate(date);
        return { date, label: `${d.weekday} ${d.day} ${d.month}${date === this.today ? ' (today)' : ''}` };
      });
    },
    shownCount() {
      return this.filter ? this.items.filter(this.filter).length : this.items.length;
    },
  },
  methods: {
    shortDateTime,
    /** The row's text opens the task sheet (T-056), but not at the end of a drag of the row. */
    openItem(item) {
      if (!this.dragging) this.$emit('open', item);
    },
    onDragEnd() {
      setTimeout(() => { this.dragging = false; }, 50);
    },
    toggleExpanded(item) {
      if (this.expandedId === item.id) {
        this.commitDraft(item);
        this.expandedId = null;
        return;
      }
      const open = this.items.find((i) => i.id === this.expandedId);
      if (open) this.commitDraft(open);
      this.expandedId = item.id;
      this.draft = item.description || '';
    },
    /** Send the edited description up if it changed (on blur and when closing). */
    commitDraft(item) {
      if (!item || this.expandedId !== item.id) return;
      if ((this.draft || '') !== (item.description || '')) this.$emit('update-description', item, this.draft);
    },
    add() {
      const text = this.newText.trim();
      if (!text) return;
      this.$emit('add', text);
      this.newText = '';
    },
    /** Alt+Up / Alt+Down on a focused row: move it one place (T-058); focus stays on it. */
    nudge(index, delta) {
      const target = index + delta;
      if (target < 0 || target >= this.items.length) return;
      const next = [...this.items];
      const [item] = next.splice(index, 1);
      next.splice(target, 0, item);
      this.$emit('reorder', next);
      this.$nextTick(() => {
        const el = this.$el.querySelector(`[data-testid="backlog-item"][data-id="${CSS.escape(item.id)}"]`);
        if (el) el.focus();
      });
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
  background: color-mix(in srgb, var(--color-danger) 20%, transparent);
  border: 1px solid var(--color-danger);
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
.backlog-item { cursor: grab; }
.backlog-ghost { opacity: 0.4; }
.backlog-item { flex-wrap: wrap; }
.backlog-item-main { flex: 1; min-width: 0; }
.backlog-item-text { word-break: break-word; }
/* the task's text opens it in the task sheet (T-056) */
.backlog .backlog-item-text {
  background: none;
  border: none;
  padding: 0;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.backlog .backlog-item-text:hover { text-decoration: underline; }
.backlog .backlog-item-text:focus-visible { outline: 0.125rem solid var(--color-focus); outline-offset: 0.125rem; }
@media (pointer: coarse), (max-width: 768px) {
  .backlog .backlog-item-text { min-height: var(--tap-target-min); }
}
.backlog-attempts { margin-left: 0.4rem; font-size: 0.72rem; opacity: 0.8; white-space: nowrap; }
.backlog-item-description {
  margin-top: 0.15rem;
  font-size: 0.78rem;
  opacity: 0.8;
  white-space: pre-line;
  word-break: break-word;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.backlog-item-editor { flex-basis: 100%; display: flex; flex-direction: column; gap: 0.25rem; }
.backlog-textarea {
  width: 100%;
  box-sizing: border-box;
  resize: vertical;
  padding: 0.45rem 0.6rem;
  border-radius: 0.45rem;
  border: 1px solid var(--primaryColor);
  background-color: var(--primaryColor);
  color: var(--accentColor);
  font: inherit;
  font-size: 0.85rem;
}
.backlog-textarea:focus { outline: none; border-color: var(--accentColor); }
.backlog-meta { font-size: 0.72rem; opacity: 0.75; }
.backlog-item-actions { display: flex; gap: 0.35rem; align-items: center; flex-shrink: 0; }
.backlog .backlog-select {
  background-color: var(--secondaryColor);
  color: var(--accentColor);
  border: 1px solid var(--primaryColor);
  border-radius: var(--radius-md);
  padding: 0.3rem 0.55rem;
  min-height: 2rem;
  max-width: 9rem;
  font: inherit;
  font-size: var(--font-size-sm);
  cursor: pointer;
}
.backlog .backlog-select:disabled { opacity: 0.5; cursor: default; }
.backlog .backlog-delete:hover:not(:disabled) { background-color: var(--color-danger); color: var(--color-on-danger); }
.backlog-empty { text-align: center; opacity: 0.65; font-size: 0.9rem; margin-top: 2rem; }

@media (max-width: 768px) {
  .backlog-item { flex-wrap: wrap; }
  .backlog-item-main { flex-basis: 100%; }
  .backlog-item-actions { width: 100%; justify-content: flex-end; }
}
</style>
