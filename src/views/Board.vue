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
            :addEnabled="true"
            :highlightId="highlightId"
            :filter="cardFilter"
            :todayEnabled="true"
            :deletable="true"
            @move-to-backlog="moveCardToBacklog"
            @move-to-today="moveCardToToday"
            @delete="deleteDayTask"
            @add="(status) => openAddSheet({ status })"
            :openable="true"
            @open="openDaySheet"
          />
        </div>
        <BacklogView
          v-else
          :items="backlog.items"
          :iterations="backlog.iterations"
          :busyId="busyId"
          :error="error"
          :notice="notice"
          :filter="backlogFilter"
          @add="addToBacklog"
          @delete="(item) => (pendingDelete = item)"
          @schedule="moveToDay"
          @update-description="updateDescription"
          @plan="planBacklog"
          @create="createInSection"
          @update-iteration="updateIteration"
          @open="openBacklogSheet"
        />
      </div>
    </div>

    <!-- phones: add a task from either view (T-055); lifted above any toast so Undo stays tappable -->
    <BaseButton
      variant="primary"
      class="board-fab"
      aria-label="Add task"
      title="Add task"
      data-testid="board-fab"
      :style="fabLift ? { bottom: `${fabLift}px` } : null"
      @click="openAddSheet()"
    ><font-awesome-icon icon="plus" /></BaseButton>

    <TaskSheet
      :isOpen="sheet.open"
      :boardDate="currentDate"
      :defaults="sheet.defaults"
      :task="sheet.task"
      :lists="boardListTitles"
      :save="sheet.task ? saveEdit : addTask"
      @close="sheet.open = false"
      @delete="deleteFromSheet"
    />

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
import TaskSheet from '@/components/KanbanComponents/TaskSheet.vue';
import BaseButton from '@/components/GeneralComponents/BaseButton.vue';
import { showToast, dismissToast, toastState } from '@/toast.js';
import BoardFilterBar from '@/components/KanbanComponents/BoardFilterBar.vue';
import {
  loadFilters, saveFilters, isFiltering, matchesFilters, backlogTask, dayTasks, dayListTitles,
} from '../boardFilters.js';
import './cssViews/Dashboard.css';
import dayLists from '../mixins/dayLists.js';
import { addDays, describeDate, getTodayDate, timeToMinutes } from '../date.js';
import {
  loadLocalBacklog, loadBacklog, saveBacklog, newBacklogItem,
  dayItemFromBacklog, addItemToLists, appendItemToDay, newDayTask, removeItemsFromDay, appendItemsToDay,
  planItems, setIterationMeta,
} from '../backlog.js';
import { KANBAN_COLUMNS, itemStatus } from '@/components/KanbanComponents/KanbanBoard.vue';
import { setDescription, touch, setComplete, leaveDay, metaLine, repeatLabel } from '../taskMeta.js';

const VIEW_STORAGE_KEY = 'board:view';
const VIEWS = [
  { key: 'board', label: 'Board' },
  { key: 'backlog', label: 'Backlog' },
];

