// In-browser fake of the backend API (http://localhost:3000/api/**) for UI tests.
// Each test gets a fresh MockApi via the `mockApi` fixture in ./fixtures.js, so tests are
// independent of the real backend and never write to the real database.

const API_ORIGIN = 'http://localhost:3000';

function b64url(obj) {
  return Buffer.from(JSON.stringify(obj)).toString('base64url');
}

/**
 * Build an unsigned JWT-shaped token. The frontend only decodes it (iat/exp);
 * the mock API decides whether it is "valid".
 */
function makeToken({ id = 1, email = 'test@example.com', iat, exp, label = 'tok' } = {}) {
  const now = Math.floor(Date.now() / 1000);
  const issued = iat ?? now;
  return [
    b64url({ alg: 'HS256', typ: 'JWT' }),
    b64url({ id, email, iat: issued, exp: exp ?? issued + 4 * 24 * 3600, label }),
    'test-signature',
  ].join('.');
}

class MockApi {
  constructor() {
    this.requests = [];           // { method, path, body }
    this.lists = new Map();       // `${parent_page}|${date}` -> lists array
    this.validTokens = new Set(); // tokens accepted by protected routes
    this.refreshResult = null;    // token returned by /auth/refresh (null => 401)
    this.user = { id: 1, email: 'test@example.com' };
    this.failNetworkFor = new Set(); // paths that simulate a network error
    this.overrides = [];          // [{ match(method, path), handle(route, body) }]
    this.latencyMs = 0;           // artificial delay for /lists requests
    this.inFlight = 0;            // concurrent /lists requests right now
    this.maxInFlight = 0;         // highest concurrency seen
    this.origin = 'http://localhost:8080'; // page origin, for CORS (updated per request)
    // Google Calendar connection (foundation for T-009/T-010)
    this.google = { connected: false, status: null, email: null, scopes: [], connectedAt: null, settings: {} };
    this.googleCalendars = [
      { id: 'test@example.com', summary: 'test@example.com', primary: true, accessRole: 'owner', backgroundColor: '#9fc6e7' },
    ];
  }

  /** Mark Google Calendar as connected (or revoked) for the fake user. */
  connectGoogle({ status = 'connected', email = this.user.email, settings = {} } = {}) {
    this.google = {
      connected: status === 'connected', status, email, connectedAt: new Date(0).toISOString(), settings,
      scopes: ['openid', 'email',
        'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
        'https://www.googleapis.com/auth/calendar.events.readonly',
        'https://www.googleapis.com/auth/calendar.app.created'],
    };
  }

  /** Accept `token` on protected routes. */
  allow(token) { this.validTokens.add(token); return token; }

  /** Seed a day's lists for the dashboard. */
  setLists(date, lists, parentPage = 'dashboard') {
    this.lists.set(`${parentPage}|${date}`, JSON.parse(JSON.stringify(lists)));
  }

  getLists(date, parentPage = 'dashboard') {
    return this.lists.get(`${parentPage}|${date}`);
  }

  calls(path, method) {
    return this.requests.filter((r) => r.path === path && (!method || r.method === method));
  }

  /** Register a custom handler that runs before the defaults. */
  on(method, path, handle) {
    this.overrides.push({ match: (m, p) => m === method && p === path, handle });
  }

  async attach(page) {
    await page.route(`${API_ORIGIN}/api/**`, (route) => this.handle(route));
  }

