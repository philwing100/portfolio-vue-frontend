<template>
  <div class="template-container">
    <!-- List dropdown selector -->
    <div v-if="!multiplayer" class="list-dropdown-container">
      <!-- T-041: Tab + Enter/Space open the list menu. While it is open the title inside is an
           editable field, so the box stops being a button then (no field inside a button). -->
      <div
        class="list-dropdown"
        :role="isListDropdownOpen ? null : 'button'"
        tabindex="0"
        :aria-expanded="isListDropdownOpen ? null : 'false'"
        :aria-label="isListDropdownOpen ? null : `List: ${currentList.title}. Choose or rename lists`"
        data-testid="list-dropdown"
        @click="toggleListDropdown"
        @keydown.enter.self.prevent="toggleListDropdown"
        @keydown.space.self.prevent="toggleListDropdown"
      >
        <div 
          class="current-list-title" 
          :contenteditable="isListDropdownOpen"
          @blur="updateCurrentListTitle($event)"
          @keydown.enter.prevent="closeListDropdown"
          @input="handleTitleInput"
          ref="currentTitleInput"
          spellcheck="false"
        >
          {{ currentList.title }}
        </div>
        <font-awesome-icon icon="chevron-down" class="dropdown-icon" :class="{ 'rotated': isListDropdownOpen }" aria-hidden="true" />
      </div>
      
      <div v-if="isListDropdownOpen" class="list-dropdown-menu">
        <div 
          v-for="(list, listIndex) in lists" 
          :key="listIndex"
          class="list-dropdown-item"
          :class="{ active: currentListIndex === listIndex }"
          tabindex="0"
          @click="selectListForEditing(listIndex)"
          @keydown.enter.self.prevent="selectListForEditing(listIndex)"
          @keydown.space.self.prevent="selectListForEditing(listIndex)"
        >
          <span 
            class="list-item-title"
            :contenteditable="currentListIndex === listIndex && isListDropdownOpen"
            @blur="updateListTitle(listIndex, $event)"
            @keydown.enter.prevent="closeListDropdown"
            spellcheck="false"
          >
            {{ list.title }}
          </span>
          <button 
            v-if="lists.length > 1"
            type="button"
            class="remove-list-btn-dropdown" 
            @click.stop="removeList(listIndex)"
            :aria-label="`Remove list ${list.title}`"
            :title="`Remove list ${list.title}`"
          >
            <font-awesome-icon icon="xmark" />
          </button>
        </div>
        
        <div class="list-dropdown-divider"></div>
        
        <div
          class="list-dropdown-item new-list-item"
          role="button"
          tabindex="0"
          @click="addNewList"
          @keydown.enter.self.prevent="addNewList"
          @keydown.space.self.prevent="addNewList"
        >
          <font-awesome-icon icon="plus" />
          <span>New List</span>
        </div>
      </div>
    </div>

    <!-- T-012: a past day's unfinished tasks can be moved to today (each counts one attempt) -->
    <div v-if="pastDay && unfinishedCount > 0" class="rollover-bar" data-testid="rollover-bar">
      <span>{{ unfinishedCount }} unfinished task{{ unfinishedCount === 1 ? '' : 's' }} on this past day</span>
      <button
        type="button"
        class="rollover-btn"
        data-testid="rollover-button"
        :disabled="dayActionBusy"
        @click="$emit('roll-over')"
      >Move to today</button>
    </div>
    <p v-if="dayActionError" class="day-action-error" role="alert" data-testid="day-action-error">{{ dayActionError }}</p>

    <div class="ListContainer">
      <ul class="ListItem">
        <li v-for="(item, index) in currentItems" :key="index" draggable="true" @dragstart="dragStart(index)"
          :class="{ 'just-added': !!justAddedId && item.itemId === justAddedId }"
          :style="index === selectedItemIndex ? 'border: 3px solid var(--accentColor); border-radius:5px; transition: border-color 0.1s ease;' : 'border: 3px solid transparent;'"
          @dragover="dragOver" @drop="drop(index)">
          <div class="item-container" @click="focusEditable(index);">
            <CheckBoxOneWay
              :label="`Done: ${item.textString || 'new task'}`"
              @click.stop
              :checked="item.complete"
              @checkbox-toggled="handleCheckboxToggled(index, $event)"
            />
            <div class="text-cursor item-text" :class="{ 'completed-text': item.complete, 'is-blank': !item.textString }"
              data-placeholder="New task" ref="itemSpan" contenteditable="true"
              @keydown.enter="handleEnter(index, $event)" @keydown.backspace="handleBackspace(index, $event)"
              @keydown.up="handleArrowUp(index, $event)" @keydown.down="handleArrowDown(index, $event)"
              @input="saveEditableText(index, $event)" spellcheck="false">
              {{ item.textString }}
            </div>
            <span v-if="item.description || item.attempts" class="item-badges">
              <span v-if="item.description" class="item-badge" title="Has a description" data-testid="item-has-description">
                <font-awesome-icon icon="align-left" />
              </span>
              <span v-if="item.attempts" class="item-badge" :title="attemptsLabel(item)" data-testid="item-attempts">↻{{ item.attempts }}</span>
            </span>
          </div>

          <div v-if="editingIndex === index" class="inline-editor" @click.stop>
            <div class="editor-row inputs-row">
              <div class="editor-input">
                <label class="editor-label">Start</label>
                <TimeInput 
                  aria-label="Start time"
                  v-model="editingTemp.scheduledStartTime" 
                  :maxTime="editingTemp.scheduledEndTime"
                />
              </div>
              <div class="editor-input">
                <label class="editor-label">End</label>
                <TimeInput 
                  aria-label="End time"
                  v-model="editingTemp.scheduledEndTime" 
                  :minTime="editingTemp.scheduledStartTime"
                />
              </div>
              <div class="editor-input">
                <label class="editor-label">Estimate</label>
                <MinuteInput v-model="editingTemp.taskTimeEstimate" />
              </div>
            </div>

            <div class="editor-row">
              <label class="editor-label editor-description">
                Description
                <textarea
                  v-model="editingTemp.description"
                  class="editor-textarea"
                  rows="2"
                  maxlength="4000"
                  placeholder="Notes, links, steps…"
                  data-testid="item-description"
                ></textarea>
              </label>
            </div>
            <div v-if="metaLine(editingTemp)" class="editor-meta" data-testid="item-meta">{{ metaLine(editingTemp) }}</div>

            <div class="editor-row actions-row">
              <div class="actions-left">
                <ContextMenu
                  :items="recurringItems"
                  v-model="editingTemp.showRecurringMenu"
                  @select="handleRecurringSelect"
                >
                  <template #trigger>
                    <button type="button" class="recurring-btn" data-testid="repeat-button" aria-haspopup="menu">
                      <font-awesome-icon icon="repeat" />
                      {{ editingTemp.recurringTaskId ? `repeats ${repeatLabel(editingTemp.recurringFrequency)}` : 'repeat?' }}
                    </button>
                  </template>
                </ContextMenu>
              </div>

              <div class="editor-actions">
                <button
                  v-if="backlogEnabled && item.textString"
                  type="button"
                  class="recurring-btn"
                  data-testid="item-to-backlog"
                  :disabled="dayActionBusy"
                  title="Move this task to the backlog"
                  @click="moveToBacklog(index)"
                ><font-awesome-icon icon="inbox" /> Backlog</button>
                <button
                  type="button"
                  class="delete-btn"
                  aria-label="Delete task"
                  title="Delete task"
                  data-testid="item-delete"
                  @click="deleteItem(index)"
                ><font-awesome-icon icon="trash" /></button>
              </div>
            </div>
          </div>
        </li>
      </ul>
      
      <!-- T-050: quick-add (Enter adds and keeps the field ready; N focuses it) -->
      <QuickAddTask ref="quickAdd" :shortcut="quickAddShortcut" @add="addQuickTask" />
    </div>
  </div>
