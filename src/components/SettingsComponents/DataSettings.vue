<template>
  <section class="data-settings" data-testid="data-settings">
    <h1>Your data</h1>
    <p class="data-hint">
      Download a backup of everything the app holds for you: every day's lists, the backlog, recurring
      tasks, habits, flashcard decks with their study progress, and this device's settings.
      <template v-if="!isAuth">You're logged out, so it contains what's saved on this device.</template>
    </p>

    <div class="data-row">
      <BaseButton variant="primary"
        data-testid="data-download"
        :disabled="busy"
        @click="download"
      >{{ busy ? 'Preparing…' : 'Download backup' }}</BaseButton>
      <span class="data-last" data-testid="data-last-backup">Last backup: {{ lastBackupText }}</span>
    </div>

    <p v-if="summary" class="data-notice ok" data-testid="data-summary">{{ summary }}</p>
    <p v-if="error" class="data-notice error" data-testid="data-error" role="alert">
      {{ error }}
      <BaseButton variant="secondary" data-testid="data-retry" :disabled="busy" @click="download">Retry</BaseButton>
    </p>

    <!-- Restore (T-042): pick a file → checked here → preview (server dryRun) → Restore -->
    <h2 class="data-subhead">Restore</h2>
    <p class="data-hint">
      Bring back data from a backup file. Nothing here is replaced unless you choose that.
    </p>
    <div class="data-row">
      <BaseButton variant="secondary" data-testid="data-restore-pick" :disabled="restoreBusy" @click="pickFile">
        Restore from backup…
      </BaseButton>
      <input
        ref="file"
        type="file"
        accept=".json,application/json"
        class="data-file-input"
        data-testid="data-restore-file"
        aria-label="Backup file to restore"
        tabindex="-1"
        @change="onFile"
      />
    </div>

    <p v-if="restoreError" class="data-notice error" data-testid="data-restore-error" role="alert">{{ restoreError }}</p>
    <p v-if="restoreMessage" class="data-notice ok" data-testid="data-restore-summary" role="status">{{ restoreMessage }}</p>

    <div v-if="preview" class="restore-preview" data-testid="restore-preview">
      <p class="restore-file">
        <strong>{{ preview.fileName }}</strong>
        <span v-if="preview.exportedAt"> · made {{ preview.exportedAt }}</span>
        <span v-if="preview.email" data-testid="restore-account"> · backup of {{ preview.email }}</span>
      </p>
      <p v-if="emailMismatch" class="data-notice warn" data-testid="restore-account-warning" role="alert">
        This backup belongs to {{ preview.email }}, but you're signed in as {{ currentEmail }}. Restoring adds
        its data to this account.
      </p>
      <p class="restore-counts" data-testid="restore-counts">{{ preview.text }}</p>
      <p v-if="preview.conflictDates.length" class="restore-dates" data-testid="restore-conflict-dates">
        Days that differ: {{ preview.conflictDates.slice(0, 10).join(', ') }}<template
          v-if="preview.conflictDates.length > 10"> and {{ preview.conflictDates.length - 10 }} more</template>
      </p>

      <fieldset v-if="preview.hasConflicts" class="restore-policy" data-testid="restore-policy">
        <legend>Where the backup and this account differ</legend>
        <label class="restore-choice">
          <input v-model="policy" type="radio" name="restore-policy" value="keep" data-testid="restore-keep" />
          Keep what's here
        </label>
        <label class="restore-choice">
          <input v-model="policy" type="radio" name="restore-policy" value="replace" data-testid="restore-replace" />
          Use the backup's
        </label>
      </fieldset>

      <div class="data-row">
        <BaseButton variant="primary" data-testid="restore-apply" :loading="restoreBusy" @click="onRestore">Restore</BaseButton>
        <BaseButton variant="secondary" data-testid="restore-cancel" :disabled="restoreBusy" @click="resetRestore">Cancel</BaseButton>
      </div>
    </div>

    <ConfirmDialog
      :isOpen="confirmReplace"
      title="Replace with the backup's copy?"
      :message="replaceMessage"
      confirmLabel="Replace"
      @confirm="applyNow"
      @close="confirmReplace = false"
    />
  </section>
</template>

