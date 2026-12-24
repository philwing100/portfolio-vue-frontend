<template>
  <div class="kanban" data-testid="kanban">
    <section
      v-for="(column, columnIndex) in columns"
      :key="column.key"
      class="kanban-column"
      :data-status="column.key"
      :data-testid="`kanban-column-${column.key}`"
    >
      <h2 class="kanban-column-title">
        {{ column.title }}
        <span class="kanban-count" :data-testid="`kanban-count-${column.key}`">{{ filter ? `${column.cards.length} / ${column.total}` : column.cards.length }}</span>
      </h2>

      <draggable
        :list="column.cards"
        group="kanban"
        item-key="key"
        draggable=".kanban-card"
        class="kanban-cards"
        ghost-class="kanban-ghost"
        :delay="250"
        :delay-on-touch-only="true"
        :data-status="column.key"
        @change="(event) => onDragChange(column.key, event)"
        @start="dragging = true"
        @end="onDragEnd"
      >
        <template #item="{ element: card, index: cardIndex }">
          <article
            class="kanban-card"
            :class="{ done: column.key === 'done', 'kanban-card--new': !!card.itemId && card.itemId === highlightId }"
            :style="{ borderLeftColor: card.color }"
            :data-testid="`kanban-card`"
            :data-text="card.text"
            :data-key="card.key"
            tabindex="0"
            aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
            @keydown.alt.up.self.prevent="nudgeCard(column, cardIndex, -1)"
            @keydown.alt.down.self.prevent="nudgeCard(column, cardIndex, 1)"
            :aria-label="openable && card.itemId ? `Open '${card.text}'` : null"
            @click="onCardClick(card, $event)"
            @keydown.enter.self.prevent="openCard(card)"
            @keydown.space.self.prevent="openCard(card)"
          >
            <div class="kanban-card-head">
              <div class="kanban-card-text">{{ card.text }}</div>
              <!-- T-057: the card's less common actions (Edit, Move to backlog / today, Delete) -->
              <ContextMenu
                v-if="cardMenu(card).length"
                class="kanban-card-menu"
                :label="`Actions for '${card.text}'`"
                :items="cardMenu(card)"
                data-testid="kanban-card-menu"
                @select="(entry) => onMenuSelect(card, entry)"
              />
            </div>
            <div v-if="card.description" class="kanban-card-description" data-testid="kanban-card-description">{{ card.description }}</div>
            <div class="kanban-card-meta">
              <span class="kanban-list" :style="{ color: card.color }">{{ card.listTitle }}</span>
              <span v-if="card.attempts" class="kanban-attempts" :title="`Missed ${card.attempts}×`" data-testid="kanban-card-attempts">↻{{ card.attempts }}</span>
              <span v-if="card.time" class="kanban-time">{{ card.time }}</span>
            </div>
            <div class="kanban-card-actions">
              <button
                v-if="columnIndex > 0"
                type="button"
                class="kanban-move"
                :aria-label="`Move '${card.text}' to ${columns[columnIndex - 1].title}`"
                data-testid="kanban-move-left"
                @click="moveCard(card, columns[columnIndex - 1].key)"
              >◀</button>
              <button
                v-if="columnIndex < columns.length - 1"
                type="button"
                class="kanban-move"
                :aria-label="`Move '${card.text}' to ${columns[columnIndex + 1].title}`"
                data-testid="kanban-move-right"
                @click="moveCard(card, columns[columnIndex + 1].key)"
              >▶</button>
            </div>
          </article>
        </template>
        <template #footer>
          <div v-if="!column.cards.length" class="kanban-empty">{{ filter ? 'No matching tasks' : 'Drop tasks here' }}</div>
          <BaseButton
            v-if="addEnabled"
            variant="ghost"
            size="sm"
            class="kanban-add"
            :aria-label="`Add task to ${column.title}`"
            :data-testid="`kanban-add-${column.key}`"
            @click="$emit('add', column.key)"
          >+ Add task</BaseButton>
        </template>
      </draggable>
    </section>
  </div>
</template>

<script>
import draggable from 'vuedraggable';
import BaseButton from '@/components/GeneralComponents/BaseButton.vue';
import ContextMenu from '@/components/ContextMenu.vue';
import { setComplete, touch } from '@/taskMeta.js';
import { getTodayDate } from '@/date.js';
import { DEFAULT_ITEM_COLOR } from '@/theme';
import { rankOf, sortByRank, rankMove } from '@/boardRank.js';

export const KANBAN_COLUMNS = [
  { key: 'todo', title: 'To do' },
  { key: 'in-progress', title: 'In progress' },
  { key: 'done', title: 'Done' },
];

/**
 * An item's board column. `complete` always wins so the list and calendar views agree:
 * complete -> done; otherwise 'in-progress' if marked so, else 'todo'.
 */
