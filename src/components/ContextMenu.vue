<template>
  <div class="context-menu-wrapper" ref="wrapper" @keydown.esc="onEscape">
    <div class="trigger" ref="trigger" @click.stop="toggle">
      <slot name="trigger">
        <button type="button" class="context-default-trigger" :aria-label="label" :title="label"
          aria-haspopup="menu" :aria-expanded="visible ? 'true' : 'false'">⋯</button>
      </slot>
    </div>

    <div
      v-if="visible"
      ref="menu"
      class="context-menu"
      :class="{ 'context-menu--up': openUp }"
      @click.stop
      @keydown.down.prevent="moveFocus(1)"
      @keydown.up.prevent="moveFocus(-1)"
      @keydown.home.prevent="moveFocus('first')"
      @keydown.end.prevent="moveFocus('last')"
    >
      <button
        v-for="(it, i) in items"
        :key="i"
        type="button"
        class="context-item"
        :class="{ 'context-item--danger': it.danger }"
        :data-testid="it.testid || null"
        @click="select(it)"
      >
        {{ it.label }}
      </button>
      <slot></slot>
    </div>
  </div>
</template>

<script>
export default {
  name: 'ContextMenu',
  props: {
    modelValue: { type: Boolean, default: false },
    items: { type: Array, default: () => [] },
    // accessible name of the default "⋯" trigger (T-041), e.g. "Actions for Spanish"
    label: { type: String, default: 'More actions' },
  },
  emits: ['update:modelValue', 'select'],
  data() {
    return {
      visible: this.modelValue,
      openUp: false, // T-057: not enough room below (e.g. the last card of a scrolling column)
    };
  },
  watch: {
    modelValue(v) {
      this.visible = v;
    },
    visible(v) {
      this.$emit('update:modelValue', v);
      if (v) this.$nextTick(() => this.place());
      else this.openUp = false;
    },
  },
  mounted() {
    document.addEventListener('click', this.onClickOutside);
    document.addEventListener('touchstart', this.onClickOutside, { passive: true });
  },
  beforeUnmount() {
    document.removeEventListener('click', this.onClickOutside);
    document.removeEventListener('touchstart', this.onClickOutside);
  },
  methods: {
    toggle(event) {
      this.visible = !this.visible;
      // opened from the keyboard (Enter/Space: a click with detail 0): focus the first item (T-057)
      if (this.visible && event && event.detail === 0) this.$nextTick(() => this.moveFocus('first'));
    },
    select(item) {
      // focus back on the trigger first, so a dialog the action opens returns focus there
      if (this.$refs.menu && this.$refs.menu.contains(document.activeElement)) this.focusTrigger();
      this.visible = false;
      this.$emit('select', item);
    },
    /** Escape: close and put focus back on the trigger (only while open, so dialogs still get it). */
    onEscape(event) {
      if (!this.visible) return;
      event.stopPropagation();
      this.visible = false;
      this.focusTrigger();
    },
    focusTrigger() {
      const el = this.$refs.trigger && this.$refs.trigger.querySelector('button, [tabindex], a');
      if (el) el.focus();
    },
    /** ArrowDown / ArrowUp / Home / End between the menu's items. */
    moveFocus(step) {
      const menu = this.$refs.menu;
      if (!menu) return;
      const items = [...menu.querySelectorAll('button:not(:disabled)')];
      if (!items.length) return;
      const at = items.indexOf(document.activeElement);
      let next;
      if (step === 'first') next = 0;
      else if (step === 'last') next = items.length - 1;
      else next = at === -1 ? (step > 0 ? 0 : items.length - 1) : (at + step + items.length) % items.length;
      items[next].focus();
    },
    /** Open upwards when the menu would be cut off below (by a scrolling parent or the screen). */
    place() {
      const menu = this.$refs.menu;
      if (!menu || typeof window === 'undefined') return;
      let bottom = window.innerHeight;
      let top = 0;
      for (let el = this.$refs.wrapper.parentElement; el && el !== document.body; el = el.parentElement) {
        if (/(auto|scroll|hidden)/.test(getComputedStyle(el).overflowY)) {
          const r = el.getBoundingClientRect();
          bottom = Math.min(bottom, r.bottom);
          top = Math.max(top, r.top);
          break;
        }
      }
      const m = menu.getBoundingClientRect();
      const w = this.$refs.wrapper.getBoundingClientRect();
      this.openUp = m.bottom > bottom && w.top - m.height - 4 >= top;
    },
    onClickOutside(e) {
      if (!this.$refs.wrapper.contains(e.target)) {
        this.visible = false;
      }
    },
  },
};
</script>

<style scoped>
.context-menu-wrapper {
  position: relative;
  display: inline-block;
}

.context-default-trigger {
  background: rgba(255,255,255,0.06);
  border: none;
  color: var(--accentColor);
  padding: 0.25rem 0.5rem;
  border-radius: 0.25rem;
  cursor: pointer;
}

.context-menu {
  position: absolute;
  right: 0;
  top: 110%;
  background: rgba(0,0,0,0.85);
  border-radius: 0.25rem;
  padding: 0.25rem;
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  z-index: 999;
  min-width: 7.5rem;
}

.context-menu--up {
  top: auto;
  bottom: 110%;
}

.context-item {
  background: transparent;
  color: var(--accentColor);
  border: none;
  padding: 0.375rem 0.5rem;
  text-align: left;
  border-radius: 0.25rem;
  cursor: pointer;
}

.context-item:hover,
.context-item:focus-visible {
  background: rgba(255,255,255,0.06);
}

.context-item--danger {
  color: var(--color-error-text);
}

.context-item:focus-visible {
  outline: 0.125rem solid var(--color-focus);
  outline-offset: -0.125rem;
}
</style>
