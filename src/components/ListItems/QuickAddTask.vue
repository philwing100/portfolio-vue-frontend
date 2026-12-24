<template>
  <!-- T-050: quick-add field for the day list. Enter adds the task and keeps the field ready for
       the next one; Escape clears it. T-051: times/durations in the text show as chips first. -->
  <form class="quick-add" data-testid="quick-add" @submit.prevent="submit">
    <div class="quick-add-row">
      <div class="quick-add-field" :class="{ focused }">
        <font-awesome-icon icon="plus" class="quick-add-icon" aria-hidden="true" />
        <input
          ref="input"
          v-model="text"
          type="text"
          class="quick-add-input"
          placeholder="Add a task"
          aria-label="New task"
          :aria-describedby="hintId"
          maxlength="500"
          enterkeyhint="enter"
          autocomplete="off"
          spellcheck="false"
          data-testid="quick-add-input"
          @focus="focused = true"
          @blur="focused = false"
          @keydown.esc.stop.prevent="cancel"
        />
        <kbd v-if="shortcut && !focused && !text" class="quick-add-kbd" aria-hidden="true" title="Press N to add a task">N</kbd>
      </div>
      <BaseButton variant="primary" type="submit" class="quick-add-submit" data-testid="quick-add-submit">Add Task</BaseButton>
    </div>

    <div :id="hintId" class="quick-add-hint" :class="{ visible: focused || preview.chips.length }">
      <template v-if="preview.chips.length">
        <span
          v-for="chip in preview.chips"
          :key="chip.kind"
          class="quick-add-chip"
          data-testid="quick-add-chip"
        ><font-awesome-icon :icon="chip.kind === 'duration' ? 'hourglass-half' : 'clock'" aria-hidden="true" />{{ chip.label }}</span>
        <button type="button" class="quick-add-plain" data-testid="quick-add-plain" @mousedown.prevent @click="keepAsText">Keep as text</button>
      </template>
      <span v-else class="quick-add-keys">Enter to add · try “Gym 6pm 45m”</span>
    </div>

    <p class="visually-hidden" role="status" aria-live="polite" data-testid="quick-add-status">{{ announcement }}</p>
  </form>
</template>

<script>
import BaseButton from '../GeneralComponents/BaseButton.vue';
import { parseQuickAdd } from '../../quickAddParse.js';

let quickAddCount = 0;

export default {
  name: 'QuickAddTask',
  components: { BaseButton },
  props: {
    // show the "N" shortcut hint (the parent owns the key handler)
    shortcut: { type: Boolean, default: false },
  },
  emits: ['add'],
  data() {
    return {
      text: '',
      plain: false, // "Keep as text": no time parsing for this entry
      focused: false,
      announcement: '',
      hintId: `quick-add-hint-${++quickAddCount}`,
    };
  },
  computed: {
    preview() {
      if (this.plain) return { text: this.text.trim(), startTime: null, endTime: null, minutes: null, chips: [] };
      return parseQuickAdd(this.text);
    },
  },
  watch: {
    text(value) {
      if (!value) this.plain = false;
    },
  },
  methods: {
    focus() {
      const el = this.$refs.input;
      if (el) el.focus();
    },
    submit() {
      const raw = this.text.trim();
      if (!raw) {
        this.focus(); // the button doubles as "start adding"
        return;
      }
      const task = { ...this.preview };
      delete task.chips;
      this.$emit('add', task);
      this.announcement = `Added "${task.text}"`;
      this.text = '';
      this.plain = false;
      this.focus();
    },
    cancel() {
      this.text = '';
      this.plain = false;
      if (this.$refs.input) this.$refs.input.blur();
    },
    keepAsText() {
      this.plain = true;
      this.focus();
    },
  },
};
</script>

<style scoped>
.quick-add {
  position: sticky;
  bottom: 0;
  z-index: 3;
  padding: var(--space-2) 0 var(--space-1);
  background: var(--primaryColor);
}

.quick-add-row {
  display: flex;
  align-items: stretch;
  gap: var(--space-2);
  min-width: 0;
}

.quick-add-field {
  position: relative;
  display: flex;
  align-items: center;
  flex: 1;
  min-width: 0;
  border: 1px solid var(--secondaryColor);
  border-radius: var(--radius-md);
  background: var(--secondaryColor);
  transition: border-color 0.15s ease, box-shadow 0.15s ease;
}

.quick-add-field.focused {
  border-color: var(--color-focus);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--color-focus) 35%, transparent);
}

.quick-add-icon {
  margin-left: var(--space-3);
  font-size: 0.8rem;
  opacity: 0.6;
  color: var(--accentColor);
  flex-shrink: 0;
}

.quick-add-input {
  flex: 1;
  min-width: 0;
  padding: var(--space-2) var(--space-2);
  border: none;
  background: transparent;
  color: var(--accentColor);
  font: inherit;
  font-size: var(--font-size-md);
}

.quick-add-input::placeholder {
  color: var(--accentColor);
  opacity: 0.55;
}

.quick-add-input:focus {
  outline: none;
}

.quick-add-kbd {
  margin-right: var(--space-2);
  padding: 0 0.4rem;
  border: 1px solid color-mix(in srgb, var(--accentColor) 35%, transparent);
  border-radius: var(--radius-sm);
  font: inherit;
  font-size: 0.7rem;
  line-height: 1.4;
  color: var(--accentColor);
  opacity: 0.6;
}

.quick-add-submit {
  flex-shrink: 0;
}

.quick-add-hint {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-1) var(--space-2);
  min-height: 1.4rem;
  padding-top: var(--space-1);
  font-size: var(--font-size-sm);
  color: var(--accentColor);
  opacity: 0;
  transform: translateY(-2px);
  transition: opacity 0.15s ease, transform 0.15s ease;
}

.quick-add-hint.visible {
  opacity: 1;
  transform: none;
}

.quick-add-keys {
  opacity: 0.6;
}

.quick-add-chip {
  display: inline-flex;
  align-items: center;
  gap: 0.3rem;
  padding: 0.05rem 0.5rem;
  border-radius: 999px;
  background: color-mix(in srgb, var(--color-focus) 22%, transparent);
  border: 1px solid color-mix(in srgb, var(--color-focus) 50%, transparent);
  animation: quick-add-pop 0.15s ease-out;
}

.quick-add-plain {
  padding: 0;
  border: none;
  background: none;
  color: var(--accentColor);
  font: inherit;
  text-decoration: underline;
  opacity: 0.7;
  cursor: pointer;
}

.quick-add-plain:hover,
.quick-add-plain:focus-visible {
  opacity: 1;
}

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

@keyframes quick-add-pop {
  from { opacity: 0; transform: scale(0.9); }
  to { opacity: 1; transform: none; }
}

/* phones (the app's 768 px breakpoint) and touch screens: full tap targets, and 16 px text so
   iOS doesn't zoom into the field */
@media (max-width: 768px), (pointer: coarse) {
  .quick-add-submit {
    min-height: var(--tap-target-min);
  }
  .quick-add-input {
    box-sizing: border-box;
    min-height: var(--tap-target-min);
    font-size: 16px;
  }
  .quick-add-plain {
    min-height: var(--tap-target-min);
  }
  .quick-add-kbd {
    display: none;
  }
}

@media (prefers-reduced-motion: reduce) {
  .quick-add-field,
  .quick-add-hint {
    transition: none;
  }
  .quick-add-chip {
    animation: none;
  }
}
</style>