</template>

<script>
/* eslint-disable*/

import DateInput from './DateInput.vue';
import BooleanSlider from './BooleanSlider.vue';
import CheckBoxOneWay from './CheckboxOneWay.vue';
import TimeInput from './TimeInput.vue';
import MinuteInput from './MinuteInput.vue';
import './ListElement.css';
import { getTodayDate } from '../../date.js';
import { newItemId } from '../../itemIds.js';
import {
  newItemMeta, carriedMeta, touch, setComplete, setDescription, attemptsLabel, shortDateTime,
} from '../../taskMeta.js';
import { mapState } from 'vuex';
import { debounce } from 'lodash';
import ContextMenu from '../ContextMenu.vue';
import QuickAddTask from './QuickAddTask.vue';
import { upsertRule, loadRules, saveRules, recordCreated, weekdayBit } from '../../recurring.js';
import { showToast, dismissToast } from '../../toast.js';
import { DEFAULT_ITEM_COLOR } from '@/theme';

const debouncedEmitLists = debounce((emitFn) => {
  emitFn();
}, 150);

export default {
  name: 'ListElement',
  props: {
    modelValue: {
      type: Array,
      required: true,
      default: () => [],
    },
    listName: {
      type: String,
      required: false
    },
    multiplayer: {
      type: Boolean,
      required: false
    },
    initialDate: {
      type: String,
      required: false,
    },
    // T-012: show "Backlog" in the item editor (the parent handles `move-to-backlog`)
    backlogEnabled: { type: Boolean, default: false },
    // T-012: the day shown is in the past (offer "Move to today" for unfinished tasks)
    pastDay: { type: Boolean, default: false },
    dayActionBusy: { type: Boolean, default: false },
    dayActionError: { type: String, default: '' },
  },
  emits: ['update:modelValue', 'move-to-backlog', 'roll-over'],
  data() {
    return {
      lists: [],
      currentListIndex: 0,
      selectedItemIndex: 0,
      listType: null,
      listDescription: "",
      parentPage: 'dashboard',
      draggedIndex: null,
      isDropdownOpen: false,
      isListDropdownOpen: false,
      debugMode: false,
      lastCall: 0,
      editingIndex: null,
      editingTemp: null,
      lastEmitted: null, // JSON of the lists this component last emitted (T-008)
      editingListIndex: null,
      pomodoroChannel: null,
      undoToastIds: [], // T-034: this list's "deleted · Undo" toasts still on screen
      justAddedId: null, // T-050: the quick-added task that is briefly highlighted
      justAddedTimer: null,
    };
  },
  watch: {
    // T-034: a delete's Undo belongs to the day it was made on; changing day lets it stand
    initialDate(newDate, oldDate) {
      if (newDate !== oldDate) this.dropUndoToasts();
    },
    modelValue: {
      handler(newValue) {
        // Ignore only the echo of our own emit. (A one-shot "internal update" flag used to
        // swallow the next change whatever it was, e.g. the day's data arriving in the same
        // tick as the first emit, leaving a blank list that was then saved over the data.)
        if (this.lastEmitted !== null && JSON.stringify(newValue) === this.lastEmitted) {
          return;
        }

        if (Array.isArray(newValue) && newValue.length > 0) {
          if (newValue[0] && typeof newValue[0].title !== 'undefined') {
            this.lists = JSON.parse(JSON.stringify(newValue));
            this.lists.forEach((list, index) => {
              if (list.visible === undefined) {
                list.visible = (index === this.currentListIndex);
              }
              if (list.color === undefined) {
                list.color = DEFAULT_ITEM_COLOR;
              }
            });
          } else {
            this.lists = [{
              title: this.listName || 'List 1',
              items: [...newValue],
              visible: true,
              color: DEFAULT_ITEM_COLOR,
            }];
          }
        } else if (!newValue || newValue.length === 0) {
          // When the parent clears the model (e.g. on date change
          // before loading a new day's data), reset this component's
          // internal lists so the UI also clears instead of showing
          // the previous day's items.
          this.lists = [{
            title: this.listName || 'List 1',
            items: [this.createNewItem('')],
            visible: true,
            color: DEFAULT_ITEM_COLOR,
          }];
        }

        // If an item is currently being edited, refresh the editingTemp
        // from the updated underlying item so its start/end times stay in sync
        if (this.editingIndex !== null && this.editingIndex !== undefined) {
          const items = this.currentItems;
          if (items && items[this.editingIndex]) {
            this.editingTemp = JSON.parse(JSON.stringify(items[this.editingIndex]));
          }
        }
      },
      immediate: true,
      deep: true,
    },
    currentListIndex: {
      handler(newIndex, oldIndex) {
        this.updateListVisibility(newIndex, oldIndex);
      }
    },
    'editingTemp.scheduledStartTime'() {
      this.syncEditingItemFromEditor();
    },
    'editingTemp.scheduledEndTime'() {
      this.syncEditingItemFromEditor();
    },
    'editingTemp.taskTimeEstimate'() {
      this.syncEditingItemFromEditor();
    },
    'editingTemp.recurringTask'() {
      this.syncEditingItemFromEditor();
    },
    'editingTemp.recurringFrequency'() {
      this.syncEditingItemFromEditor();
    },
    'editingTemp.description'(value) {
      if (this.editingIndex === null || this.editingIndex === undefined) return;
      const item = this.currentItems[this.editingIndex];
      if (item && setDescription(item, value)) this.saveList();
    },
  },
  created() {
    if (this.lists.length === 0) {
      this.lists.push({
        title: this.listName || 'List 1',
        items: [this.createNewItem('')],
        visible: true,
        color: DEFAULT_ITEM_COLOR,
      });
    }
  },
  mounted() {
    this.loadInitialData();
    if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
      this.pomodoroChannel = new BroadcastChannel('pomodoro_channel');
    }
    if (this.quickAddShortcut) document.addEventListener('keydown', this.onQuickAddShortcut);
  },
  unmounted() {
    document.removeEventListener('keydown', this.onQuickAddShortcut);
    clearTimeout(this.justAddedTimer);
    this.dropUndoToasts(); // leaving the page lets the deletes stand (T-034)
    if (this.editingIndex !== null) {
      this.saveEditor(this.editingIndex);
    }
    this.emitLists();
    if (this.pomodoroChannel) {
      this.pomodoroChannel.close();
      this.pomodoroChannel = null;
    }
  },
  components: {
    DateInput,
    BooleanSlider,
    CheckBoxOneWay,
    TimeInput,
    MinuteInput,
    ContextMenu,
    QuickAddTask,
  },
  computed: {
    // T-050: the dashboard's day list owns the page-wide "N" shortcut
    quickAddShortcut() {
      return !this.multiplayer && (!this.listName || this.listName === 'Daily List');
    },
    currentList() {
      return this.lists[this.currentListIndex] || { title: '', items: [] };
    },
    currentItems() {
      return this.currentList.items || [];
    },
    completeItems() {
      return this.currentItems.filter((item) => item.complete);
    },
    incompleteItems() {
      return this.currentItems.filter((item) => !item.complete);
    },
    // T-012: tasks "Move to today" would take from a past day (all lists; not recurring instances)
    unfinishedCount() {
      return this.lists.reduce((n, list) => n + (list.items || []).filter((item) =>
        item && !item.complete && !item.recurringTaskId && String(item.textString || '').trim()
      ).length, 0);
    },
    // "Repeat" shortcut: creates a real recurring-task rule from this item (T-006).
    // Rules are managed under Settings → Recurring tasks.
    recurringItems() {
      const items = [
        { label: 'Repeat daily', value: 'daily' },
        { label: 'Repeat weekly (this weekday)', value: 'weekly' },
        { label: 'Repeat monthly (this day)', value: 'monthly' },
      ];
      if (this.editingTemp && this.editingTemp.recurringTaskId) {
        items.push({ label: 'Stop repeating', value: 'stop' });
      }
      return items;
    },
  },
  methods: {
    attemptsLabel,
    /** "Created 8 Dec 09:00 · Done 10 Dec 10:00 · Missed 2×" for the item editor (T-012). */
    metaLine(item) {
      if (!item) return '';
      const parts = [];
      if (item.createdAt) parts.push(`Created ${shortDateTime(item.createdAt)}`);
      if (item.complete && item.completedAt) parts.push(`Done ${shortDateTime(item.completedAt)}`);
      const missed = attemptsLabel(item);
      if (missed) parts.push(missed);
      return parts.join(' · ');
    },
    moveToBacklog(index) {
      const item = this.currentItems[index];
      if (!item) return;
      if (!item.itemId) item.itemId = newItemId();
      // send the latest text/description first so the parent moves what is on screen
      this.saveEditor(index);
      this.emitLists();
      this.$emit('move-to-backlog', item.itemId);
    },
    /** The day an item belongs to, for its history entries. */
    itemDate(item) {
      return (item && item.scheduledDate) || this.initialDate || getTodayDate();
    },
    resetForDateChange() {
      this.lists = [
        {
          title: this.listName || 'List 1',
          items: [this.createNewItem('')],
          visible: true,
          color: DEFAULT_ITEM_COLOR,
        },
      ];
      this.currentListIndex = 0;
      this.selectedItemIndex = 0;
      this.editingIndex = null;
      this.editingTemp = null;
      this.emitLists();
    },
    updateListVisibility(newIndex, oldIndex) {
      this.lists.forEach((list, index) => {
        list.visible = (index === newIndex);
      });
      this.emitLists();
    },

    toggleListDropdown() {
      this.isListDropdownOpen = !this.isListDropdownOpen;
      if (this.isListDropdownOpen) {
        this.$nextTick(() => {
          if (this.$refs.currentTitleInput) {
            this.$refs.currentTitleInput.focus();
            this.selectTitleText(this.$refs.currentTitleInput);
          }
        });
      }
    },

    selectTitleText(element) {
      const range = document.createRange();
      range.selectNodeContents(element);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
    },

    closeListDropdown() {
      this.isListDropdownOpen = false;
      this.editingListIndex = null;
    },
    handleTitleInput(event) {
      // Prevent any special formatting during edit
      event.stopPropagation();
    },

    selectListForEditing(index) {
      if (index === this.currentListIndex && this.isListDropdownOpen) {
        // If clicking the same list, enable editing
        this.editingListIndex = index;
        this.$nextTick(() => {
          const items = document.querySelectorAll('.list-item-title');
          if (items[index]) {
            items[index].focus();
            this.selectTitleText(items[index]);
          }
        });
      } else {
        // Switch to the list
        this.switchList(index);
      }
    },

    switchList(index) {
      if (index >= 0 && index < this.lists.length) {
        if (this.editingIndex !== null) {
          this.saveEditor(this.editingIndex);
        }
        this.currentListIndex = index;
        this.selectedItemIndex = 0;
        this.closeListDropdown();
      }
    },
    
    addNewList() {
      this.lists.forEach(list => {
        list.visible = false;
      });

      const newList = {
        title: `List ${this.lists.length + 1}`,
        items: [this.createNewItem('')],
        visible: true,
        color: DEFAULT_ITEM_COLOR,
      };
      this.lists.push(newList);
      this.currentListIndex = this.lists.length - 1;
      this.selectedItemIndex = 0;
      this.emitLists();
      
      // Focus on the new list title for editing
      this.$nextTick(() => {
        this.isListDropdownOpen = true;
        this.editingListIndex = this.currentListIndex;
        this.$nextTick(() => {
          const items = document.querySelectorAll('.list-item-title');
          const newIndex = items.length - 2; // -2 because of divider
          if (items[newIndex]) {
            items[newIndex].focus();
            this.selectTitleText(items[newIndex]);
          }
        });
      });
    },
    
    removeList(index) {
      if (this.lists.length === 1) {
        return;
      }
      const [removed] = this.lists.splice(index, 1);
      if (this.currentListIndex >= this.lists.length) {
        this.currentListIndex = this.lists.length - 1;
      }
      this.lists.forEach((list, i) => {
        list.visible = (i === this.currentListIndex);
      });
      this.selectedItemIndex = 0;
      this.emitLists();
      if (removed) {
        const snapshot = JSON.parse(JSON.stringify(removed));
        const count = (snapshot.items || []).filter((i) => i && String(i.textString || '').trim()).length;
        this.offerUndo(
          `List "${snapshot.title}" deleted (${count} task${count === 1 ? '' : 's'})`,
          () => this.restoreList(snapshot, index),
        );
      }
    },

    // ── T-034: undo for deletes ─────────────────────────────────────────
    /** Show "<message> · Undo"; `restore` runs only if the same day is still shown. */
    offerUndo(message, restore) {
      const date = this.initialDate;
      const id = showToast({
        message,
        actionLabel: 'Undo',
        onAction: () => {
          if (this.initialDate !== date) return; // never write one day's item into another day
          restore();
        },
        onClose: () => { this.undoToastIds = this.undoToastIds.filter((x) => x !== id); },
      });
      this.undoToastIds.push(id);
    },
    dropUndoToasts() {
      [...this.undoToastIds].forEach((id) => dismissToast(id));
      this.undoToastIds = [];
    },
    /** Put a deleted list back at its old place, with its items and colour, and show it. */
    restoreList(list, index) {
      if (this.editingIndex !== null) this.saveEditor(this.editingIndex);
      const at = Math.max(0, Math.min(index, this.lists.length));
      this.lists.splice(at, 0, list);
      this.lists.forEach((l, i) => { l.visible = (i === at); });
      this.currentListIndex = at;
      this.selectedItemIndex = 0;
      this.emitLists();
    },
    /**
     * Put a deleted task back: same object (id, fields, metadata) at its old position in its list.
     * `placeholderId` is the blank row added when the list became empty; it goes again.
     */
    restoreItem(item, { listIndex, listTitle, index, placeholderId }) {
      let li = listIndex;
      if (!this.lists[li] || this.lists[li].title !== listTitle) li = this.lists.findIndex((l) => l.title === listTitle);
      if (li === -1) return false;
      if (this.editingIndex !== null) this.saveEditor(this.editingIndex);
      const list = this.lists[li];
      if (!Array.isArray(list.items)) list.items = [];
      const items = list.items;
      if (item.itemId && items.some((i) => i && i.itemId === item.itemId)) return false;
      if (placeholderId) {
        const p = items.findIndex((i) => i && i.itemId === placeholderId && !String(i.textString || '').trim());
        if (p !== -1) items.splice(p, 1);
      }
      const at = Math.max(0, Math.min(index, items.length));
      items.splice(at, 0, item);
      if (this.currentListIndex !== li) this.switchList(li);
      this.selectedItemIndex = at;
      this.emitLists(); // the normal save path: the parent persists the emitted lists
      return true;
    },
    
    updateListTitle(index, event) {
      const newTitle = event.target.innerText.trim();
      if (newTitle && this.lists[index]) {
        this.lists[index].title = newTitle;
        this.emitLists();
      } else {
        // Reset to previous title if empty
        event.target.innerText = this.lists[index].title;
      }
      this.editingListIndex = null;
    },

    updateCurrentListTitle(event) {
      const newTitle = event.target.innerText.trim();
      if (newTitle) {
        this.currentList.title = newTitle;
        this.emitLists();
      } else {
        // Reset to previous title if empty
        event.target.innerText = this.currentList.title;
      }
    },
    
    emitLists() {
      this.lastEmitted = JSON.stringify(this.lists);
      this.$emit("update:modelValue", JSON.parse(this.lastEmitted));
    },

    saveEditableText(index, event) {
      const el = event.target;
      const newText = el.innerText.trim();

      const current = this.currentItems[index].textString;
      if (newText !== current) {
        this.currentItems[index].textString = newText;
        touch(this.currentItems[index]);
        // Don't call saveList here, it's too frequent
        // Just emit the update
        this.emitLists();
      }

      const caret = this.getCaretPosition();
      this.$nextTick(() => {
        this.setCaretPosition(el, caret);
      });
    },
    handleCheckboxToggled(index, isChecked) {
      const item = this.currentItems[index];

      if (!item) return;

      // If the item is empty, treat a toggle as a delete
      if (item.textString == null || item.textString === '') {
        this.removeItemByIndex(index);
        this.saveList();
        return;
      }

      if (isChecked) {
        // Mark as complete and move to the end of the list
        if (!item.complete) {
          setComplete(item, true, { date: this.itemDate(item) });
          this.currentItems.splice(this.currentItems.length, 0, item);
          this.currentItems.splice(index, 1);
        }
      } else {
        // Mark as incomplete and move just before the first completed item
        if (item.complete) {
          setComplete(item, false, { date: this.itemDate(item) });

          // Remove from current position
          this.currentItems.splice(index, 1);

          // Find the first completed item to keep all incompletes grouped first
          const firstCompletedIndex = this.currentItems.findIndex((it) => it.complete);

          if (firstCompletedIndex === -1) {
            this.currentItems.push(item);
          } else {
            this.currentItems.splice(firstCompletedIndex, 0, item);
          }
        }
      }

      this.saveList();
    },
    completeItem(index) {
      const item = this.currentItems[index];

      if (!item) return;

      if (item.textString != null && item.textString !== '') {
        if (item.complete) {
          // Already completed; no further action
          return;
        }

        setComplete(item, true, { date: this.itemDate(item) });
        // Move the item to the end of the list
        this.currentItems.splice(this.currentItems.length, 0, item);
        this.currentItems.splice(index, 1);
      } else {
        this.removeItemByIndex(index);
      }

      this.saveList();
    },
    getCaretPosition() {
      const selection = window.getSelection();
      return selection && selection.anchorOffset || 0;
    },
    throttle(func, limit) {
      let lastCall = 0; // Stores the timestamp of the last execution

      return function (...args) {
        const now = Date.now();
        if (now - lastCall >= limit) {
          lastCall = now;
          func.apply(this, args); // Execute the function
        }
      };
    },
    async saveList() {
      // Dashboard owns persistence. Just emit updates.
      debouncedEmitLists(() => this.emitLists());
    },
    loadInitialData() {
      if (!this.currentItems || this.currentItems.length === 0) {
        this.currentItems.push(this.createNewItem(''));
      }
      this.emitLists();
    },
    createTestItem(text) {
      return {
        textString: text || '',
        scheduledCheckbox: true,
        scheduledDate: '2024-12-06',
        scheduledTime: "9:00 PM",
        scheduledStartTime: "9:00PM",
        scheduledEndTime: "10:00PM",
        taskTimeEstimate: "30",
        recurringTask: false,
        recurringFrequency: null,
        recurringTaskEndDate: null,
        dueDateCheckbox: false,
        dueDate: null,
        complete: false,
      };
    },
    createNewItem(text, prevItem = null) {
      let estimatedMinutes = 30;
      let startTime;

      const listColor =
        (this.lists[this.currentListIndex] && this.lists[this.currentListIndex].color) ||
        DEFAULT_ITEM_COLOR;

      if (prevItem) {
        const prevEstimate = Number(prevItem.taskTimeEstimate) || 30;
        estimatedMinutes = prevEstimate;

        const prevStart = prevItem.scheduledTime || prevItem.scheduledStartTime || null;
        const prevExplicitEnd = prevItem.endingTime || prevItem.scheduledEndTime || null;

        let prevEnd = prevExplicitEnd;
        if (!prevEnd && prevStart) {
          prevEnd = this.getTimeAfterMinutes(prevStart, prevEstimate);
        }

        startTime = prevEnd || this.getNearestTime();
      } else {
        estimatedMinutes = 30;
        startTime = this.getNearestTime();
      }

      const endTime = this.getTimeAfterMinutes(startTime, estimatedMinutes);

      return {
        ...newItemMeta('manual'),
        textString: text || '',
        scheduledCheckbox: false,
        scheduledDate: this.initialDate,
        scheduledTime: startTime,
        scheduledStartTime: startTime,
        scheduledEndTime: endTime,
        taskTimeEstimate: estimatedMinutes,
        color: listColor,
        recurringTask: false,
        recurringFrequency: null,
        recurringTaskEndDate: null,
        dueDateCheckbox: false,
        dueDate: null,
        complete: false,
      };
    },
    // itemId: the id to keep (when this item continues an existing task), else a new one.
    // keepFrom: the task it continues; its description/attempts/history/createdAt go along (T-012).
    createItemWithExistingValues(text, itemId = null, keepFrom = null) {
      const base = this.currentItems[this.selectedItemIndex] || {};

      const listColor =
        (this.lists[this.currentListIndex] && this.lists[this.currentListIndex].color) ||
        DEFAULT_ITEM_COLOR;

      const baseEstimate = Number(base.taskTimeEstimate) || 30;
      const baseStart = base.scheduledTime || base.scheduledStartTime || this.getNearestTime();
      const baseExplicitEnd = base.endingTime || base.scheduledEndTime || null;
      const baseEnd = baseExplicitEnd || this.getTimeAfterMinutes(baseStart, baseEstimate);

      return {
        ...newItemMeta('manual'),
        ...(itemId && keepFrom ? carriedMeta(keepFrom) : {}),
        itemId: itemId || newItemId(),
        textString: text,
        scheduledCheckbox: base.scheduledCheckbox || false,
        scheduledDate: base.scheduledDate || this.initialDate,
        scheduledTime: baseStart,
        scheduledStartTime: baseStart,
        scheduledEndTime: baseEnd,
        taskTimeEstimate: baseEstimate,
        color: listColor,
        recurringTask: !!base.recurringTask,
        recurringFrequency: base.recurringFrequency || null,
        recurringTaskEndDate: base.recurringTaskEndDate || null,
        addToCalendarCheckbox: base.addToCalendarCheckbox,
        dueDateCheckbox: base.dueDateCheckbox || false,
        dueDate: base.dueDate || null,
        complete: false,
      };
    },
    dragStart(index) {
      const element = this.$refs.itemSpan[index];
      if (element) {
        this.currentItems[index].textString = element.innerText;
        this.saveList();
      }
      this.draggedIndex = index;
    },
    dragOver(event) {
      event.preventDefault();
    },
    drop(index) {
      const draggedItem = this.currentItems[this.draggedIndex];
      this.currentItems.splice(this.draggedIndex, 1);
      this.currentItems.splice(index, 0, draggedItem);
      this.draggedIndex = null;
      this.saveList();
    },
    broadcastSelectedTask(item) {
      if (!this.pomodoroChannel) return;
      if (this.listName && this.listName !== 'Daily List') return;

      const text = (item && item.textString ? item.textString : '').trim();
      this.pomodoroChannel.postMessage({
        type: 'current_task',
        payload: {
          text,
          listTitle: this.currentList && this.currentList.title ? this.currentList.title : '',
        },
      });
    },
    focusEditable(index, position = null) {
      if (this.editingIndex !== null && this.editingIndex !== index) {
        this.saveEditor(this.editingIndex);
      }
      this.selectedItemIndex = this.incompleteItems.length <= index ? this.incompleteItems.length - 1 : index;
      this.$nextTick(() => {
        const element = this.$refs.itemSpan[index];
        if (element) {
          element.focus();
          if (position !== null) {
            this.setCaretPosition(element, position);
          }
        }
      });
      const item = this.incompleteItems[index] || this.currentItems[index];
      if (item) {
        this.openEditor(index, item);
        this.broadcastSelectedTask(item);
      }
      this.saveList();
    },
    handleEnter(index, event) {
      if (event.shiftKey) {
        return;
      }

      event.preventDefault();

      const text = event.target.innerText;
      const selection = window.getSelection();
      const caretPosition = selection.anchorOffset;

      const textBeforeCaret = text.substring(0, caretPosition);
      const textAfterCaret = text.substring(caretPosition);

      // Preserve the original item's timing for the first part,
      // then start the new item at the previous item's end time.
      const baseItem = this.currentItems[index];
      // The part that keeps the original text keeps the task's id (and its Google event, T-010):
      // the first part, unless the caret was at the very start (then the text moves down).
      const firstKeepsId = textBeforeCaret.length > 0 || textAfterCaret.length === 0;
      const baseId = baseItem && baseItem.itemId;
      const firstItem = this.createItemWithExistingValues(textBeforeCaret, firstKeepsId ? baseId : null, baseItem);

      const baseEstimate = Number(baseItem && baseItem.taskTimeEstimate) || 30;
      const baseStart =
        (baseItem && (baseItem.scheduledTime || baseItem.scheduledStartTime)) ||
        this.getNearestTime();
      const baseExplicitEnd = baseItem && (baseItem.endingTime || baseItem.scheduledEndTime) || null;
      const baseEnd = baseExplicitEnd || this.getTimeAfterMinutes(baseStart, baseEstimate);

      const secondItem = this.createItemWithExistingValues(textAfterCaret, firstKeepsId ? null : baseId, baseItem);
      secondItem.scheduledTime = baseEnd;
      secondItem.scheduledStartTime = baseEnd;
      const secondEstimate = Number(secondItem.taskTimeEstimate) || baseEstimate;
      const secondEnd = this.getTimeAfterMinutes(baseEnd, secondEstimate);
      secondItem.scheduledEndTime = secondEnd;
      secondItem.endingTime = secondEnd;

      this.currentItems.splice(index, 1, firstItem);
      this.currentItems.splice(index + 1, 0, secondItem);

      this.$nextTick(() => {
        this.focusEditable(index + 1, 0);
      });
      this.saveList();
    },
    handleBackspace(index, event) {
      if (window.getSelection().anchorOffset === 0 && index > 0) {
        event.preventDefault();

        const currentText = event.target.innerText;
        const previousText = this.currentItems[index - 1].textString;
        const combinedText = previousText + currentText;
        // Merged item keeps the previous item's id (or the current one's if the previous was empty).
        const keepFrom = previousText ? this.currentItems[index - 1] : this.currentItems[index];
        const keepId = keepFrom.itemId;

        this.currentItems.splice(index - 1, 1, this.createItemWithExistingValues(combinedText, keepId, keepFrom));
        this.currentItems.splice(index, 1);
        this.selectedItemIndex = index - 1;

        this.$nextTick(() => {
          const previousElement = this.$refs.itemSpan[this.selectedItemIndex];
          if (previousElement) {
            this.focusEditable(this.selectedItemIndex, previousText.length);
          }
          this.saveList();
        });
      }
    },
    handleArrowUp(index, event) {
      if (event.target.innerText.length === 0 && index - 1 >= 0) {
        event.preventDefault();
        this.focusEditable(index - 1, this.currentItems[index - 1].length);
      }
      const selection = window.getSelection();
      const range = selection.getRangeAt(0);
      const rect = range.getBoundingClientRect();
      const elementRect = event.target.getBoundingClientRect();

      const isTopRow = rect.top === elementRect.top;

      if ((isTopRow || event.target.innerText.length === 0) && index - 1 >= 0) {
        event.preventDefault();
        this.focusEditable(index - 1, this.currentItems[index - 1].length);
      }
    },
    handleArrowDown(index, event) {
      if (event.target.innerText.length === 0 && index + 1 < this.incompleteItems.length) {
        event.preventDefault();
        this.focusEditable(index + 1, 0);
      }
      const selection = window.getSelection();
      const range = selection.getRangeAt(0);
      const rect = range.getBoundingClientRect();
      const elementRect = event.target.getBoundingClientRect();

      const isBottomRow = Math.abs(rect.bottom - elementRect.bottom) < 1;

      if ((isBottomRow || event.target.innerText.length === 0) && index + 1 < this.currentItems.length) {
        event.preventDefault();
        this.focusEditable(index + 1, 0);
      }
    },
    removeItemByIndex(index) {
      if (this.currentItems.length === 0) {
        this.currentItems.push(this.createNewItem(''));
      }

      if (this.currentItems.length > 0) {
        let newIndex = index - 1;

        if (newIndex < 0) newIndex = 0;

        this.$nextTick(() => {
          this.focusEditable(newIndex);
          this.currentItems.splice(index, 1);
          if (this.currentItems.length === 0) {
            this.currentItems.push(this.createNewItem(''));
            this.saveList();
          }
        });
      }
    },
    setCaretPosition(element, position) {
      const range = document.createRange();
      const sel = window.getSelection();
      
      // Ensure element has content
      if (!element.firstChild) {
        const textNode = document.createTextNode('');
        element.appendChild(textNode);
      }

      try {
        const textNode = element.firstChild;
        const maxOffset = textNode.nodeType === Node.TEXT_NODE ? textNode.length : 0;
        const safePosition = Math.min(position, maxOffset);
        
        range.setStart(textNode, safePosition);
        range.collapse(true);
        sel.removeAllRanges();
        sel.addRange(range);
      } catch (error) {
        // If there's still an error, just focus the element
        console.warn('Could not set caret position:', error);
        element.focus();
      }
    },
    clearStorage() {
      localStorage.clear();
      this.lists = [{
        title: this.listName || 'List 1',
        items: [this.createNewItem('')],
        visible: true,
        color: DEFAULT_ITEM_COLOR,
      }];
      this.currentListIndex = 0;
      this.loadInitialData();
    },
    
    toggleDropdown() {
      this.isDropdownOpen = !this.isDropdownOpen;
    },
    incompleteItem(index) {
      this.currentItems.splice(this.incompleteItems.length, 0, this.currentItems[this.incompleteItems.length + index]);
      setComplete(this.currentItems[index + this.incompleteItems.length + 1], false, { date: this.itemDate(this.currentItems[index + this.incompleteItems.length + 1]) });
      this.currentItems.splice(this.incompleteItems.length + index - 1, 1);
      this.saveList();
    },
    openEditor(index, item) {
      this.editingIndex = index;
      this.editingTemp = JSON.parse(JSON.stringify(item));

      // Set defaults using current time and 30 minutes later
      const currentTime = this.getNearestTime();
      const defaultEndTime = this.getTimeAfterMinutes(currentTime, 30);

      if (this.editingTemp.scheduledStartTime === undefined || !this.editingTemp.scheduledStartTime) {
        this.editingTemp.scheduledStartTime = this.editingTemp.scheduledTime || currentTime;
      }
      if (this.editingTemp.scheduledEndTime === undefined || !this.editingTemp.scheduledEndTime) {
        this.editingTemp.scheduledEndTime = this.getTimeAfterMinutes(this.editingTemp.scheduledStartTime, this.editingTemp.taskTimeEstimate || 30);
      }
      if (this.editingTemp.taskTimeEstimate === undefined) {
        this.editingTemp.taskTimeEstimate = this.editingTemp.taskTimeEstimate || 30;
      }
      if (this.editingTemp.recurringTask === undefined) {
        this.editingTemp.recurringTask = !!this.editingTemp.recurringFrequency;
      }
      this.editingTemp.showRecurringMenu = false;
    },
    getNearestTime() {
      const now = new Date();
      let minutes = now.getMinutes();
      let hours = now.getHours();

      // Round to the nearest 15 minutes
      let rounded = Math.round(minutes / 15) * 15;
      if (rounded >= 60) {
        rounded = 0;
        hours = (hours + 1) % 24;
      }

      const period = hours < 12 ? 'am' : 'pm';
      const formattedHour = hours % 12 === 0 ? 12 : hours % 12;
      return `${formattedHour}:${String(rounded).padStart(2, '0')}${period}`;
    },
    getTimeAfterMinutes(timeString, minutesToAdd) {
      if (!timeString) return this.getNearestTime();
      
      const match = timeString.match(/^(\d{1,2}):(\d{2})(am|pm)$/i);
      if (!match) return this.getNearestTime();
      
      let [_, hour, minute, period] = match;
      hour = parseInt(hour, 10);
      minute = parseInt(minute, 10);
      
      // Convert to 24-hour format
      if (period.toLowerCase() === 'pm' && hour !== 12) hour += 12;
      if (period.toLowerCase() === 'am' && hour === 12) hour = 0;
      
      // Add minutes
      const totalMinutes = hour * 60 + minute + minutesToAdd;
      const newHours = Math.floor(totalMinutes / 60) % 24;
      const newMinutes = totalMinutes % 60;
      
      // Convert back to 12-hour format
      const newPeriod = newHours < 12 ? 'am' : 'pm';
      const newHour12 = newHours % 12 === 0 ? 12 : newHours % 12;
      
      return `${newHour12}:${String(newMinutes).padStart(2, '0')}${newPeriod}`;
    },
    timeStringToMinutes(timeString) {
      if (!timeString) return null;
      const match = timeString.match(/^(\d{1,2}):(\d{2})(am|pm)$/i);
      if (!match) return null;

      let [_, hour, minute, period] = match;
      hour = parseInt(hour, 10);
      minute = parseInt(minute, 10);

      if (period.toLowerCase() === 'pm' && hour !== 12) hour += 12;
      if (period.toLowerCase() === 'am' && hour === 12) hour = 0;

      return hour * 60 + minute;
    },
    syncEditingItemFromEditor() {
      if (this.editingIndex === null || this.editingIndex === undefined) return;
      if (!this.editingTemp) return;

      const item = this.currentItems[this.editingIndex];
      if (!item) return;

      const startStr = this.editingTemp.scheduledStartTime || this.editingTemp.scheduledTime || item.scheduledStartTime || item.scheduledTime;
      const endStr = this.editingTemp.scheduledEndTime || this.editingTemp.endingTime || item.scheduledEndTime || item.endingTime;

      let duration = Number(this.editingTemp.taskTimeEstimate || item.taskTimeEstimate || 60);
      const startMin = this.timeStringToMinutes(startStr);
      const endMin = this.timeStringToMinutes(endStr);

      if (startMin !== null && endMin !== null && endMin > startMin) {
        duration = endMin - startMin;
      }

      if (item.scheduledStartTime !== startStr || item.scheduledEndTime !== endStr
        || Number(item.taskTimeEstimate) !== duration) touch(item);
      item.scheduledStartTime = startStr;
      item.scheduledEndTime = endStr;
      item.scheduledTime = startStr;
      item.endingTime = endStr;
      item.taskTimeEstimate = duration;
      item.recurringTask = !!this.editingTemp.recurringTask;

      if (this.editingTemp.recurringFrequency) {
        item.recurringFrequency = this.editingTemp.recurringFrequency;
      } else {
        delete item.recurringFrequency;
      }

      // Propagate changes so DailyCalendar (and parents) see the update
      this.saveList();
    },
    closeEditor() {
      this.editingIndex = null;
      this.editingTemp = null;
    },
    repeatLabel(type) {
      return { daily: 'daily', weekly: 'weekly', monthly: 'monthly', interval: 'every few days' }[type] || '';
    },
    async handleRecurringSelect(choice) {
      if (!this.editingTemp) return;
      this.editingTemp.showRecurringMenu = false;
      const item = this.currentItems[this.editingIndex];
      if (!item) return;
      const isAuth = !!this.$store.state.isAuthenticated;

      if (choice.value === 'stop') {
        if (item.recurringTaskId) {
          const state = await loadRules(isAuth);
          const rule = state.rules.find((r) => r.id === item.recurringTaskId);
          if (rule) await upsertRule({ ...rule, active: false }, isAuth);
        }
        delete item.recurringTaskId;
        delete item.recurringDate;
        this.editingTemp.recurringTaskId = null;
        this.editingTemp.recurringFrequency = null;
        this.editingTemp.recurringTask = false;
        return;
      }

      const date = item.scheduledDate || this.initialDate;
      const { rule, state } = await upsertRule({
        text: (item.textString || '').trim() || 'Recurring task',
        listTitle: this.currentList.title || 'Daily List',
        color: item.color || this.currentList.color || null,
        startTime: item.scheduledStartTime || item.scheduledTime || '',
        durationMinutes: Number(item.taskTimeEstimate) || 30,
        startDate: date,
        endDate: null,
        type: choice.value,
        days: weekdayBit(date),
        intervalDays: 1,
        dayOfMonth: Number(date.slice(8, 10)),
        active: true,
      }, isAuth);
      // This item is the rule's instance for its own day, so the day doesn't get a second copy.
      await saveRules(recordCreated(state, [rule.id], date), isAuth);

      item.recurringTaskId = rule.id;
      item.recurringDate = date;
      this.editingTemp.recurringTaskId = rule.id;
      this.editingTemp.recurringFrequency = choice.value;
      this.editingTemp.recurringTask = true; // triggers syncEditingItemFromEditor -> saveList
    },

    deleteItem(index) {
      const listIndex = this.currentListIndex;
      const listTitle = this.currentList.title;
      const [removed] = this.currentItems.splice(index, 1);
      this.closeEditor();
      // Hand the delete to the parent now, not only after the debounce below: changing day right
      // after a delete (when Undo is dropped) must not lose it (T-034).
      this.emitLists();
      const newIndex = Math.max(0, index - 1);
      const undo = { listIndex, listTitle, index, placeholderId: null };
      this.$nextTick(() => {
        if (this.currentItems.length === 0) {
          const blank = this.createNewItem('');
          undo.placeholderId = blank.itemId;
          this.currentItems.push(blank);
        }
        this.focusEditable(newIndex);
        this.saveList();
      });
      // T-034: "Task deleted · Undo" (not for blank rows)
      if (removed && String(removed.textString || '').trim()) {
        const snapshot = JSON.parse(JSON.stringify(removed));
        this.offerUndo('Task deleted', () => this.restoreItem(snapshot, undo));
      }
    },

    saveEditor(index) {
      const item = this.currentItems[index];
      if (!item || !this.editingTemp) {
        this.closeEditor();
        return;
      }

      const startStr = this.editingTemp.scheduledStartTime || this.editingTemp.scheduledTime || item.scheduledStartTime || item.scheduledTime;
      const endStr = this.editingTemp.scheduledEndTime || this.editingTemp.endingTime || item.scheduledEndTime || item.endingTime;

      let duration = Number(this.editingTemp.taskTimeEstimate || item.taskTimeEstimate || 60);
      const startMin = this.timeStringToMinutes(startStr);
      const endMin = this.timeStringToMinutes(endStr);

      if (startMin !== null && endMin !== null && endMin > startMin) {
        duration = endMin - startMin;
      }

      if (item.scheduledStartTime !== startStr || item.scheduledEndTime !== endStr
        || Number(item.taskTimeEstimate) !== duration) touch(item);
      item.scheduledStartTime = startStr;
      item.scheduledEndTime = endStr;
      item.scheduledTime = startStr;
      item.endingTime = endStr;
      item.taskTimeEstimate = duration;
      item.recurringTask = !!this.editingTemp.recurringTask;

      if (this.editingTemp.recurringFrequency) {
        item.recurringFrequency = this.editingTemp.recurringFrequency;
      } else {
        delete item.recurringFrequency;
      }

      this.saveList();
      this.closeEditor();
    },
    // ── T-050 / T-051: quick-add ─────────────────────────────────────────
    /**
     * Add a task from the quick-add field: after the last unfinished task (before the completed
     * ones), with the usual defaults; `startTime`/`endTime`/`minutes` from the parsed text win.
     * The only blank placeholder row of an otherwise empty list is replaced.
     */
    addQuickTask({ text, startTime = null, endTime = null, minutes = null }) {
      const title = String(text || '').trim();
      if (!title) return;
      if (this.editingIndex !== null) this.saveEditor(this.editingIndex);
      this.closeEditor(); // rows below the new one move: an open editor would point at another task

      const items = this.currentItems;
      if (!Array.isArray(this.currentList.items)) this.currentList.items = items;
      const onlyBlank = items.length > 0 && items.every((i) => i && !String(i.textString || '').trim() && !i.complete);
      if (onlyBlank) items.splice(0, items.length);

      const firstDone = items.findIndex((i) => i && i.complete);
      const at = firstDone === -1 ? items.length : firstDone;
      const prev = at > 0 ? items[at - 1] : null;
      const item = this.createNewItem(title, prev);
      if (minutes) item.taskTimeEstimate = minutes;
      if (startTime) {
        item.scheduledTime = startTime;
        item.scheduledStartTime = startTime;
      }
      if (startTime || minutes || endTime) {
        const start = item.scheduledStartTime;
        const end = endTime || this.getTimeAfterMinutes(start, Number(item.taskTimeEstimate) || 30);
        item.scheduledEndTime = end;
        item.endingTime = end;
      }
      items.splice(at, 0, item);
      this.emitLists(); // instant: the parent saves locally now and to the backend debounced

      this.justAddedId = item.itemId;
      clearTimeout(this.justAddedTimer);
      this.justAddedTimer = setTimeout(() => { this.justAddedId = null; }, 1200);
      this.$nextTick(() => {
        const row = this.$refs.itemSpan && this.$refs.itemSpan[at];
        const li = row && row.closest('li');
        if (li && li.scrollIntoView) li.scrollIntoView({ block: 'nearest' });
      });
    },
    /** "N" focuses the quick-add field, unless the user is typing somewhere or a dialog is open. */
    onQuickAddShortcut(event) {
      if (event.defaultPrevented || event.repeat) return;
      if (event.key !== 'n' && event.key !== 'N') return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const t = event.target;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      if (document.querySelector('[aria-modal="true"]')) return;
      if (!this.$refs.quickAdd || !this.$el || !this.$el.isConnected) return;
      event.preventDefault();
      this.$refs.quickAdd.focus();
    },
  }
};
</script>

