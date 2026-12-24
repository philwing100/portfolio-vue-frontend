<template>
  <!-- One live region, always in the DOM, so screen readers announce toasts added to it (T-034). -->
  <div class="toast-host" role="status" aria-live="polite" data-testid="toast-host">
    <div
      v-for="toast in toasts"
      :key="toast.id"
      class="toast"
      data-testid="toast"
      :data-toast-id="toast.id"
      @mouseenter="setHold(toast.id, 'hover', true)"
      @mouseleave="setHold(toast.id, 'hover', false)"
      @focusin="setHold(toast.id, 'focus', true)"
      @focusout="onFocusOut(toast.id, $event)"
    >
      <span class="toast-message" data-testid="toast-message">{{ toast.message }}</span>
      <button
        v-if="toast.actionLabel"
        type="button"
        class="toast-action"
        data-testid="toast-action"
        @click="act(toast.id)"
      >{{ toast.actionLabel }}</button>
      <button
        type="button"
        class="toast-close"
        data-testid="toast-close"
        aria-label="Dismiss notification"
        @click="dismiss(toast.id)"
      ><span aria-hidden="true">×</span></button>
    </div>
  </div>
</template>

<script>
import {
  toastState, dismissToast, dismissNewestToast, triggerToastAction, pauseToast, resumeToast,
} from '../../toast.js';

/** Typing targets: Ctrl+Z there keeps undoing text instead of the latest toast action. */
function isEditable(el) {
  if (!el || el === document.body) return false;
  if (el.isContentEditable) return true;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

export default {
  name: 'ToastHost',
  data() {
    return { holds: {} }; // id -> { hover, focus }: the timer is paused while either is true
  },
  computed: {
    toasts() {
      return toastState.toasts;
    },
  },
  watch: {
    toasts: {
      deep: true,
      handler(list) {
        // forget closed toasts
        const ids = new Set(list.map((t) => t.id));
        Object.keys(this.holds).forEach((id) => { if (!ids.has(Number(id))) delete this.holds[id]; });
      },
    },
  },
  mounted() {
    document.addEventListener('keydown', this.onKeydown);
  },
  unmounted() {
    document.removeEventListener('keydown', this.onKeydown);
  },
  methods: {
    act(id) {
      triggerToastAction(id);
    },
    dismiss(id) {
      dismissToast(id);
    },
    setHold(id, kind, on) {
      const hold = { hover: false, focus: false, ...(this.holds[id] || {}), [kind]: on };
      this.holds[id] = hold;
      if (hold.hover || hold.focus) pauseToast(id);
      else resumeToast(id);
    },
    onFocusOut(id, event) {
      // focus moving between the toast's own buttons keeps it paused
      if (event.currentTarget && event.relatedTarget && event.currentTarget.contains(event.relatedTarget)) return;
      this.setHold(id, 'focus', false);
    },
    onKeydown(event) {
      if (!this.toasts.length || event.defaultPrevented) return;
      if (event.key === 'Escape') {
        dismissNewestToast();
        return;
      }
      // Ctrl/Cmd+Z runs the newest toast's Undo, except while typing (another action, such as the
      // command menu's "View", is never run by it, T-053)
      const isUndoKey = (event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey
        && (event.key === 'z' || event.key === 'Z');
      if (isUndoKey && !isEditable(event.target)) {
        const newest = [...this.toasts].reverse().find((t) => t.actionLabel === 'Undo');
        if (newest) {
          event.preventDefault();
          triggerToastAction(newest.id);
        }
      }
    },
  },
};
</script>

<style scoped>
/* Bottom centre, above the page. The host itself lets taps through; only the toasts take them. */
.toast-host {
  position: fixed;
  left: 50%;
  bottom: calc(1rem + env(safe-area-inset-bottom, 0px));
  transform: translateX(-50%);
  z-index: 5000;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.5rem;
  width: max-content;
  max-width: calc(100vw - 2rem);
  pointer-events: none;
}

.toast {
  pointer-events: auto;
  display: flex;
  align-items: center;
  gap: 0.5rem;
  max-width: 100%;
  box-sizing: border-box;
  padding: 0.4rem 0.4rem 0.4rem 1rem;
  border-radius: 0.6rem;
  border: 1px solid color-mix(in srgb, var(--accentColor, white) 30%, transparent);
  background: var(--secondaryColor, #343541);
  color: var(--accentColor, white);
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.35);
  font-size: 0.95rem;
  line-height: 1.3;
  animation: toast-in 0.15s ease-out;
}

.toast-message {
  flex: 1 1 auto;
  min-width: 0;
  overflow-wrap: anywhere;
}

.toast-action,
.toast-close {
  flex: 0 0 auto;
  background: transparent;
  color: inherit;
  border: none;
  border-radius: 0.4rem;
  font: inherit;
  cursor: pointer;
}

.toast-action {
  padding: 0.35rem 0.75rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.03em;
  border: 1px solid color-mix(in srgb, var(--accentColor, white) 45%, transparent);
}

.toast-close {
  width: 2rem;
  height: 2rem;
  font-size: 1.3rem;
  line-height: 1;
  opacity: 0.8;
}

.toast-action:hover,
.toast-close:hover {
  background: color-mix(in srgb, var(--accentColor, white) 15%, transparent);
}

.toast-action:focus-visible,
.toast-close:focus-visible {
  outline: 2px solid var(--accentColor, white);
  outline-offset: 2px;
}

/* Phones: full width above the bottom safe area, buttons big enough to tap */
@media (max-width: 768px) {
  .toast-host {
    width: calc(100vw - 1rem);
    max-width: calc(100vw - 1rem);
    bottom: calc(0.5rem + env(safe-area-inset-bottom, 0px));
  }
  .toast {
    width: 100%;
  }
  .toast-action,
  .toast-close {
    min-height: var(--tap-target-min, 44px);
    min-width: var(--tap-target-min, 44px);
  }
}

@keyframes toast-in {
  from { opacity: 0; transform: translateY(0.5rem); }
  to { opacity: 1; transform: none; }
}

@media (prefers-reduced-motion: reduce) {
  .toast { animation: none; }
}
</style>
