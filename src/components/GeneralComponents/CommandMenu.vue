<template>
  <!-- T-053: the command menu. Ctrl/Cmd+K from any page (or the search button in the phone's top
       bar): type a task and press Enter to add it to a day, or pick a page / view to go to.
       Mounted once in App.vue; built on GenericModal (focus trap, Escape, focus return). -->
  <div class="command-menu-root">
    <button
      type="button"
      class="command-menu-trigger"
      aria-label="Search and quick add"
      title="Search and quick add"
      data-testid="command-menu-open"
      @click="openMenu"
    >
      <font-awesome-icon icon="magnifying-glass" />
    </button>

    <GenericModal
      :isOpen="open"
      class="command-menu"
      placement="sheet"
      label="Command menu"
      initialFocus=".cm-input"
      @close="closeMenu"
    >
      <template #header>
        <span class="modal-title cm-title">Command menu</span>
        <kbd class="cm-shortcut" aria-hidden="true">{{ shortcutLabel }}</kbd>
      </template>

      <template #body>
        <div class="cm-search">
          <font-awesome-icon icon="magnifying-glass" class="cm-search-icon" />
          <input
            ref="input"
            v-model="query"
            class="cm-input"
            type="text"
            role="combobox"
            aria-label="Type a task to add, or search commands"
            aria-autocomplete="list"
            aria-expanded="true"
            :aria-controls="listId"
            :aria-activedescendant="activeEntry ? optionId(activeEntry) : null"
            placeholder="Add a task or search…"
            autocomplete="off"
            autocapitalize="sentences"
            spellcheck="false"
            enterkeyhint="go"
            maxlength="500"
            data-testid="command-input"
            @keydown="onInputKeydown"
          />
        </div>

        <p v-if="!query.trim()" class="cm-tip">
          Type a task and press Enter to add it: <span class="cm-example">“Dentist tomorrow 3pm”</span>
          adds it to tomorrow at 3:00pm.
        </p>
        <p v-if="error" class="cm-error" role="alert" data-testid="command-error">{{ error }}</p>

        <div :id="listId" class="cm-list" role="listbox" aria-label="Commands" data-testid="command-list">
          <div v-for="group in groups" :key="group.label" class="cm-group" role="group" :aria-label="group.label">
            <div class="cm-group-label" aria-hidden="true">{{ group.label }}</div>
            <div
              v-for="entry in group.entries"
              :id="optionId(entry)"
              :key="entry.key"
              class="cm-option"
              :class="{ 'cm-option--active': entry.index === active, 'cm-option--add': entry.kind === 'add' }"
              role="option"
              :aria-selected="String(entry.index === active)"
              :aria-busy="entry.kind === 'add' && busy ? 'true' : null"
              :data-testid="`command-${entry.key}`"
              @mousemove="active = entry.index"
              @mousedown.prevent
              @click="run(entry)"
            >
              <span class="cm-option-icon"><font-awesome-icon :icon="entry.icon" /></span>
              <span class="cm-option-main">
                <template v-if="entry.kind === 'add'">
                  <span class="cm-option-label">
                    {{ busy ? 'Adding' : 'Add task' }}: <strong class="cm-task-text">{{ entry.task.text }}</strong>
                  </span>
                  <span class="cm-chips">
                    <span class="cm-chip" data-testid="command-add-day">
                      <font-awesome-icon icon="calendar-day" />{{ dayName(entry.task.date) }}
                    </span>
                    <span v-for="chip in entry.task.chips" :key="chip.kind" class="cm-chip">
                      <font-awesome-icon :icon="chip.kind === 'duration' ? 'hourglass-half' : 'clock'" />{{ chip.label }}
                    </span>
                  </span>
                </template>
                <span v-else class="cm-option-label">{{ entry.label }}</span>
              </span>
              <kbd v-if="entry.index === active" class="cm-enter" aria-hidden="true">↵</kbd>
            </div>
          </div>
        </div>
        <p v-if="!flat.length" class="cm-empty">No matching commands</p>
        <span class="cm-sr-only" role="status">{{ statusText }}</span>
      </template>

      <template #footer>
        <span class="cm-keys" aria-hidden="true">
          <span><kbd>↑</kbd><kbd>↓</kbd> move</span>
          <span><kbd>↵</kbd> run</span>
          <span><kbd>Esc</kbd> close</span>
        </span>
      </template>
    </GenericModal>
  </div>
</template>

<script>
import GenericModal from './GenericModal.vue';
import { COMMANDS, addTaskToDay } from '@/commandMenu.js';
import { parseTaskLine, filterCommands, shiftDate } from '@/commandParse.js';
import { newDayTask } from '@/backlog.js';
import { getTodayDate, describeDate } from '@/date.js';
import { showToast } from '@/toast.js';

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/.test(navigator.platform || navigator.userAgent || '');

