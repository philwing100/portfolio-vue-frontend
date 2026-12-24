// T-009: Google Calendar events on the dashboard (day/week/month), refresh triggers, browser
// cache, and the import settings. Backend faked by e2e/support/mock-gcal-import.js.
const { test, expect, timedEvent, allDayEvent } = require('./support/mock-gcal-import');

// Times are checked in the browser's local zone: New York (UTC-5 in December).
test.use({ timezoneId: 'America/New_York' });

const MON = '2026-12-07';
const WED = '2026-12-09';
const THU = '2026-12-10';
const FRI = '2026-12-11';
const SAT = '2026-12-12';
const SUN = '2026-12-13';
const NEXT_MON = '2026-12-14';
const NOW = new Date('2026-12-09T08:00:00-05:00');

const item = (text, date, start, end) => ({
  textString: text, scheduledDate: date, scheduledTime: start, scheduledStartTime: start,
  scheduledEndTime: end, taskTimeEstimate: 30, complete: false,
});

function seedEvents(gcal) {
  gcal.events = [
    timedEvent({ id: 'dentist', summary: 'Dentist', start: '2026-12-09T14:00:00Z', end: '2026-12-09T15:00:00Z', color: '#d50000', location: 'Main St' }),
    timedEvent({ id: 'overlap', summary: 'Overlap', start: '2026-12-09T14:30:00Z', end: '2026-12-09T15:30:00Z' }),
    // 03:30 UTC on Thursday is 10:30pm Wednesday in New York
    timedEvent({ id: 'late', summary: 'Late call', start: '2026-12-10T03:30:00Z', end: '2026-12-10T04:00:00Z' }),
    allDayEvent({ id: 'bday', summary: 'Birthday', startDate: WED }),
    allDayEvent({ id: 'conf', summary: 'Conference', startDate: THU, endDate: SAT }),
    timedEvent({ id: 'next', summary: 'Next week thing', start: '2026-12-15T15:00:00Z', end: '2026-12-15T16:00:00Z' }),
  ];
}

/** Open the dashboard on WED (clock running from 8am New York) with the given view stored. */
async function openDashboard(page, view, { cache } = {}) {
  await page.addInitScript(([v, entries]) => {
    if (sessionStorage.getItem('__e2e_seeded')) return;
    localStorage.setItem('dashboard:calendarView', v);
    Object.entries(entries || {}).forEach(([k, val]) => localStorage.setItem(k, JSON.stringify(val)));
    sessionStorage.setItem('__e2e_seeded', '1');
  }, [view, cache]);
  await page.clock.install({ time: NOW });
  await page.goto('/');
}

/** On phones the day view shows the list; swipe left for the calendar. */
async function showDayCalendar(page, isMobile) {
  if (!isMobile) return;
  await page.locator('.lists-container').evaluate((el) => {
    const touch = (type, x) => {
      const t = new Touch({ identifier: 1, target: el, clientX: x, clientY: 300, screenX: x, screenY: 300 });
      el.dispatchEvent(new TouchEvent(type, { changedTouches: [t], touches: type === 'touchstart' ? [t] : [], bubbles: true }));
    };
    touch('touchstart', 300);
    touch('touchend', 80);
  });
  await expect(page.locator('.daily-calendar')).toBeVisible();
}

async function setVisibility(page, state) {
  await page.evaluate((s) => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => s });
    document.dispatchEvent(new Event('visibilitychange'));
  }, state);
}

const cachedDay = (events) => ({ syncedAt: NOW.toISOString(), fetchedAt: NOW.toISOString(), events });
const gcalKeys = (page) => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('gcal-events:')));
const weekGoogle = (page, date) => page.locator(`.day-column[data-date="${date}"] [data-testid="gcal-event"]`);
const allDayGoogle = (page, date) => page.locator(`.all-day-cell[data-date="${date}"] [data-testid="gcal-event"]`);