export function itemStatus(item) {
  if (item.complete) return 'done';
  return item.status === 'in-progress' ? 'in-progress' : 'todo';
}

/** A card's key: the item's stable id (T-012); the position only for items saved before ids existed. */
function cardKey(item, listIndex, itemIndex) {
  return item.itemId || `${listIndex}:${itemIndex}`;
}

export default {
  name: 'KanbanBoard',
  components: { draggable, BaseButton, ContextMenu },
  props: {
    lists: { type: Array, required: true }, // the day's lists (v-model:lists)
    date: { type: String, default: null },  // the day shown (for task history entries, T-012)
    backlogEnabled: { type: Boolean, default: false }, // "Move to backlog" in the card menu (T-012, T-057)
    // T-057 card menu: "Move to today" (on another day; not recurring instances) and "Delete"
    todayEnabled: { type: Boolean, default: false },
    deletable: { type: Boolean, default: false },
    busy: { type: Boolean, default: false },
    addEnabled: { type: Boolean, default: false }, // "+ Add task" at the foot of each column (T-055)
    openable: { type: Boolean, default: false },   // a click / Enter on a card emits open(itemId) (T-056)
    highlightId: { type: String, default: null },  // itemId of a just-added card: shown and highlighted
    filter: { type: Function, default: null }, // T-059: (card) => show it?; null = show all
  },
  emits: ['update:lists', 'move-to-backlog', 'move-to-today', 'delete', 'add', 'open'],
  data() {
    return { dragging: false };
  },
  watch: {
    highlightId(id) {
      if (id) this.$nextTick(() => this.revealCard(id));
    },
  },
  computed: {
    /** The columns with all their cards (see `columns` for what is shown). */
    allColumns() {
      const columns = KANBAN_COLUMNS.map((c) => ({ ...c, cards: [] }));
      const byKey = Object.fromEntries(columns.map((c) => [c.key, c]));
      this.lists.forEach((list, listIndex) => {
        if (!list || list.visible === false) return;
        (list.items || []).forEach((item, itemIndex) => {
          if (!item || !String(item.textString || '').trim()) return;
          byKey[itemStatus(item)].cards.push({
            // stable across reorders (T-012); index only for items saved before ids existed
            key: cardKey(item, listIndex, itemIndex),
            itemId: item.itemId || null,
            rank: rankOf(item), // T-058
            listIndex,
            itemIndex,
            text: item.textString,
            description: item.description || '',
            attempts: Number(item.attempts) || 0,
            color: item.color || list.color || DEFAULT_ITEM_COLOR,
            listTitle: list.title || '',
            recurring: !!item.recurringTaskId,
            done: !!item.complete, // for the filters (T-059)
            time: [item.scheduledStartTime || item.scheduledTime, item.scheduledEndTime]
              .filter(Boolean).join(' – '),
          });
        });
      });
      // T-058: by boardRank, then the unranked cards in list/item order
      columns.forEach((column) => { column.cards = sortByRank(column.cards); });
      return columns;
    },
    /** The columns as shown: `cards` = the cards `filter` keeps (T-059), `total` = all of them. */
    columns() {
      return this.allColumns.map((column) => ({
        ...column,
        total: column.cards.length,
        cards: this.filter ? column.cards.filter(this.filter) : column.cards,
      }));
    },
  },
  methods: {
    /** Scroll the board (sideways on phones) and the card's column so the card is in view. */
    revealCard(itemId) {
      const card = this.$el.querySelector(`[data-testid="kanban-card"][data-key="${CSS.escape(itemId)}"]`);
      if (!card) return;
      const column = card.closest('.kanban-column');
      const cards = card.closest('.kanban-cards');
      if (column && this.$el.scrollWidth > this.$el.clientWidth) {
        this.$el.scrollTo({ left: column.offsetLeft - column.parentElement.offsetLeft - 12 });
      }
      if (cards) {
        const top = card.offsetTop - cards.offsetTop;
        if (top < cards.scrollTop || top + card.offsetHeight > cards.scrollTop + cards.clientHeight) {
          cards.scrollTop = Math.max(0, top - 8);
        }
      }
    },
    /** The card's "⋯" menu entries (T-057); none for an item without an id (saved before ids existed). */
    cardMenu(card) {
      if (!card.itemId) return [];
      const entries = [];
      if (this.openable) entries.push({ action: 'edit', label: 'Edit', testid: 'kanban-menu-edit' });
      if (this.backlogEnabled) entries.push({ action: 'backlog', label: 'Move to backlog', testid: 'kanban-menu-backlog' });
      if (this.todayEnabled && this.date && this.date !== getTodayDate() && !card.recurring) {
        entries.push({ action: 'today', label: 'Move to today', testid: 'kanban-menu-today' });
      }
      if (this.deletable) entries.push({ action: 'delete', label: 'Delete', testid: 'kanban-menu-delete', danger: true });
      return entries;
    },
    onMenuSelect(card, entry) {
      if (entry.action === 'edit') this.openCard(card);
      else if (entry.action === 'backlog') this.$emit('move-to-backlog', card.itemId);
      else if (entry.action === 'today') this.$emit('move-to-today', card.itemId);
      else if (entry.action === 'delete') this.$emit('delete', card.itemId);
    },
    /** A click on the card body (not its buttons, not the end of a drag) opens the task. */
    onCardClick(card, event) {
      if (this.dragging || (event.target.closest && event.target.closest('button, a, input, select, textarea, .context-menu-wrapper'))) return;
      this.openCard(card);
    },
    openCard(card) {
      if (this.openable && card.itemId && !this.dragging) this.$emit('open', card.itemId);
    },
    onDragEnd() {
      // a touch drag can end in a click on the card: ignore it
      setTimeout(() => { this.dragging = false; }, 50);
    },
    onDragChange(status, event) {
      // T-058: a drop within the column (moved) or from another one (added) ranks the card at its
      // drop position; vuedraggable has already put it there in `column.cards`
      const change = event.added || event.moved;
      if (!change) return;
      const column = this.columns.find((c) => c.key === status);
      const card = change.element;
      this.placeCard(card, status, column.cards.filter((c) => c.key !== card.key), change.newIndex);
    },
    /** Alt+Up / Alt+Down on a focused card: move it one place up or down its column (T-058). */
    nudgeCard(column, index, delta) {
      const card = column.cards[index];
      const target = index + delta;
      if (!card || target < 0 || target >= column.cards.length) return;
      this.placeCard(card, column.key, column.cards.filter((c) => c.key !== card.key), target);
      this.$nextTick(() => {
        const el = this.$el.querySelector(`[data-testid="kanban-card"][data-key="${CSS.escape(card.key)}"]`);
        if (el) el.focus();
      });
    },
    /**
     * Put `card` in column `status` at `index` of `neighbours` (the cards that column shows, without
     * the card): it gets a rank between its new neighbours (T-058, `rankMove`).
     */
    placeCard(card, status, neighbours, index) {
      this.moveCard(card, status, rankMove(neighbours, card.key, index));
    },
    /**
     * Set an item's status; `complete` follows (done <-> complete) and the lists are emitted.
     * `ranks` (T-058): new `boardRank`s by card key (the moved card, or a renumbered column).
     * The arrow buttons keep the card's rank, so it lands where that rank puts it.
     */
    moveCard(card, status, ranks = {}) {
      const changes = (item, listIndex, itemIndex) => !!item
        && (cardKey(item, listIndex, itemIndex) === card.key || cardKey(item, listIndex, itemIndex) in ranks);
      const lists = this.lists.map((list, listIndex) => {
        if (!(list.items || []).some((item, itemIndex) => changes(item, listIndex, itemIndex))) return list;
        return {
          ...list,
          items: (list.items || []).map((item, itemIndex) => {
            if (!changes(item, listIndex, itemIndex)) return item;
            const key = cardKey(item, listIndex, itemIndex);
            const next = { ...item };
            if (key in ranks) next.boardRank = ranks[key];
            if (key !== card.key) return next; // renumbered only
            if (itemStatus(item) !== status) {
              next.status = status;
              setComplete(next, status === 'done', { date: item.scheduledDate || this.date });
            }
            return touch(next);
          }),
        };
      });
      this.$emit('update:lists', lists);
    },
  },
};
</script>

