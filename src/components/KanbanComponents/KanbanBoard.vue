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
        <span class="kanban-count" :data-testid="`kanban-count-${column.key}`">{{ column.cards.length }}</span>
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
      >
        <template #item="{ element: card }">
          <article
            class="kanban-card"
            :class="{ done: column.key === 'done', 'kanban-card--new': !!card.itemId && card.itemId === highlightId }"
            :style="{ borderLeftColor: card.color }"
            :data-testid="`kanban-card`"
            :data-text="card.text"
            :data-key="card.key"
            tabindex="0"
          >
            <div class="kanban-card-text">{{ card.text }}</div>
            <div v-if="card.description" class="kanban-card-description" data-testid="kanban-card-description">{{ card.description }}</div>
            <div class="kanban-card-meta">
              <span class="kanban-list" :style="{ color: card.color }">{{ card.listTitle }}</span>
              <span v-if="card.attempts" class="kanban-attempts" :title="`Missed ${card.attempts}×`" data-testid="kanban-card-attempts">↻{{ card.attempts }}</span>
              <span v-if="card.time" class="kanban-time">{{ card.time }}</span>
            </div>
            <div class="kanban-card-actions">
              <button
                v-if="backlogEnabled && card.itemId"
                type="button"
                class="kanban-move kanban-to-backlog"
                :disabled="busy"
                :aria-label="`Move '${card.text}' to the backlog`"
                title="Move to the backlog"
                data-testid="kanban-to-backlog"
                @click="$emit('move-to-backlog', card.itemId)"
              >Backlog</button>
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
          <div v-if="!column.cards.length" class="kanban-empty">Drop tasks here</div>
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
import { setComplete, touch } from '@/taskMeta.js';
import { DEFAULT_ITEM_COLOR } from '@/theme';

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

export default {
  name: 'KanbanBoard',
  components: { draggable, BaseButton },
  props: {
    lists: { type: Array, required: true }, // the day's lists (v-model:lists)
    date: { type: String, default: null },  // the day shown (for task history entries, T-012)
    backlogEnabled: { type: Boolean, default: false }, // show "Backlog" on cards (T-012)
    busy: { type: Boolean, default: false },
    addEnabled: { type: Boolean, default: false }, // "+ Add task" at the foot of each column (T-055)
    highlightId: { type: String, default: null },  // itemId of a just-added card: shown and highlighted
  },
  emits: ['update:lists', 'move-to-backlog', 'add'],
  watch: {
    highlightId(id) {
      if (id) this.$nextTick(() => this.revealCard(id));
    },
  },
  computed: {
    columns() {
      const columns = KANBAN_COLUMNS.map((c) => ({ ...c, cards: [] }));
      const byKey = Object.fromEntries(columns.map((c) => [c.key, c]));
      this.lists.forEach((list, listIndex) => {
        if (!list || list.visible === false) return;
        (list.items || []).forEach((item, itemIndex) => {
          if (!item || !String(item.textString || '').trim()) return;
          byKey[itemStatus(item)].cards.push({
            // stable across reorders (T-012); index only for items saved before ids existed
            key: item.itemId || `${listIndex}:${itemIndex}`,
            itemId: item.itemId || null,
            listIndex,
            itemIndex,
            text: item.textString,
            description: item.description || '',
            attempts: Number(item.attempts) || 0,
            color: item.color || list.color || DEFAULT_ITEM_COLOR,
            listTitle: list.title || '',
            time: [item.scheduledStartTime || item.scheduledTime, item.scheduledEndTime]
              .filter(Boolean).join(' – '),
          });
        });
      });
      return columns;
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
    onDragChange(status, event) {
      if (event.added) this.moveCard(event.added.element, status);
    },
    /** Set an item's status; `complete` follows (done <-> complete) and the lists are emitted. */
    moveCard(card, status) {
      const isCard = (item, listIndex, itemIndex) => (card.itemId
        ? !!item && item.itemId === card.itemId
        : listIndex === card.listIndex && itemIndex === card.itemIndex);
      const lists = this.lists.map((list, listIndex) => {
        if (!(list.items || []).some((item, itemIndex) => isCard(item, listIndex, itemIndex))) return list;
        return {
          ...list,
          items: (list.items || []).map((item, itemIndex) => {
            if (!isCard(item, listIndex, itemIndex)) return item;
            const next = { ...item, status };
            setComplete(next, status === 'done', { date: item.scheduledDate || this.date });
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
.kanban-card.done .kanban-card-text {
  text-decoration: line-through;
  opacity: 0.7;
}
.kanban-card-text { font-size: 0.95rem; word-break: break-word; }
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
.kanban .kanban-to-backlog { margin-right: auto; }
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
}
</style>
