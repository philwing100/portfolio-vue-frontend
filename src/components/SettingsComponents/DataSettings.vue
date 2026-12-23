<template>
  <section class="data-settings" data-testid="data-settings">
    <h1>Your data</h1>
    <p class="data-hint">
      Download a backup of everything the app holds for you: every day's lists, the backlog, recurring
      tasks, habits, flashcard decks with their study progress, and this device's settings.
      <template v-if="!isAuth">You're logged out, so it contains what's saved on this device.</template>
    </p>

    <div class="data-row">
      <button
        type="button"
        class="data-button primary"
        data-testid="data-download"
        :disabled="busy"
        @click="download"
      >{{ busy ? 'Preparing…' : 'Download backup' }}</button>
      <span class="data-last" data-testid="data-last-backup">Last backup: {{ lastBackupText }}</span>
    </div>

    <p v-if="summary" class="data-notice ok" data-testid="data-summary">{{ summary }}</p>
    <p v-if="error" class="data-notice error" data-testid="data-error" role="alert">
      {{ error }}
      <button type="button" class="data-button" data-testid="data-retry" :disabled="busy" @click="download">Retry</button>
    </p>
  </section>
</template>

<script>
// Settings → Your data (T-035). Logic in src/backup.js.
import {
  buildBackup, downloadBackup, summarizeBackup, summaryText, getLastExportedAt, setLastExportedAt,
} from '@/backup.js';

export default {
  name: 'DataSettings',
  data() {
    return { busy: false, error: null, summary: null, lastExportedAt: getLastExportedAt() };
  },
  computed: {
    isAuth() {
      return !!this.$store.state.isAuthenticated;
    },
    lastBackupText() {
      if (!this.lastExportedAt) return 'never';
      const d = new Date(this.lastExportedAt);
      if (Number.isNaN(d.getTime())) return 'never';
      return d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
    },
  },
  methods: {
    async download() {
      if (this.busy) return;
      this.busy = true;
      this.error = null;
      this.summary = null;
      try {
        const backup = await buildBackup({ loggedIn: this.isAuth });
        downloadBackup(backup);
        const now = new Date().toISOString();
        setLastExportedAt(now);
        this.lastExportedAt = now;
        this.summary = summaryText(summarizeBackup(backup));
      } catch (e) {
        this.error = "Couldn't prepare the backup. Nothing was saved.";
      } finally {
        this.busy = false;
      }
    },
  },
};
</script>

<style scoped>
.data-settings {
  color: var(--accentColor);
  padding: 1rem 1.5rem 2rem;
  max-width: 60rem;
}
.data-settings h1 { margin: 0 0 0.5rem; }
.data-hint { opacity: 0.75; font-size: 0.9rem; }
.data-row { display: flex; align-items: center; gap: 0.75rem; flex-wrap: wrap; margin: 0.5rem 0; }
.data-last { font-size: 0.9rem; opacity: 0.85; }
.data-notice { font-size: 0.9rem; border-radius: 0.4rem; padding: 0.4rem 0.6rem; }
.data-notice.ok { background: rgba(46, 125, 50, 0.25); }
.data-notice.error {
  background: rgba(255, 138, 128, 0.15);
  color: #ff8a80;
  display: flex;
  align-items: center;
  gap: 0.75rem;
  flex-wrap: wrap;
}
.data-settings .data-button {
  background-color: var(--secondaryColor);
  color: var(--accentColor);
  border: 1px solid var(--secondaryColor);
  border-radius: 0.4rem;
  padding: 0.4rem 0.8rem;
  cursor: pointer;
  font: inherit;
}
.data-settings .data-button:hover { border-color: var(--accentColor); }
.data-settings .data-button.primary { background-color: #2e7d32; border-color: #2e7d32; }
.data-settings .data-button:disabled { opacity: 0.6; cursor: default; }
</style>