<script>
// Settings → Your data (T-035 download, T-042 restore). Logic in src/backup.js / src/backupFormat.js.
import {
  buildBackup, downloadBackup, summarizeBackup, summaryText, getLastExportedAt, setLastExportedAt,
  previewRestore, applyRestore, clearRestoredCaches,
} from '@/backup.js';
import {
  parseBackupText, planDeviceRestore, applyDeviceRestore, previewText, restoredText,
} from '@/backupFormat.js';
import BaseButton from '@/components/GeneralComponents/BaseButton.vue';
import ConfirmDialog from '@/components/ConfirmDialog.vue';

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export default {
  name: 'DataSettings',
  components: { BaseButton, ConfirmDialog },
  emits: ['restored'],
  data() {
    return {
      busy: false,
      error: null,
      summary: null,
      lastExportedAt: getLastExportedAt(),
      // restore
      restoreBusy: false,
      restoreError: null,
      restoreMessage: null,
      backup: null,
      preview: null,
      policy: 'keep',
      confirmReplace: false,
    };
  },
  computed: {
    isAuth() {
      return !!this.$store.state.isAuthenticated;
    },
    currentEmail() {
      return this.$store.state.user?.email || null;
    },
    emailMismatch() {
      return !!(this.isAuth && this.preview?.email && this.currentEmail
        && this.preview.email.toLowerCase() !== this.currentEmail.toLowerCase());
    },
    lastBackupText() {
      if (!this.lastExportedAt) return 'never';
      const d = new Date(this.lastExportedAt);
      if (Number.isNaN(d.getTime())) return 'never';
      return d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
    },
    replaceMessage() {
      if (!this.preview) return '';
      const n = this.preview.conflictCount;
      return `${plural(n, 'item')} that differ${n === 1 ? 's' : ''} will be overwritten with the backup's copy. This can't be undone.`;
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

    // ── restore ──
    pickFile() {
      this.$refs.file.value = '';
      this.$refs.file.click();
    },
    resetRestore() {
      this.backup = null;
      this.preview = null;
      this.policy = 'keep';
      this.confirmReplace = false;
      if (this.$refs.file) this.$refs.file.value = '';
    },
    async onFile(event) {
      const file = event.target.files && event.target.files[0];
      if (!file) return;
      this.resetRestore();
      this.restoreError = null;
      this.restoreMessage = null;
      this.restoreBusy = true;
      try {
        const { backup, check } = parseBackupText(await file.text());
        if (!check.ok) {
          this.restoreError = check.message;
          return;
        }
        const devicePlan = planDeviceRestore(backup, window.localStorage, { loggedIn: this.isAuth });
        let serverPlan = null;
        if (this.isAuth) serverPlan = await previewRestore(backup, 'keep');
        this.backup = backup;
        const conflictDates = serverPlan ? serverPlan.lists.conflictDates || [] : [];
        const serverConflicts = serverPlan ? serverPlan.lists.conflict : 0;
        const conflictCount = serverConflicts + devicePlan.conflict.length;
        const exported = backup.exportedAt ? new Date(backup.exportedAt) : null;
        this.preview = {
          fileName: file.name,
          exportedAt: exported && !Number.isNaN(exported.getTime())
            ? exported.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : null,
          email: backup.account?.email || null,
          serverPlan,
          devicePlan,
          conflictDates,
          conflictCount,
          hasConflicts: conflictCount > 0,
          text: previewText({ serverPlan, devicePlan }),
        };
      } catch (e) {
        this.restoreError = e?.response?.data?.error === 'unsupported_backup'
          ? "This isn't a backup the server can read."
          : "Couldn't check the backup with the server. Nothing was restored.";
      } finally {
        this.restoreBusy = false;
      }
    },
    onRestore() {
      if (!this.preview || this.restoreBusy) return;
      if (this.policy === 'replace' && this.preview.hasConflicts) {
        this.confirmReplace = true;
        return;
      }
      this.applyNow();
    },
    async applyNow() {
      this.confirmReplace = false;
      if (!this.preview || this.restoreBusy) return;
      const { backup, policy } = this;
      const { devicePlan } = this.preview;
      this.restoreBusy = true;
      this.restoreError = null;
      try {
        let applied = null;
        if (this.isAuth) {
          ({ applied } = await applyRestore(backup, policy));
          // server data changed: drop this device's copies so the pages load the restored rows
          const kept = new Set(policy === 'replace' ? [] : this.preview.conflictDates);
          const dates = (backup.lists || [])
            .filter((e) => e.parent_page === 'dashboard' && e.date && !kept.has(e.date))
            .map((e) => e.date);
          clearRestoredCaches({ dates, pages: applied.lists.replacedPages || [] });
        }
        const deviceKeys = applyDeviceRestore(backup, devicePlan, window.localStorage, policy);
        this.restoreMessage = restoredText({ applied, deviceKeys });
        this.$emit('restored', { keys: deviceKeys, applied });
        this.resetRestore();
      } catch (e) {
        this.restoreError = "The restore didn't go through. Nothing was restored.";
      } finally {
        this.restoreBusy = false;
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
.data-subhead { font-size: 1.1rem; margin: 1.5rem 0 0.25rem; }
.data-hint { opacity: 0.75; font-size: 0.9rem; }
.data-row { display: flex; align-items: center; gap: 0.75rem; flex-wrap: wrap; margin: 0.5rem 0; }
.data-last { font-size: 0.9rem; opacity: 0.85; }
.data-notice { font-size: 0.9rem; border-radius: var(--radius-md); padding: 0.4rem 0.6rem; }
.data-notice.ok { background: color-mix(in srgb, var(--color-success) 25%, transparent); }
.data-notice.warn { background: color-mix(in srgb, var(--color-danger) 20%, transparent); border: 1px solid var(--color-danger); }
.data-notice.error {
  background: color-mix(in srgb, var(--color-error-text) 15%, transparent);
  color: var(--color-error-text);
  display: flex;
  align-items: center;
  gap: 0.75rem;
  flex-wrap: wrap;
}
/* the real file input is hidden; the button opens it (tests set files on it directly) */
.data-file-input {
  display: none;
}
.restore-preview {
  border: 1px solid var(--secondaryColor);
  border-radius: var(--radius-lg);
  padding: var(--space-3) var(--space-4);
  margin-top: var(--space-2);
}
.restore-file { margin: 0 0 var(--space-2); font-size: 0.9rem; overflow-wrap: anywhere; }
.restore-counts { margin: var(--space-2) 0; }
.restore-dates { font-size: 0.9rem; opacity: 0.85; overflow-wrap: anywhere; }
.restore-policy {
  border: none;
  padding: 0;
  margin: var(--space-3) 0;
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
}
.restore-policy legend { font-weight: 600; margin-bottom: var(--space-1); padding: 0; }
.restore-choice { display: flex; align-items: center; gap: var(--space-2); cursor: pointer; }
@media (max-width: 768px) {
  .restore-choice { min-height: var(--tap-target-min); }
  .restore-choice input { width: 1.25rem; height: 1.25rem; }
}
</style>
