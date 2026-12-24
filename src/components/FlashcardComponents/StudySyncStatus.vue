<template>
  <!-- T-019: offline / reviews waiting / syncing / synced. Hidden when there is nothing to say.
       The pill itself is the shared GeneralComponents/SyncStatus.vue (T-039). -->
  <SyncStatus
    :mode="mode"
    :message="message"
    :shortMessage="shortMessage"
    :title="title"
    :icon="icon"
    :spin="mode === 'syncing'"
    testid="study-sync-status"
    :data-pending="state.pending"
    :showRetry="mode === 'waiting'"
    retryLabel="Sync reviews now"
    @retry="retry"
  />
</template>

<script>
import { syncState, flushReviews } from '@/studyOffline/reviewSync';
import SyncStatus from '@/components/GeneralComponents/SyncStatus.vue';

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

export default {
  name: 'StudySyncStatus',
  components: { SyncStatus },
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
