<template>
  <div class="task-sheet-root">
    <GenericModal
      :isOpen="isOpen"
      placement="sheet"
      initialFocus=".task-sheet-text input"
      @close="requestClose"
    >
      <template #header><span class="modal-title">{{ editing ? 'Edit task' : 'Add task' }}</span></template>

      <template #body>
        <form :id="formId" class="task-sheet" data-testid="task-sheet" novalidate @submit.prevent="submit(false)">
          <TextField v-model="text" class="task-sheet-text" label="Task" :maxLength="500" data-testid="task-sheet-text" />

          <div v-if="showWhere" class="task-sheet-row">
            <span :id="`${formId}-where`" class="task-sheet-label">Where</span>
            <div class="view-switch task-sheet-switch" role="group" :aria-labelledby="`${formId}-where`">
              <button
                v-for="w in wheres"
                :key="w.key"
                type="button"
                class="view-switch-button"
                :class="{ active: where === w.key }"
                :aria-pressed="String(where === w.key)"
                :data-testid="`task-sheet-where-${w.key}`"
                @click="where = w.key"
              >{{ w.label }}</button>
            </div>
          </div>

          <template v-if="where === 'day'">
            <div class="task-sheet-row">
              <span class="task-sheet-label" aria-hidden="true">Day</span>
              <DateInput v-model="date" aria-label="Day" class="task-sheet-date" data-testid="task-sheet-day" />
            </div>

            <div v-if="dayFields" class="task-sheet-row">
              <span :id="`${formId}-status`" class="task-sheet-label">Status</span>
              <div class="view-switch task-sheet-switch" role="group" :aria-labelledby="`${formId}-status`">
                <button
                  v-for="s in statuses"
                  :key="s.key"
                  type="button"
                  class="view-switch-button"
                  :class="{ active: status === s.key }"
                  :aria-pressed="String(status === s.key)"
                  :data-testid="`task-sheet-status-${s.key}`"
                  @click="status = s.key"
                >{{ s.title }}</button>
              </div>
            </div>

            <div v-if="showList" class="task-sheet-row" role="group" :aria-labelledby="`${formId}-list`">
              <span :id="`${formId}-list`" class="task-sheet-label">List</span>
              <Dropdown v-model="listTitle" :options="lists" class="task-sheet-list" data-testid="task-sheet-list" />
            </div>
          </template>

          <DownwardExpandContent
            label="More details"
            class="task-sheet-more"
            :initiallyExpanded="editing"
            data-testid="task-sheet-more"
          >
            <div class="task-sheet-details">
              <label class="task-sheet-field">
                <span class="task-sheet-label">Description</span>
                <textarea
                  v-model="description"
                  class="task-sheet-textarea"
                  rows="3"
                  maxlength="4000"
                  placeholder="Notes, links, steps…"
                  data-testid="task-sheet-description"
                ></textarea>
              </label>
              <div v-if="dayFields" class="task-sheet-times">
                <div class="task-sheet-field">
                  <span class="task-sheet-label" aria-hidden="true">Start</span>
                  <TimeInput :modelValue="startTime" aria-label="Start" data-testid="task-sheet-start" @update:modelValue="onStart" />
                </div>
                <div v-if="editing" class="task-sheet-field">
                  <span class="task-sheet-label" aria-hidden="true">End</span>
                  <TimeInput :modelValue="endTime" aria-label="End" data-testid="task-sheet-end" @update:modelValue="onEnd" />
                </div>
                <label class="task-sheet-field">
                  <span class="task-sheet-label">Estimate (minutes)</span>
                  <MinuteInput :modelValue="estimate" data-testid="task-sheet-estimate" @update:modelValue="onEstimate" />
                </label>
              </div>
            </div>
          </DownwardExpandContent>

          <p v-if="editing && (task.meta || task.repeats)" class="task-sheet-meta" data-testid="task-sheet-meta">
            <template v-if="task.meta">{{ task.meta }}</template>
            <template v-if="task.meta && task.repeats"> · </template>
            <template v-if="task.repeats">Repeats {{ task.repeats }} (change it in Settings)</template>
          </p>

          <p v-if="error" class="task-sheet-error" role="alert" data-testid="task-sheet-error">{{ error }}</p>
          <p v-else-if="added" class="task-sheet-added" role="status" data-testid="task-sheet-added">
            <span>{{ added.message }}</span>
            <BaseButton v-if="added.undo" variant="ghost" size="sm" data-testid="task-sheet-undo" @click="undoAdded">Undo</BaseButton>
          </p>
        </form>
      </template>

      <template v-if="editing" #footer>
        <BaseButton
          variant="danger"
          class="task-sheet-btn task-sheet-delete"
          :disabled="!!saving"
          :aria-label="`Delete '${task.text}'`"
          data-testid="task-sheet-delete"
          @click="$emit('delete', { kind: task.kind, id: task.id })"
        ><font-awesome-icon icon="trash" aria-hidden="true" /><span class="task-sheet-delete-label">Delete</span></BaseButton>
        <BaseButton variant="secondary" class="task-sheet-btn" data-testid="task-sheet-cancel" @click="$emit('close')">Cancel</BaseButton>
        <BaseButton
          variant="primary"
          type="submit"
          class="task-sheet-btn"
          :form="formId"
          :disabled="blank"
          :loading="!!saving"
          data-testid="task-sheet-save"
        >Save</BaseButton>
      </template>
      <template v-else #footer>
        <BaseButton
          variant="secondary"
          class="task-sheet-btn"
          :disabled="blank"
          :loading="saving === 'another'"
          data-testid="task-sheet-add-another"
          @click="submit(true)"
        >Add another</BaseButton>
        <BaseButton
          variant="primary"
          type="submit"
          class="task-sheet-btn"
          :form="formId"
          :disabled="blank"
          :loading="saving === 'close'"
          data-testid="task-sheet-submit"
        >Add task</BaseButton>
      </template>
    </GenericModal>

    <ConfirmDialog
      :isOpen="confirmDiscard"
      :title="editing ? 'Discard changes?' : 'Discard this task?'"
      :message="editing ? 'Your changes to this task haven\'t been saved.' : `'${text.trim()}' hasn't been added yet.`"
      confirmLabel="Discard"
      @confirm="discard"
      @close="confirmDiscard = false"
    />
  </div>
