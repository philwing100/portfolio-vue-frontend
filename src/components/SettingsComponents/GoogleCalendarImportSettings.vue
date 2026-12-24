<template>
  <!-- T-009: settings for showing Google Calendar events in the app (owned by T-009). -->
  <div class="gcal-import-settings" data-testid="gcal-import-settings">
    <h2>Google events in the app</h2>

    <label class="gcal-check">
      <input
        type="checkbox"
        data-testid="gcal-import-enabled"
        :checked="enabled"
        :disabled="saving"
        @change="setEnabled($event.target.checked)"
      />
      Show Google Calendar events on the dashboard
    </label>

    <template v-if="enabled">
      <div class="gcal-calendars">
        <p class="gcal-subhead">Calendars to show</p>
        <p v-if="calendarsLoading" class="gcal-hint">Loading your calendars…</p>
        <p v-else-if="calendarsError" class="gcal-error" data-testid="gcal-import-calendars-error">
          Couldn't load your calendars.
          <BaseButton variant="ghost" size="sm" @click="loadCalendars">Try again</BaseButton>
        </p>
        <template v-else>
          <label
            v-for="cal in visibleCalendars"
            :key="cal.id"
            class="gcal-check"
            data-testid="gcal-import-calendar"
            :data-id="cal.id"
          >
            <input
              type="checkbox"
              :checked="isChecked(cal)"
              :disabled="saving"
              @change="toggleCalendar(cal, $event.target.checked)"
            />
            <span class="gcal-swatch" :style="{ backgroundColor: cal.backgroundColor || '#039be5' }"></span>
            <span class="gcal-cal-name">{{ cal.summary }}</span>
            <span v-if="cal.primary" class="gcal-hint">(primary)</span>
          </label>
        </template>
      </div>

      <div class="gcal-sync-row">
        <span data-testid="gcal-import-last-synced">Last synced: {{ lastSyncedLabel }}</span>
        <BaseButton variant="secondary"
          data-testid="gcal-import-sync-now"
          :disabled="syncing"
          @click="syncNow"
        >{{ syncing ? 'Syncing…' : 'Sync now' }}</BaseButton>
      </div>
      <p v-if="message" class="gcal-hint" data-testid="gcal-import-message">{{ message }}</p>
      <p v-if="lastError" class="gcal-error" data-testid="gcal-import-error">{{ lastError }}</p>
    </template>
  </div>
</template>

<script>
import { saveGoogleSettings, listGoogleCalendars } from '@/googleCalendar.js';
import {
  getGoogleImportState, syncGoogleEventsNow, invalidateGoogleImport, clearGoogleEventsCache,
} from '@/googleCalendarEvents.js';
import BaseButton from '@/components/GeneralComponents/BaseButton.vue';

