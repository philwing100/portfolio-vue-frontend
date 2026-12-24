<template>
  <div class="board-page">
    <div class="top-row" :style="{ 'background-color': 'var(--primaryColor)' }">
      <div v-if="view === 'board'" class="button-container">
        <div class="bigButton" data-testid="board-prev-day" title="Previous day" @click="shiftDay(-1)"
          :style="{ 'background-color': 'var(--primaryColor)' }">&lt;&lt;</div>
        <DateInput aria-label="Day" :style="{ margin: '0rem', color: 'white' }" @date-selected="(d) => (currentDate = d)" v-model="currentDate" />
        <div class="bigButton" data-testid="board-next-day" title="Next day" @click="shiftDay(1)"
          :style="{ 'background-color': 'var(--primaryColor)' }">&gt;&gt;</div>
      </div>
      <div v-else class="board-heading"></div>

      <DaySyncStatus />
      <div class="view-switch" role="group" aria-label="Board view">
        <button
          v-for="v in views"
          :key="v.key"
          type="button"
          class="view-switch-button"
          :class="{ active: view === v.key }"
          :aria-pressed="String(view === v.key)"
          :data-testid="`board-view-${v.key}`"
          @click="setView(v.key)"
        >{{ v.label }}</button>
      </div>
    </div>
    <BoardFilterBar
      v-model="filters"
      :view="view"
      :lists="filterListTitles"
      :shown="filterCounts.shown"
      :total="filterCounts.total"
    />

    <DaySyncNotice :currentDate="currentDate" />

    <div class="page-container" :style="{ 'background-color': 'var(--primaryColor)' }">
      <div class="lists-container">
        <div v-if="view === 'board'" class="board-day">
          <p v-if="dayActionError" class="board-error" role="alert" data-testid="day-action-error">{{ dayActionError }}</p>
          <p v-else-if="notice" class="board-notice" role="status" data-testid="board-notice">{{ notice }}</p>
          <KanbanBoard
            v-model:lists="dailyLists"
            :date="currentDate"
            :backlogEnabled="true"
            :busy="dayActionBusy"
            :filter="cardFilter"
            @move-to-backlog="moveCardToBacklog"
          />
        </div>
        <BacklogView
          v-else
          :items="backlog.items"
          :busyId="busyId"
          :error="error"
          :notice="notice"
          :filter="backlogFilter"
          @add="addToBacklog"
          @delete="(item) => (pendingDelete = item)"
          @schedule="moveToDay"
          @update-description="updateDescription"
        />
      </div>
    </div>

    <ConfirmDialog
      :isOpen="!!pendingDelete"
      title="Delete backlog task"
      :message="pendingDelete ? `Delete '${pendingDelete.textString}' from the backlog?` : ''"
      @confirm="confirmDelete"
      @close="pendingDelete = null"
    />
  </div>
</template>

<script>
// Board page (T-011): the kanban board for one day, and the backlog of tasks not on a day yet.
import KanbanBoard from '@/components/KanbanComponents/KanbanBoard.vue';
import BacklogView from '@/components/KanbanComponents/BacklogView.vue';
import DateInput from '@/components/ListItems/DateInput.vue';
import ConfirmDialog from '@/components/ConfirmDialog.vue';
import DaySyncStatus from '@/components/DashboardComponents/DaySyncStatus.vue';
import DaySyncNotice from '@/components/DashboardComponents/DaySyncNotice.vue';
import BoardFilterBar from '@/components/KanbanComponents/BoardFilterBar.vue';
import {
  loadFilters, saveFilters, isFiltering, matchesFilters, backlogTask, dayTasks, dayListTitles,
} from '../boardFilters.js';
import './cssViews/Dashboard.css';
import dayLists from '../mixins/dayLists.js';
import { addDays, describeDate } from '../date.js';
import {
  loadLocalBacklog, loadBacklog, saveBacklog, newBacklogItem,
  dayItemFromBacklog, addItemToLists, appendItemToDay,
} from '../backlog.js';
import { setDescription } from '../taskMeta.js';

const VIEW_STORAGE_KEY = 'board:view';
const VIEWS = [
  { key: 'board', label: 'Board' },
  { key: 'backlog', label: 'Backlog' },
];