</template>

<script>
// The board's "Add task" sheet (T-055): a bottom sheet on phones, a dialog on desktop. It collects
// the task and calls `save(task, { another })`, which adds it (Board.vue) and resolves to
// `{ message, undo }`, or throws an Error whose `userMessage` is shown here (the sheet stays open,
// nothing typed is lost). With `task` it edits an existing task instead (T-056): "Edit task", Save /
// Cancel, End time, the read-only meta line; `save` gets the edited values plus `kind` and `id`.
import GenericModal from '@/components/GeneralComponents/GenericModal.vue';
import BaseButton from '@/components/GeneralComponents/BaseButton.vue';
import TextField from '@/components/GeneralComponents/TextField.vue';
import Dropdown from '@/components/GeneralComponents/Dropdown.vue';
import DownwardExpandContent from '@/components/GeneralComponents/DownwardExpandContent.vue';
import DateInput from '@/components/ListItems/DateInput.vue';
import TimeInput from '@/components/ListItems/TimeInput.vue';
import MinuteInput from '@/components/ListItems/MinuteInput.vue';
import ConfirmDialog from '@/components/ConfirmDialog.vue';
import { KANBAN_COLUMNS } from './KanbanBoard.vue';
import { defaultStartTime, formatTime, DEFAULT_ESTIMATE_MINUTES } from '@/backlog.js';
import { timeToMinutes } from '@/date.js';
import '@/views/cssViews/Dashboard.css'; // .view-switch (the segmented switch look)

let sheetCount = 0;

