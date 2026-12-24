<template>
  <div
    class="board-filters"
    :class="{ 'search-open': searchOpen }"
    role="search"
    aria-label="Filter tasks"
    data-testid="board-filters"
  >
    <!-- phones: the field is behind this button so the bar stays one row -->
    <button
      type="button"
      class="filter-search-toggle"
      :class="{ on: !!modelValue.search.trim() }"
      :aria-expanded="String(searchOpen)"
      aria-controls="board-filter-search"
      aria-label="Search"
      title="Search"
      data-testid="filter-search-toggle"
      @click="toggleSearch"
    ><font-awesome-icon icon="magnifying-glass" /></button>
    <input
      id="board-filter-search"
      ref="search"
      type="search"
      class="filter-search"
      aria-label="Search tasks"
      placeholder="Search tasks"
      title="Search tasks (press / to jump here)"
      maxlength="200"
      :value="modelValue.search"
      data-testid="filter-search"
      @input="set({ search: $event.target.value })"
    />
    <div v-if="view === 'board'" class="filter-list" role="group" aria-label="Filter by list" data-testid="filter-list">
      <Dropdown
        :modelValue="modelValue.list"
        :options="listOptions"
        labelKey="label"
        valueKey="value"
        @update:modelValue="(list) => set({ list })"
      />
    </div>
    <div class="filter-chips" data-testid="filter-chips">
      <button
        v-for="chip in chips"
        :key="chip.key"
        type="button"
        class="filter-chip"
        :class="{ on: modelValue[chip.key] }"
        :aria-pressed="String(!!modelValue[chip.key])"
        :data-testid="`filter-chip-${chip.key}`"
        @click="set({ [chip.key]: !modelValue[chip.key] })"
      >{{ chip.label }}</button>
      <span class="filter-count" role="status" data-testid="filter-count">{{ active ? countText(shown, total) : '' }}</span>
      <BaseButton v-if="active" variant="ghost" size="sm" class="filter-clear" data-testid="filter-clear" @click="clear">Clear</BaseButton>
    </div>
  </div>
</template>

<script>
// Board search and quick filters (T-059). The state lives in Board.vue (v-model, kept in
// sessionStorage by src/boardFilters.js); this is the bar.
import Dropdown from '@/components/GeneralComponents/Dropdown.vue';
import BaseButton from '@/components/GeneralComponents/BaseButton.vue';
import { emptyFilters, isFiltering, countText } from '@/boardFilters.js';

const CHIPS = [
  { key: 'hasNotes', label: 'Has notes' },
  { key: 'missed', label: 'Missed before' },
  { key: 'hideDone', label: 'Hide done', boardOnly: true },
];

/** Is focus somewhere typing goes (so "/" is a character there, not the shortcut)? */
function isTextField(el) {
  if (!el || !el.tagName) return false;
  if (el.isContentEditable) return true;
  const tag = el.tagName.toLowerCase();
  if (tag === 'textarea' || tag === 'select') return true;
  if (tag !== 'input') return false;
  return !['button', 'checkbox', 'radio', 'submit', 'reset', 'range', 'color', 'file'].includes((el.type || '').toLowerCase());
}

export default {
  name: 'BoardFilterBar',
  components: { Dropdown, BaseButton },
  props: {
    modelValue: { type: Object, required: true }, // { search, hasNotes, missed, hideDone, list }
    view: { type: String, default: 'board' },     // 'board' | 'backlog' (list + Hide done are Board-only)
    lists: { type: Array, default: () => [] },     // the day's list titles
    shown: { type: Number, default: 0 },           // matching tasks
    total: { type: Number, default: 0 },           // all tasks of the view
  },
  emits: ['update:modelValue'],
  data() {
    return { searchOpen: !!this.modelValue.search.trim() };
  },
  computed: {
    chips() {
      return CHIPS.filter((c) => !c.boardOnly || this.view === 'board');
    },
    active() {
      return isFiltering(this.modelValue, this.view);
    },
    listOptions() {
      const titles = [...this.lists];
      // a list picked on another day stays selectable (and shown) here
      if (this.modelValue.list && !titles.includes(this.modelValue.list)) titles.push(this.modelValue.list);
      return [{ label: 'All lists', value: '' }, ...titles.map((t) => ({ label: t, value: t }))];
    },
  },
  methods: {
    countText,
    set(patch) {
      this.$emit('update:modelValue', { ...this.modelValue, ...patch });
    },
    clear() {
      this.$emit('update:modelValue', emptyFilters());
    },
    toggleSearch() {
      this.searchOpen = !this.searchOpen;
      if (this.searchOpen) this.$nextTick(() => this.$refs.search && this.$refs.search.focus());
    },
    focusSearch() {
      this.searchOpen = true;
      this.$nextTick(() => this.$refs.search && this.$refs.search.focus());
    },
    /** "/" focuses the search box when focus isn't in a text field (and no dialog is open). */
    onKeydown(event) {
      if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey || event.defaultPrevented) return;
      if (isTextField(event.target) || document.querySelector('[aria-modal="true"]')) return;
      event.preventDefault();
      this.focusSearch();
    },
  },
  mounted() {
    document.addEventListener('keydown', this.onKeydown);
  },
  beforeUnmount() {
    document.removeEventListener('keydown', this.onKeydown);
  },
};
</script>

