<template>
  <!-- T-010: settings for putting scheduled tasks on Google Calendar (owned by T-010). -->
  <div class="gcal-export-settings" data-testid="gcal-export-settings">
    <h2>Tasks on Google Calendar</h2>

    <label class="gcal-export-toggle">
      <input
        type="checkbox"
        data-testid="gcal-export-toggle"
        :checked="toggleChecked"
        :disabled="busy"
        @change="onToggle($event)"
      />
      <span>Add my scheduled tasks to Google Calendar</span>
    </label>
    <p class="gcal-export-hint">
      Tasks with a time go to a separate “{{ calendarName }}” calendar in your Google account.
      Moving, renaming or deleting them there updates the task here.
    </p>

    <div v-if="confirmingOff" class="gcal-export-confirm" data-testid="gcal-export-confirm-off">
      <p>Stop adding tasks to Google Calendar?</p>
      <label class="gcal-export-remove">
        <input type="checkbox" v-model="removeCalendar" data-testid="gcal-export-remove-calendar" />
        <span>Also remove the “{{ calendarName }}” calendar (and its events) from Google</span>
      </label>
      <div class="gcal-export-row">
        <BaseButton variant="primary" data-testid="gcal-export-turn-off" :disabled="busy" @click="turnOff">Turn off</BaseButton>
        <BaseButton variant="secondary" data-testid="gcal-export-cancel-off" :disabled="busy" @click="confirmingOff = false">Cancel</BaseButton>
      </div>
    </div>

    <dl v-if="exp.enabled" class="gcal-export-details">
      <dt>Calendar</dt>
      <dd data-testid="gcal-export-calendar">{{ calendarName }}</dd>
      <dt>Last sync</dt>
      <dd data-testid="gcal-export-last-sync">{{ lastSyncLabel }}</dd>
    </dl>

    <p v-if="busyText" class="gcal-export-hint" data-testid="gcal-export-busy">{{ busyText }}</p>
    <p v-if="errorText" class="gcal-notice error" data-testid="gcal-export-error">{{ errorText }}</p>
    <p v-if="message" class="gcal-notice ok" data-testid="gcal-export-message">{{ message }}</p>

    <div v-if="exp.enabled && !confirmingOff" class="gcal-export-row">
      <BaseButton variant="secondary" data-testid="gcal-export-sync-now" :disabled="busy" @click="syncNow">Sync now</BaseButton>
    </div>
  </div>
</template>

<script>
import { enableAll, syncAll, disableExport } from '@/googleCalendarExport.js';
import BaseButton from '@/components/GeneralComponents/BaseButton.vue';

const CALENDAR_NAME = 'Portfolio tasks';