export default {
  name: 'GoogleCalendarImportSettings',
  components: { BaseButton },
  props: {
    status: { type: Object, required: true }, // from getGoogleStatus()
  },
  emits: ['refresh-status'],
  data() {
    return {
      calendars: [],
      calendarsLoading: false,
      calendarsError: false,
      saving: false,
      syncing: false,
      // local copy of settings.import so the UI reacts before the status is reloaded
      localSettings: null,
      syncedAt: null,
      lastError: null,
      message: '',
      now: Date.now(),
      clockTimer: null,
    };
  },
  computed: {
    settings() {
      return this.localSettings || (this.status.settings && this.status.settings.import) || {};
    },
    enabled() {
      return this.settings.enabled !== false;
    },
    selectedIds() {
      return Array.isArray(this.settings.calendarIds) ? this.settings.calendarIds : ['primary'];
    },
    // The calendar T-010 creates for exported tasks only holds the app's own tasks: not offered here.
    visibleCalendars() {
      const exportId = this.status.settings && this.status.settings.export && this.status.settings.export.calendarId;
      return this.calendars.filter((c) => c.id !== exportId);
    },
    lastSyncedLabel() {
      if (!this.syncedAt) return 'never';
      const diff = this.now - new Date(this.syncedAt).getTime();
      if (diff < 60 * 1000) return 'just now';
      if (diff < 60 * 60 * 1000) return `${Math.round(diff / 60000)} min ago`;
      return new Date(this.syncedAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
    },
  },
  watch: {
    'status.settings': {
      deep: true,
      handler() { this.localSettings = null; },
    },
  },
  created() {
    if (this.enabled) this.loadCalendars();
    this.loadState();
    this.clockTimer = setInterval(() => { this.now = Date.now(); }, 30 * 1000);
  },
  beforeUnmount() {
    clearInterval(this.clockTimer);
  },
  methods: {
    isChecked(cal) {
      return this.selectedIds.includes(cal.id) || (cal.primary && this.selectedIds.includes('primary'));
    },
    async loadCalendars() {
      this.calendarsLoading = true;
      this.calendarsError = false;
      try {
        this.calendars = await listGoogleCalendars();
      } catch (e) {
        this.calendarsError = true;
      } finally {
        this.calendarsLoading = false;
      }
    },
    async loadState() {
      try {
        this.applyState(await getGoogleImportState());
      } catch (e) {
        // not connected / offline: nothing to show
      }
    },
    applyState(state) {
      if (!state) return;
      this.syncedAt = state.syncedAt || null;
      this.lastError = state.lastError || null;
      this.now = Date.now();
    },
    async save(value) {
      this.saving = true;
      this.message = '';
      try {
        const settings = await saveGoogleSettings('import', value);
        this.localSettings = (settings && settings.import) || { ...this.settings, ...value };
        invalidateGoogleImport();
        this.$emit('refresh-status');
        return true;
      } catch (e) {
        this.message = 'Saving failed. Please try again.';
        return false;
      } finally {
        this.saving = false;
      }
    },
    async setEnabled(on) {
      if (!(await this.save({ enabled: on }))) return;
      if (!on) {
        clearGoogleEventsCache();
      } else {
        if (!this.calendars.length) this.loadCalendars();
        this.syncNow();
      }
    },
    async toggleCalendar(cal, on) {
      const ids = new Set(this.calendars.filter((c) => this.isChecked(c)).map((c) => c.id));
      if (on) ids.add(cal.id);
      else ids.delete(cal.id);
      if (await this.save({ calendarIds: [...ids] })) this.syncNow();
    },
    async syncNow() {
      this.syncing = true;
      this.message = '';
      try {
        const result = await syncGoogleEventsNow();
        this.applyState(result);
        if (result.throttled) this.message = 'Synced a moment ago; try again in a few seconds.';
        else if (result.backingOff) this.message = 'Google asked us to slow down; syncing again shortly.';
        else if (result.stale) this.message = 'Google is slow to answer; the sync continues in the background.';
      } catch (e) {
        const code = e && e.response && e.response.data && e.response.data.error;
        if (code === 'revoked' || code === 'not_connected') this.$emit('refresh-status');
        else this.message = 'Sync failed. Please try again.';
      } finally {
        this.syncing = false;
      }
    },
  },
};
</script>

<style scoped>
.gcal-import-settings {
  margin: 1rem 0;
  padding: 0.75rem 1rem;
  border: 1px solid var(--secondaryColor);
  border-radius: 0.5rem;
}
.gcal-import-settings h2 { font-size: 1.1rem; margin: 0 0 0.5rem; }
.gcal-check {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  margin: 0.3rem 0;
  cursor: pointer;
  min-width: 0;
}
.gcal-check input { flex: 0 0 auto; width: 1rem; height: 1rem; cursor: pointer; }
/* Phones (T-028): the whole row is the tap target */
@media (max-width: 768px) {
  .gcal-check { min-height: var(--tap-target-min); margin: 0; }
  .gcal-check input { width: 1.25rem; height: 1.25rem; }
}
.gcal-calendars { margin: 0.5rem 0 0.25rem 0.25rem; }
.gcal-subhead { margin: 0.25rem 0; font-weight: 600; font-size: 0.9rem; }
.gcal-swatch { flex: 0 0 0.75rem; width: 0.75rem; height: 0.75rem; border-radius: 0.2rem; }
.gcal-cal-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.gcal-hint { opacity: 0.75; font-size: 0.85rem; margin: 0.25rem 0; }
.gcal-error {
  font-size: 0.9rem;
  border-radius: 0.4rem;
  padding: 0.4rem 0.6rem;
  background: color-mix(in srgb, var(--color-error-text) 15%, transparent);
  color: var(--color-error-text);
}
.gcal-sync-row { display: flex; align-items: center; gap: 0.75rem; flex-wrap: wrap; margin-top: 0.5rem; font-size: 0.9rem; }
</style>