<style scoped>
.board-filters {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.5rem 0.75rem 0;
  background-color: var(--primaryColor);
  color: var(--accentColor);
  min-width: 0;
}
.filter-search-toggle { display: none; }
.filter-search {
  flex: 0 1 16rem;
  min-width: 8rem;
  box-sizing: border-box;
  min-height: 2.25rem;
  padding: 0.35rem 0.6rem;
  border-radius: var(--radius-md);
  border: 1px solid var(--secondaryColor);
  background-color: var(--secondaryColor);
  color: var(--accentColor);
  font: inherit;
  font-size: var(--font-size-sm);
}
.filter-search:focus-visible { outline: 2px solid var(--color-focus); outline-offset: 1px; }
.filter-list :deep(.dropdown-button) {
  min-height: 2.25rem;
  max-width: 12rem;
  padding: 0.35rem 0.75rem;
  gap: 0.5rem;
  overflow: hidden;
  white-space: nowrap;
}
.filter-chips {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.4rem;
}
.filter-chip {
  min-height: 2.25rem;
  padding: 0.3rem 0.8rem;
  border-radius: 999px;
  border: 1px solid var(--secondaryColor);
  background: transparent;
  color: var(--accentColor);
  font: inherit;
  font-size: var(--font-size-sm);
  white-space: nowrap;
  cursor: pointer;
}
.filter-chip:hover { background-color: var(--secondaryColor); }
.filter-chip.on {
  background-color: var(--accentColor);
  border-color: var(--accentColor);
  color: var(--primaryColor);
}
.filter-chip:focus-visible,
.filter-search-toggle:focus-visible { outline: 2px solid var(--color-focus); outline-offset: 2px; }
.filter-count {
  margin-left: auto;
  font-size: var(--font-size-sm);
  opacity: 0.85;
  white-space: nowrap;
}
.filter-clear { white-space: nowrap; }

@media (max-width: 768px) {
  /* one row: search button, list, then the chips scroll sideways inside their own row */
  .board-filters { padding: 0.4rem 0.5rem 0; gap: 0.4rem; }
  .filter-search-toggle {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    width: var(--tap-target-min);
    height: var(--tap-target-min);
    border-radius: 999px;
    border: 1px solid var(--secondaryColor);
    background: transparent;
    color: var(--accentColor);
    cursor: pointer;
  }
  .filter-search-toggle.on,
  .search-open .filter-search-toggle { background-color: var(--secondaryColor); }
  .filter-search { display: none; }
  .search-open .filter-search {
    display: block;
    flex: 1 1 50%;
    min-width: 0;
    min-height: var(--tap-target-min);
    font-size: 1rem; /* 16 px: no zoom on focus in iOS Safari */
  }
  .search-open .filter-list { display: none; }
  .filter-list { flex-shrink: 0; }
  .filter-list :deep(.dropdown-button) { min-width: 0; max-width: 8.5rem; min-height: var(--tap-target-min); }
  .filter-list :deep(.dropdown-menu) { max-width: 80vw; }
  .filter-list :deep(.dropdown-item) { overflow-wrap: anywhere; }
  .filter-chips {
    flex-wrap: nowrap;
    overflow-x: auto;
    overscroll-behavior-x: contain;
    scrollbar-width: none;
  }
  .filter-chip { min-height: var(--tap-target-min); flex-shrink: 0; }
  .filter-count { margin-left: 0.25rem; }
  .filter-clear { flex-shrink: 0; }
}
</style>
