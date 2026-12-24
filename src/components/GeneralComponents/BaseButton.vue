<template>
  <!-- One button for the whole app (T-037). Attributes (data-testid, aria-*, class) and listeners
       (@click) pass straight through to the native <button>. See src/components/UI.md → BaseButton. -->
  <button
    :type="type"
    :class="['base-btn', `base-btn--${variant}`, `base-btn--${size}`, { 'base-btn--loading': loading }]"
    :disabled="disabled || loading"
    :aria-busy="loading ? 'true' : null"
  >
    <span v-if="loading" class="base-btn__spinner" aria-hidden="true"></span>
    <slot />
  </button>
</template>

<script>
export default {
  name: 'BaseButton',
  props: {
    variant: {
      type: String,
      default: 'secondary',
      validator: (v) => ['primary', 'secondary', 'danger', 'ghost'].includes(v),
    },
    size: {
      type: String,
      default: 'md',
      validator: (v) => ['sm', 'md'].includes(v),
    },
    type: { type: String, default: 'button' },
    disabled: { type: Boolean, default: false },
    loading: { type: Boolean, default: false },
  },
};
</script>

<style scoped>
.base-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: var(--space-2);
  border: 0.0625rem solid transparent;
  border-radius: var(--radius-md);
  font: inherit;
  font-weight: 600;
  line-height: 1.2;
  cursor: pointer;
  white-space: nowrap;
  transition: background-color 0.15s ease, color 0.15s ease, border-color 0.15s ease, opacity 0.15s ease;
}

.base-btn--md {
  padding: var(--space-2) var(--space-4);
  font-size: var(--font-size-md);
  min-height: 2.25rem;
}

.base-btn--sm {
  padding: var(--space-1) var(--space-3);
  font-size: var(--font-size-sm);
  min-height: 1.75rem;
}

/* Phones and tablets: never smaller than the tap-target floor (T-025) */
@media (pointer: coarse) {
  .base-btn--md,
  .base-btn--sm {
    min-height: var(--tap-target-min);
  }
}

/* primary: the theme's accent, inverted, so it reads on any user theme */
.base-btn--primary {
  background: var(--accentColor);
  color: var(--primaryColor);
  border-color: var(--accentColor);
}
.base-btn--primary:hover:not(:disabled) {
  opacity: 0.85;
}

.base-btn--secondary {
  background: var(--secondaryColor);
  color: var(--accentColor);
  border-color: color-mix(in srgb, var(--accentColor) 40%, transparent);
}
.base-btn--secondary:hover:not(:disabled) {
  border-color: var(--accentColor);
}

.base-btn--danger {
  background: var(--color-danger);
  color: var(--color-on-danger);
  border-color: var(--color-danger);
}
.base-btn--danger:hover:not(:disabled) {
  background: var(--color-danger-hover);
  border-color: var(--color-danger-hover);
}

.base-btn--ghost {
  background: transparent;
  color: var(--accentColor);
}
.base-btn--ghost:hover:not(:disabled) {
  background: color-mix(in srgb, var(--accentColor) 12%, transparent);
}

.base-btn:focus-visible {
  outline: 0.125rem solid var(--color-focus);
  outline-offset: 0.125rem;
}

.base-btn:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.base-btn__spinner {
  width: 0.9em;
  height: 0.9em;
  border: 0.125rem solid currentColor;
  border-right-color: transparent;
  border-radius: 50%;
  animation: base-btn-spin 0.7s linear infinite;
}

@keyframes base-btn-spin {
  to { transform: rotate(360deg); }
}

@media (prefers-reduced-motion: reduce) {
  .base-btn__spinner { animation-duration: 2s; }
}
</style>