test.describe('connected', () => {
  test.beforeEach(async ({ mockApi, login, gcal }) => {
    mockApi.connectGoogle();
    mockApi.setLists(WED, [{ title: 'Work', color: '#e53935', visible: true, items: [item('Standup', WED, '9:00am', '9:30am')] }]);
    seedEvents(gcal);
    await login();
  });

  test('week view: Google events at local times, all-day row, lanes shared with tasks', async ({ page, gcal }) => {
    await openDashboard(page, 'week');
    const wed = weekGoogle(page, WED);
    await expect(wed).toHaveCount(3);
    await expect(wed.filter({ hasText: 'Dentist' })).toHaveAttribute('data-start', '540'); // 9:00am
    await expect(wed.filter({ hasText: 'Late call' })).toHaveAttribute('data-start', '1350'); // 10:30pm, same local day
    await expect(weekGoogle(page, THU)).toHaveCount(0);

    await expect(allDayGoogle(page, WED)).toHaveText(/Birthday/);
    await expect(allDayGoogle(page, THU)).toHaveText(/Conference/);
    await expect(allDayGoogle(page, FRI)).toHaveText(/Conference/);
    await expect(allDayGoogle(page, SAT)).toHaveCount(0);

    // read-only links, styled apart from tasks
    const dentist = wed.filter({ hasText: 'Dentist' });
    await expect(dentist).toHaveAttribute('href', 'https://calendar.google.com/calendar/event?eid=dentist');
    await expect(dentist).toHaveAttribute('target', '_blank');
    await expect(dentist).toHaveAttribute('draggable', 'false');
    await expect(dentist).toHaveClass(/gcal-event/);
    await expect(dentist.locator('.gcal-mark')).toHaveText('G');
    await expect(dentist).toHaveCSS('border-left-color', 'rgb(213, 0, 0)');
    await expect(dentist).toHaveAttribute('title', /9:00am – 10:00am Dentist · Main St/);

    // overlapping task and Google event sit side by side
    const standup = page.locator(`.day-column[data-date="${WED}"] [data-testid="week-event"]`).filter({ hasText: 'Standup' });
    const a = await standup.boundingBox();
    const b = await dentist.boundingBox();
    expect(Math.abs(a.width - b.width)).toBeLessThan(2);
    expect(a.x + a.width <= b.x + 1 || b.x + b.width <= a.x + 1).toBe(true); // side by side, no overlap

    expect(gcal.eventCalls).toEqual([{ from: MON, to: SUN, force: false }]);
  });

  test('clicking a Google event opens it in Google Calendar in a new tab', async ({ page }) => {
    await openDashboard(page, 'week');
    const dentist = weekGoogle(page, WED).filter({ hasText: 'Dentist' });
    const [popup] = await Promise.all([page.waitForEvent('popup'), dentist.click()]);
    await expect(popup).toHaveURL('https://calendar.google.com/calendar/event?eid=dentist');
    await popup.close();
    await expect(page.getByTestId('view-week')).toHaveAttribute('aria-pressed', 'true'); // didn't open the day
  });

  test('month view: Google items with a hollow dot, counted in "+N more", open in Google', async ({ page, isMobile }) => {
    await openDashboard(page, 'month');
    const wed = page.locator(`[data-testid="month-cell"][data-date="${WED}"]`);
    if (isMobile) {
      // phones (T-026): dots in the cell, the selected day's items (Google ones as links) below
      await expect(wed.getByTestId('month-dot')).toHaveCount(3);
      await expect(wed.getByTestId('month-more')).toHaveText('+2');
      await expect(wed.locator('.gcal-dot').first()).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
      const agenda = page.getByTestId('month-agenda');
      await expect(agenda.getByTestId('month-agenda-item').first()).toContainText('Birthday');
      await page.locator(`[data-testid="month-cell"][data-date="${FRI}"]`).tap();
      await expect(agenda).toContainText('Conference');
      await page.locator(`[data-testid="month-cell"][data-date="${WED}"]`).tap();
      const [popup] = await Promise.all([page.waitForEvent('popup'), agenda.locator('[data-google="true"]').first().tap()]);
      await expect(popup).toHaveURL(/eid=bday/);
      await popup.close();
      await expect(page.getByTestId('month-calendar')).toBeVisible();
      return;
    }
    const visible = 3;
    // Birthday (all day) first, then Dentist / Standup at 9:00am, Overlap, Late call
    await expect(wed.getByTestId('month-item')).toHaveCount(visible);
    await expect(wed.getByTestId('month-item').first()).toContainText('Birthday');
    await expect(wed.getByTestId('month-more')).toHaveText(`+${5 - visible} more`);
    await expect(wed.locator('.gcal-dot').first()).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await expect(page.locator(`[data-testid="month-cell"][data-date="${FRI}"]`)).toContainText('Conference');
    await expect(page.locator(`[data-testid="month-cell"][data-date="2026-12-15"]`)).toContainText('Next week thing');

    const bday = wed.locator('[data-google="true"]').first();
    const [popup] = await Promise.all([page.waitForEvent('popup'), bday.click()]);
    await expect(popup).toHaveURL(/eid=bday/);
    await popup.close();
    await expect(page.getByTestId('month-calendar')).toBeVisible(); // still in month view
  });

  test('day view: all-day strip, Google column next to the tasks, not draggable', async ({ page, isMobile }) => {
    await openDashboard(page, 'day');
    await showDayCalendar(page, isMobile);
    const day = page.locator('.daily-calendar');
    await expect(day.getByTestId('gcal-all-day')).toContainText('Birthday');
    const google = day.locator('.events [data-testid="gcal-event"]');
    await expect(google).toHaveCount(3);
    const dentist = google.filter({ hasText: 'Dentist' });
    await expect(dentist).toHaveAttribute('data-start', '540');
    await expect(dentist).toContainText('9:00am – 10:00am');
    await expect(google.filter({ hasText: 'Late call' })).toHaveAttribute('data-start', '1350');
    await expect(dentist.locator('.drag-handle')).toHaveCount(0);

    // the Google column is to the right of the task column, overlapping events split it
    const task = day.locator('.event:not(.gcal-event)').filter({ hasText: 'Standup' });
    const t = await task.boundingBox();
    const d = await dentist.boundingBox();
    const o = await google.filter({ hasText: 'Overlap' }).boundingBox();
    expect(d.x).toBeGreaterThanOrEqual(t.x + t.width - 1);
    expect(Math.abs(o.x - d.x)).toBeGreaterThan(5);

    // dragging does nothing; clicking opens Google, not the task editor
    if (!isMobile) {
      await dentist.hover();
      await page.mouse.down();
      await page.mouse.move(d.x + 5, d.y + 120, { steps: 5 });
      await page.mouse.up();
      await expect(dentist).toHaveAttribute('data-start', '540');
    }
    const [popup] = await Promise.all([page.waitForEvent('popup'), dentist.click()]);
    await popup.close();
    await expect(page.locator('.event-card')).toHaveCount(0);
  });

  test('the browser cache paints first, then the fresh copy replaces it', async ({ page, gcal }) => {
    gcal.latencyMs = 2500;
    gcal.events = [timedEvent({ id: 'fresh', summary: 'Fresh from server', start: '2026-12-09T16:00:00Z', end: '2026-12-09T17:00:00Z' })];
    const stale = timedEvent({ id: 'old', summary: 'Cached copy', start: '2026-12-09T14:00:00Z', end: '2026-12-09T15:00:00Z' });
    await openDashboard(page, 'week', { cache: { [`gcal-events:${WED}`]: cachedDay([stale]) } });

    await expect(weekGoogle(page, WED).filter({ hasText: 'Cached copy' })).toBeVisible({ timeout: 2000 });
    await expect(page.getByText('Fresh from server')).toHaveCount(0); // response not there yet
    await expect(weekGoogle(page, WED).filter({ hasText: 'Fresh from server' })).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText('Cached copy')).toHaveCount(0);

    const stored = await page.evaluate((k) => JSON.parse(localStorage.getItem(k)), `gcal-events:${WED}`);
    expect(stored.events.map((e) => e.summary)).toEqual(['Fresh from server']);
    expect((await gcalKeys(page)).sort()).toEqual([MON, '2026-12-08', WED, THU, FRI, SAT, SUN].map((d) => `gcal-events:${d}`).sort());
  });

  test('refreshes on open, range change, every 10 minutes and when the tab comes back after 5 minutes', async ({ page, gcal, isMobile }) => {
    test.skip(isMobile, 'week-to-week paging checked on desktop; phones page by 3 days (e2e/mobile-dashboard.spec.js)');
    await openDashboard(page, 'week');
    await expect.poll(() => gcal.eventCalls.length).toBe(1);

    await page.locator('#nextDay').click();
    await expect(weekGoogle(page, '2026-12-15')).toHaveText(/Next week thing/);
    expect(gcal.eventCalls[1]).toMatchObject({ from: NEXT_MON, to: '2026-12-20' });

    // back to a range fetched moments ago: painted from the cache, no new request
    await page.locator('#previousDay').click();
    await expect(weekGoogle(page, WED).filter({ hasText: 'Dentist' })).toBeVisible();
    // day view of a day in that week uses the same (week) range: no request either
    await page.getByTestId('view-day').click();
    await page.waitForTimeout(500);
    expect(gcal.eventCalls).toHaveLength(2);
    await page.getByTestId('view-week').click();

    await page.clock.runFor(10 * 60 * 1000);
    await expect.poll(() => gcal.eventCalls.length).toBe(3);

    await setVisibility(page, 'hidden');
    await setVisibility(page, 'visible'); // data is fresh: nothing
    await page.waitForTimeout(300);
    expect(gcal.eventCalls).toHaveLength(3);
    await setVisibility(page, 'hidden');
    await page.clock.runFor(6 * 60 * 1000);
    await setVisibility(page, 'visible');
    await expect.poll(() => gcal.eventCalls.length).toBe(4);
    expect(gcal.eventCalls.slice(2).map((c) => c.from)).toEqual([MON, MON]);
  });

  test('changes in Google show up on the next refresh', async ({ page, gcal }) => {
    await openDashboard(page, 'week');
    await expect(weekGoogle(page, WED).filter({ hasText: 'Dentist' })).toHaveAttribute('data-start', '540');
    // moved and renamed in Google; another one deleted
    gcal.events = gcal.events
      .filter((e) => e.eventId !== 'overlap')
      .map((e) => (e.eventId === 'dentist' ? { ...e, summary: 'Dentist (moved)', start: '2026-12-11T19:00:00Z', end: '2026-12-11T20:00:00Z' } : e));
    await page.clock.runFor(10 * 60 * 1000);
    await expect(weekGoogle(page, FRI).filter({ hasText: 'Dentist (moved)' })).toHaveAttribute('data-start', '840');
    await expect(weekGoogle(page, WED)).toHaveCount(1); // Late call only
  });

  test('a stale answer (slow Google) is asked again once, 30 s later', async ({ page, gcal }) => {
    gcal.stale = true;
    await openDashboard(page, 'week');
    await expect.poll(() => gcal.eventCalls.length).toBe(1);
    gcal.stale = false;
    await page.clock.runFor(31 * 1000);
    await expect.poll(() => gcal.eventCalls.length).toBe(2);
    await page.clock.runFor(31 * 1000);
    await page.waitForTimeout(300);
    expect(gcal.eventCalls).toHaveLength(2);
  });

  test('server errors keep the cached events; a 409 removes them', async ({ page, gcal }) => {
    gcal.failStatus = 500;
    const cached = timedEvent({ id: 'c', summary: 'Cached event', start: '2026-12-09T14:00:00Z', end: '2026-12-09T15:00:00Z' });
    await openDashboard(page, 'week', { cache: { [`gcal-events:${WED}`]: cachedDay([cached]) } });
    await expect.poll(() => gcal.eventCalls.length).toBe(1);
    await page.waitForTimeout(300);
    await expect(weekGoogle(page, WED).filter({ hasText: 'Cached event' })).toBeVisible();

    gcal.failStatus = 409; // disconnected elsewhere
    await page.clock.runFor(10 * 60 * 1000);
    await expect.poll(() => gcal.eventCalls.length).toBe(2);
    await expect(page.locator('[data-testid="gcal-event"]')).toHaveCount(0);
    expect(await gcalKeys(page)).toEqual([]);
  });
});

