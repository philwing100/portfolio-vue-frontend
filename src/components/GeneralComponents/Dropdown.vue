<template>
  <div class="dropdown" @focusout="onFocusOut">
    <button
      :id="buttonId"
      ref="button"
      class="dropdown-button"
      type="button"
      aria-haspopup="listbox"
      :aria-expanded="menuOpen ? 'true' : 'false'"
      :aria-controls="menuOpen ? listId : null"
      :aria-label="ariaLabel ? `${ariaLabel}, ${selectedLabel}` : null"
      @click="toggleMenu"
      @keydown="onButtonKeydown"
    >
      {{ selectedLabel }}
      <span class="arrow" :class="{ rotated: menuOpen }" aria-hidden="true">&#9660;</span>
    </button>
    <!-- T-077: WAI-ARIA listbox. Focus moves onto the list while it is open; the active option is
         aria-activedescendant (the options themselves are never focused). -->
    <ul
      v-if="menuOpen"
      :id="listId"
      ref="list"
      class="dropdown-menu"
      role="listbox"
      tabindex="-1"
      :aria-label="ariaLabel || null"
      :aria-labelledby="ariaLabel ? null : buttonId"
      :aria-activedescendant="activeIndex >= 0 ? optionId(activeIndex) : null"
      @keydown="onListKeydown"
    >
      <li
        v-for="(option, index) in options"
        :id="optionId(index)"
        :key="index"
        class="dropdown-item"
        :class="{ active: index === activeIndex, selected: index === selectedIndex }"
        role="option"
        :aria-selected="index === selectedIndex ? 'true' : 'false'"
        @mousemove="activeIndex = index"
        @click="chooseIndex(index)"
      >
        {{ getLabel(option) }}
      </li>
    </ul>
  </div>
</template>

<script>
let nextId = 0;

export default {
  name: "AppDropdown",
  props: {
    options: {
      type: Array,
      required: true,
    },
    modelValue: [String, Number, Object],
    labelKey: {
      type: String,
      default: null,
    },
    valueKey: {
      type: String,
      default: null,
    },
    // optional accessible name ("Year"); the button then reads "Year, 2026"
    ariaLabel: {
      type: String,
      default: null,
    },
  },
  emits: ["update:modelValue", "selected"],
  data() {
    nextId += 1;
    return {
      menuOpen: false,
      activeIndex: -1,
      uid: `dropdown-${nextId}`,
      typed: "",
      typedAt: 0,
    };
  },
  computed: {
    buttonId() {
      return `${this.uid}-button`;
    },
    listId() {
      return `${this.uid}-list`;
    },
    selectedIndex() {
      return this.options.findIndex((opt) => this.getValue(opt) === this.modelValue);
    },
    selectedLabel() {
      const matched = this.options[this.selectedIndex];
      return matched !== undefined ? this.getLabel(matched) : "Select...";
    },
  },
  mounted() {
    document.addEventListener("click", this.handleClickOutside);
  },
  beforeUnmount() {
    document.removeEventListener("click", this.handleClickOutside);
  },
  methods: {
    getLabel(option) {
      return this.labelKey ? option[this.labelKey] : option;
    },
    getValue(option) {
      return this.valueKey ? option[this.valueKey] : option;
    },
    optionId(index) {
      return `${this.uid}-option-${index}`;
    },
    toggleMenu() {
      if (this.menuOpen) this.close(true);
      else this.open();
    },
    /** Open the list with `index` active (default: the selected option, else the first). */
    open(index) {
      if (!this.options.length) return;
      this.activeIndex = index ?? (this.selectedIndex >= 0 ? this.selectedIndex : 0);
      this.menuOpen = true;
      this.$nextTick(() => {
        if (this.$refs.list) this.$refs.list.focus();
        this.scrollActiveIntoView();
      });
    },
    close(returnFocus) {
      this.menuOpen = false;
      this.activeIndex = -1;
      if (returnFocus && this.$refs.button) this.$refs.button.focus();
    },
    chooseIndex(index) {
      const option = this.options[index];
      this.close(true);
      if (option === undefined) return;
      this.$emit("update:modelValue", this.getValue(option));
      this.$emit("selected", option);
    },
    setActive(index) {
      if (!this.options.length) return;
      this.activeIndex = Math.max(0, Math.min(this.options.length - 1, index));
      this.$nextTick(this.scrollActiveIntoView);
    },
    scrollActiveIntoView() {
      if (this.activeIndex < 0 || !this.$refs.list) return;
      const el = this.$refs.list.querySelector(`#${CSS.escape(this.optionId(this.activeIndex))}`);
      if (el && el.scrollIntoView) el.scrollIntoView({ block: "nearest" });
    },
    onButtonKeydown(event) {
      if (this.menuOpen) return;
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const fallback = event.key === "ArrowDown" ? 0 : this.options.length - 1;
        this.open(this.selectedIndex >= 0 ? this.selectedIndex : fallback);
      }
      // Enter / Space click the button, which opens the list
    },
    onListKeydown(event) {
      const last = this.options.length - 1;
      switch (event.key) {
        case "ArrowDown":
          event.preventDefault();
          this.setActive(this.activeIndex + 1);
          break;
        case "ArrowUp":
          event.preventDefault();
          if (event.altKey) this.chooseIndex(this.activeIndex);
          else this.setActive(this.activeIndex - 1);
          break;
        case "Home":
          event.preventDefault();
          this.setActive(0);
          break;
        case "End":
          event.preventDefault();
          this.setActive(last);
          break;
        case "PageDown":
          event.preventDefault();
          this.setActive(this.activeIndex + 10);
          break;
        case "PageUp":
          event.preventDefault();
          this.setActive(this.activeIndex - 10);
          break;
        case "Enter":
        case " ":
          event.preventDefault();
          event.stopPropagation(); // a form around it must not submit
          this.chooseIndex(this.activeIndex);
          break;
        case "Escape":
          // stop here so a dialog or calendar around the dropdown stays open (dialog.js rule)
          event.preventDefault();
          event.stopPropagation();
          this.close(true);
          break;
        case "Tab": {
          // like a native select: Tab keeps the highlighted option and moves on from the button
          const changed = this.activeIndex >= 0 && this.activeIndex !== this.selectedIndex;
          const index = this.activeIndex;
          this.close(true);
          if (changed) {
            const option = this.options[index];
            this.$emit("update:modelValue", this.getValue(option));
            this.$emit("selected", option);
          }
          break;
        }
        default:
          this.typeAhead(event);
      }
    },
    /** Typing jumps to the next option whose label starts with what was typed (within 0.6 s). */
    typeAhead(event) {
      if (event.key.length !== 1 || event.ctrlKey || event.metaKey || event.altKey) return;
      const now = Date.now();
      this.typed = (now - this.typedAt < 600 ? this.typed : "") + event.key.toLowerCase();
      this.typedAt = now;
      const labels = this.options.map((o) => String(this.getLabel(o)).trim().toLowerCase());
      const n = labels.length;
      const start = this.typed.length > 1 ? this.activeIndex : this.activeIndex + 1;
      for (let k = 0; k < n; k += 1) {
        const i = (((start + k) % n) + n) % n;
        if (labels[i].startsWith(this.typed)) {
          event.preventDefault();
          this.setActive(i);
          return;
        }
      }
    },
    onFocusOut(event) {
      if (this.menuOpen && event.relatedTarget && !this.$el.contains(event.relatedTarget)) {
        this.close(false);
      }
    },
    handleClickOutside(event) {
      if (this.menuOpen && !this.$el.contains(event.target)) {
        this.close(false);
      }
    },
  },
};
</script>