<style scoped>
/* ...existing styles... */

/* List dropdown styling */
.list-dropdown-container {
  position: relative;
  margin-bottom: 1rem;
}

.list-dropdown {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0.75rem 1rem;
  background: var(--secondaryColor);
  border-radius: 0.375rem;
  cursor: pointer;
  transition: background 0.2s;
}

.list-dropdown:hover {
  background: rgba(255,255,255,0.1);
}

.current-list-title {
  flex: 1;
  font-size: 1.125rem;
  font-weight: 500;
  color: var(--accentColor);
  outline: none;
  cursor: text;
}

.current-list-title:not([contenteditable="true"]) {
  cursor: pointer;
}

.dropdown-icon {
  font-size: 0.875rem;
  color: var(--accentColor);
  transition: transform 0.2s;
}

.dropdown-icon.rotated {
  transform: rotate(180deg);
}

.item-text.completed-text {
  text-decoration: line-through;
  opacity: 0.7;
}

.list-dropdown-menu {
  position: absolute;
  top: 100%;
  left: 0;
  right: 0;
  margin-top: 0.25rem;
  background: var(--secondaryColor);
  border-radius: 0.375rem;
  box-shadow: 0 0.5rem 1rem rgba(0, 0, 0, 0.3);
  z-index: 1000;
  max-height: 20rem;
  overflow-y: auto;
}

