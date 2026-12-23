<template>
  <!-- T-019: offline / reviews waiting / syncing / synced. Hidden when there is nothing to say. -->
  <div
    v-if="mode"
    class="sync-status"
    :class="`sync-status--${mode}`"
    data-testid="study-sync-status"
    :data-state="mode"
    :data-pending="state.pending"
    role="status"
    aria-live="polite"
    :aria-label="message"
    :title="title"
  >
    <span class="sync-icon" :class="{ spin: mode === 'syncing' }" aria-hidden="true">{{ icon }}</span>
    <span class="sync-text" aria-hidden="true">{{ message }}</span>
    <span class="sync-short" aria-hidden="true">{{ shortMessage }}</span>
    <button
      v-if="mode === 'waiting'"
      type="button"
      class="sync-retry"
      aria-label="Sync reviews now"
      title="Sync now"
      @click="retry"
    >
      <span aria-hidden="true">↻</span>
    </button>
  </div>
</template>

<script>
import { syncState, flushReviews } from '@/studyOffline/reviewSync';

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

export default {
  name: 'StudySyncStatus',
  data() {
    return { state: syncState };
  },
  computed: {
    mode() {
      const s = this.state;
      if (!s.online) return 'offline';
      if (s.pending > 0) return s.syncing ? 'syncing' : 'waiting';
      if (s.justSynced) return 'synced';
      return null;
    },
    message() {
      const n = this.state.pending;
      switch (this.mode) {
        case 'offline':
          return n ? `Offline · ${plural(n, 'review')} waiting to sync` : 'Offline';
        case 'syncing':
          return `Syncing ${plural(n, 'review')}…`;
        case 'waiting':
          return `${plural(n, 'review')} waiting to sync`;
        case 'synced':
          return 'All reviews synced';
        default:
          return '';
      }
    },
    shortMessage() {
      const n = this.state.pending;
      if (this.mode === 'synced') return 'Synced';
      if (this.mode === 'offline' && !n) return 'Offline';
      return String(n);
    },
    title() {
      const dropped = this.state.lastDropped;
      const note = dropped ? ` (${plural(dropped, 'review')} could not be applied: card deleted or older than 30 days)` : '';
      return this.message + note;
    },
    icon() {
      // Plain glyphs: the app doesn't load an icon font.
      return { offline: '⊘', syncing: '↻', waiting: '⇡', synced: '✓' }[this.mode];
    },
  },
  methods: {
    retry() {
      flushReviews({ reason: 'manual' });
    },
  },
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
.sync-status--synced  { border-color: #43a047; }
.sync-status--synced .sync-icon { color: #43a047; }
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
.sync-retry:hover { opacity: 1; }

@media (max-width: 36rem) {
  .sync-text  { display: none; }
  .sync-short { display: inline; }
  .sync-status { padding: 0.3rem 0.55rem; }
}
</style>