export default {
  name: 'GoogleCalendarExportSettings',
  components: { BaseButton },
  props: {
    status: { type: Object, required: true }, // from getGoogleStatus()
  },
  emits: ['refresh-status'],
  data() {
    return {
      busy: false,
      busyText: '',
      confirmingOff: false,
      removeCalendar: false,
      localError: '',
      message: '',
      override: null, // export settings from our own last call, until the status is refreshed
    };
  },
  computed: {
    exp() {
      return this.override || (this.status && this.status.settings && this.status.settings.export) || {};
    },
    toggleChecked() {
      return !!this.exp.enabled && !this.confirmingOff;
    },
    calendarName() {
      return this.exp.calendarName || CALENDAR_NAME;
    },
    lastSyncLabel() {
      if (!this.exp.lastSyncAt) return 'Not yet';
      const d = new Date(this.exp.lastSyncAt);
      return Number.isNaN(d.getTime()) ? 'Not yet' : d.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
    },
    errorText() {
      if (this.localError) return this.localError;
      const err = this.exp.lastError;
      if (!err) return '';
      return typeof err === 'string' ? err : (err.message || 'Syncing with Google Calendar failed.');
    },
  },
  watch: {
    status() {
      this.override = null;
    },
  },
  methods: {
    onToggle(event) {
      this.message = '';
      this.localError = '';
      if (event.target.checked) {
        this.override = { ...this.exp, enabled: true }; // optimistic, so a failure un-checks the box
        this.turnOn();
      } else {
        // ask first; the checkbox stays unchecked while the confirmation is open
        this.removeCalendar = false;
        this.confirmingOff = true;
      }
    },
    applyResult(result) {
      if (result && result.export) this.override = { ...this.exp, ...result.export };
    },
    describe(result, verb) {
      if (!result) return '';
      const changes = (result.created || 0) + (result.updated || 0) + (result.deleted || 0);
      if (result.ok === false) return '';
      return changes ? `${verb}: ${changes} task${changes === 1 ? '' : 's'} updated in Google Calendar.` : `${verb}: everything is up to date.`;
    },
    errorFrom(error, fallback) {
      const code = error && error.response && error.response.data && error.response.data.error;
      return {
        not_connected: 'Google Calendar is not connected.',
        revoked: 'Google Calendar access was removed. Reconnect to keep syncing.',
        export_disabled: 'Adding tasks to Google Calendar is turned off.',
        calendar_deleted: 'The Portfolio tasks calendar was deleted in Google Calendar. Turn this on again to re-create it.',
      }[code] || fallback;
    },
    async run(text, fn) {
      this.busy = true;
      this.busyText = text;
      this.localError = '';
      this.message = '';
      try {
        await fn();
      } finally {
        this.busy = false;
        this.busyText = '';
        this.$emit('refresh-status');
      }
    },
    turnOn() {
      return this.run('Adding your scheduled tasks to Google Calendar…', async () => {
        try {
          const result = await enableAll();
          this.applyResult(result);
          this.message = this.describe(result, 'Turned on');
        } catch (error) {
          this.override = { ...this.exp, enabled: false };
          this.localError = this.errorFrom(error, 'Turning on failed. Please try again.');
        }
      });
    },
    turnOff() {
      const remove = this.removeCalendar;
      return this.run(remove ? 'Removing the calendar from Google…' : 'Turning off…', async () => {
        try {
          const result = await disableExport(remove);
          this.applyResult(result);
          this.confirmingOff = false;
          this.message = remove ? 'Turned off and removed the calendar from Google.' : 'Turned off. Your tasks stay in the Google calendar.';
        } catch (error) {
          this.localError = this.errorFrom(error, 'Turning off failed. Please try again.');
        }
      });
    },
    syncNow() {
      return this.run('Syncing…', async () => {
        try {
          const result = await syncAll();
          this.applyResult(result);
          this.message = this.describe(result, 'Synced');
        } catch (error) {
          this.localError = this.errorFrom(error, 'Syncing failed. Please try again.');
        }
      });
    },
  },
};
</script>

<style scoped>
.gcal-export-settings {
  margin-top: 1.25rem;
  padding-top: 1rem;
  border-top: 1px solid var(--secondaryColor);
}
.gcal-export-settings h2 { font-size: 1.1rem; margin: 0 0 0.5rem; }
.gcal-export-toggle, .gcal-export-remove {
  display: flex;
  align-items: flex-start;
  gap: 0.5rem;
  cursor: pointer;
  font-weight: 600;
}
.gcal-export-remove { font-weight: normal; }
.gcal-export-toggle input, .gcal-export-remove input { margin-top: 0.2rem; flex: none; width: 1rem; height: 1rem; }
/* Phones (T-028): the whole row is the tap target */
@media (max-width: 768px) {
  .gcal-export-toggle, .gcal-export-remove { min-height: var(--tap-target-min); align-items: center; }
  .gcal-export-toggle input, .gcal-export-remove input { margin-top: 0; width: 1.25rem; height: 1.25rem; }
}
.gcal-export-hint { opacity: 0.75; font-size: 0.9rem; margin: 0.35rem 0 0.5rem; }
.gcal-export-confirm {
  border: 1px solid var(--secondaryColor);
  border-radius: 0.4rem;
  padding: 0.6rem 0.75rem;
  margin: 0.5rem 0;
}
.gcal-export-confirm p { margin: 0 0 0.5rem; }
.gcal-export-row { display: flex; align-items: center; gap: 0.75rem; flex-wrap: wrap; margin: 0.5rem 0; }
.gcal-export-details {
  display: grid;
  grid-template-columns: max-content 1fr;
  gap: 0.25rem 1rem;
  margin: 0.5rem 0;
  font-size: 0.95rem;
}
.gcal-export-details dt { opacity: 0.75; }
.gcal-export-details dd { margin: 0; overflow-wrap: anywhere; }
.gcal-notice { font-size: 0.9rem; border-radius: 0.4rem; padding: 0.4rem 0.6rem; }
.gcal-notice.ok { background: rgba(46, 125, 50, 0.25); }
.gcal-notice.error { background: color-mix(in srgb, var(--color-error-text) 15%, transparent); color: var(--color-error-text); }
</style>
