// T-010: fake backend handlers for the Google Calendar export endpoints
// (/api/google-calendar/export/{enable,sync,disable}), added to a MockApi with mockApi.on(...).
//
//   const gx = installExportMock(mockApi, { enabled: true });
//   gx.onSync = (body) => ({ changedDates: [...] })   // customise a sync answer (may edit mockApi lists)
//   gx.calls('sync')                                   // [{ body, at }]
//   gx.fail('enable', 409, 'calendar_deleted')         // next call answers with an error

const CALENDAR_ID = 'export-cal@group.calendar.google.com';

function installExportMock(mockApi, { enabled = false, connected = true, exportSettings = {} } = {}) {
  if (connected) {
    mockApi.connectGoogle({
      settings: {
        export: enabled
          ? { enabled: true, calendarId: CALENDAR_ID, calendarName: 'Portfolio tasks', timeZone: 'UTC', lastSyncAt: null, lastError: null, ...exportSettings }
          : { ...exportSettings },
      },
    });
  }

  const gx = {
    requests: [],      // { name, body, at }
    onSync: null,      // (body) => partial result (or Promise)
    onEnable: null,    // (body) => partial result
    failures: {},      // name -> { status, error }
    calls(name) { return this.requests.filter((r) => r.name === name); },
    fail(name, status, error) { this.failures[name] = { status, error }; },
    get exportSettings() { return (mockApi.google.settings && mockApi.google.settings.export) || {}; },
  };

  const reply = (route, status, data) => route.fulfill({
    status, contentType: 'application/json', headers: mockApi.cors(), body: JSON.stringify(data),
  });
  const setExport = (value) => {
    mockApi.google.settings = { ...mockApi.google.settings, export: { ...gx.exportSettings, ...value } };
    return mockApi.google.settings.export;
  };

  const handler = (name, fn) => async (route, body, req) => {
    gx.requests.push({ name, body, at: Date.now(), headers: req.headers() });
    if (!req.headers().authorization) return reply(route, 401, { message: 'No token provided' });
    const failure = gx.failures[name];
    if (failure) {
      delete gx.failures[name];
      return reply(route, failure.status, { error: failure.error });
    }
    if (mockApi.google.status === 'revoked') return reply(route, 409, { error: 'revoked' });
    if (!mockApi.google.connected) return reply(route, 409, { error: 'not_connected' });
    return fn(route, body || {});
  };

  const result = (extra) => ({
    ok: true, changedDates: [], more: false, created: 0, updated: 0, deleted: 0, pulled: 0, conflicts: 0, ...extra,
  });

  mockApi.on('POST', '/google-calendar/export/sync', handler('sync', async (route, body) => {
    if (!gx.exportSettings.enabled) return reply(route, 409, { error: 'export_disabled' });
    const custom = gx.onSync ? (await gx.onSync(body)) || {} : {};
    const exp = setExport({ lastSyncAt: new Date().toISOString(), lastError: null, timeZone: body.timeZone });
    return reply(route, 200, result({ ...custom, export: { ...exp, ...(custom.export || {}) } }));
  }));

  mockApi.on('POST', '/google-calendar/export/enable', handler('enable', async (route, body) => {
    const custom = gx.onEnable ? (await gx.onEnable(body)) || {} : {};
    const exp = setExport({
      enabled: true, calendarId: gx.exportSettings.calendarId || CALENDAR_ID, calendarName: 'Portfolio tasks',
      timeZone: body.timeZone, lastSyncAt: new Date().toISOString(), lastError: null,
    });
    return reply(route, 200, result({ created: 3, ...custom, export: exp }));
  }));

  mockApi.on('POST', '/google-calendar/export/disable', handler('disable', async (route, body) => {
    const remove = !!body.removeCalendar;
    const exp = setExport({ enabled: false, lastError: null, ...(remove ? { calendarId: null, lastPullAt: null } : {}) });
    return reply(route, 200, { ok: true, removedCalendar: remove, export: exp });
  }));

  return gx;
}

module.exports = { installExportMock, CALENDAR_ID };