.list-dropdown-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0.75rem 1rem;
  color: var(--accentColor);
  cursor: pointer;
  transition: background 0.2s;
}

.list-dropdown-item:hover {
  background: rgba(255,255,255,0.08);
}

.list-dropdown-item.active {
  background: rgba(255,255,255,0.12);
}

.list-item-title {
  flex: 1;
  font-size: 0.9375rem;
  outline: none;
  cursor: default;
}

.list-item-title[contenteditable="true"] {
  cursor: text;
  background: rgba(0, 0, 0, 0.2);
  padding: 0.25rem 0.375rem;
  border-radius: 0.25rem;
}

.remove-list-btn-dropdown {
  background: transparent;
  border: none;
  color: var(--accentColor);
  cursor: pointer;
  padding: 0.25rem;
  opacity: 0;
  transition: opacity 0.2s;
  font-size: 0.875rem;
}

.list-dropdown-item:hover .remove-list-btn-dropdown {
  opacity: 0.7;
}

.remove-list-btn-dropdown:hover {
  opacity: 1 !important;
  color: var(--color-danger);
}

.list-dropdown-divider {
  height: 1px;
  background: rgba(255,255,255,0.1);
  margin: 0.25rem 0;
}

.new-list-item {
  gap: 0.5rem;
  font-weight: 500;
}

