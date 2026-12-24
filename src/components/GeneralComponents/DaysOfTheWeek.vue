<template>
    <div class="days-container">
      <button
        v-for="(day, index) in daysOfWeek"
        :key="day.name"
        type="button"
        class="day-circle"
        :class="{ selected: isSelected(index) }"
        :aria-label="day.name"
        :aria-pressed="String(isSelected(index))"
        :disabled="disabled"
        data-testid="day-toggle"
        @click="toggleDay(index)"
      >
        {{ day.short }}
      </button>
    </div>
  </template>

  <script>
  export default {
    props: {
      modelValue: {
        type: Number,
        default: 0, // Default to no days selected
      },
         disabled: {
            type: Boolean,
            default: false
        }
    },
    data() {
      return {
        daysOfWeek: [
          { short: "M", name: "Monday", value: 1 },
          { short: "T", name: "Tuesday", value: 2 },
          { short: "W", name: "Wednesday", value: 4 },
          { short: "TH", name: "Thursday", value: 8 },
          { short: "F", name: "Friday", value: 16 },
          { short: "S", name: "Saturday", value: 32 },
          { short: "S", name: "Sunday", value: 64 },
        ],
      };
    },
    computed: {
      selectedDays() {
        return this.modelValue;
      },
    },
    methods: {
      isSelected(index) {
        return (this.selectedDays & this.daysOfWeek[index].value) !== 0;
      },
      toggleDay(index) {
        const dayValue = this.daysOfWeek[index].value;
        const newDays = this.selectedDays ^ dayValue; // Toggle the bit
        this.$emit("update:modelValue", newDays);
      },
    },
  };
  </script>

  <style scoped>
  .days-container {
    display: flex;
    gap: 0.5rem;
    flex-wrap: wrap;
    justify-content: center;
  }

  .day-circle {
    width: 2rem;
    height: 2rem;
    border-radius: 50%;
    display: flex;
    align-items: center;
    justify-content: center;
    font-weight: bold;
    /* unselected: an outline (was var(--primary), which isn't defined, so it had no background) */
    background-color: transparent;
    box-shadow: inset 0 0 0 2px var(--secondaryColor);
    -webkit-tap-highlight-color: transparent;
    color: var(--accentColor);
    cursor: pointer;
    transition: background 0.3s ease;
    border: none;
    padding: 0;
    font: inherit;
    font-weight: bold;
  }

  .day-circle:focus-visible {
    outline: 2px solid var(--color-focus);
    outline-offset: 2px;
  }

  .day-circle:disabled {
    cursor: default;
  }

  @media (max-width: 768px) {
    .day-circle { width: var(--tap-target-min); height: var(--tap-target-min); }
  }

  .day-circle.selected {
    background-color: var(--secondaryColor);
  }
  </style>