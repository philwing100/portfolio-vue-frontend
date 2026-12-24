<template>
  <div class="pretty-button-container">
    <!-- T-041: a named checkbox. No @keyup.enter: the native button already turns Enter/Space
         into a click, and a second toggle on keyup undid it. -->
    <button 
      type="button"
      class="pretty-button" 
      role="checkbox"
      :aria-checked="checked ? 'true' : 'false'"
      :aria-label="label"
      @mouseenter="hoverButton" 
      @mouseleave="resetButton" 
      @click="toggleCheck" 
    >
      <span class="button-label" aria-hidden="true">{{ buttonLabel }}</span>
    </button>
  </div>
</template>

<script>
export default {
  name: 'CheckBoxOneWay',
  props: {
    checked: {
      type: Boolean,
      default: false,
    },
    // accessible name, e.g. "Done: Write report"
    label: {
      type: String,
      default: 'Done',
    },
  },
  data() {
    return {
      isHovering: false,
    };
  },
  computed: {
    buttonLabel() {
      // Show a checkmark when checked or while hovering
      return (this.checked || this.isHovering) ? '✓' : '';
    }
  },
  methods: {
    emitButtonChange(newValue) {
      // Emit the desired checked state to the parent
      this.$emit('checkbox-toggled', newValue);
    },
    hoverButton() {
      // Temporarily show the checkmark on hover
      this.isHovering = true;
    },
    resetButton() {
      // Reset the button to its actual checked state after hover
      this.isHovering = false;
    },
    toggleCheck() {
      // Permanently check or uncheck the button on click
      const newValue = !this.checked;
      this.isHovering = false;
      this.emitButtonChange(newValue);
    }
  }
};
</script>

<style scoped>
.pretty-button-container {
  display: inline-block;
  padding-left: 0.1875rem;
  margin-bottom: 0.125rem;
}

.pretty-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 1.5625rem;
  height: 1.5625rem;
  background-color: var(--secondaryColor);
  border: 0.125rem solid var(--primaryColor);
  border-radius: 0.3125rem;
  cursor: pointer;
  user-select: none;
  transition: background-color 0.3s, border-color 0.3s;
}

.pretty-button:hover {
  background-color: var(--primaryColor);
  border-color: var(--accentColor);
}

.button-label {
  font-size: 1rem;
  color: var(--accentColor);
}

/* T-046: on a phone the button is a 44 px target; the box drawn inside it stays small */
@media (max-width: 768px) {
  .pretty-button {
    position: relative;
    width: var(--tap-target-min);
    height: var(--tap-target-min);
    background-color: transparent;
    border: none;
    -webkit-tap-highlight-color: transparent;
  }
  .pretty-button::before {
    content: '';
    position: absolute;
    inset: calc((var(--tap-target-min) - 1.75rem) / 2);
    box-sizing: border-box;
    background-color: var(--secondaryColor);
    border: 0.125rem solid var(--primaryColor);
    border-radius: 0.3125rem;
    transition: background-color 0.3s, border-color 0.3s;
  }
  .pretty-button:hover {
    background-color: transparent;
  }
  .pretty-button:hover::before {
    background-color: var(--primaryColor);
    border-color: var(--accentColor);
  }
  .button-label {
    position: relative;
  }
}

.pretty-button:hover .button-label {
  color: var(--accentColor);
}
</style>