export default {
  name: 'TaskSheet',
  components: {
    GenericModal, BaseButton, TextField, Dropdown, DownwardExpandContent, DateInput, TimeInput, MinuteInput, ConfirmDialog,
  },
  props: {
    isOpen: { type: Boolean, default: false },
    boardDate: { type: String, required: true }, // the day the board shows
    // choices the sheet opens with: { where: 'day' | 'backlog', status, date }
    defaults: { type: Object, default: () => ({}) },
    lists: { type: Array, default: () => [] },   // titles of the board day's visible lists
    save: { type: Function, required: true },    // (task, { another }) => Promise<{ message, undo }>
    // edit mode (T-056): { kind: 'day' | 'backlog', id, text, description, listTitle, startTime, endTime,
    // estimate, meta, repeats }; the status and day come from `defaults`
    task: { type: Object, default: null },
  },
  emits: ['close', 'delete'], // delete (T-057, edit mode): { kind, id }; Board.vue deletes (Undo) or asks (backlog)
  data() {
    sheetCount += 1;
    return {
      formId: `task-sheet-${sheetCount}`,
      wheres: [{ key: 'day', label: 'Day' }, { key: 'backlog', label: 'Backlog' }],
      statuses: KANBAN_COLUMNS,
      text: '',
      where: 'day',
      date: this.boardDate,
      status: 'todo',
      listTitle: '',
      description: '',
      startTime: null,
      startTouched: false,
      endTime: null,
      estimate: String(DEFAULT_ESTIMATE_MINUTES),
      initial: '', // the form as it opened (edit mode: what "unsaved changes" compares with)
      saving: null, // 'close' | 'another' while saving
      error: '',
      added: null,  // { message, undo } of the last "Add another"
      confirmDiscard: false,
    };
  },
  computed: {
    blank() {
      return !this.text.trim();
    },
    editing() {
      return !!this.task;
    },
    // Where (Day / Backlog): when adding, and when editing a backlog task (Day schedules it)
    showWhere() {
      return !this.editing || this.task.kind === 'backlog';
    },
    // Status, List and the times: a task that is (or will be) on a day; not when scheduling a backlog task
    dayFields() {
      return this.where === 'day' && !(this.editing && this.task.kind === 'backlog');
    },
    // the list picker: only for the board's own day when it has more than one list
    showList() {
      return this.dayFields && this.date === this.boardDate && this.lists.length > 1;
    },
  },
  watch: {
    isOpen: {
      immediate: true,
      handler(open) {
        if (open) this.reset();
      },
    },
    date(date) {
      if (!this.startTouched && date) this.startTime = defaultStartTime(date);
    },
  },
  methods: {
    reset() {
      const d = this.defaults || {};
      const t = this.task || {};
      this.text = t.text || '';
      this.where = d.where === 'backlog' ? 'backlog' : 'day';
      this.date = d.date || this.boardDate;
      this.status = KANBAN_COLUMNS.some((c) => c.key === d.status) ? d.status : 'todo';
      this.listTitle = (t.listTitle && this.lists.includes(t.listTitle) ? t.listTitle : this.lists[0]) || '';
      this.description = t.description || '';
      this.startTouched = !!this.task; // an existing task keeps its times when its day changes
      // an existing task without a start keeps none unless one is picked
      this.startTime = this.task ? (t.startTime || null) : defaultStartTime(this.date);
      this.endTime = t.endTime || null;
      this.estimate = t.estimate ? String(t.estimate) : String(DEFAULT_ESTIMATE_MINUTES);
      this.saving = null;
      this.error = '';
      this.added = null;
      this.confirmDiscard = false;
      this.$nextTick(() => { this.initial = this.snapshot(); });
    },
    snapshot() {
      return JSON.stringify([this.text, this.where, this.date, this.status, this.listTitle, this.description,
        this.startTime, this.endTime, this.estimate]);
    },
    onStart(value) {
      if (value === this.startTime) return; // TimeInput re-emits its value on every blur
      this.startTime = value;
      this.startTouched = true;
      // editing: the task keeps its length, so the end moves with the start
      const start = timeToMinutes(value);
      if (this.editing && start !== null && Number(this.estimate) > 0) this.endTime = formatTime(start + Number(this.estimate));
    },
    onEnd(value) {
      if (value === this.endTime) return;
      this.endTime = value;
      const minutes = timeToMinutes(value) - timeToMinutes(this.startTime);
      if (minutes > 0) this.estimate = String(minutes);
    },
    onEstimate(value) {
      this.estimate = value;
      const start = timeToMinutes(this.startTime);
      if (this.editing && start !== null && Number(value) > 0) this.endTime = formatTime(start + Number(value));
    },
    /** What was entered, for `save`. */
    values() {
      const onBoardDay = this.where === 'day' && this.date === this.boardDate;
      return {
        kind: this.task ? this.task.kind : null,
        id: this.task ? this.task.id : null,
        text: this.text.trim(),
        where: this.where,
        date: this.date,
        status: this.status,
        listTitle: onBoardDay && this.lists.length > 1 && this.lists.includes(this.listTitle) ? this.listTitle : null,
        description: this.description,
        startTime: this.startTime,
        endTime: this.endTime,
        estimate: this.estimate,
      };
    },
    async submit(another) {
      if (this.blank || this.saving) return;
      this.saving = another ? 'another' : 'close';
      this.error = '';
      this.added = null;
      try {
        const result = await this.save(this.values(), { another });
        if (another) {
          this.added = result || null;
          this.text = '';
          this.description = '';
          this.focusTask();
        }
      } catch (e) {
        this.error = (e && e.userMessage) || "Couldn't add the task. It's still here; try again.";
      } finally {
        this.saving = null;
      }
    },
    async undoAdded() {
      const added = this.added;
      this.added = null;
      if (!added || !added.undo) return;
      try {
        await added.undo();
      } catch (e) {
        this.error = (e && e.userMessage) || "Couldn't undo adding the task.";
      }
      this.focusTask();
    },
    focusTask() {
      this.$nextTick(() => {
        const input = this.$el.querySelector('.task-sheet-text input');
        if (input) input.focus();
      });
    },
    /** ×, Escape or the backdrop: close, but ask first if a task has been typed. */
    requestClose() {
      if (this.saving) return;
      if (this.editing ? this.snapshot() !== this.initial : !this.blank) {
        this.confirmDiscard = true;
        return;
      }
      this.$emit('close');
    },
    discard() {
      this.confirmDiscard = false;
      this.text = '';
      this.$emit('close');
    },
  },
};
</script>

