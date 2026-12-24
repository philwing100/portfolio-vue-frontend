<template>
  <!-- Shared sync status pill (T-019 look, shared since T-039): flashcard reviews
       (StudySyncStatus) and dashboard days (DaySyncStatus). Hidden when `mode` is null. -->
  <div
    v-if="mode"
    class="sync-status"
    :class="`sync-status--${mode}`"
    :data-testid="testid"
    :data-state="mode"
    role="status"
    aria-live="polite"
    :aria-label="message"
    :title="title || message"
  >
    <span class="sync-icon" :class="{ spin }" aria-hidden="true">{{ icon }}</span>
    <span class="sync-text" aria-hidden="true">{{ message }}</span>
    <span class="sync-short" aria-hidden="true">{{ shortMessage || message }}</span>
    <button
      v-if="showRetry"
      type="button"
      class="sync-retry"
      :class="{ 'sync-retry--text': !!retryText }"
      :data-testid="testid ? `${testid}-retry` : null"
      :aria-label="retryLabel"
      :title="retryLabel"
      @click="$emit('retry')"
    >
      <span aria-hidden="true">{{ retryText || '↻' }}</span>
    </button>
  </div>
</template>

<script>
export default {
  name: 'SyncStatus',
  props: {
    mode: { type: String, default: null },        // e.g. offline / waiting / syncing / synced; null hides it
    message: { type: String, default: '' },       // full text (also the accessible name)
    shortMessage: { type: String, default: '' },  // text on phones (≤ 36rem)
    title: { type: String, default: '' },
    icon: { type: String, default: '' },          // plain glyph: the app doesn't load an icon font
    spin: { type: Boolean, default: false },
    testid: { type: String, default: null },
    showRetry: { type: Boolean, default: false },
    retryLabel: { type: String, default: 'Retry now' },
    retryText: { type: String, default: '' },     // visible button text (default: a ↻ glyph)
  },
  emits: ['retry'],
};
</script>

<style scoped>
.sync-status {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  padding: 0.3rem 0.7rem;
  border-radius: 0.75rem;
  border: 0.0625rem solid var(--secondaryColor);
  background: var(--secondaryColor);
  color: var(--accentColor);
  font-size: 0.78rem;
  font-weight: 600;
  white-space: nowrap;
  line-height: 1.2;
  flex-shrink: 0;
}
.sync-status--offline { border-color: #fb8c00; }
.sync-status--waiting { border-color: #fb8c00; }
.sync-status--synced  { border-color: var(--color-success); }
.sync-status--synced .sync-icon { color: var(--color-success); }
.sync-icon { display: inline-block; font-size: 0.9rem; line-height: 1; }
.sync-icon.spin { animation: sync-spin 1s linear infinite; }
@keyframes sync-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .sync-icon.spin { animation: none; } }
.sync-short { display: none; }
.sync-retry {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: transparent;
  border: none;
  color: var(--accentColor);
  cursor: pointer;
  padding: 0 0.1rem;
  font-size: 0.8rem;
  opacity: 0.75;
}
.sync-retry:hover,
.sync-retry:focus-visible { opacity: 1; }
.sync-retry--text {
  font: inherit;
  text-decoration: underline;
  opacity: 0.9;
}

@media (max-width: 36rem) {
  .sync-text  { display: none; }
  .sync-short { display: inline; }
  .sync-status { padding: 0.3rem 0.55rem; }
}
</style>