<style scoped>
.dropdown {
  position: relative;
  display: inline-block;
}

.dropdown-button {
  background: var(--secondaryColor);
  color: var(--accentColor);
  border: none;
  padding: 0.625rem 1.25rem;
  border-radius: 0.25rem;
  cursor: pointer;
  font-size: 0.875rem;
  min-width: 7.5rem;
  text-align: left;
  display: flex;
  justify-content: space-between;
  align-items: center;
}

@media (max-width: 768px) {
  .dropdown-button { min-height: var(--tap-target-min); }
  .dropdown-item { min-height: var(--tap-target-min); box-sizing: border-box; display: flex; align-items: center; }
}

.dropdown-button:hover {
  background: var(--primaryColor);
}

.dropdown-button:focus-visible,
.dropdown-menu:focus-visible {
  outline: 0.125rem solid var(--color-focus);
  outline-offset: 0.0625rem;
}

.dropdown-menu {
  position: absolute;
  top: 100%;
  left: 0;
  margin: 0;
  padding: 0;
  list-style: none;
  background: var(--primaryColor);
  border: 0.0625rem solid var(--secondaryColor);
  border-radius: 0.25rem;
  box-shadow: 0 0.25rem 0.375rem rgba(0, 0, 0, 0.1);
  z-index: 1000;
  min-width: 100%;
  max-height: 12.5rem;
  overflow-y: auto;
}

.dropdown-item {
  padding: 0.625rem 0.9375rem;
  cursor: pointer;
  border-bottom: 0.0625rem solid var(--secondaryColor);
  transition: background-color 0.2s;
  color: var(--accentColor);
}

.dropdown-item:hover,
.dropdown-item.active {
  background: var(--secondaryColor);
}

.dropdown-item.selected {
  font-weight: 600;
}

.dropdown-item:last-child {
  border-bottom: none;
}

.arrow {
  font-size: 0.75rem;
  transition: transform 0.3s ease;
}

.arrow.rotated {
  transform: rotate(180deg);
}
</style>
