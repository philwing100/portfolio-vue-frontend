<template>
  <div class="slider-container">
    <span v-if="label" class="slider-label">{{ label }}</span>
    <!-- T-030: a real button (focus, Space / Enter) styled by .slider-track / .slider-thumb; the old
         template used classes with no styles, so the switch had no size and couldn't be seen -->
    <button
      type="button"
      role="switch"
      class="slider-track"
      :class="{ active: isChecked }"
      :aria-checked="String(isChecked)"
      :aria-label="ariaLabel || label || undefined"
      data-testid="boolean-slider"
      @click="toggleSlider"
      @keydown.left.prevent="moveSlider(false)"
      @keydown.right.prevent="moveSlider(true)"
    >
      <span class="slider-thumb" :class="{ active: isChecked }"></span>
    </button>
  </div>
</template>

<script>
export default {
  name: 'BooleanSlider',
  props: {
    label: {
      type: String,
      default: 'Yes/No',
    },
    modelValue: {
      type: Boolean,
      default: false,
    },
    /** Accessible name when there is no visible label. */
    ariaLabel: {
      type: String,
      default: '',
    },
  },
  data() {
    return {
      isChecked: this.modelValue,
    };
  },
  watch: {
    modelValue(newValue) {
      this.isChecked = newValue; // Update local state when parent prop changes
    },
  },
  methods: {
    emitSliderChange() {
      this.$emit('update:modelValue', this.isChecked); // Emit for v-model bindingS
    },
    toggleSlider() {
      this.isChecked = !this.isChecked;
      this.emitSliderChange(); // Emit the change
    },
    moveSlider(direction) {
      // True for right arrow (Yes), false for left arrow (No)
      if (direction && !this.isChecked) {
        this.isChecked = true;
      } else if (!direction && this.isChecked) {
        this.isChecked = false;
      }
      this.emitSliderChange(); // Emit the change
    },
  },
  mounted() {
    this.isChecked = this.modelValue; // Set initial state based on prop value
  }
};
</script>

<style scoped>
.slider-container {
  display: flex;
  align-items: center;
  gap: 0.625rem;
  margin: 0.3125rem 0;
}

.slider-label {
  font-size: 0.875rem;
  color: var(--accentColor);
  min-width: 7.5rem;
}

.slider-track {
  position: relative;
  width: 3.125rem;
  height: 1.5rem;
  background-color: var(--secondaryColor);
  border-radius: 0.75rem;
  cursor: pointer;
  transition: background-color 0.3s;
  border: none;
  padding: 0;
  flex-shrink: 0;
}

.slider-track:focus-visible {
  outline: 2px solid var(--color-focus);
  outline-offset: 2px;
}

.slider-track.active {
  background-color: var(--accentColor);
}

.slider-thumb {
  position: absolute;
  top: 0.125rem;
  left: 0.125rem;
  width: 1.25rem;
  height: 1.25rem;
  background-color: var(--accentColor); /* was var(--primary), which isn't defined */
  border-radius: 50%;
  transition: transform 0.3s;
  box-shadow: 0 0.125rem 0.25rem rgba(0, 0, 0, 0.2);
}

.slider-thumb.active {
  transform: translateX(1.625rem);
  background-color: var(--primaryColor);
}

.slider-track {
  -webkit-tap-highlight-color: transparent;
}

@media (max-width: 768px) {
  .slider-track { width: 4.5rem; height: var(--tap-target-min); border-radius: calc(var(--tap-target-min) / 2); }
  .slider-thumb { top: 0.25rem; left: 0.25rem; width: calc(var(--tap-target-min) - 0.5rem); height: calc(var(--tap-target-min) - 0.5rem); }
  .slider-thumb.active { transform: translateX(calc(4.5rem - var(--tap-target-min))); }
}
</style>