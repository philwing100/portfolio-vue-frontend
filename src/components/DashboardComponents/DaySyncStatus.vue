<template>
  <!-- T-039: whether the dashboard's day edits reached the backend. Hidden when all are saved. -->
  <SyncStatus
    class="day-sync-status"
    :mode="mode"
    :message="message"
    :shortMessage="shortMessage"
    :icon="icon"
    :spin="mode === 'syncing'"
    :data-unsynced="state.unsynced"
    testid="day-sync-status"
    :showRetry="mode === 'waiting'"
    retryLabel="Retry saving now"
    retryText="Retry"
    @retry="retry"
  />
</template>

<script>
import SyncStatus from '@/components/GeneralComponents/SyncStatus.vue';
import { daySyncState, retryNow } from '@/daySync';

export default {
  name: 'DaySyncStatus',
  components: { SyncStatus },
  data() {
    return { state: daySyncState };
  },
  computed: {
    mode() {
      const s = this.state;
      if (!this.$store.state.isAuthenticated) return null;
      if (!s.online) return 'offline';
      if (s.saving) return 'syncing';
      if (s.failed && s.unsynced > 0) return 'waiting';
      return null;
    },
    message() {
      switch (this.mode) {
        case 'offline': return this.state.unsynced ? 'Offline · not saved yet' : 'Offline';
        case 'syncing': return 'Saving…';
        case 'waiting': return 'Not saved yet';
        default: return '';
      }
    },
    shortMessage() {
      return { offline: 'Offline', syncing: 'Saving…', waiting: 'Not saved' }[this.mode] || '';
    },
    icon() {
      return { offline: '⊘', syncing: '↻', waiting: '⇡' }[this.mode];
    },
  },
  methods: {
    retry() {
      retryNow();
    },
  },
};
</script>

<style scoped>
/* Desktop: next to the view switch (the auto margin takes the free space of the top row). */
.day-sync-status { margin-left: auto; margin-right: 0.75rem; }

/* Phones: in the 52 px menu bar, between the menu button and the view switch (which is fixed
   there too, T-026); the top row below is full with << date >>. */
@media (max-width: 768px) {
  .day-sync-status {
    position: fixed;
    top: 0.3rem;
    left: 3.25rem;
    z-index: 3;
    margin: 0;
    padding-top: 0;
    padding-bottom: 0;
  }
  .day-sync-status :deep(.sync-retry) { min-width: 2.5rem; min-height: 2.5rem; }
  .day-sync-status:not(.sync-status--waiting) { min-height: 2.5rem; box-sizing: border-box; }
}
</style>
