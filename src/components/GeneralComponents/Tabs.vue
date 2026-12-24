<template>
  <div class="tabs-root">
    <div class="tabs-list" role="tablist">
      <!-- T-041: WAI-ARIA tabs: Tab reaches the selected tab, ←/→/Home/End move between tabs. -->
      <button v-for="(tab, idx) in tabs" :key="tab.label" ref="tabButtons" type="button" role="tab"
        class="tab-trigger" :class="{ active: idx === selectedIndex }"
        :id="`${uid}-tab-${idx}`" :aria-controls="`${uid}-panel`"
        :aria-selected="idx === selectedIndex ? 'true' : 'false'" :tabindex="idx === selectedIndex ? 0 : -1"
        @click="selectTab(idx)" @keydown="onTabKeydown($event, idx)">
        {{ tab.label }}
      </button>
    </div>
    <div class="tabs-content" role="tabpanel" :id="`${uid}-panel`" :aria-labelledby="`${uid}-tab-${selectedIndex}`">
      <slot :name="tabs[selectedIndex]?.slotName || tabs[selectedIndex]?.label" />
    </div>
  </div>
</template>

<script>
import colors from '@/assets/colors.json';

let tabsCount = 0; // unique ids for aria-controls / aria-labelledby

export default {
  name: 'AppTabs',
  props: {
    tabs: {
      type: Array,
      required: true,
      // [{ label: 'Tab 1', slotName: 'tab1' }, ...]
    },
    initial: {
      type: Number,
      default: 0,
    },
  },
  data() {
    return {
      selectedIndex: this.initial,
      colors,
      uid: `tabs-${++tabsCount}`,
    };
  },
  methods: {
    selectTab(idx) {
      this.selectedIndex = idx;
    },
    onTabKeydown(e, idx) {
      const n = this.tabs.length;
      const next = { ArrowRight: (idx + 1) % n, ArrowLeft: (idx - 1 + n) % n, Home: 0, End: n - 1 }[e.key];
      if (next === undefined) return;
      e.preventDefault();
      this.selectTab(next);
      this.$nextTick(() => this.$refs.tabButtons?.[next]?.focus());
    },
  },
};
</script>

<style scoped>
.tabs-root {
  display: flex;
  flex-direction: column;
  width: 100%;
}

.tabs-list {
  display: flex;
  gap: 0.5rem;
  border-bottom: 0.125rem solid var(--secondaryColor);
  background: var(--secondaryColor);
  padding: 0.25rem 0;
}

.tab-trigger {
  background: transparent;
  border: none;
  outline: none;
  padding: 0.5rem 1.25rem;
  font-size: 1rem;
  color: var(--accentColor);
  opacity: 0.7;
  border-radius: 0.375rem 0.375rem 0 0;
  cursor: pointer;
  transition: background 0.15s, color 0.15s;
  position: relative;
}

.tab-trigger.active {
  color: var(--accentColor);
  background: var(--primaryColor);
  opacity: 1;
  box-shadow: 0 2px 8px 0 rgba(0, 0, 0, 0.04);
}

.tab-trigger:not(.active):hover {
  background: var(--primaryColor);
  color: var(--accentColor);
  opacity: 1;
}

.tabs-content {
  padding: 1.5rem 0.5rem 0.5rem 0.5rem;
  background: var(--primaryColor);
  color: var(--accentColor);
  border-radius: 0 0 0.5rem 0.5rem;
  border: 0.0625rem solid var(--secondaryColor);
  border-top: none;
  min-height: 2rem;
}

/* Use CSS vars for easy theming from global colors */
:root,
.tabs-root {
  --tab-active-bg: var(--primaryColor);
  --tab-active-color: var(--accentColor);
  --tab-hover-bg: var(--primaryColor);
  --tab-hover-color: var(--accentColor);
  --tab-bg: var(--secondaryColor);
  --tab-color: var(--accentColor);
  --tab-border: var(--secondaryColor);
  --tab-content-bg: var(--primaryColor);
  --tab-content-color: var(--accentColor);
}
</style>