test.describe('settings', () => {
  test.beforeEach(async ({ mockApi, login, gcal }) => {
    mockApi.connectGoogle({ settings: { export: { calendarId: 'portfolio-tasks@group.calendar.google.com' } } });
    mockApi.googleCalendars.push(
      { id: 'work@group.calendar.google.com', summary: 'Work', primary: false, accessRole: 'owner', backgroundColor: '#ff7043' },
      { id: 'portfolio-tasks@group.calendar.google.com', summary: 'Portfolio tasks', primary: false, accessRole: 'owner', backgroundColor: '#7986cb' },
    );
    seedEvents(gcal);
    await login();
  });

  test('toggle, calendar checklist, last synced and Sync now', async ({ page, mockApi, gcal }) => {
    await page.goto('/settings');
    const box = page.getByTestId('gcal-import-settings');
    await expect(box.getByTestId('gcal-import-enabled')).toBeChecked();
    const cals = box.getByTestId('gcal-import-calendar');
    await expect(cals).toHaveCount(2); // the app's own export calendar isn't offered
    await expect(cals.nth(0)).toContainText('test@example.com');
    await expect(cals.nth(0)).toContainText('(primary)');
    await expect(cals.nth(0).locator('input')).toBeChecked();
    await expect(cals.nth(1).locator('input')).not.toBeChecked();
    await expect(box.getByTestId('gcal-import-last-synced')).toHaveText('Last synced: just now');

    await cals.nth(1).locator('input').check();
    await expect.poll(() => gcal.syncCalls).toBe(1);
    const saves = mockApi.calls('/google-calendar/settings', 'POST');
    expect(saves.at(-1).body).toEqual({ section: 'import', value: { calendarIds: ['test@example.com', 'work@group.calendar.google.com'] } });
    await expect(cals.nth(1).locator('input')).toBeChecked();

    await box.getByTestId('gcal-import-sync-now').click();
    await expect.poll(() => gcal.syncCalls).toBe(2);
    await expect(box.getByTestId('gcal-import-sync-now')).toHaveText('Sync now');

    gcal.syncResult = { throttled: true };
    await box.getByTestId('gcal-import-sync-now').click();
    await expect(box.getByTestId('gcal-import-message')).toHaveText(/a moment ago/);
  });

  test('shows the last sync error', async ({ page, gcal }) => {
    gcal.lastError = 'Google is rate limiting requests; showing saved events and retrying later.';
    await page.goto('/settings');
    await expect(page.getByTestId('gcal-import-error')).toHaveText(/rate limiting/);
  });

  test('turning the import off hides events, drops the cache and stops requests', async ({ page, mockApi, gcal }) => {
    await openDashboard(page, 'week');
    await expect(weekGoogle(page, WED)).toHaveCount(3);
    await page.goto('/settings');
    await page.getByTestId('gcal-import-enabled').uncheck();
    await expect(page.getByTestId('gcal-import-calendar')).toHaveCount(0);
    expect(mockApi.calls('/google-calendar/settings', 'POST').at(-1).body).toEqual({ section: 'import', value: { enabled: false } });
    expect(await gcalKeys(page)).toEqual([]);

    const before = gcal.eventCalls.length;
    await page.goto('/'); // still in week view
    await expect(page.getByTestId('week-calendar')).toBeVisible();
    await page.waitForTimeout(500);
    await expect(page.locator('[data-testid="gcal-event"]')).toHaveCount(0);
    expect(gcal.eventCalls.length).toBe(before);
  });

  test('disconnecting drops the browser cache', async ({ page }) => {
    await openDashboard(page, 'week');
    await expect(weekGoogle(page, WED)).toHaveCount(3);
    expect((await gcalKeys(page)).length).toBeGreaterThan(0);
    await page.goto('/settings');
    await page.getByTestId('gcal-disconnect').click();
    await expect(page.getByTestId('gcal-connect')).toBeVisible();
    expect(await gcalKeys(page)).toEqual([]);
  });
});