export default {
  name: 'BoardPage',
  // dailyLists / currentDate (the board's day) and their loading + saving: same as the dashboard
  mixins: [dayLists],
  components: {
    KanbanBoard, BacklogView, DateInput, ConfirmDialog, DaySyncStatus, DaySyncNotice, TaskSheet, BaseButton,
    BoardFilterBar,
  },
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
      sheet: { open: false, defaults: {}, task: null }, // the task sheet: add (T-055) or edit (T-056)
      highlightId: null, // a card just added to the board's day
      fabLift: 0,        // px from the bottom for the + button while toasts are shown
      filters: loadFilters(), // T-059: search + quick filters, per tab (sessionStorage)
    };
  },
  computed: {
    /** Titles of the board day's visible lists, for the sheet's List picker. */
    boardListTitles() {
      const titles = (this.dailyLists || [])
        .filter((l) => l && l.visible !== false && String(l.title || '').trim())
        .map((l) => l.title);
      return [...new Set(titles)];
    },
    toastCount() {
      return toastState.toasts.length;
    },
    // T-059: what the filter bar shows and what the board / backlog let through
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
    toastCount() {
      this.$nextTick(() => this.measureFabLift());
    },
    currentDate(newDate, oldDate) {
      // T-034 rule: an Undo for the day that was shown is dropped when the day changes
      this.addToasts = (this.addToasts || []).filter((t) => {
        if (t.boardDay && t.date === oldDate) dismissToast(t.id);
        return !(t.boardDay && t.date === oldDate);
      });
    },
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
      const focus = this.focusAfterRemoving(itemId);
      const moved = await this.moveItemToBacklog(itemId);
      if (moved) {
        this.notice = `Moved '${moved.textString}' to the backlog.`;
        focus();
      }
    },
    /** T-057 card menu: put a task of another day on today (loaded first; nothing changes if that fails). */
    async moveCardToToday(itemId) {
      const today = getTodayDate();
      if (this.dayActionBusy || this.currentDate === today) return;
      this.error = '';
      this.notice = '';
      this.dayActionError = '';
      this.dayActionBusy = true;
      try {
        await this.dayLoad;
        const found = this.findDayItem(itemId);
        if (!found) return;
        const focus = this.focusAfterRemoving(itemId);
        await this.moveDayItem(found.item, this.dailyLists[found.listIndex] || {}, today);
        focus();
      } catch (e) {
        this.dayActionError = (e && e.userMessage) || "Couldn't move the task to today. It's still on this day.";
      } finally {
        this.dayActionBusy = false;
      }
    },
    /**
     * T-057: delete a task of the board's day at once (saved by the dayLists watcher, like the list's
     * delete, T-034) and offer "Task deleted · Undo". A recurring instance stays deleted: its rule's
     * ledger already lists this day, so it isn't created again.
     */
    deleteDayTask(itemId) {
      const found = this.findDayItem(itemId);
      if (!found) return;
      this.error = '';
      this.notice = '';
      const list = this.dailyLists[found.listIndex] || {};
      const snapshot = JSON.parse(JSON.stringify(found.item));
      const place = { listIndex: found.listIndex, listTitle: list.title, listColor: list.color, index: found.itemIndex };
      const date = this.currentDate;
      const focus = this.focusAfterRemoving(itemId);
      this.removeDayItems([itemId]);
      if (this.highlightId === itemId) this.highlightId = null;
      focus();
      // dropped when the day changes or the page is left (the currentDate watcher, beforeUnmount)
      this.showAddedToast({
        message: 'Task deleted',
        date,
        boardDay: true,
        undo: () => this.restoreDayTask(snapshot, place, date),
      });
    },
    /** Undo of a delete: the same item back in its list at its old place (a lone blank row goes). */
    restoreDayTask(item, place, date) {
      if (date !== this.currentDate || this.findDayItem(item.itemId)) return;
      const lists = (this.dailyLists || []).map((l) => ({ ...l, items: [...((l && l.items) || [])] }));
      let li = place.listIndex;
      if (!lists[li] || lists[li].title !== place.listTitle) li = lists.findIndex((l) => l.title === place.listTitle);
      if (li === -1) {
        // the list went meanwhile: it comes back with the task
        this.dailyLists = addItemToLists(this.dailyLists, item, { title: place.listTitle, color: place.listColor });
        return;
      }
      const items = lists[li].items;
      // like ListElement / addItemToLists: the blank placeholder row of an otherwise empty list is replaced
      if (items.length && items.every((i) => !i || (!String(i.textString || '').trim() && !i.complete))) items.splice(0);
      items.splice(Math.max(0, Math.min(place.index, items.length)), 0, item);
      this.dailyLists = lists; // saved by the dayLists watcher
    },
    /** The task sheet's Delete: a day task goes at once (with Undo); a backlog task still asks first. */
    deleteFromSheet(task) {
      if (!task) return;
      this.sheet.open = false;
      if (task.kind === 'backlog') {
        const item = this.backlog.items.find((i) => i.id === task.id);
        if (item) this.pendingDelete = item;
        return;
      }
      this.deleteDayTask(task.id);
    },
    /**
     * Before a card leaves the board: returns a function that, once it is gone, moves focus to the
     * card below it (or above, or the column's "+ Add task") if focus was on that card or lost.
     */
    focusAfterRemoving(itemId) {
      const el = this.$el.querySelector(`[data-testid="kanban-card"][data-key="${CSS.escape(itemId)}"]`);
      if (!el) return () => {};
      const sibling = (dir) => {
        let n = el[dir];
        while (n && !(n.matches && n.matches('[data-testid="kanban-card"]'))) n = n[dir];
        return n;
      };
      const next = sibling('nextElementSibling') || sibling('previousElementSibling');
      const nextKey = next ? next.getAttribute('data-key') : null;
      const column = el.closest('.kanban-column');
      const status = column ? column.getAttribute('data-status') : null;
      return () => {
        // after the sheet / menu has put focus back (GenericModal returns it on the next tick)
        setTimeout(() => {
          const active = document.activeElement;
          if (active && active !== document.body && document.contains(active)) return;
          const target = (nextKey && this.$el.querySelector(`[data-testid="kanban-card"][data-key="${CSS.escape(nextKey)}"]`))
            || (status && this.$el.querySelector(`[data-testid="kanban-add-${status}"]`));
          if (target) target.focus();
        }, 50);
      };
    },
    updateDescription(item, text) {
      this.commitBacklog(this.backlog.items.map((i) => {
        if (i.id !== item.id) return i;
        const next = { ...i };
        setDescription(next, text);
        return next;
      }));
    },
    /** Show `items` (and the iteration metadata, T-068) now and save them (local + backend). */
    commitBacklog(items, iterations = this.backlog.iterations || []) {
      this.backlog = { ...this.backlog, items, iterations, updatedAt: new Date().toISOString() };
      return saveBacklog(this.backlog, this.isAuthenticated);
    },
    /** T-068 (and T-058): put these backlog items at `index` of a week's section (null = the Backlog). */
    planBacklog(ids, iterationId, index) {
      this.commitBacklog(planItems(this.backlog.items, ids, iterationId, index, this.backlog.iterations));
    },
    /** T-068 inline create: new tasks at the bottom of a section (null = the Backlog). */
    createInSection(texts, iterationId) {
      this.error = '';
      this.notice = '';
      const created = texts.map((text) => newBacklogItem(text));
      this.commitBacklog(planItems([...created, ...this.backlog.items], created.map((i) => i.id), iterationId, Infinity, this.backlog.iterations));
    },
    /** T-068: rename a week / set its goal (blank name = the default name). */
    updateIteration(id, patch) {
      this.commitBacklog(this.backlog.items, setIterationMeta(this.backlog.iterations, id, patch));
    },
    addToBacklog(text) {
      this.error = '';
      this.notice = '';
      this.commitBacklog([newBacklogItem(text), ...this.backlog.items]); // new tasks go on top (T-058)
    },
    confirmDelete() {
      const item = this.pendingDelete;
      this.pendingDelete = null;
      if (!item) return;
      this.error = '';
      this.notice = '';
      this.commitBacklog(this.backlog.items.filter((i) => i.id !== item.id));
    },
    /** Open the "Add task" sheet; `status` = the column whose "+ Add task" was pressed. */
    openAddSheet({ status = 'todo' } = {}) {
      this.sheet = {
        open: true,
        defaults: { where: this.view === 'backlog' ? 'backlog' : 'day', status, date: this.currentDate },
        task: null,
      };
    },
    /** T-056: open a card of the board's day in the sheet, to see and edit everything about it. */
    openDaySheet(itemId) {
      const found = this.findDayItem(itemId);
      if (!found) return;
      const { item } = found;
      const list = this.dailyLists[found.listIndex] || {};
      const start = item.scheduledStartTime || item.scheduledTime || null;
      const span = timeToMinutes(item.scheduledEndTime) - timeToMinutes(start);
      this.sheet = {
        open: true,
        defaults: { where: 'day', status: itemStatus(item), date: this.currentDate },
        task: {
          kind: 'day',
          id: itemId,
          text: item.textString || '',
          description: item.description || '',
          listTitle: list.title || '',
          startTime: start,
          endTime: item.scheduledEndTime || null,
          estimate: Number(item.taskTimeEstimate) > 0 ? item.taskTimeEstimate : (span > 0 ? span : ''),
          meta: metaLine(item),
          repeats: item.recurringTaskId ? (repeatLabel(item.recurringFrequency) || 'on a schedule') : '',
        },
      };
    },
    /** T-056: a backlog row's text opens it: title, description, or schedule it on a day. */
    openBacklogSheet(item) {
      this.sheet = {
        open: true,
        defaults: { where: 'backlog', status: 'todo', date: this.currentDate },
        task: {
          kind: 'backlog', id: item.id, text: item.textString || '', description: item.description || '', meta: metaLine(item),
        },
      };
    },
    /** TaskSheet's save in edit mode. Throws (with `userMessage`) if nothing could be changed. */
    async saveEdit(t) {
      this.error = '';
      this.notice = '';
      if (t.kind === 'backlog') await this.saveBacklogEdit(t);
      else await this.saveDayEdit(t);
      this.sheet.open = false;
      return null;
    },
    async saveDayEdit(t) {
      const found = this.findDayItem(t.id);
      if (!found) throw this.sheetError("This task isn't on this day any more.");
      const before = found.item;
      const next = { ...before, textString: t.text };
      setDescription(next, t.description);
      if (timeToMinutes(t.startTime) !== null) {
        next.scheduledStartTime = t.startTime;
        next.scheduledTime = t.startTime;
      }
      if (timeToMinutes(t.endTime) !== null) next.scheduledEndTime = t.endTime;
      if (Number(t.estimate) > 0) next.taskTimeEstimate = Math.round(Number(t.estimate));
      next.status = t.status;
      setComplete(next, t.status === 'done', { date: before.scheduledDate || this.currentDate }); // like moveCard
      touch(next);
      const list = this.dailyLists[found.listIndex] || {};

      if (t.date && t.date !== this.currentDate) {
        await this.moveDayItem(next, list, t.date);
        return;
      }
      let lists = this.dailyLists.map((l, li) => (li !== found.listIndex ? l : {
        ...l, items: l.items.map((i, ii) => (ii === found.itemIndex ? next : i)),
      }));
      if (t.listTitle && t.listTitle !== list.title) {
        delete next.color; // it takes the colour of its new list
        lists = addItemToLists(lists, next, { title: t.listTitle });
      }
      this.dailyLists = lists; // saved by the dayLists watcher
    },
    /**
     * Put a task of the board's day (`item`, in `list`) on another `date`: added there first (loaded,
     * never overwritten), only then taken off this day. Throws (with `userMessage`) if that day
     * can't be loaded or saved; nothing changes then.
     */
    async moveDayItem(item, list, date) {
      const moved = { ...leaveDay(item, this.currentDate, getTodayDate()), scheduledDate: date };
      delete moved.boardRank; // its place on this day's board means nothing on the other day (T-058)
      try {
        await appendItemsToDay(date, [{ item: moved, into: { title: list.title, color: list.color } }], this.isAuthenticated);
      } catch (e) {
        console.warn('Failed to move a task to another day:', e);
        throw this.sheetError(`Couldn't move '${item.textString}' to ${this.dayLabel(date)} (the day couldn't be loaded or saved). Nothing was changed.`);
      }
      this.removeDayItems([item.itemId]);
      this.notice = `Moved '${item.textString}' to ${this.dayLabel(date)}.`;
    },
    async saveBacklogEdit(t) {
      const item = this.backlog.items.find((i) => i.id === t.id);
      if (!item) throw this.sheetError("This task isn't in the backlog any more.");
      const next = { ...item, textString: t.text };
      setDescription(next, t.description);
      touch(next);
      if (t.where !== 'day') {
        await this.commitBacklog(this.backlog.items.map((i) => (i.id === t.id ? next : i)));
        return;
      }
      // Day: schedule it, like "Today" / "This week…"
      const dayItem = dayItemFromBacklog(next, t.date);
      if (t.date === this.currentDate) await this.dayLoad;
      if (t.date === this.currentDate) {
        this.dailyLists = addItemToLists(this.dailyLists, dayItem);
      } else {
        try {
          await appendItemToDay(t.date, dayItem, this.isAuthenticated);
        } catch (e) {
          console.warn('Failed to schedule a backlog task:', e);
          throw this.sheetError(`Couldn't add '${t.text}' to ${this.dayLabel(t.date)} (the day couldn't be loaded or saved). It's still in the backlog.`);
        }
      }
      await this.commitBacklog(this.backlog.items.filter((i) => i.id !== t.id));
      this.notice = `Moved '${t.text}' to ${this.dayLabel(t.date)}.`;
    },
    sheetError(message) {
      const err = new Error(message);
      err.userMessage = message;
      return err;
    },
    dayLabel(date) {
      const d = describeDate(date);
      return `${d.weekday} ${d.day} ${d.month}`;
    },
    /**
     * TaskSheet's save: add the task to the board's day, another day or the backlog. Resolves to
     * `{ message, undo }`; throws (with `userMessage`) if another day can't be loaded or saved.
     * "Add task" closes the sheet and shows a toast with Undo; "Add another" keeps it open.
     */
    async addTask(task, { another = false } = {}) {
      this.error = '';
      this.notice = '';
      let result;
      if (task.where === 'backlog') {
        const item = newBacklogItem(task.text);
        setDescription(item, task.description);
        await this.commitBacklog([item, ...this.backlog.items]); // new tasks go on top (T-058)
        result = {
          message: `Added '${item.textString}' to the backlog`,
          undo: () => this.commitBacklog(this.backlog.items.filter((i) => i.id !== item.id)),
        };
      } else {
        const { date } = task;
        const item = newDayTask(task);
        const column = KANBAN_COLUMNS.find((c) => c.key === item.status) || KANBAN_COLUMNS[0];
        const message = `Added '${item.textString}' to ${column.title} · ${this.dayLabel(date)}`;
        if (date === this.currentDate) await this.dayLoad;
        if (date === this.currentDate) {
          this.dailyLists = addItemToLists(this.dailyLists, item, task.listTitle ? { title: task.listTitle } : null);
          this.highlightCard(item.itemId);
        } else {
          try {
            await appendItemToDay(date, item, this.isAuthenticated);
          } catch (e) {
            console.warn('Failed to add a task to another day:', e);
            const err = new Error('append failed');
            err.userMessage = `Couldn't add '${item.textString}' to ${this.dayLabel(date)} (the day couldn't be loaded or saved). Nothing was lost; try again.`;
            throw err;
          }
        }
        result = { message, undo: () => this.removeAddedTask(date, item) };
        result.boardDay = date === this.currentDate;
        result.date = date;
      }
      if (!another) {
        this.sheet.open = false;
        this.showAddedToast(result);
      }
      return result;
    },
    /** A toast with Undo for an add (T-055) or a delete (T-057); `boardDay` ones go when the day changes. */
    showAddedToast(result) {
      const id = showToast({
        message: result.message,
        actionLabel: 'Undo',
        onAction: () => {
          Promise.resolve(result.undo()).catch(() => {});
        },
        onClose: () => {
          this.addToasts = (this.addToasts || []).filter((t) => t.id !== id);
        },
      });
      this.addToasts = [...(this.addToasts || []), { id, date: result.date, boardDay: !!result.boardDay }];
    },
    /** Undo of an add: take the task off its day again (the open day, or load-and-save another one). */
    async removeAddedTask(date, item) {
      if (date === this.currentDate) {
        await this.dayLoad;
        this.removeDayItems([item.itemId]);
        return;
      }
      try {
        await removeItemsFromDay(date, [item.itemId], this.isAuthenticated);
      } catch (e) {
        console.warn('Failed to undo adding a task:', e);
        const message = `Couldn't remove '${item.textString}' from ${this.dayLabel(date)}; it's still there.`;
        showToast({ message });
        const err = new Error('undo failed');
        err.userMessage = message;
        throw err;
      }
    },
    highlightCard(itemId) {
      clearTimeout(this.highlightTimer);
      this.highlightId = itemId;
      this.highlightTimer = setTimeout(() => { this.highlightId = null; }, 2500);
    },
    /** Keep the + button clear of the toasts (they sit at the bottom on phones). */
    measureFabLift() {
      const host = document.querySelector('[data-testid="toast-host"]');
      if (!this.toastCount || !host) {
        this.fabLift = 0;
        return;
      }
      this.fabLift = Math.ceil(window.innerHeight - host.getBoundingClientRect().top) + 12;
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
  beforeUnmount() {
    clearTimeout(this.highlightTimer);
    (this.addToasts || []).forEach((t) => dismissToast(t.id)); // leaving the page drops the Undo
    this.addToasts = [];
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
/* the + button (T-055): phones only */
.board-page .board-fab { display: none; }
@media (max-width: 768px) {
  .board-page .board-fab {
    display: inline-flex;
    position: fixed;
    right: 1rem;
    bottom: calc(1rem + env(safe-area-inset-bottom, 0px));
    z-index: 900;
    width: 3.5rem;
    height: 3.5rem;
    padding: 0;
    border-radius: 50%;
    font-size: 1.4rem;
    box-shadow: 0 0.25rem 0.75rem rgba(0, 0, 0, 0.35);
    transition: bottom 0.15s ease;
  }
  /* room to scroll the last card / row out from under the + button */
  .board-page :deep(.kanban-cards),
  .board-page :deep(.backlog-scroll) { padding-bottom: 5rem; }
}
.board-notice { opacity: 0.85; }
</style>