  async handle(route) {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname.replace(/^\/api/, '').replace(/\/$/, '') || '/';
    const method = req.method();
    if (req.headers().origin) this.origin = req.headers().origin;
    let body = null;
    try { body = req.postDataJSON(); } catch { body = req.postData(); }
    this.requests.push({ method, path, body, headers: req.headers() });

    if (method === 'OPTIONS') return route.fulfill({ status: 204, headers: this.cors() });
    if (this.failNetworkFor.has(path)) return route.abort('failed');

    for (const o of this.overrides) {
      if (o.match(method, path)) return o.handle(route, body, req);
    }

    const json = (status, data) => route.fulfill({
      status, contentType: 'application/json', headers: this.cors(), body: JSON.stringify(data),
    });
    const token = req.headers()['authorization'];
    const authed = !!token && this.validTokens.has(token.replace(/^Bearer\s+/i, ''));

    // ── auth ─────────────────────────────────────────────────────────────
    if (path === '/auth/check-auth') {
      return authed ? json(200, { user: this.user }) : json(401, { message: 'Invalid or expired token' });
    }
    if (path === '/auth/refresh') {
      if (!this.refreshResult) return json(401, { message: 'Refresh failed' });
      this.allow(this.refreshResult);
      return json(200, { token: this.refreshResult });
    }
    if (path === '/auth/logout') return json(200, { message: 'Logged out successfully' });

    // everything else requires auth
    if (!authed) return json(401, { message: 'Invalid or expired token' });

    // ── lists ────────────────────────────────────────────────────────────
    if (path === '/lists' && this.latencyMs) {
      this.inFlight += 1;
      this.maxInFlight = Math.max(this.maxInFlight, this.inFlight);
      await new Promise((r) => setTimeout(r, this.latencyMs));
      this.inFlight -= 1;
    }
    if (path === '/lists' && body?.action === 'getList') {
      const { parent_page, date } = body.params || {};
      const lists = this.getLists(date, parent_page);
      return lists
        ? json(200, { success: true, data: { parent_page, date, lists, timestamp: new Date(0).toISOString() } })
        : json(200, { success: true, message: 'No list exists for that parent_page/date' });
    }
    if (path === '/lists' && body?.action === 'createList') {
      const data = typeof body.data === 'string' ? JSON.parse(body.data) : body.data;
      this.setLists(data.date, data.lists, data.parent_page);
      return json(201, { success: true, data });
    }

    // ── Google Calendar connection (foundation) ─────────────────────────
    if (path === '/google-calendar/status') return json(200, this.google);
    if (path === '/google-calendar/connect' && method === 'POST') {
      // Real flow: consent page -> backend callback -> /settings?google=connected. Simulated directly.
      this.connectGoogle({ settings: this.google.settings });
      return json(200, { url: `${this.origin}/settings?google=connected` });
    }
    if (path === '/google-calendar/disconnect' && method === 'POST') {
      this.google = { connected: false, status: null, email: null, scopes: [], connectedAt: null, settings: {} };
      return json(200, { connected: false });
    }
    if (path === '/google-calendar/settings' && method === 'POST') {
      if (!this.google.status) return json(409, { error: 'not_connected' });
      const { section, value } = body || {};
      this.google.settings = { ...this.google.settings, [section]: { ...(this.google.settings[section] || {}), ...value } };
      return json(200, { settings: this.google.settings });
    }
    if (path === '/google-calendar/calendars') {
      if (this.google.status !== 'connected') return json(409, { error: this.google.status === 'revoked' ? 'revoked' : 'not_connected' });
      return json(200, { calendars: this.googleCalendars });
    }

    // ── data export (T-035): the seeded lists, nothing else ─────────────
    if (path === '/export' && method === 'GET') return json(200, this.exportBody());

    // ── streaks / flashcards: empty but valid ───────────────────────────
    if (path === '/streaks') return json(200, { success: true, data: [] });
    if (path.startsWith('/flashcards')) return json(200, { success: true, data: [] });

    return json(200, { success: true });
  }

  /** Default GET /export body: the seeded lists, no habits or flashcards. Override with mockApi.on('GET', '/export', ...). */
  exportBody() {
    const lists = [...this.lists.entries()]
      .map(([key, value]) => {
        const [parent_page, date] = key.split('|');
        return { parent_page, date, lists: value, timestamp: new Date(0).toISOString(), last_modified: new Date(0).toISOString() };
      })
      .sort((a, b) => a.parent_page.localeCompare(b.parent_page) || a.date.localeCompare(b.date));
    return {
      format: 'portfolio-backup', version: 1, exportedAt: new Date().toISOString(), account: { email: this.user.email },
      lists, streaks: [], flashcards: { folders: [], sets: [], cards: [] },
      googleCalendar: { connected: this.google.connected, email: this.google.email, settings: this.google.settings },
    };
  }

  cors() {
    return {
      'access-control-allow-origin': this.origin,
      'access-control-allow-credentials': 'true',
      'access-control-allow-headers': 'authorization, content-type, x-refresh-token',
      'access-control-allow-methods': 'GET, POST, PUT, DELETE, OPTIONS',
    };
  }
}

module.exports = { MockApi, makeToken, API_ORIGIN };