<style scoped>
.task-sheet-root { display: contents; }
.modal-title {
  font-size: 1.15rem;
  font-weight: 600;
  color: var(--accentColor);
}
.task-sheet {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  width: min(30rem, 80vw);
  max-width: 100%;
  line-height: 1.4;
}
.task-sheet-row {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  flex-wrap: wrap;
}
.task-sheet-label {
  min-width: 4rem;
  font-size: var(--font-size-sm);
  font-weight: 500;
  opacity: 0.85;
}
.task-sheet-text :deep(.character-count) { margin: 0; }
.task-sheet-text :deep(.text-input) { box-sizing: border-box; min-height: var(--tap-target-min); }
/* the Board/Backlog switch look, but in the flow (on phones .view-switch is fixed in the menu bar) */
.task-sheet .task-sheet-switch {
  position: static;
  z-index: auto;
  background-color: transparent;
}
.task-sheet .task-sheet-switch .view-switch-button {
  min-height: 2.25rem;
  padding: 0.4rem 0.8rem;
  font-size: var(--font-size-sm);
}
.task-sheet .task-sheet-switch .view-switch-button:focus-visible {
  outline: 0.125rem solid var(--color-focus);
  outline-offset: -0.125rem;
}
.task-sheet-details {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  padding: var(--space-3) 0 var(--space-1);
}
.task-sheet-field {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
}
.task-sheet-times {
  display: flex;
  gap: var(--space-4);
  flex-wrap: wrap;
}
.task-sheet-times :deep(.minute-input-field) { width: 6rem; }
.task-sheet-textarea {
  width: 100%;
  box-sizing: border-box;
  resize: vertical;
  padding: 0.45rem 0.6rem;
  border-radius: 0.45rem;
  border: 1px solid var(--secondaryColor);
  background-color: var(--secondaryColor);
  color: var(--accentColor);
  font: inherit;
  font-size: 0.85rem;
}
.task-sheet-textarea:focus { outline: none; border-color: var(--accentColor); }
.task-sheet-meta {
  margin: 0;
  font-size: var(--font-size-sm);
  opacity: 0.8;
}
.task-sheet-error {
  margin: 0;
  padding: 0.4rem 0.6rem;
  border-radius: var(--radius-md);
  background: color-mix(in srgb, var(--color-danger) 20%, transparent);
  border: 1px solid var(--color-danger);
  font-size: var(--font-size-sm);
}
/* T-057: Delete sits at the left of the footer, away from Save */
.task-sheet-delete { margin-right: auto; gap: var(--space-2); }
.task-sheet-added {
  margin: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
  font-size: var(--font-size-sm);
}

@media (max-width: 768px) {
  .task-sheet { width: 100%; }
  .task-sheet-row { align-items: stretch; flex-direction: column; gap: var(--space-1); }
  .task-sheet .task-sheet-switch { width: 100%; }
  .task-sheet .task-sheet-switch .view-switch-button {
    flex: 1;
    min-height: var(--tap-target-min);
  }
  .task-sheet-text :deep(.text-input),
  .task-sheet-date :deep(.date-input),
  .task-sheet-details :deep(.time-input),
  .task-sheet-details :deep(.minute-input-field) {
    box-sizing: border-box;
    min-height: var(--tap-target-min);
    font-size: 1rem; /* 16 px: phones don't zoom into the field */
  }
  .task-sheet-date :deep(.input-wrapper),
  .task-sheet-date :deep(.date-input) { width: 100%; }
  .task-sheet-list :deep(.dropdown-button) { width: 100%; }
  .task-sheet-list { width: 100%; }
  .task-sheet-btn { flex: 1; }
  /* phones: Delete is a trash icon, so Cancel / Save keep their width */
  .task-sheet-btn.task-sheet-delete { flex: 0 0 auto; min-width: var(--tap-target-min); }
  .task-sheet-delete-label {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
    white-space: nowrap;
  }
}
</style>