<style scoped>
.kanban {
  flex: 1;
  align-self: stretch;
  min-width: 0;
  max-width: 100%;
  height: 100%;
  display: grid;
  grid-template-columns: repeat(3, minmax(14rem, 1fr));
  gap: 0.75rem;
  padding: 0.75rem;
  box-sizing: border-box;
  overflow-x: auto;
  background-color: var(--primaryColor);
  color: var(--accentColor);
}
.kanban-column {
  display: flex;
  flex-direction: column;
  min-height: 0;
  border: 1px solid var(--secondaryColor);
  border-radius: 0.6rem;
  padding: 0.5rem;
}
.kanban-column-title {
  display: flex;
  justify-content: space-between;
  margin: 0 0 0.5rem;
  font-size: 0.85rem;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  opacity: 0.85;
}
.kanban-count { opacity: 0.7; }
.kanban-cards {
  flex: 1;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  min-height: 4rem;
}
.kanban-card {
  background-color: var(--secondaryColor);
  border-left: 4px solid transparent;
  border-radius: 0.45rem;
  padding: 0.5rem 0.6rem;
  cursor: grab;
  user-select: none;
}
.kanban-card:focus-visible {
  outline: 0.125rem solid var(--color-focus);
  outline-offset: 0.125rem;
}
.kanban-card.done .kanban-card-text {
  text-decoration: line-through;
  opacity: 0.7;
}
.kanban-card-head {
  display: flex;
  align-items: flex-start;
  gap: 0.25rem;
}
.kanban-card-text { flex: 1; min-width: 0; font-size: 0.95rem; word-break: break-word; }
/* T-057: the card's "⋯" menu, top right */
.kanban-card-menu { flex-shrink: 0; margin: -0.2rem -0.3rem 0 0; }
.kanban-card-menu :deep(.context-default-trigger) {
  min-width: 2rem;
  min-height: 1.75rem;
  background: transparent;
  font-size: 1rem;
  line-height: 1;
  opacity: 0.85;
}
.kanban-card-menu :deep(.context-default-trigger:hover),
.kanban-card-menu :deep(.context-default-trigger[aria-expanded="true"]) {
  background-color: var(--primaryColor);
  opacity: 1;
}
.kanban-card-menu :deep(.context-default-trigger:focus-visible) {
  outline: 0.125rem solid var(--color-focus);
  outline-offset: 0;
  opacity: 1;
}
.kanban-card-menu :deep(.context-menu) {
  min-width: 10rem;
  cursor: default;
  background: var(--primaryColor);
  border: 1px solid var(--secondaryColor);
  border-radius: var(--radius-md);
  box-shadow: 0 0.5rem 1.25rem rgba(0, 0, 0, 0.45);
}
.kanban-card-menu :deep(.context-item:hover),
.kanban-card-menu :deep(.context-item:focus-visible) { background: var(--secondaryColor); }
.kanban-card-menu :deep(.context-item) { white-space: nowrap; }
.kanban-card-description {
  margin-top: 0.2rem;
  font-size: 0.78rem;
  opacity: 0.8;
  white-space: pre-line;
  word-break: break-word;
  display: -webkit-box;
  -webkit-line-clamp: 3;
  line-clamp: 3;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.kanban-attempts { opacity: 0.85; white-space: nowrap; }
.kanban-card-meta {
  display: flex;
  justify-content: space-between;
  gap: 0.5rem;
  margin-top: 0.25rem;
  font-size: 0.72rem;
  opacity: 0.85;
}
.kanban-card-actions {
  display: flex;
  justify-content: flex-end;
  gap: 0.25rem;
  margin-top: 0.25rem;
}
.kanban .kanban-move {
  background: transparent;
  color: var(--accentColor);
  border: 1px solid var(--primaryColor);
  border-radius: 0.3rem;
  padding: 0.1rem 0.45rem;
  min-width: 2rem;
  min-height: 1.75rem;
  cursor: pointer;
  font-size: 0.75rem;
}
.kanban .kanban-move:hover:not(:disabled) { background-color: var(--primaryColor); }
.kanban .kanban-move:disabled { opacity: 0.5; cursor: default; }
.kanban-ghost { opacity: 0.4; }
.kanban .kanban-add {
  width: 100%;
  justify-content: flex-start;
  opacity: 0.85;
}
.kanban .kanban-add:hover:not(:disabled) { opacity: 1; }
/* a just-added card (T-055) */
.kanban-card--new { animation: kanban-card-new 2s ease-out; }
@keyframes kanban-card-new {
  0%, 40% { box-shadow: 0 0 0 0.15rem var(--accentColor); }
  100% { box-shadow: 0 0 0 0 transparent; }
}
@media (prefers-reduced-motion: reduce) {
  .kanban-card--new { animation: none; outline: 0.15rem solid var(--accentColor); }
}
.kanban-empty {
  font-size: 0.8rem;
  opacity: 0.6;
  text-align: center;
  padding: 1rem 0;
}

@media (max-width: 768px) {
  /* one column at a time: a sideways swipe snaps to the next column (the next one peeks in).
     Touch drag starts after a short press (delay-on-touch-only) so a swipe still scrolls; the
     arrow buttons move a card without dragging. (T-026) */
  .kanban {
    grid-template-columns: repeat(3, 80vw);
    scroll-snap-type: x mandatory;
    scroll-padding: 0 0.75rem;
    overscroll-behavior-x: contain;
  }
  .kanban-column {
    scroll-snap-align: start;
    scroll-snap-stop: always;
  }
  .kanban-card-meta { font-size: 0.75rem; }
  .kanban .kanban-move {
    min-width: 2.75rem;
    min-height: 2.5rem;
    font-size: 0.9rem;
  }
  .kanban-card-menu :deep(.context-default-trigger) {
    min-width: 2.75rem;
    min-height: 2.5rem;
    font-size: 1.15rem;
  }
  .kanban-card-menu :deep(.context-item) {
    min-height: var(--tap-target-min);
    font-size: 0.95rem;
  }
}
</style>