export default {
  name: 'CommandMenu',
  components: { GenericModal },
  data() {
    return {
      open: false,
      query: '',
      active: 0,
      busy: false,
      error: '',
      listId: 'command-menu-list',
      shortcutLabel: isMac ? '⌘K' : 'Ctrl K',
    };
  },
  computed: {
    today() {
      // re-read when the menu opens, so a tab left open overnight uses the new day
      return this.open ? getTodayDate() : '';
    },
    task() {
      const text = this.query.trim();
      if (!text) return null;
      const parsed = parseTaskLine(text, this.today || getTodayDate());
      return parsed.text ? parsed : null;
    },
    /** What the list shows, in order: "Add task" first while typing, then the matching commands. */
    flat() {
      const entries = [];
      if (this.task) entries.push({ kind: 'add', key: 'add-task', group: 'New task', icon: 'plus', task: this.task });
      filterCommands(COMMANDS, this.query).forEach((c) => entries.push({ kind: 'command', ...c }));
      return entries.map((e, index) => ({ ...e, index }));
    },
    groups() {
      const groups = [];
      this.flat.forEach((entry) => {
        const last = groups[groups.length - 1];
        if (last && last.label === entry.group) last.entries.push(entry);
        else groups.push({ label: entry.group, entries: [entry] });
      });
      return groups;
    },
    activeEntry() {
      return this.flat[this.active] || null;
    },
    statusText() {
      if (!this.open) return '';
      const n = this.flat.length;
      return n === 1 ? '1 result' : `${n} results`;
    },
  },
  watch: {
    query() {
      this.active = 0;
      this.error = '';
    },
    active() {
      this.$nextTick(() => {
        const el = this.activeEntry && document.getElementById(this.optionId(this.activeEntry));
        if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' });
      });
    },
  },
  mounted() {
    document.addEventListener('keydown', this.onDocumentKeydown);
  },
  beforeUnmount() {
    document.removeEventListener('keydown', this.onDocumentKeydown);
  },
  methods: {
    optionId(entry) {
      return `command-option-${entry.key}`;
    },
    dayName(date) {
      const today = this.today || getTodayDate();
      if (date === today) return 'Today';
      if (date === shiftDate(today, 1)) return 'Tomorrow';
      return this.dayLabel(date);
    },
    dayLabel(date) {
      const d = describeDate(date);
      return `${d.weekday} ${d.day} ${d.month}`;
    },
    /** Ctrl/Cmd+K anywhere toggles the menu; it doesn't open over another dialog. */
    onDocumentKeydown(event) {
      if (event.repeat || event.altKey || event.shiftKey || !(event.ctrlKey || event.metaKey)) return;
      if (event.key !== 'k' && event.key !== 'K') return;
      event.preventDefault(); // the browser's own Ctrl+K (search bar) too
      if (this.open) this.closeMenu();
      else this.openMenu();
    },
    openMenu() {
      if (this.open) return;
      if (document.querySelector('[aria-modal="true"]')) return; // another dialog is open
      this.query = '';
      this.active = 0;
      this.error = '';
      this.open = true;
    },
    closeMenu() {
      this.open = false;
      this.busy = false;
    },
    onInputKeydown(event) {
      if (event.isComposing) return;
      const n = this.flat.length;
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        if (!n) return;
        this.active = (this.active + (event.key === 'ArrowDown' ? 1 : -1) + n) % n;
      } else if (event.key === 'Enter') {
        event.preventDefault();
        if (this.activeEntry) this.run(this.activeEntry);
      }
    },
    run(entry) {
      if (this.busy) return;
      if (entry.kind === 'add') {
        this.addTask(entry.task);
        return;
      }
      this.closeMenu();
      this.$router.push(entry.to).catch(() => {});
    },
    async addTask(task) {
      const date = task.date;
      const item = newDayTask({ text: task.text, date, startTime: task.startTime, estimate: task.minutes });
      this.busy = true;
      this.error = '';
      try {
        await addTaskToDay(date, item, !!this.$store.state.isAuthenticated);
      } catch (e) {
        console.warn('Command menu: adding a task failed:', e);
        const message = `Couldn't add '${item.textString}' to ${this.dayLabel(date)} (the day couldn't be loaded or saved). Nothing was lost; try again.`;
        if (this.open) {
          this.busy = false;
          this.error = message; // the text stays in the field
        } else {
          showToast({ message });
        }
        return;
      }
      this.closeMenu();
      showToast({
        message: `Added '${item.textString}' to ${this.dayLabel(date)}`,
        actionLabel: 'View',
        onAction: () => this.$router.push({ path: '/', query: { date, view: 'day' } }).catch(() => {}),
      });
    },
  },
};
</script>

<style scoped>
/* The search button lives in the phone's 52 px top bar (right end); desktop uses Ctrl/Cmd+K. */
.command-menu-trigger {
  display: none;
}

@media (max-width: 768px) {
  .command-menu-trigger {
    position: fixed;
    top: 0.25rem;
    right: 0.25rem;
    z-index: 3; /* in the top bar, under the open menu's backdrop */
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: var(--tap-target-min);
    height: var(--tap-target-min);
    padding: 0;
    border: none;
    border-radius: var(--radius-md);
    background: transparent;
    color: var(--accentColor);
    font-size: 1.15rem;
    cursor: pointer;
  }

  .command-menu-trigger:hover,
  .command-menu-trigger:focus-visible {
    background-color: var(--secondaryColor);
  }
}

