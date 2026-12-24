// In-browser fake of the backend API (http://localhost:3000/api/**) for UI tests.
// Each test gets a fresh MockApi via the `mockApi` fixture in ./fixtures.js, so tests are
// independent of the real backend and never write to the real database.

const API_ORIGIN = 'http://localhost:3000';
const { FlashcardFake } = require('./mock-flashcards');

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
    this.listTimestamps = new Map(); // same key -> the list object's timestamp (default: epoch 0)
    this.validTokens = new Set(); // tokens accepted by protected routes
    this.refreshResult = null;    // token returned by /auth/refresh (null => 401)
    this.user = { id: 1, email: 'test@example.com' };
    this.failNetworkFor = new Set(); // paths that simulate a network error
    this.listFailures = {};       // /lists actions that fail: { createList: 500 | 'network', getList: ... }
    this.overrides = [];          // [{ match(method, path), handle(route, body) }]
    this.latencyMs = 0;           // artificial delay for /lists requests
    this.inFlight = 0;            // concurrent /lists requests right now
    this.maxInFlight = 0;         // highest concurrency seen
    this.origin = 'http://localhost:8080'; // page origin, for CORS (updated per request)
    // Google Calendar connection (foundation for T-009/T-010)
    this.google = { connected: false, status: null, email: null, scopes: [], connectedAt: null, settings: {} };
    this.flashcards = new FlashcardFake(); // decks + cards (./mock-flashcards.js, T-017)
    this.googleCalendars = [
      { id: 'test@example.com', summary: 'test@example.com', primary: true, accessRole: 'owner', backgroundColor: '#9fc6e7' },
    ];
    // Habit streaks (T-036): rows shaped like the real backend's (snake_case, last_updated YYYY-MM-DD).
    this.streaks = [];
    this.streakSeq = 0;
    this.streaksToday = null;     // 'YYYY-MM-DD' the fake's CURRENT_DATE (null = local today)
    this.streakFailures = {};     // { [action]: status } e.g. { incrementStreak: 500 }
  }

  /** Seed the user's habits: [{ streak_id?, title, current_streak, highest_streak, days, last_updated, ... }]. */
  setStreaks(rows) {
    this.streaks = rows.map((r) => {
      const streak_id = r.streak_id ?? this.streakSeq + 1;
      this.streakSeq = Math.max(this.streakSeq, streak_id);
      return {
        user_id: this.user.id, title: null, notes: null, goal: null, tag: null, days: 127, last_updated: null,
        color: '#00BFFF', current_streak: 0, highest_streak: 0, ...r, streak_id,
      };
    });
  }

  /** Same behaviour as the backend's routes/streaks.js (ownership 404s, server ids, once-per-day check-in). */
  handleStreaks(body, json) {
    const action = body?.action;
    if (this.streakFailures[action]) return json(this.streakFailures[action], { success: false, error: 'Server error' });
    let data = {};
    try { data = typeof body.data === 'string' ? JSON.parse(body.data) : (body.data || {}); } catch { return json(400, { success: false }); }
    const pad = (n) => String(n).padStart(2, '0');
    const now = new Date();
    const today = this.streaksToday || `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    const find = (id) => this.streaks.find((s) => s.streak_id === Number(id));
    const copy = (row) => ({ ...row });

    if (action === 'getStreaks') return json(200, { success: true, data: this.streaks.map(copy) });
    if (action === 'incrementStreak') {
      const s = find(data.id);
      if (!s) return json(404, { success: false, message: 'Habit not found' });
      if (s.last_updated === today) return json(200, { success: false, message: 'Streak already updated today.', data: copy(s) });
      s.current_streak += 1;
      s.highest_streak = Math.max(s.highest_streak, s.current_streak);
      s.last_updated = today;
      return json(200, { success: true, data: copy(s) });
    }
    if (action === 'updateStreak') {
      const h = data.updatedHabit || {};
      const fields = { title: h.title, notes: h.notes, goal: h.goal, tag: h.tag, days: h.days, color: h.color };
      if (h.id == null) {
        this.streakSeq += 1;
        const row = { streak_id: this.streakSeq, user_id: this.user.id, current_streak: 0, highest_streak: 0, last_updated: null, ...fields };
        this.streaks.push(row);
        return json(201, { success: true, data: copy(row) });
      }
      const s = find(h.id);
      if (!s) return json(404, { success: false, message: 'Habit not found' });
      Object.assign(s, fields);
      return json(200, { success: true, data: copy(s) });
    }
    if (action === 'deleteStreak') {
      if (!find(data.habitId)) return json(404, { success: false, message: 'Habit not found' });
      this.streaks = this.streaks.filter((s) => s.streak_id !== Number(data.habitId));
      return json(200, { success: true });
    }
    return json(400, { error: 'Invalid action' });
  }

  /** Bodies (parsed `data`) of the /streaks requests for one action. */
  streakCalls(action) {
    return this.calls('/streaks', 'POST')
      .filter((r) => r.body?.action === action)
      .map((r) => (typeof r.body.data === 'string' ? JSON.parse(r.body.data) : r.body.data));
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

  /** Seed a day's lists for the dashboard (`timestamp`: the stored list_timestamp, default epoch 0). */
  setLists(date, lists, parentPage = 'dashboard', timestamp = null) {
    this.lists.set(`${parentPage}|${date}`, JSON.parse(JSON.stringify(lists)));
    if (timestamp) this.listTimestamps.set(`${parentPage}|${date}`, timestamp);
    else this.listTimestamps.delete(`${parentPage}|${date}`);
  }

  /** The stored timestamp of a list object (what getList returns). */
  getListTimestamp(date, parentPage = 'dashboard') {
    return this.listTimestamps.get(`${parentPage}|${date}`) || new Date(0).toISOString();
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
    const listFailure = path === '/lists' ? this.listFailures[body?.action] : null;
    if (listFailure === 'network') return route.abort('failed');
    if (listFailure) return json(listFailure, { success: false, message: 'Server error' });
    if (path === '/lists' && body?.action === 'getList') {
      const { parent_page, date } = body.params || {};
      const lists = this.getLists(date, parent_page);
      return lists
        ? json(200, { success: true, data: { parent_page, date, lists, timestamp: this.getListTimestamp(date, parent_page) } })
        : json(200, { success: true, message: 'No list exists for that parent_page/date' });
    }
    if (path === '/lists' && body?.action === 'createList') {
      const data = typeof body.data === 'string' ? JSON.parse(body.data) : body.data;
      // like routes/lists.js: unchanged lists keep their stored timestamp, otherwise the client's is stored
      const existing = this.getLists(data.date, data.parent_page);
      if (existing && JSON.stringify(existing) === JSON.stringify(data.lists)) {
        return json(200, { success: true, message: 'List unchanged', data: { ...data, timestamp: this.getListTimestamp(data.date, data.parent_page) } });
      }
      const timestamp = data.timestamp ? new Date(data.timestamp).toISOString() : new Date().toISOString();
      this.setLists(data.date, data.lists, data.parent_page, timestamp);
      return json(201, { success: true, data: { ...data, timestamp } });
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

    // ── flashcards (./mock-flashcards.js, T-017) ─────────────────────────
    const fc = this.flashcards.handle(method, path, body);
    if (fc) return json(fc.status, fc.body);

    // ── data export (T-035): the seeded lists and the fake's habits ─────
    if (path === '/export' && method === 'GET') return json(200, this.exportBody());

    // ── data restore (T-042): plan / apply against the seeded lists and habits ──
    if (path === '/import' && method === 'POST') return this.handleImport(body, url, json);

    // ── streaks (stateful, T-036) / flashcards: empty but valid ─────────
    if (path === '/streaks') return this.handleStreaks(body, json);
    if (path.startsWith('/flashcards')) return json(200, { success: true, data: [] });

    return json(200, { success: true });
  }

  /**
   * POST /import (T-042), like the backend's rules: lists by (page, date) are added / identical /
   * conflict (kept, or replaced with policy 'replace'); habits by title (case-insensitive); flashcards
   * are only counted (the fake has none). ?dryRun=1 writes nothing. Set `importFailure` to a status
   * to make the apply fail.
   */
  handleImport(body, url, json) {
    if (!body || body.format !== 'portfolio-backup') return json(400, { success: false, error: 'unsupported_backup', path: 'format' });
    if (body.version !== 1) return json(400, { success: false, error: 'unsupported_backup', path: 'version' });
    const dryRun = url.searchParams.get('dryRun') === '1';
    const policy = body.policy?.lists === 'replace' ? 'replace' : 'keep';
    if (!dryRun && this.importFailure) return json(this.importFailure, { success: false, error: 'Server error', message: 'Nothing was restored.' });
    const norm = (v) => (Array.isArray(v) ? v.map(norm)
      : v && typeof v === 'object' ? Object.keys(v).sort().reduce((o, k) => { o[k] = norm(v[k]); return o; }, {}) : v);
    const same = (a, b) => JSON.stringify(norm(a)) === JSON.stringify(norm(b));

    const lists = { add: [], identical: [], conflict: [] };
    (body.lists || []).filter((e) => e && e.parent_page).forEach((e) => {
      const existing = this.getLists(e.date, e.parent_page);
      if (existing === undefined) lists.add.push(e);
      else if (same(existing, e.lists)) lists.identical.push(e);
      else lists.conflict.push(e);
    });
    const titles = new Set(this.streaks.map((s) => String(s.title).toLowerCase()));
    const streaksAdd = (body.streaks || []).filter((s) => {
      const t = String(s.title).toLowerCase();
      if (titles.has(t)) return false;
      titles.add(t);
      return true;
    });
    const fc = body.flashcards || {};
    const count = (rows) => ({ add: (rows || []).length, identical: 0, conflict: 0 });
    const isDay = (e) => e.parent_page === 'dashboard';
    const plan = {
      policy: { lists: policy },
      lists: {
        add: lists.add.length,
        addDays: lists.add.filter(isDay).length,
        identical: lists.identical.length,
        conflict: lists.conflict.length,
        conflictDates: lists.conflict.filter(isDay).map((e) => e.date).sort(),
        conflictPages: [...new Set(lists.conflict.filter((e) => !isDay(e)).map((e) => e.parent_page))].sort(),
      },
      streaks: { add: streaksAdd.length, identical: (body.streaks || []).length - streaksAdd.length, conflict: 0 },
      flashcards: { folders: count(fc.folders), sets: count(fc.sets), cards: count(fc.cards), remapped: 0, skippedCards: 0 },
    };
    if (dryRun) return json(200, { success: true, dryRun: true, plan });

    const now = new Date().toISOString();
    lists.add.forEach((e) => this.setLists(e.date, e.lists, e.parent_page, e.timestamp || now));
    const replaced = policy === 'replace' ? lists.conflict : [];
    replaced.forEach((e) => this.setLists(e.date, e.lists, e.parent_page, now));
    streaksAdd.forEach((s) => {
      this.streakSeq += 1;
      // eslint-disable-next-line no-unused-vars
      const { streak_id, user_id, ...fields } = s;
      this.streaks.push({ current_streak: 0, highest_streak: 0, last_updated: null, ...fields, streak_id: this.streakSeq, user_id: this.user.id });
    });
    const applied = {
      lists: {
        added: lists.add.length, replaced: replaced.length, kept: lists.conflict.length - replaced.length, identical: lists.identical.length,
        replacedDates: replaced.filter(isDay).map((e) => e.date).sort(),
        replacedPages: [...new Set(replaced.filter((e) => !isDay(e)).map((e) => e.parent_page))].sort(),
      },
      streaks: { added: streaksAdd.length, kept: plan.streaks.identical },
      flashcards: {
        folders: { added: plan.flashcards.folders.add, kept: 0 }, sets: { added: plan.flashcards.sets.add, kept: 0 },
        cards: { added: plan.flashcards.cards.add, kept: 0 }, remapped: 0, skippedCards: 0,
      },
    };
    return json(200, { success: true, dryRun: false, plan, applied });
  }

  /** Default GET /export body: the seeded lists and habits (T-036's stateful /streaks rows, without user_id, like the
   *  backend), no flashcards. Override with mockApi.on('GET', '/export', ...). */
  exportBody() {
    const lists = [...this.lists.entries()]
      .map(([key, value]) => {
        const [parent_page, date] = key.split('|');
        return { parent_page, date, lists: value, timestamp: new Date(0).toISOString(), last_modified: new Date(0).toISOString() };
      })
      .sort((a, b) => a.parent_page.localeCompare(b.parent_page) || a.date.localeCompare(b.date));
    return {
      format: 'portfolio-backup', version: 1, exportedAt: new Date().toISOString(), account: { email: this.user.email },
      lists, streaks: this.streaks.map(({ user_id, ...row }) => row), flashcards: { folders: [], sets: [], cards: [] },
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
