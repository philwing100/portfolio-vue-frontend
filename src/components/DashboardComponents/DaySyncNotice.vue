<template>
  <!-- T-039: the backend's copy of a day was newer than this device's unsent edits. The edits
       are kept under dashboard-list-conflict:<date>; "Use my version" puts them back. -->
  <div v-if="date" class="day-sync-notice" role="status" data-testid="day-sync-conflict" :data-date="date">
    <p class="day-sync-notice-text">
      {{ prefix }} changed on another device; your offline edits were kept aside.
    </p>
    <div class="day-sync-notice-actions">
      <button type="button" class="day-sync-notice-button" data-testid="day-sync-restore" @click="restore">Use my version</button>
      <button type="button" class="day-sync-notice-button" data-testid="day-sync-dismiss" @click="dismiss">Dismiss</button>
    </div>
  </div>
</template>

<script>
import { daySyncState, dismissConflict, restoreConflict } from '@/daySync';
import { describeDate } from '@/date';

export default {
  name: 'DaySyncNotice',
  props: {
    currentDate: { type: String, default: null }, // the page's open day ("This day")
  },
  data() {
    return { state: daySyncState };
  },
  computed: {
    date() {
      return this.state.conflictDate;
    },
    prefix() {
      if (!this.date || this.date === this.currentDate) return 'This day';
      const d = describeDate(this.date);
      return `${d.weekday} ${d.day} ${d.month}`;
    },
  },
  methods: {
    dismiss() {
      dismissConflict();
    },
    restore() {
      restoreConflict(this.date);
    },
  },
};
</script>

<style scoped>
.day-sync-notice {
  position: fixed;
  left: 50%;
  bottom: 1rem;
  transform: translateX(-50%);
  z-index: 20;
  display: flex;
  align-items: center;
  gap: 0.75rem;
  max-width: min(36rem, calc(100vw - 1.5rem));
  box-sizing: border-box;
  padding: 0.6rem 0.8rem;
  border-radius: 0.75rem;
  border: 0.0625rem solid #fb8c00;
  background: var(--secondaryColor);
  color: var(--accentColor);
  box-shadow: 0 0.25rem 1rem rgba(0, 0, 0, 0.35);
  font-size: 0.85rem;
}
.day-sync-notice-text { margin: 0; line-height: 1.35; }
.day-sync-notice-actions { display: flex; gap: 0.4rem; flex-shrink: 0; }
.day-sync-notice-button {
  background: transparent;
  color: var(--accentColor);
  border: 0.0625rem solid var(--accentColor);
  border-radius: 0.5rem;
  padding: 0.35rem 0.6rem;
  font: inherit;
  cursor: pointer;
  white-space: nowrap;
}
.day-sync-notice-button:hover,
.day-sync-notice-button:focus-visible { background: var(--primaryColor); }

@media (max-width: 768px) {
  .day-sync-notice { flex-direction: column; align-items: stretch; width: calc(100vw - 1.5rem); }
  .day-sync-notice-actions { justify-content: flex-end; }
  .day-sync-notice-button { min-height: 2.5rem; min-width: 2.5rem; }
}
</style>
