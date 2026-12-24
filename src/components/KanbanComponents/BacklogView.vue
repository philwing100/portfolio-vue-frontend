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

    <!-- T-068: weekly iterations (This week, Next week, ...) above the unplanned Backlog. The one
         scrolling container, so each section's header sticks while that section is in view. -->
    <div class="backlog-scroll" data-testid="backlog-sections">
      <template v-for="section in sections" :key="section.key">
        <div v-if="section.key === backlogKey" class="backlog-plan-week">
          <BaseButton
            v-if="!planningWeek"
            variant="ghost"
            size="sm"
            data-testid="backlog-plan-week"
            @click="openWeekPicker"
          >+ Plan a later week</BaseButton>
          <div v-else class="backlog-plan-week-picker" data-testid="backlog-plan-week-picker" @keydown.esc="planningWeek = false">
            <span class="backlog-plan-week-label">Plan the week of</span>
            <DateInput ref="weekPicker" aria-label="A day in the week to plan" :modelValue="null" @update:modelValue="onPlanWeek" />
            <BaseButton variant="ghost" size="sm" data-testid="backlog-plan-week-cancel" @click="planningWeek = false">Cancel</BaseButton>
          </div>
          <p v-if="planWeekError" class="backlog-plan-week-error" role="alert">{{ planWeekError }}</p>
        </div>

        <DownwardExpandContent
          class="backlog-section"
          :class="{ 'backlog-section--ended': section.ended, 'backlog-section--current': section.current }"
          role="region"
          :aria-label="section.name"
          :expanded="!collapsed[section.key]"
          :unbounded="true"
          :stickyHeader="true"
          data-testid="backlog-section"
          :data-section="section.key"
          @update:expanded="(open) => setExpanded(section.key, open)"
        >
          <template #header>
            <span class="backlog-section-heading">
              <span class="backlog-section-title-row">
                <span class="backlog-section-name" data-testid="backlog-section-name">{{ section.name }}</span>
                <span v-if="section.range" class="backlog-section-range" data-testid="backlog-section-range">{{ section.range }}</span>
                <span v-if="section.ended" class="backlog-section-badge" data-testid="backlog-section-ended">Ended</span>
                <span class="backlog-section-count" data-testid="backlog-section-count">{{ countLabel(section) }}</span>
              </span>
              <span v-if="section.goal" class="backlog-section-goal" data-testid="backlog-section-goal">{{ section.goal }}</span>
            </span>
          </template>
          <template v-if="section.id" #aside>
            <BaseButton
              variant="ghost"
              size="sm"
              class="backlog-section-edit"
              :aria-label="`Edit ${section.name}: name and goal`"
              title="Name and goal"
              data-testid="backlog-section-edit"
              @click="startEdit(section)"
            >Edit</BaseButton>
          </template>

          <form
            v-if="editingKey === section.key"
            class="backlog-section-editor"
            data-testid="backlog-section-editor"
            @submit.prevent="saveEdit(section)"
            @keydown.esc.prevent="editingKey = null"
          >
            <TextField v-model="editName" label="Name" :placeholder="section.defaultName" data-testid="backlog-section-name-input" />
            <TextField v-model="editGoal" label="Goal" placeholder="What should this week achieve?" data-testid="backlog-section-goal-input" />
            <div class="backlog-section-editor-actions">
              <BaseButton variant="ghost" size="sm" data-testid="backlog-section-editor-cancel" @click="editingKey = null">Cancel</BaseButton>
              <BaseButton variant="primary" size="sm" type="submit" data-testid="backlog-section-editor-save">Save</BaseButton>
            </div>
          </form>

          <!-- drag (long press on phones) within a section to reorder (T-058) or into another
               section to plan it there; Alt+Up/Down moves a focused row within its section -->
          <draggable
            :model-value="section.items"
            item-key="id"
            tag="ul"
            class="backlog-items"
            :class="{ 'backlog-items--empty': !section.items.length }"
            group="backlog"
            draggable=".backlog-item"
            ghost-class="backlog-ghost"
            :delay="250"
            :delay-on-touch-only="true"
            filter="input, textarea, select"
            :prevent-on-filter="false"
            :data-section="section.key"
            @change="(event) => onListChange(section, event)"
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
              @keydown.alt.up.self.prevent="nudge(section, index, -1)"
              @keydown.alt.down.self.prevent="nudge(section, index, 1)"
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
                  :aria-label="`${expandedId === item.id ? 'Done with notes' : 'Notes'} for '${item.textString}'`"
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
                <!-- T-068: plan into a week (or back to the Backlog) without dragging; T-069 moves this to the row menu -->
                <label class="backlog-move">
                  <span class="backlog-move-label">Move to</span>
                  <select
                    class="backlog-select"
                    :disabled="!!busyId"
                    :aria-label="`Move '${item.textString}' to a week or the backlog`"
                    data-testid="backlog-move"
                    value=""
                    @change="onMoveTo(item, section, $event)"
                  >
                    <option value="" disabled>{{ section.name }}</option>
                    <option v-for="target in moveTargets(section)" :key="target.key" :value="target.key">{{ target.label }}</option>
                  </select>
                </label>
                <div v-if="item.createdAt" class="backlog-meta" data-testid="backlog-meta">
                  Added {{ shortDateTime(item.createdAt) }}<template v-if="item.attempts"> · Missed {{ item.attempts }}×</template>
                </div>
              </div>
            </li>
            </template>
            <template #footer>
              <li
                v-if="!section.items.length && section.key === backlogKey && !items.length"
                class="backlog-empty"
                data-testid="backlog-empty"
              >Nothing in the backlog. Add tasks here that don't belong to a day yet.</li>
              <li v-else-if="!section.items.length" class="backlog-dropzone" data-testid="backlog-dropzone">
                {{ section.key === backlogKey ? 'Drag tasks here to take them out of a week' : 'Plan tasks here' }}
              </li>
            </template>
          </draggable>
          <!-- T-059: rows the filter hides stay in the list (v-show), so their order is untouched -->
          <p v-if="filter && section.items.length && !sectionShown(section)" class="backlog-no-match" data-testid="backlog-no-match">No matching tasks</p>

          <!-- Jira-style inline create: Enter adds at the bottom of this section and keeps the field open -->
          <div class="backlog-create" @focusout="onCreateFocusOut">
            <BaseButton
              v-if="creatingKey !== section.key"
              variant="ghost"
              size="sm"
              class="backlog-create-button"
              data-testid="backlog-create"
              @click="startCreate(section)"
            ><span aria-hidden="true">+</span> Create task<span class="visually-hidden"> in {{ section.name }}</span></BaseButton>
            <template v-else>
              <TextField
                v-model="createText"
                class="backlog-create-field"
                :ariaLabel="`New task in ${section.name}`"
                placeholder="What needs doing? Enter adds, Esc closes"
                data-testid="backlog-create-input"
                @keydown.enter.prevent="submitCreate(section)"
                @keydown.esc.prevent="closeCreate"
                @paste="onCreatePaste($event)"
              />
              <div v-if="pasteLines.length" class="backlog-paste-confirm" data-testid="backlog-paste-confirm">
                <span>Add {{ pasteLines.length }} tasks?</span>
                <BaseButton variant="primary" size="sm" data-testid="backlog-paste-add" @click="confirmPaste(section)">Add</BaseButton>
                <BaseButton variant="ghost" size="sm" data-testid="backlog-paste-cancel" @click="cancelPaste">Cancel</BaseButton>
              </div>
            </template>
          </div>
        </DownwardExpandContent>
      </template>
    </div>
  </section>