test('logging out drops the browser cache', async ({ page, mockApi, login, gcal }) => {
  mockApi.connectGoogle();
  seedEvents(gcal);
  await login();
  await openDashboard(page, 'week');
  await expect(weekGoogle(page, WED)).toHaveCount(3);
  const toggle = page.getByTestId('sidebar-toggle');
  if ((await toggle.getAttribute('aria-expanded')) === 'false') await toggle.click();
  await page.getByTestId('sidebar').getByRole('link', { name: 'Logout' }).click();
  await expect(page.getByText('Sign in with Google')).toBeVisible();
  expect(await gcalKeys(page)).toEqual([]);
});

test.describe('no Google events', () => {
  const leftover = { [`gcal-events:${WED}`]: cachedDay([timedEvent({ id: 'x', summary: 'Leftover', start: '2026-12-09T14:00:00Z', end: '2026-12-09T15:00:00Z' })]) };

  test('not connected: no import requests, nothing shown, leftovers removed', async ({ page, login, gcal }) => {
    seedEvents(gcal);
    await login();
    await openDashboard(page, 'week', { cache: leftover });
    await expect(page.getByTestId('week-calendar')).toBeVisible();
    await expect.poll(() => gcalKeys(page)).toEqual([]);
    await page.waitForTimeout(300);
    await expect(page.locator('[data-testid="gcal-event"]')).toHaveCount(0);
    expect(gcal.importRequests()).toHaveLength(0);
  });

  test('revoked: no import requests and nothing shown', async ({ page, mockApi, login, gcal }) => {
    mockApi.connectGoogle({ status: 'revoked' });
    seedEvents(gcal);
    await login();
    await openDashboard(page, 'month');
    await expect(page.getByTestId('month-calendar')).toBeVisible();
    await page.waitForTimeout(500);
    await expect(page.locator('[data-google="true"]')).toHaveCount(0);
    expect(gcal.importRequests()).toHaveLength(0);
  });

  test('logged out: no Google Calendar requests at all and no visual change', async ({ page, mockApi, gcal }) => {
    seedEvents(gcal);
    await openDashboard(page, 'week', { cache: leftover });
    await expect(page.getByTestId('week-calendar')).toBeVisible();
    await page.waitForTimeout(500);
    await expect(page.locator('[data-testid="gcal-event"]')).toHaveCount(0);
    expect(mockApi.requests.filter((r) => r.path.startsWith('/google-calendar'))).toHaveLength(0);
  });
});