.new-list-item i {
  font-size: 0.875rem;
}

/* Inline editor layout */
.inline-editor {
  display: flex;
  flex-direction: column;
  gap: 0.375rem;
  background: rgba(0,0,0,0.45);
  padding: 0.5rem;
  margin-top: 0.25rem;
  border-radius: 0.375rem;
  z-index: 4;
}

.editor-row.inputs-row {
  display: flex;
  gap: 0.5rem;
  align-items: center;
}

.editor-input {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  flex: 1 1 0;
  max-width: 8.5rem;
  min-width: 0;
}

.editor-input .time-input,
.editor-input .minute-input-field,
.editor-input input[type="text"] {
  width: 100% !important;
  max-width: 100% !important;
  box-sizing: border-box;
}

.editor-label {
  font-size: 0.75rem;
  color: var(--accentColor);
}

.actions-row {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.actions-left {
  display: flex;
  align-items: center;
}

.editor-actions {
  display: flex;
  gap: 0.5rem;
  margin-left: auto;
  align-items: center;
}

.save-btn, .cancel-btn, .delete-btn {
  padding: 0.35rem 0.5rem;
  border-radius: 0.25rem;
  cursor: pointer;
}

.delete-btn {
  background: var(--color-danger);
  color: #fff;
  border: none;
}

.recurring-btn {
  background: rgba(255,255,255,0.06);
  color: var(--accentColor);
  border: 0;
  padding: 0.35rem;
  border-radius: 0.25rem;
  cursor: pointer;
}

.item-container { position: relative; }
.edit-button {
  position: absolute;
  right: 0.5rem;
  top: 50%;
  transform: translateY(-50%);
}
.ListItem li:hover .edit-button { display: block; }

/* T-050: blank rows show a faint hint; a quick-added row flashes once */
.item-text.is-blank {
  position: relative;
  min-width: 4rem;
}
.item-text.is-blank::before {
  content: attr(data-placeholder);
  position: absolute;
  left: 0;
  top: 0;
  opacity: 0.4;
  pointer-events: none;
  white-space: nowrap;
}
.ListItem li.just-added {
  animation: list-item-added 1.2s ease-out;
  scroll-margin-bottom: 7rem; /* scrolled into view above the sticky quick-add field */
}
@keyframes list-item-added {
  0% { background-color: color-mix(in srgb, var(--color-focus) 35%, transparent); transform: translateY(4px); }
  15% { transform: none; }
  100% { background-color: transparent; }
}
@media (prefers-reduced-motion: reduce) {
  .ListItem li.just-added { animation: none; }
}

/* T-012: task metadata */
.rollover-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  flex-wrap: wrap;
  margin-bottom: 0.75rem;
  padding: 0.5rem 0.75rem;
  border: 1px solid var(--secondaryColor);
  border-radius: 0.375rem;
  color: var(--accentColor);
  font-size: 0.875rem;
}
.rollover-btn {
  background: var(--secondaryColor);
  color: var(--accentColor);
  border: 1px solid var(--secondaryColor);
  border-radius: 0.25rem;
  padding: 0.35rem 0.6rem;
  font: inherit;
  cursor: pointer;
}
.rollover-btn:hover:not(:disabled) { border-color: var(--accentColor); }
.rollover-btn:disabled,
.recurring-btn:disabled { opacity: 0.5; cursor: default; }
.day-action-error {
  margin: 0 0 0.75rem;
  padding: 0.4rem 0.6rem;
  border-radius: 0.4rem;
  background: color-mix(in srgb, var(--color-danger) 20%, transparent);
  border: 1px solid var(--color-danger);
  color: var(--accentColor);
  font-size: 0.85rem;
}
.item-container .item-badges {
  margin-left: auto;
  display: flex;
  flex: 0 0 auto;
}
.item-container .item-badge {
  flex: 0 0 auto;
  margin-left: 0.35rem;
  font-size: 0.72rem;
  opacity: 0.75;
  color: var(--accentColor);
  white-space: nowrap;
}
.editor-description {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  width: 100%;
}
.editor-textarea {
  width: 100%;
  box-sizing: border-box;
  min-height: 2.75rem;
  resize: vertical;
  padding: 0.35rem 0.5rem;
  border-radius: 0.25rem;
  border: 1px solid transparent;
  background: var(--secondaryColor);
  color: var(--accentColor);
  font: inherit;
  font-size: 0.85rem;
}
.editor-textarea:focus { outline: none; border-color: var(--accentColor); }
.editor-meta {
  font-size: 0.72rem;
  color: var(--accentColor);
  opacity: 0.75;
}

/* T-046: on a phone every control in the lists and the task editor is a 44 px target */
@media (max-width: 768px) {
  .inline-editor .recurring-btn,
  .inline-editor .delete-btn {
    min-height: var(--tap-target-min);
    min-width: var(--tap-target-min);
  }
  .inline-editor :deep(.time-input),
  .inline-editor :deep(.minute-input-field) {
    min-height: var(--tap-target-min);
    box-sizing: border-box;
  }
  .editor-meta { font-size: 0.75rem; }
  /* T-049: the "Move to today" button is a 44 px target and the badges' text is 12 px */
  .rollover-btn { min-height: var(--tap-target-min); }
  .item-container .item-badge { font-size: 0.75rem; }
  /* T-049: the repeat menu opens rightwards from its button (at the left of the row). Anchored on
     the button's right edge it ran off the left of the screen behind a short "repeat?" button. */
  .inline-editor :deep(.context-menu) {
    left: 0;
    right: auto;
    width: max-content;
    max-width: calc(100vw - 2rem);
  }
  .inline-editor :deep(.context-item) { min-height: var(--tap-target-min); }
}
</style>