</template>

<script>
import { getTodayDate, weekDates, describeDate, startOfWeek, addDays } from '@/date.js';
import { shortDateTime } from '@/taskMeta.js';
import {
  backlogSections, iterationIdFor, iterationRange, tasksFromPaste, BACKLOG_SECTION,
} from '@/backlogIterations.js';
import BaseButton from '@/components/GeneralComponents/BaseButton.vue';
import TextField from '@/components/GeneralComponents/TextField.vue';
import DownwardExpandContent from '@/components/GeneralComponents/DownwardExpandContent.vue';
import DateInput from '@/components/ListItems/DateInput.vue';
import draggable from 'vuedraggable';

const COLLAPSED_KEY = 'backlog:collapsed'; // { [section key]: true } for collapsed sections (T-068)

function loadCollapsed() {
  try {
    const raw = JSON.parse(localStorage.getItem(COLLAPSED_KEY) || '{}');
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  } catch (e) {
    return {};
  }
}

export default {
  name: 'BacklogView',
  components: { BaseButton, TextField, DownwardExpandContent, DateInput, draggable },
  props: {
    items: { type: Array, required: true },   // backlog items { id, textString, createdAt, iterationId?, description?, attempts? }, in rank order
    iterations: { type: Array, default: () => [] }, // T-068: iteration metadata { id, name?, goal?, ... }
    busyId: { type: String, default: null },  // item being moved/deleted right now
    error: { type: String, default: '' },
    notice: { type: String, default: '' },
    filter: { type: Function, default: null }, // T-059: (item) => show it?; null = show all
  },
  // plan(ids, iterationId|null, index): put these items at `index` of that section (drag, Alt+arrows, Move to; T-058/T-068)
  // create(texts, iterationId|null): new tasks at the bottom of that section; update-iteration(id, { name?, goal? })
  emits: ['add', 'delete', 'schedule', 'update-description', 'open', 'plan', 'create', 'update-iteration'],
  data() {
    return {
      newText: '',
      expandedId: null,
      draft: '',
      dragging: false,
      collapsed: loadCollapsed(),
      creatingKey: null,
      createText: '',
      pasteLines: [],
      editingKey: null,
      editName: '',
      editGoal: '',
      planningWeek: false,
      planWeekError: '',
      backlogKey: BACKLOG_SECTION,
    };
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
    sections() {
      return backlogSections(this.items, this.iterations, this.today);
    },
  },
  methods: {
    shortDateTime,
    sectionShown(section) {
      return this.filter ? section.items.filter(this.filter).length : section.items.length;
    },
    countLabel(section) {
      return this.filter ? `${this.sectionShown(section)} / ${section.items.length}` : String(section.items.length);
    },
    setExpanded(key, open) {
      const next = { ...this.collapsed };
      if (open) delete next[key];
      else next[key] = true;
      // forget weeks that are over and no longer shown, so the key doesn't grow forever
      const shown = new Set(this.sections.map((s) => s.key));
      Object.keys(next).forEach((k) => {
        const range = iterationRange(k);
        if (range && range.end < this.today && !shown.has(k)) delete next[k];
      });
      this.collapsed = next;
      try {
        localStorage.setItem(COLLAPSED_KEY, JSON.stringify(next));
      } catch (e) { /* storage full: the choice lasts until reload */ }
    },
    /** The row's text opens the task sheet (T-056), but not at the end of a drag of the row. */
    openItem(item) {
      if (!this.dragging) this.$emit('open', item);
    },
    onDragEnd() {
      setTimeout(() => { this.dragging = false; }, 50);
    },
    /** vuedraggable change: a row dropped into this section (added) or moved within it. */
    onListChange(section, event) {
      const change = event.added || event.moved;
      if (!change) return; // `removed` is the other half of an `added`
      this.$emit('plan', [change.element.id], section.id, change.newIndex);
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
    /**
     * Alt+Up / Alt+Down on a focused row: move it past its nearest visible neighbour within its section;
     * focus stays on it. With a filter on (T-059), rows it hides are skipped, so the task never swaps
     * with an invisible row (T-077); hidden rows keep their order relative to each other.
     */
    nudge(section, index, delta) {
      const shown = (item) => !this.filter || this.filter(item);
      let neighbour = index + delta;
      while (neighbour >= 0 && neighbour < section.items.length && !shown(section.items[neighbour])) neighbour += delta;
      if (neighbour < 0 || neighbour >= section.items.length) return;
      const item = section.items[index];
      // planItems' index counts the section without the moving row: `neighbour` lands it just before the
      // neighbour going up, and just after it going down
      this.$emit('plan', [item.id], section.id, neighbour);
      this.focusRow(item.id);
    },
    focusRow(id) {
      this.$nextTick(() => {
        const el = this.$el.querySelector(`[data-testid="backlog-item"][data-id="${CSS.escape(id)}"]`);
        if (el) el.focus();
      });
    },
    onPickDay(item, event) {
      const date = event.target.value;
      event.target.value = '';
      if (date) this.$emit('schedule', item, date);
    },
    /** "Move to" choices for a row in `section`: This week, Next week, later planned weeks, Backlog. */
    moveTargets(section) {
      const thisWeek = iterationIdFor(this.today);
      const nextWeek = iterationIdFor(addDays(startOfWeek(this.today), 7));
      const weeks = this.sections.filter((s) => s.id && !s.ended && s.id >= thisWeek);
      const keys = new Set([thisWeek, nextWeek, ...weeks.map((s) => s.key), BACKLOG_SECTION]);
      return [...keys]
        .filter((key) => key !== section.key)
        .map((key) => {
          const s = this.sections.find((x) => x.key === key);
          return { key, label: s ? (s.range ? `${s.name} (${s.range})` : s.name) : key };
        });
    },
    /** Move to: a week puts it at the bottom of that week, the Backlog on top of it. */
    onMoveTo(item, section, event) {
      const key = event.target.value;
      event.target.value = '';
      if (!key || key === section.key) return;
      const toBacklog = key === BACKLOG_SECTION;
      this.$emit('plan', [item.id], toBacklog ? null : key, toBacklog ? 0 : Infinity);
      if (this.collapsed[key]) this.setExpanded(key, true);
      this.focusRow(item.id);
    },
    // ── inline create (Jira's "+ Create") ──
    startCreate(section) {
      this.creatingKey = section.key;
      this.createText = '';
      this.pasteLines = [];
      this.focusCreateField();
    },
    focusCreateField() {
      this.$nextTick(() => {
        const input = this.$el.querySelector('[data-testid="backlog-create-input"] input');
        if (input) input.focus();
      });
    },
    closeCreate() {
      this.creatingKey = null;
      this.createText = '';
      this.pasteLines = [];
    },
    submitCreate(section) {
      if (this.pasteLines.length) return; // the paste confirm is open: Add / Cancel decide
      const text = this.createText.trim().slice(0, 500);
      if (!text) return;
      this.$emit('create', [text], section.id);
      this.createText = '';
      this.focusCreateField();
    },
    /**
     * Leaving the field (not to its own Add / Cancel) with nothing typed closes it. Checked a tick
     * later: the "+ Create task" button losing focus as the field replaces it isn't leaving.
     */
    onCreateFocusOut(event) {
      const box = event.currentTarget;
      const key = this.creatingKey;
      setTimeout(() => {
        if (!key || this.creatingKey !== key) return;
        if (box.isConnected && box.contains(document.activeElement)) return;
        if (this.pasteLines.length || this.createText.trim()) return;
        this.closeCreate();
      }, 0);
    },
    /** Pasting several lines offers one task per line (max 50, bullets removed). */
    onCreatePaste(event) {
      const text = event.clipboardData ? event.clipboardData.getData('text') : '';
      if (!/\r?\n/.test(text.trim())) return; // one line: an ordinary paste
      const lines = tasksFromPaste(text);
      event.preventDefault();
      if (lines.length === 1) {
        this.createText = lines[0];
        return;
      }
      if (lines.length > 1) this.pasteLines = lines;
    },
    confirmPaste(section) {
      const lines = this.pasteLines;
      this.pasteLines = [];
      if (lines.length) this.$emit('create', lines, section.id);
      this.focusCreateField();
    },
    cancelPaste() {
      this.pasteLines = [];
      this.focusCreateField();
    },
    // ── week name / goal ──
    startEdit(section) {
      if (this.editingKey === section.key) {
        this.editingKey = null;
        return;
      }
      this.editingKey = section.key;
      this.editName = section.name === section.defaultName ? '' : section.name;
      this.editGoal = section.goal || '';
      if (this.collapsed[section.key]) this.setExpanded(section.key, true);
      this.$nextTick(() => {
        const input = this.$el.querySelector('[data-testid="backlog-section-name-input"] input');
        if (input) input.focus();
      });
    },
    saveEdit(section) {
      this.$emit('update-iteration', section.id, { name: this.editName.trim().slice(0, 80), goal: this.editGoal.trim().slice(0, 300) });
      this.editingKey = null;
    },
    // ── "+ Plan a later week" ──
    openWeekPicker() {
      this.planWeekError = '';
      this.planningWeek = true;
      this.$nextTick(() => {
        const picker = this.$refs.weekPicker;
        const el = Array.isArray(picker) ? picker[0] : picker;
        const input = el && el.$el && el.$el.querySelector('input');
        if (input) input.focus();
      });
    },
    onPlanWeek(date) {
      if (!date) return;
      const id = iterationIdFor(date);
      if (startOfWeek(date) < startOfWeek(this.today)) {
        this.planWeekError = 'That week is over. Pick a day from this week on.';
        return;
      }
      this.planWeekError = '';
      this.planningWeek = false;
      if (!this.sections.some((s) => s.key === id)) this.$emit('update-iteration', id, {});
      if (this.collapsed[id]) this.setExpanded(id, true);
      this.$nextTick(() => {
        const el = this.$el.querySelector(`[data-testid="backlog-section"][data-section="${id}"]`);
        if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' });
      });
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
.backlog-header { max-width: 48rem; width: 100%; margin: 0 auto; flex-shrink: 0; }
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

/* ── sections (T-068) ── */
.backlog-scroll {
  flex: 1 1 0;
  min-height: 0;
  overflow-y: auto;
  overflow-x: hidden;
  margin-top: 0.75rem;
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}
.backlog-scroll > * { max-width: 48rem; width: 100%; margin: 0 auto; box-sizing: border-box; }
.backlog-section {
  flex-shrink: 0;
  border: 1px solid color-mix(in srgb, var(--accentColor) 14%, transparent);
  border-radius: var(--radius-lg);
  background: color-mix(in srgb, var(--secondaryColor) 35%, var(--primaryColor));
}
.backlog-section--current { border-color: color-mix(in srgb, var(--accentColor) 32%, transparent); }
/* the header row (DownwardExpandContent): opaque so rows scroll under it when it sticks */
.backlog-section :deep(.header-row) {
  background: var(--primaryColor);
  border-radius: var(--radius-lg) var(--radius-lg) 0 0;
  align-items: center;
}
.backlog-section :deep(.header) {
  background: color-mix(in srgb, var(--secondaryColor) 55%, var(--primaryColor));
  border-radius: var(--radius-lg);
  border-bottom: none;
  padding: 0.5rem 0.75rem;
  gap: 0.6rem;
  justify-content: flex-start;
}
.backlog-section :deep(.header:hover) { background: var(--secondaryColor); }
/* chevron first, pointing right when collapsed and down when open */
.backlog-section :deep(.arrow) { order: -1; font-size: 0.75rem; transform: rotate(-90deg); opacity: 0.8; }
.backlog-section :deep(.arrow.rotated) { transform: none; }
.backlog-section-heading { display: flex; flex-direction: column; min-width: 0; flex: 1; gap: 0.1rem; }
.backlog-section-title-row { display: flex; align-items: baseline; flex-wrap: wrap; gap: 0.25rem 0.6rem; min-width: 0; }
.backlog-section-name { font-weight: 700; overflow-wrap: anywhere; }
.backlog-section-range { font-size: 0.8rem; opacity: 0.75; white-space: nowrap; }
.backlog-section-badge {
  font-size: 0.75rem;
  font-weight: 600;
  padding: 0 0.4rem;
  border-radius: var(--radius-sm);
  background: color-mix(in srgb, var(--color-danger) 25%, transparent);
  white-space: nowrap;
}
.backlog-section-count {
  margin-left: auto;
  font-size: 0.8rem;
  font-weight: 600;
  min-width: 1.5rem;
  padding: 0 0.45rem;
  text-align: center;
  border-radius: 999px;
  background: color-mix(in srgb, var(--accentColor) 14%, transparent);
}
.backlog-section-goal {
  font-size: 0.8rem;
  opacity: 0.8;
  overflow-wrap: anywhere;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.backlog-section .backlog-section-edit { align-self: center; margin-right: 0.25rem; }
.backlog-section-editor {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  padding: 0.6rem 0.75rem 0;
}
.backlog-section-editor-actions { display: flex; justify-content: flex-end; gap: 0.4rem; }

.backlog-items {
  list-style: none;
  margin: 0;
  padding: 0.5rem 0.6rem 0.25rem;
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  min-height: 2.75rem; /* an empty section still takes drops */
}
.backlog-dropzone,
.backlog-empty {
  list-style: none;
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 2.75rem;
  padding: 0.5rem;
  border: 1px dashed color-mix(in srgb, var(--accentColor) 35%, transparent);
  border-radius: var(--radius-md);
  font-size: 0.85rem;
  opacity: 0.7;
  text-align: center;
}
.backlog-empty { border-style: none; }
.backlog-no-match { text-align: center; opacity: 0.65; font-size: 0.85rem; margin: 0.25rem 0 0.5rem; }
.backlog-create { padding: 0.15rem 0.6rem 0.6rem; display: flex; flex-direction: column; gap: 0.4rem; }
.backlog-create .backlog-create-button { align-self: flex-start; opacity: 0.85; }
.backlog-create .backlog-create-button:hover { opacity: 1; }
.backlog-create-field :deep(.text-input) { padding: 0.5rem 0.6rem; font-size: 0.95rem; }
.backlog-paste-confirm { display: flex; align-items: center; gap: 0.5rem; font-size: 0.9rem; flex-wrap: wrap; }
.backlog-plan-week { display: flex; flex-direction: column; align-items: flex-start; gap: 0.35rem; }
.backlog-plan-week-picker { display: flex; align-items: center; flex-wrap: wrap; gap: 0.5rem; font-size: 0.9rem; }
.backlog-plan-week-error { margin: 0; font-size: 0.85rem; color: var(--color-error-text); }

.visually-hidden {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  padding: 0;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
  border: 0;
}

/* ── rows ── */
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
.backlog-item:focus-visible { outline: 0.125rem solid var(--color-focus); outline-offset: 0.125rem; }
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
.backlog-attempts { margin-left: 0.4rem; font-size: 0.75rem; opacity: 0.8; white-space: nowrap; }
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
.backlog-move { display: flex; align-items: center; gap: 0.5rem; font-size: 0.85rem; }
.backlog-move .backlog-select { max-width: 16rem; }
.backlog-meta { font-size: 0.75rem; opacity: 0.75; }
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

@media (max-width: 768px) {
  .backlog { padding: 0.5rem; }
  .backlog-item { flex-wrap: wrap; }
  .backlog-item-main { flex-basis: 100%; }
  .backlog-item-actions { width: 100%; justify-content: flex-end; }
  .backlog-items { padding: 0.5rem 0.4rem 0.25rem; }
  .backlog-move { flex-wrap: wrap; }
  .backlog .backlog-select { min-height: var(--tap-target-min); }
  .backlog .backlog-delete { min-width: var(--tap-target-min); }
  .backlog .backlog-move .backlog-select { flex: 1; max-width: none; }
  .backlog .backlog-section-edit { min-width: var(--tap-target-min); min-height: var(--tap-target-min); }
  .backlog-create .backlog-create-button,
  .backlog-plan-week .base-btn { min-height: var(--tap-target-min); }
}
</style>