.command-menu-trigger:focus-visible {
  outline: 2px solid var(--color-focus);
  outline-offset: 2px;
}

/* Desktop: a wide panel near the top of the screen, like other command menus */
@media (min-width: 769px) {
  .command-menu {
    align-items: flex-start;
    padding-top: 12vh;
    box-sizing: border-box;
  }

  .command-menu :deep(.modal-content) {
    width: min(40rem, 92vw);
    max-height: 70vh;
  }
}

/* Phones: GenericModal's bottom sheet, full width, a steady height so it doesn't jump while typing */
@media (max-width: 768px) {
  .command-menu :deep(.modal-content) {
    height: calc(85dvh - var(--sheet-keyboard-inset, 0px));
  }

  .command-menu :deep(.modal-footer) {
    display: none; /* the keyboard hints */
  }

  .cm-shortcut {
    display: none;
  }
}

/* header and footer text too (GenericModal only colours its body) */
.command-menu :deep(.modal-content) {
  color: var(--accentColor);
}

.command-menu :deep(.modal-header) {
  padding: 0.6rem 0.75rem 0.6rem 1rem;
}

.command-menu :deep(.modal-title-slot) {
  display: flex;
  align-items: center;
  gap: 0.6rem;
}

.command-menu :deep(.modal-body) {
  padding: 0;
}

.cm-title {
  color: var(--accentColor);
  font-size: var(--font-size-md);
  font-weight: 600;
}

kbd {
  display: inline-block;
  min-width: 1.2em;
  padding: 0.05rem 0.35rem;
  border: 1px solid color-mix(in srgb, var(--accentColor) 35%, transparent);
  border-bottom-width: 2px;
  border-radius: var(--radius-sm);
  font: inherit;
  font-size: 0.75rem;
  line-height: 1.4;
  text-align: center;
  color: var(--accentColor);
}

.cm-search {
  position: sticky;
  top: 0;
  z-index: 1;
  display: flex;
  align-items: center;
  gap: 0.6rem;
  padding: 0.5rem 1rem;
  background-color: var(--primaryColor);
  border-bottom: 1px solid var(--secondaryColor);
}

.cm-search-icon {
  flex-shrink: 0;
  opacity: 0.85;
}

.cm-input {
  flex: 1;
  min-width: 0;
  min-height: var(--tap-target-min);
  border: none;
  background: transparent;
  color: var(--accentColor);
  font: inherit;
  font-size: 1.05rem;
}

.cm-input:focus {
  outline: none;
}

.cm-input::placeholder {
  color: var(--accentColor);
  opacity: 0.6;
}

.cm-tip,
.cm-empty {
  margin: 0;
  padding: 0.6rem 1rem 0;
  font-size: var(--font-size-sm);
  opacity: 0.85;
}

.cm-example {
  font-style: italic;
}

.cm-error {
  margin: 0.6rem 1rem 0;
  padding: 0.4rem 0.6rem;
  border: 1px solid var(--color-danger);
  border-radius: var(--radius-sm);
  background: color-mix(in srgb, var(--color-danger) 20%, transparent);
  font-size: var(--font-size-sm);
}

.cm-list {
  padding: 0.25rem 0.5rem 0.75rem;
}

.cm-group-label {
  padding: 0.65rem 0.5rem 0.25rem;
  font-size: 0.75rem;
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  opacity: 0.85;
}

.cm-option {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  min-height: var(--tap-target-min);
  padding: 0.35rem 0.6rem;
  border-radius: var(--radius-md);
  border-left: 3px solid transparent;
  cursor: pointer;
  user-select: none;
}

.cm-option--active {
  background-color: var(--secondaryColor);
  border-left-color: var(--accentColor);
}

.cm-option-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  width: 1.75rem;
  height: 1.75rem;
  border-radius: var(--radius-sm);
  background-color: color-mix(in srgb, var(--accentColor) 12%, transparent);
  font-size: 0.85rem;
}

.cm-option-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.25rem 0.6rem;
}

.cm-option-label {
  min-width: 0;
  overflow-wrap: anywhere;
}

.cm-task-text {
  font-weight: 600;
}

.cm-chips {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 0.3rem;
}

.cm-chip {
  display: inline-flex;
  align-items: center;
  gap: 0.3rem;
  padding: 0.05rem 0.5rem;
  border: 1px solid color-mix(in srgb, var(--accentColor) 35%, transparent);
  border-radius: 999px;
  font-size: 0.8rem;
  white-space: nowrap;
}

.cm-enter {
  flex-shrink: 0;
}

.cm-keys {
  display: flex;
  gap: 1rem;
  margin-right: auto;
  font-size: 0.8rem;
}

.cm-keys kbd {
  margin-right: 0.2rem;
}

.cm-sr-only {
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
</style>
