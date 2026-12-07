// T-009: fake of the backend's Google Calendar import endpoints (/api/google-calendar/import/*)
// for UI tests, on top of the shared MockApi (./mock-api.js). Use the `gcal` fixture:
//
//   const { test, expect, timedEvent, allDayEvent } = require('./support/mock-gcal-import');
//   test('...', async ({ page, mockApi, login, gcal }) => {
//     mockApi.connectGoogle();
//     gcal.events = [timedEvent({ summary: 'Dentist', start: '2026-12-09T14:00:00Z', end: '...' })];
//   });
//
// The fixture also answers https://calendar.google.com/** locally, so clicking an event's
// link (it opens in a new tab) never reaches the real Google.
const base = require('./fixtures');

const DAY_MS = 24 * 60 * 60 * 1000;
let counter = 0;

/** A timed event as the backend returns it (start/end: ISO instants). */
function timedEvent({ id, summary = 'Event', start, end, color = '#039be5', calendarId = 'test@example.com', location = null, htmlLink } = {}) {
  const eventId = id || `evt${++counter}`;
  return {
    id: `${calendarId}/${eventId}`, calendarId, eventId, summary, location, status: 'confirmed',
    allDay: false, start: new Date(start).toISOString(), end: new Date(end || Date.parse(start) + 3600e3).toISOString(),
    startDate: null, endDate: null, color,
    htmlLink: htmlLink === undefined ? `https://calendar.google.com/calendar/event?eid=${eventId}` : htmlLink,
    recurringEventId: null,
  };
}

/** An all-day event (startDate .. endDate exclusive, YYYY-MM-DD). */
function allDayEvent({ id, summary = 'All day', startDate, endDate, color = '#33b679', calendarId = 'test@example.com' } = {}) {
  const eventId = id || `evt${++counter}`;
  const end = endDate || new Date(Date.parse(`${startDate}T00:00:00Z`) + DAY_MS).toISOString().slice(0, 10);
  return {
    id: `${calendarId}/${eventId}`, calendarId, eventId, summary, location: null, status: 'confirmed',
    allDay: true, start: null, end: null, startDate, endDate: end, color,
    htmlLink: `https://calendar.google.com/calendar/event?eid=${eventId}`, recurringEventId: null,
  };
}

const addDays = (ymd, n) => new Date(Date.parse(`${ymd}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);

class FakeGcalImport {
  constructor(mockApi) {
    this.mockApi = mockApi;
    this.events = [];           // what GET /events serves (filtered by range)
    this.syncedAt = new Date().toISOString();
    this.stale = false;
    this.lastError = null;
    this.latencyMs = 0;         // delay for GET /events
    this.failStatus = null;     // answer GET /events with this status (e.g. 500, 409)
    this.syncResult = {};       // merged into the POST /sync answer (e.g. { throttled: true })
    this.eventCalls = [];       // [{ from, to, force }]
    this.syncCalls = 0;
  }

  install() {
    const m = this.mockApi;
    const json = (route, status, data) => route.fulfill({
      status, contentType: 'application/json', headers: m.cors(), body: JSON.stringify(data),
    });
    // auth + connection like the real backend; returns a response promise when the request is refused
    const refuse = (route, req) => {
      const token = (req.headers().authorization || '').replace(/^Bearer\s+/i, '');
      if (!m.validTokens.has(token)) return json(route, 401, { message: 'Invalid or expired token' });
      if (!m.google.status) return json(route, 409, { error: 'not_connected' });
      if (m.google.status === 'revoked') return json(route, 409, { error: 'revoked' });
      return null;
    };
    const enabled = () => m.google.settings?.import?.enabled !== false;
    const summary = () => ({ syncedAt: this.syncedAt, lastError: this.lastError, backoffUntil: null, calendars: [] });

    m.on('GET', '/google-calendar/import/events', async (route, body, req) => {
      const refused = refuse(route, req);
      if (refused) return refused;
      const url = new URL(req.url());
      const from = url.searchParams.get('from');
      const to = url.searchParams.get('to');
      this.eventCalls.push({ from, to, force: url.searchParams.get('force') === '1' });
      if (this.latencyMs) await new Promise((r) => setTimeout(r, this.latencyMs));
      if (this.failStatus) return json(route, this.failStatus, { error: this.failStatus === 409 ? 'not_connected' : 'server_error' });
      if (!enabled()) return json(route, 200, { enabled: false, events: [], ...summary() });
      // like the backend: one extra day on each side (the browser places events on local days)
      const lo = Date.parse(`${addDays(from, -1)}T00:00:00Z`);
      const hi = Date.parse(`${addDays(to, 2)}T00:00:00Z`);
      const events = this.events.filter((e) => (e.allDay
        ? e.startDate < addDays(to, 2) && e.endDate > addDays(from, -1)
        : Date.parse(e.start) < hi && Date.parse(e.end) > lo));
      return json(route, 200, { enabled: true, from, to, events, stale: this.stale, ...summary() });
    });

    m.on('POST', '/google-calendar/import/sync', async (route, body, req) => {
      const refused = refuse(route, req);
      if (refused) return refused;
      this.syncCalls += 1;
      if (!this.syncResult.throttled && !this.syncResult.backingOff) this.syncedAt = new Date().toISOString();
      return json(route, 200, { enabled: enabled(), synced: true, throttled: false, backingOff: false, stale: false, ...summary(), ...this.syncResult });
    });

    m.on('GET', '/google-calendar/import/state', async (route, body, req) => {
      const refused = refuse(route, req);
      if (refused) return refused;
      return json(route, 200, { enabled: enabled(), calendarIds: m.google.settings?.import?.calendarIds || ['primary'], ...summary() });
    });
  }

  /** Requests the page made to any /google-calendar/import endpoint. */
  importRequests() {
    return this.mockApi.requests.filter((r) => r.path.startsWith('/google-calendar/import'));
  }
}

const test = base.test.extend({
  gcal: async ({ mockApi, page }, use) => {
    const g = new FakeGcalImport(mockApi);
    g.install();
    await page.context().route('https://calendar.google.com/**', (route) => route.fulfill({
      status: 200, contentType: 'text/html', body: '<title>Google Calendar (fake)</title><p>fake Google Calendar</p>',
    }));
    await use(g);
  },
});

module.exports = { test, expect: base.expect, ymd: base.ymd, timedEvent, allDayEvent, FakeGcalImport };
