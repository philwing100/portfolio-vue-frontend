<template>
  <section class="gcal-settings" data-testid="gcal-settings">
    <h1>Google Calendar</h1>

    <p v-if="notice" class="gcal-notice" :class="notice.kind" data-testid="gcal-notice">{{ notice.text }}</p>

    <p v-if="!isAuth" class="gcal-hint" data-testid="gcal-login-needed">Log in with Google to connect your calendar.</p>

    <template v-else-if="loading">
      <p class="gcal-hint">Checking connection…</p>
    </template>

    <template v-else-if="loadError">
      <p class="gcal-notice error" data-testid="gcal-load-error">Couldn't check the Google Calendar connection.</p>
      <button type="button" class="gcal-button" @click="refresh">Try again</button>
    </template>

    <template v-else-if="status && status.status === 'revoked'">
      <p class="gcal-notice error" data-testid="gcal-revoked">
        Google Calendar access was removed or expired. Reconnect to keep syncing.
      </p>
      <div class="gcal-row">
        <button type="button" class="gcal-button primary" data-testid="gcal-connect" :disabled="busy" @click="connect">Reconnect</button>
        <button type="button" class="gcal-button" data-testid="gcal-disconnect" :disabled="busy" @click="disconnect">Disconnect</button>
      </div>
    </template>

    <template v-else-if="status && status.connected">
      <div class="gcal-row">
        <span class="gcal-connected" data-testid="gcal-connected">Connected as {{ status.email }}</span>
        <button type="button" class="gcal-button" data-testid="gcal-disconnect" :disabled="busy" @click="disconnect">Disconnect</button>
      </div>
      <GoogleCalendarImportSettings :status="status" @refresh-status="refresh" />
      <GoogleCalendarExportSettings :status="status" @refresh-status="refresh" />
    </template>

    <template v-else>
      <p class="gcal-hint">
        Connect your Google Calendar to see your Google events here and put your scheduled tasks on Google Calendar.
      </p>
      <button type="button" class="gcal-button primary" data-testid="gcal-connect" :disabled="busy" @click="connect">
        Connect Google Calendar
      </button>
    </template>
  </section>
</template>

<script>
import GoogleCalendarImportSettings from './GoogleCalendarImportSettings.vue';
import GoogleCalendarExportSettings from './GoogleCalendarExportSettings.vue';
import { getGoogleStatus, startGoogleConnect, disconnectGoogle, connectErrorMessage } from '@/googleCalendar.js';

export default {
  name: 'GoogleCalendarSettings',
  components: { GoogleCalendarImportSettings, GoogleCalendarExportSettings },
  data() {
    return { status: null, loading: false, loadError: false, busy: false, notice: null };
  },
  computed: {
    isAuth() {
      return !!this.$store.state.isAuthenticated;
    },
  },
  watch: {
    isAuth(now) {
      if (now) this.refresh();
    },
  },
  created() {
    this.readRedirectResult();
    if (this.isAuth) this.refresh();
  },
  methods: {
    // The backend's OAuth callback redirects to /settings?google=connected|error&reason=...
    readRedirectResult() {
      const { google, reason } = this.$route?.query || {};
      if (google === 'connected') this.notice = { kind: 'ok', text: 'Google Calendar connected.' };
      if (google === 'error') this.notice = { kind: 'error', text: connectErrorMessage(reason) };
      if (google) {
        const query = { ...this.$route.query };
        delete query.google;
        delete query.reason;
        this.$router.replace({ query }).catch(() => {});
      }
    },
    async refresh() {
      this.loading = !this.status;
      this.loadError = false;
      try {
        this.status = await getGoogleStatus();
      } catch (e) {
        this.loadError = true;
      } finally {
        this.loading = false;
      }
    },
    async connect() {
      this.busy = true;
      try {
        // true = Android app: consent ran in the system browser, which is closed now.
        if (await startGoogleConnect()) {
          this.busy = false;
          await this.refresh();
        }
      } catch (e) {
        this.notice = { kind: 'error', text: connectErrorMessage() };
        this.busy = false;
      }
    },
    async disconnect() {
      this.busy = true;
      try {
        await disconnectGoogle();
        this.status = { connected: false, status: null, settings: {} };
        this.notice = { kind: 'ok', text: 'Google Calendar disconnected.' };
      } catch (e) {
        this.notice = { kind: 'error', text: 'Disconnecting failed. Please try again.' };
      } finally {
        this.busy = false;
      }
    },
  },
};
</script>

<style scoped>
.gcal-settings {
  color: var(--accentColor);
  padding: 1rem 1.5rem 2rem;
  max-width: 60rem;
}
.gcal-settings h1 { margin: 0 0 0.5rem; }
.gcal-hint { opacity: 0.75; font-size: 0.9rem; }
.gcal-row { display: flex; align-items: center; gap: 0.75rem; flex-wrap: wrap; margin: 0.5rem 0; }
.gcal-connected { font-weight: 600; }
.gcal-notice { font-size: 0.9rem; border-radius: 0.4rem; padding: 0.4rem 0.6rem; }
.gcal-notice.ok { background: rgba(46, 125, 50, 0.25); }
.gcal-notice.error { background: rgba(255, 138, 128, 0.15); color: #ff8a80; }
.gcal-settings .gcal-button {
  background-color: var(--secondaryColor);
  color: var(--accentColor);
  border: 1px solid var(--secondaryColor);
  border-radius: 0.4rem;
  padding: 0.4rem 0.8rem;
  cursor: pointer;
  font: inherit;
}
.gcal-settings .gcal-button:hover { border-color: var(--accentColor); }
.gcal-settings .gcal-button.primary { background-color: #2e7d32; border-color: #2e7d32; }
.gcal-settings .gcal-button:disabled { opacity: 0.6; cursor: default; }
</style>
