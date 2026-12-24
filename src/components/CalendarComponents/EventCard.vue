<template>
  <!-- T-052: Enter in the title saves, Ctrl/Cmd+Enter in the description saves, Escape cancels -->
  <div
    class="event-card"
    :style="cardPositionStyle"
    data-testid="event-card"
    @keydown.esc="onEscape"
  >
    <div class="event-card-header">
      <TextField
        ref="titleInput"
        v-model="localEvent.textString"
        placeholder="Add title"
        aria-label="Task title"
        class="event-title"
        :class="{ invalid: !!titleError }"
        data-testid="event-title"
        @keydown.enter.prevent="saveEvent"
      />
      <BaseButton variant="ghost" class="close-btn" aria-label="Close" @click="$emit('close')">
        <font-awesome-icon icon="xmark" aria-hidden="true" />
      </BaseButton>
    </div>
    <p v-if="titleError" class="event-title-error" role="alert" data-testid="event-title-error">{{ titleError }}</p>
    <div class="event-card-body">
      <div class="event-time-row">
        <div class="time-input-group">
          <label class="time-label">Start</label>
          <TimeInput
            v-model="localEvent.scheduledTime"
            :maxTime="localEvent.endingTime"
          />
        </div>
        <span class="time-separator">–</span>
        <div class="time-input-group">
          <label class="time-label">End</label>
          <TimeInput
            v-model="localEvent.endingTime"
            :minTime="localEvent.scheduledTime"
          />
        </div>
      </div>
      <label class="event-description">
        <span class="time-label">Description</span>
        <textarea
          v-model="localEvent.description"
          class="event-description-input"
          rows="2"
          maxlength="4000"
          placeholder="Notes, links, steps…"
          data-testid="event-description"
          @keydown.enter.ctrl.prevent="saveEvent"
          @keydown.enter.meta.prevent="saveEvent"
        ></textarea>
      </label>
      <div v-if="localEvent.attempts" class="event-meta" data-testid="event-attempts">Missed {{ localEvent.attempts }}×</div>
    </div>
    <div class="event-card-footer">
      <BaseButton variant="secondary" class="more-btn" aria-label="List settings" @click="toggleDrawer">
        <font-awesome-icon icon="gear" aria-hidden="true" />
      </BaseButton>
      <BaseButton variant="primary" class="save-btn" @click="saveEvent">Save</BaseButton>
    </div>
    <Drawer
      v-if="drawerOpen"
      :event="localEvent"
      :listTitle="list ? list.title : ''"
      :color="list && list.color ? list.color : localEvent.color"
      @close="drawerOpen = false"
      @update-list-color="handleDrawerListColor"
    />
  </div>
</template>

<script>
import TextField from '../GeneralComponents/TextField.vue';
import TimeInput from '../ListItems/TimeInput.vue';
import BaseButton from '../GeneralComponents/BaseButton.vue';
import Drawer from './Drawer.vue';
import { DEFAULT_ITEM_COLOR } from '@/theme';

