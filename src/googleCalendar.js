// Google Calendar connection API (shared foundation for T-009 / T-010).
// Tokens stay on the backend; the frontend only sees status and settings.
import { instance as axios } from './axios';

/** { connected, status: 'connected'|'revoked'|null, email, scopes, connectedAt, settings } */
export async function getGoogleStatus() {
  const { data } = await axios.get('/google-calendar/status');
  return data;
}

/** Start the consent flow: the backend returns Google's consent URL and the page navigates there. */
export async function startGoogleConnect() {
  const { data } = await axios.post('/google-calendar/connect');
  window.location.assign(data.url);
}

export async function disconnectGoogle() {
  const { data } = await axios.post('/google-calendar/disconnect');
  return data;
}

/** Merge `value` into settings[section] ('import' | 'export'); returns all settings. */
export async function saveGoogleSettings(section, value) {
  const { data } = await axios.post('/google-calendar/settings', { section, value });
  return data.settings;
}

/** The user's Google calendars: [{ id, summary, primary, accessRole, backgroundColor }] */
export async function listGoogleCalendars() {
  const { data } = await axios.get('/google-calendar/calendars');
  return data.calendars;
}

/** Message for the ?google=error&reason=... the backend redirects to after consent. */
export function connectErrorMessage(reason) {
  return {
    denied: 'Google Calendar access was not granted.',
    wrong_account: 'Please connect the same Google account you log in with.',
    missing_scopes: 'Please allow all requested calendar permissions to connect.',
    bad_state: 'The connection link expired. Please try again.',
    no_refresh_token: 'Google did not grant offline access. Please try again.',
  }[reason] || 'Connecting Google Calendar failed. Please try again.';
}