export default {
  name: 'BoardPage',
  // dailyLists / currentDate (the board's day) and their loading + saving: same as the dashboard
  mixins: [dayLists],
  components: { KanbanBoard, BacklogView, DateInput, ConfirmDialog, DaySyncStatus, DaySyncNotice, BoardFilterBar },
  data() {
    const saved = localStorage.getItem(VIEW_STORAGE_KEY);
    return {
      views: VIEWS,
      view: VIEWS.some((v) => v.key === saved) ? saved : 'board',
      backlog: loadLocalBacklog(),
      busyId: null,
      error: '',
      notice: '',
      pendingDelete: null,
      filters: loadFilters(), // T-059: search + quick filters, per tab (sessionStorage)
    };
  },
  // T-059: what the filter bar shows and what the board / backlog let through
  computed: {
    cardFilter() {
      if (!isFiltering(this.filters, 'board')) return null;
      const filters = this.filters;
      return (card) => matchesFilters(filters, card, 'board');
    },
    backlogFilter() {
      if (!isFiltering(this.filters, 'backlog')) return null;
      const filters = this.filters;
      return (item) => matchesFilters(filters, backlogTask(item), 'backlog');
    },
    filterListTitles() {
      return dayListTitles(this.dailyLists);
    },
    filterCounts() {
      const tasks = this.view === 'board' ? dayTasks(this.dailyLists) : this.backlog.items.map(backlogTask);
      const view = this.view;
      return { shown: tasks.filter((t) => matchesFilters(this.filters, t, view)).length, total: tasks.length };
    },
  },
  watch: {
    filters(value) {
      saveFilters(value);
    },
  },
  methods: {
    setView(view) {
      this.view = view;
      localStorage.setItem(VIEW_STORAGE_KEY, view);
    },
    shiftDay(direction) {
      this.notice = '';
      this.currentDate = addDays(this.currentDate, direction);
    },
    /** Called by the dayLists mixin after it saved the backlog (a task moved there, T-012). */
    onBacklogChanged(saved) {
      this.backlog = saved;
    },
    async moveCardToBacklog(itemId) {
      this.error = '';
      this.notice = '';
      const moved = await this.moveItemToBacklog(itemId);
      if (moved) this.notice = `Moved '${moved.textString}' to the backlog.`;
    },
    updateDescription(item, text) {
      this.commitBacklog(this.backlog.items.map((i) => {
        if (i.id !== item.id) return i;
        const next = { ...i };
        setDescription(next, text);
        return next;
      }));
    },
    /** Show `items` now and save them (local + backend). */
    commitBacklog(items) {
      this.backlog = { items, updatedAt: new Date().toISOString() };
      return saveBacklog(this.backlog, this.isAuthenticated);
    },
    addToBacklog(text) {
      this.error = '';
      this.notice = '';
      this.commitBacklog([...this.backlog.items, newBacklogItem(text)]);
    },
    confirmDelete() {
      const item = this.pendingDelete;
      this.pendingDelete = null;
      if (!item) return;
      this.error = '';
      this.notice = '';
      this.commitBacklog(this.backlog.items.filter((i) => i.id !== item.id));
    },
    /** Put a backlog task on `date` and take it out of the backlog. */
    async moveToDay(item, date) {
      if (this.busyId) return;
      this.busyId = item.id;
      this.error = '';
      this.notice = '';
      const d = describeDate(date);
      const dayLabel = `${d.weekday} ${d.day} ${d.month}`;
      try {
        const dayItem = dayItemFromBacklog(item, date);
        if (date === this.currentDate) {
          // the board's own day: add it to the loaded lists (saved by the dayLists watcher)
          await this.dayLoad;
          this.dailyLists = addItemToLists(this.dailyLists, dayItem);
        } else {
          await appendItemToDay(date, dayItem, this.isAuthenticated);
        }
        await this.commitBacklog(this.backlog.items.filter((i) => i.id !== item.id));
        this.notice = `Moved '${item.textString}' to ${dayLabel}.`;
      } catch (e) {
        console.warn('Failed to move backlog task to a day:', e);
        this.error = `Couldn't add '${item.textString}' to ${dayLabel} (the day couldn't be loaded or saved). It's still in the backlog.`;
      } finally {
        this.busyId = null;
      }
    },
  },
  async mounted() {
    // (the dayLists mixin's mounted hook loads the board's day)
    const before = this.backlog;
    try {
      const loaded = await loadBacklog(this.isAuthenticated);
      if (this.backlog === before) this.backlog = loaded; // keep edits made while loading
    } catch (e) {
      console.warn('Failed to load the backlog:', e);
    }
  },
};
</script>

<style scoped>
.board-heading { flex: 1; }
/* T-059: the filter bar takes its height from the board, not from the (fixed-height) page */
.board-page { display: flex; flex-direction: column; }
.board-page > .top-row { flex-shrink: 0; }
.board-page > .page-container { flex: 1 1 0; min-height: 0; height: auto; }
.board-day {
  flex: 1;
  align-self: stretch;
  min-width: 0;
  height: 100%;
  display: flex;
  flex-direction: column;
}
.board-day > .kanban { flex: 1 1 0; height: auto; min-height: 0; }
.board-error,
.board-notice {
  margin: 0.5rem 0.75rem 0;
  padding: 0.4rem 0.6rem;
  border-radius: 0.4rem;
  font-size: 0.85rem;
  color: var(--accentColor);
}
.board-error { background: color-mix(in srgb, var(--color-danger) 20%, transparent); border: 1px solid var(--color-danger); }
.board-notice { opacity: 0.85; }
</style>