export default {
  name: 'EventCard',
  components: {
    TextField,
    TimeInput,
    BaseButton,
    Drawer,
  },
  props: {
    event: {
      type: Object,
      default: () => ({
        textString: '',
        scheduledTime: '',
        endingTime: '',
        color: DEFAULT_ITEM_COLOR,
      }),
    },
    // the list the task belongs to (title/colour for the settings drawer)
    list: {
      type: Object,
      default: () => null,
    },
    // T-052: a task being created (not yet in a list): it needs a title before it's saved
    isNew: {
      type: Boolean,
      default: false,
    },
    eventPosition: {
      type: Object,
      // top/left are numeric pixel values relative to the calendar content
      default: () => ({ top: 200, left: 200 }),
    },
  },
  data() {
    return {
      localEvent: { ...this.event },
      drawerOpen: false,
      titleError: '',
    };
  },
  computed: {
    cardPositionStyle() {
      const shift = 32;
      let top = this.eventPosition.top - shift;
      if (top < 0) top = 0;
      return {
        position: 'absolute',
        left: `${this.eventPosition.left}px`,
        top: `${top}px`,
        zIndex: 2000,
      };
    },
    
  },
  emits: ['close', 'save', 'update-list-color'],
  watch: {
    'localEvent.textString'(value) {
      if (this.titleError && String(value || '').trim()) this.titleError = '';
    },
    event: {
      handler(newVal) {
        this.localEvent = { ...newVal };
      },
      deep: true,
    },
  },
  mounted() {
    this.$nextTick(() => this.focusTitle());
  },
  methods: {
    titleInputEl() {
      const field = this.$refs.titleInput;
      return field && field.$el ? field.$el.querySelector('input') : null;
    },
    focusTitle() {
      const input = this.titleInputEl();
      if (input) input.focus();
    },
    onEscape(event) {
      if (this.drawerOpen) return; // the settings drawer (a dialog) closes itself first
      event.preventDefault();
      event.stopPropagation(); // the toasts and the sidebar don't also react
      this.$emit('close');
    },
    saveEvent() {
      if (this.isNew && !String(this.localEvent.textString || '').trim()) {
        this.titleError = 'Add a title';
        this.focusTitle();
        return;
      }
      this.$emit('save', { ...this.localEvent, textString: String(this.localEvent.textString || '').trim() });
    },
    toggleDrawer() {
      this.drawerOpen = !this.drawerOpen;
    },
    handleDrawerListColor(color) {
      this.$emit('update-list-color', color);
    },
    
  },
};
</script>

<style scoped>
.event-card {
  /* T-052: fits a phone-width calendar (DailyCalendar positions it with the same width) */
  box-sizing: border-box;
  width: min(360px, calc(100% - 1rem));
  background: var(--primaryColor);
  border-radius: 0.75rem;
  box-shadow: 0 4px 24px rgba(0,0,0,0.15);
  padding: 1.25rem 1.5rem 1rem 1.5rem;
  display: flex;
  flex-direction: column;
  gap: 1rem;
  transform-origin: top center;
  animation: event-card-in 0.14s ease-out;
}

@keyframes event-card-in {
  from { opacity: 0; transform: translateY(4px) scale(0.98); }
  to { opacity: 1; transform: none; }
}

@media (prefers-reduced-motion: reduce) {
  .event-card { animation: none; }
}

@media (max-width: 480px) {
  .event-card { padding: var(--space-4); }
}

.event-title.invalid :deep(.text-input) {
  border-color: var(--color-error-text);
}

.event-title-error {
  margin: -0.5rem 0 0;
  font-size: var(--font-size-sm);
  color: var(--color-error-text);
}

.event-card-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
}

.event-title {
  flex: 1;
  font-size: 1.1rem;
  font-weight: 600;
}

.event-card-header .close-btn {
  width: 2.5rem;
  height: 2.5rem;
  min-height: 2.5rem;
  padding: 0;
  border-radius: 50%;
  font-size: 1.1rem;
  flex-shrink: 0;
}

.event-card-body {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.event-time-row {
  display: flex;
  align-items: end;
  gap: 0.5rem;
}

.time-input-group {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
}

.time-label {
  font-size: 0.875rem;
  color: var(--accentColor);
  font-weight: 500;
}

.time-separator {
  font-size: 1.25rem;
  color: var(--accentColor);
  margin-bottom: 0.25rem;
}



.event-description {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
}
.event-description-input {
  width: 100%;
  box-sizing: border-box;
  resize: vertical;
  padding: 0.4rem 0.5rem;
  border-radius: 0.25rem;
  border: 1px solid var(--secondaryColor);
  background: var(--secondaryColor);
  color: var(--accentColor);
  font: inherit;
  font-size: 0.9rem;
}
.event-description-input:focus { outline: none; border-color: var(--accentColor); }
.event-meta {
  font-size: 0.8rem;
  color: var(--accentColor);
  opacity: 0.75;
}

.event-card-footer {
  display: flex;
  justify-content: space-between;
  gap: 0.5rem;
  margin-top: 1rem;
}


</style>