// T-010: scheduled tasks on Google Calendar — item ids, the dashboard's sync trigger
// (debounced, batched, with the browser's time zone), the 10-minute pull, reloading days the
// backend changed, and the settings UI. The backend is faked (support/mock-gcal-export.js).
const { test, expect } = require('./support/fixtures');
const { installExportMock } = require('./support/mock-gcal-export');

test.use({ timezoneId: 'Europe/Berlin' });

const DAY = '2026-12-09';
const NEXT = '2026-12-10';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const item = (text, extra = {}) => ({
  textString: text, scheduledDate: DAY, scheduledTime: '9:00am', scheduledStartTime: '9:00am',
  scheduledEndTime: '9:30am', taskTimeEstimate: 30, complete: false, ...extra,
});
const dayList = (items) => [{ title: 'Daily List', color: '#2196f3', visible: true, items }];
const savedItems = (mockApi, date = DAY) => (mockApi.getLists(date) || []).flatMap((l) => l.items || []);
const saves = (mockApi, date = DAY) => mockApi.requests.filter((r) => r.body?.action === 'createList'
  && JSON.parse(r.body.data).date === date);
const rowTexts = (page) => page.locator('.ListItem li .item-text');
const exportCalls = (mockApi) => mockApi.requests.filter((r) => r.path.startsWith('/google-calendar/export'));

/** Run fn(vm) against the dashboard component in the page. */
const withVm = (page, fn, arg) => page.evaluate(([src, a]) => {
  const vm = document.querySelector('.page-container').parentElement.__vueParentComponent.proxy;
  return new Function('vm', 'arg', `return (${src})(vm, arg);`)(vm, a); // eslint-disable-line no-new-func
}, [fn.toString(), arg]);

/** Change every item's text on the open day via the app's own state (like a user edit). */
const renameAll = (page, suffix) => withVm(page, (vm, s) => {
  vm.dailyLists = vm.dailyLists.map((l) => ({ ...l, items: l.items.map((i) => ({ ...i, textString: `${i.textString}${s}` })) }));
}, suffix);

/** Open the dashboard (day view) with a controllable clock, paused once loaded. */
async function openDashboard(page, { at = `${DAY}T08:00:00` } = {}) {
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('__e2e_view')) {
      localStorage.setItem('dashboard:calendarView', 'day');
      sessionStorage.setItem('__e2e_view', '1');
    }
  });
  await page.clock.install({ time: new Date(at) });
  await page.goto('/');
  await expect(page.locator('.page-container')).toBeVisible();
  await expect.poll(() => withVm(page, (vm) => !!vm.backendLoaded[vm.currentDate])).toBe(true);
  // freeze time a little later; from here on timers only run via clock.runFor
  await page.clock.pauseAt(new Date(Date.parse(at) + 60_000));
}

test.describe('item ids', () => {
  test.beforeEach(async ({ login }) => { await login(); });

  test('existing items are backfilled with stable ids that survive reloads and edits', async ({ page, mockApi }) => {
    mockApi.setLists(DAY, dayList([item('Buy milk'), item('Walk dog'), item('Walk dog')]));
    await openDashboard(page);
    await page.clock.runFor(2000);
    await expect.poll(() => savedItems(mockApi).map((i) => i.itemId).filter(Boolean).length).toBe(3);
    const ids = savedItems(mockApi).map((i) => i.itemId);
    ids.forEach((id) => expect(id).toMatch(UUID));
    expect(new Set(ids).size).toBe(3);

    await page.reload();
    await expect(rowTexts(page).first()).toHaveText('Buy milk');
    await expect.poll(() => withVm(page, (vm) => !!vm.backendLoaded[vm.currentDate])).toBe(true);
    await renameAll(page, '!');
    await page.clock.runFor(2000);
    await expect.poll(() => savedItems(mockApi).map((i) => i.textString)).toEqual(['Buy milk!', 'Walk dog!', 'Walk dog!']);
    expect(savedItems(mockApi).map((i) => i.itemId)).toEqual(ids);
  });

  test('a duplicated id is repaired (the first item keeps it)', async ({ page, mockApi }) => {
    mockApi.setLists(DAY, dayList([item('One', { itemId: 'dup-1' }), item('Copy', { itemId: 'dup-1' })]));
    await openDashboard(page);
    await page.clock.runFor(2000);
    await expect.poll(() => savedItems(mockApi)[1]?.itemId).toMatch(UUID);
    expect(savedItems(mockApi)[0].itemId).toBe('dup-1');
  });

  test('recurring task instances get their own id', async ({ page, mockApi }) => {
    mockApi.setLists('2000-01-01', [{
      title: '__recurring_rules__', visible: false, color: '#000000', ledger: {},
      items: [{ id: 'rule-gym', text: 'Gym', listTitle: 'Daily List', color: '#8e24aa', startTime: '7:00am', durationMinutes: 30, startDate: '2026-12-01', endDate: null, type: 'daily', days: 0, intervalDays: 1, dayOfMonth: 1, active: true }],
    }], 'recurring-tasks');
    await openDashboard(page);
    await page.clock.runFor(2000);
    await expect.poll(() => savedItems(mockApi).find((i) => i.recurringTaskId === 'rule-gym')?.itemId).toMatch(UUID);
  });

  test('splitting and merging items keeps the id with the original text', async ({ page, mockApi, isMobile }) => {
    test.skip(isMobile, 'list editing UI covered on desktop');
    mockApi.setLists(DAY, dayList([item('Buy milk', { itemId: 'id-a' }), item('Walk dog', { itemId: 'id-b' })]));
    await openDashboard(page);
    await page.clock.resume();
    const idsOf = () => savedItems(mockApi).map((i) => [i.textString, i.itemId]);

    // Enter at the end: the original keeps its id, the new empty item gets a new one
    await rowTexts(page).nth(1).click();
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Feed cat');
    await expect.poll(idsOf, { timeout: 8000 }).toEqual([['Buy milk', 'id-a'], ['Walk dog', 'id-b'], ['Feed cat', expect.stringMatching(UUID)]]);
    const catId = idsOf()[2][1];

    // Backspace at the start of "Feed cat": merged into "Walk dog", which keeps its id
    await rowTexts(page).nth(2).click();
    await page.keyboard.press('Home');
    await page.keyboard.press('Backspace');
    await expect.poll(idsOf, { timeout: 8000 }).toEqual([['Buy milk', 'id-a'], ['Walk dogFeed cat', 'id-b']]);

    // Enter in the middle: the first part keeps the id, the second part is a new task
    await rowTexts(page).nth(1).click();
    await page.keyboard.press('End');
    for (let i = 0; i < 'Feed cat'.length; i += 1) await page.keyboard.press('ArrowLeft'); // eslint-disable-line no-await-in-loop
    await page.keyboard.press('Enter');
    await expect.poll(idsOf, { timeout: 8000 }).toEqual([['Buy milk', 'id-a'], ['Walk dog', 'id-b'], ['Feed cat', expect.stringMatching(UUID)]]);
    expect(idsOf()[2][1]).not.toBe(catId);
    expect(idsOf()[2][1]).not.toBe('id-b');

    // Enter at the very start: the text moves down and keeps its id
    await rowTexts(page).nth(0).click();
    await page.keyboard.press('Home');
    await page.keyboard.press('Enter');
    await expect.poll(() => idsOf().slice(0, 2), { timeout: 8000 })
      .toEqual([['', expect.stringMatching(UUID)], ['Buy milk', 'id-a']]);
    expect(idsOf()[0][1]).not.toBe('id-a');
  });
});

test.describe('dashboard sync with export enabled', () => {
  let gx;
  test.beforeEach(async ({ mockApi, login }) => {
    gx = installExportMock(mockApi, { enabled: true });
    mockApi.setLists(DAY, dayList([item('Standup', { itemId: 'i-1' }), item('Review', { itemId: 'i-2', scheduledStartTime: '11:00am', scheduledTime: '11:00am', scheduledEndTime: '12:00pm' })]));
    mockApi.setLists(NEXT, dayList([item('Plan', { itemId: 'i-3', scheduledDate: NEXT })]));
    await login();
  });

  test('saves trigger one debounced (5 s), batched sync with the browser time zone', async ({ page, mockApi }) => {
    await openDashboard(page);
    const pushes = () => gx.calls('sync').filter((c) => c.body.dates.length);
    expect(pushes()).toHaveLength(0);

    await renameAll(page, ' A');
    await page.clock.runFor(1600); // the dashboard's own 1.5 s save debounce
    await expect.poll(() => saves(mockApi).length).toBe(1);
    await page.clock.runFor(3000);
    await renameAll(page, ' B'); // keeps editing: the export timer restarts after the next save
    await page.clock.runFor(1600);
    await expect.poll(() => saves(mockApi).length).toBe(2);
    await page.clock.runFor(1000); // now > 5 s after the first save
    expect(pushes()).toHaveLength(0);

    // another day saved before the timer fires is batched into the same call
    await withVm(page, (vm, d) => { vm.currentDate = d; }, NEXT);
    await expect.poll(() => withVm(page, (vm, d) => !!vm.backendLoaded[d], NEXT)).toBe(true);
    await renameAll(page, ' C');
    await page.clock.runFor(1600);
    await expect.poll(() => saves(mockApi, NEXT).length).toBe(1);
    await page.clock.runFor(4600);
    expect(pushes()).toHaveLength(0);
    await page.clock.runFor(600);
    await expect.poll(() => pushes().length).toBe(1);
    expect(pushes()[0].body).toEqual({ dates: [DAY, NEXT], timeZone: 'Europe/Berlin', full: false });

    // the backend reads the stored lists, so the sync came after the saves
    const lastSave = mockApi.requests.filter((r) => r.body?.action === 'createList').pop();
    expect(mockApi.requests.indexOf(lastSave)).toBeLessThan(mockApi.requests.findIndex((r) => r.path === '/google-calendar/export/sync' && r.body.dates.length));
  });

  test('pulls when the dashboard opens and every 10 minutes while it is open', async ({ page }) => {
    await openDashboard(page);
    const pulls = () => gx.calls('sync').filter((c) => c.body.dates.length === 0);
    await expect.poll(() => pulls().length).toBe(1);
    await page.clock.runFor(9 * 60 * 1000);
    expect(pulls()).toHaveLength(1);
    await page.clock.runFor(60 * 1000 + 100);
    await expect.poll(() => pulls().length).toBe(2);
    await page.clock.runFor(10 * 60 * 1000);
    await expect.poll(() => pulls().length).toBe(3);
    expect(pulls()[2].body).toMatchObject({ dates: [], timeZone: 'Europe/Berlin' });

    // leaving the dashboard stops the pulls
    await page.evaluate(() => document.querySelector('#app').__vue_app__.config.globalProperties.$router.push('/settings'));
    await expect(page.getByTestId('gcal-settings')).toBeVisible();
    await page.clock.runFor(20 * 60 * 1000);
    expect(pulls()).toHaveLength(3);
  });

  test('days changed in Google are reloaded and not overwritten by the next save', async ({ page, mockApi }) => {
    await openDashboard(page);
    await expect(rowTexts(page).first()).toHaveText('Standup');

    // a pull finds that Standup was moved and renamed in Google; the backend updated the stored day
    gx.onSync = () => {
      const lists = mockApi.getLists(DAY);
      Object.assign(lists[0].items[0], { textString: 'Standup (moved)', scheduledTime: '3:00pm', scheduledStartTime: '3:00pm', scheduledEndTime: '3:30pm' });
      mockApi.setLists(DAY, lists);
      gx.onSync = null;
      return { changedDates: [DAY], pulled: 1 };
    };
    await page.clock.runFor(10 * 60 * 1000 + 100);
    await expect(rowTexts(page).first()).toHaveText('Standup (moved)');
    const stored = JSON.parse(await page.evaluate((k) => localStorage.getItem(k), `dashboard-list-object:${DAY}`));
    expect(stored.lists[0].items[0]).toMatchObject({ textString: 'Standup (moved)', scheduledStartTime: '3:00pm', itemId: 'i-1' });

    // the reload itself doesn't save anything back
    const before = saves(mockApi).length;
    await page.clock.runFor(2000);
    expect(saves(mockApi)).toHaveLength(before);

    // a later edit saves Google's change along with it
    await withVm(page, (vm) => {
      vm.dailyLists = vm.dailyLists.map((l) => ({ ...l, items: l.items.map((i) => (i.itemId === 'i-2' ? { ...i, complete: true } : i)) }));
    });
    await page.clock.runFor(1600);
    await expect.poll(() => savedItems(mockApi).find((i) => i.itemId === 'i-2')?.complete).toBe(true);
    expect(savedItems(mockApi).find((i) => i.itemId === 'i-1')).toMatchObject({ textString: 'Standup (moved)', scheduledStartTime: '3:00pm' });
  });

  test('a local edit waiting to be saved wins over a pulled change (app wins)', async ({ page, mockApi }) => {
    await openDashboard(page);
    gx.onSync = () => {
      const lists = mockApi.getLists(DAY);
      lists[0].items[0].textString = 'Changed in Google';
      mockApi.setLists(DAY, lists);
      gx.onSync = null;
      return { changedDates: [DAY] };
    };
    await renameAll(page, ' (local)');            // save timer running (1.5 s)
    await withVm(page, (vm) => vm.exportSync.pullNow());
    await expect.poll(() => gx.calls('sync').length).toBe(2); // opening pull + this one
    await page.clock.runFor(1600);
    await expect.poll(() => savedItems(mockApi)[0]?.textString).toBe('Standup (local)');
    await expect(rowTexts(page).first()).toHaveText('Standup (local)');
    // and that save is then pushed (the backend overwrites the Google change)
    await page.clock.runFor(5100);
    await expect.poll(() => gx.calls('sync').filter((c) => c.body.dates.includes(DAY)).length).toBe(1);
  });

  test('when the backend says export is off, the dashboard stops calling it', async ({ page, mockApi }) => {
    gx.fail('sync', 409, 'export_disabled');
    await openDashboard(page);
    await expect.poll(() => gx.calls('sync').length).toBe(1);
    await renameAll(page, '!');
    await page.clock.runFor(1600);
    await expect.poll(() => saves(mockApi).length).toBe(1);
    await page.clock.runFor(11 * 60 * 1000);
    expect(gx.calls('sync')).toHaveLength(1);
  });
});

test.describe('no export calls', () => {
  test('logged out', async ({ page, mockApi }) => {
    installExportMock(mockApi, { enabled: true });
    await page.clock.install({ time: new Date(`${DAY}T08:00:00`) });
    await page.goto('/');
    await page.clock.runFor(11 * 60 * 1000);
    expect(exportCalls(mockApi)).toHaveLength(0);
    expect(mockApi.requests.filter((r) => r.path.startsWith('/google-calendar'))).toHaveLength(0);
  });

  for (const [name, opts] of [['not connected', { connected: false }], ['export turned off', { enabled: false }]]) {
    test(name, async ({ page, mockApi, login }) => {
      installExportMock(mockApi, opts);
      mockApi.setLists(DAY, dayList([item('Standup', { itemId: 'i-1' })]));
      await login();
      await openDashboard(page);
      await renameAll(page, '!');
      await page.clock.runFor(1600);
      await expect.poll(() => saves(mockApi).length).toBe(1);
      await page.clock.runFor(11 * 60 * 1000);
      expect(exportCalls(mockApi)).toHaveLength(0);
    });
  }
});

test.describe('settings', () => {
  test.beforeEach(async ({ login }) => { await login(); });

  test('turn on: creates the calendar and shows its name, last sync and Sync now', async ({ page, mockApi }) => {
    const gx = installExportMock(mockApi, { enabled: false });
    await page.goto('/settings');
    const toggle = page.getByTestId('gcal-export-toggle');
    await expect(toggle).not.toBeChecked();
    await expect(page.getByTestId('gcal-export-sync-now')).toHaveCount(0);

    await toggle.check();
    await expect(page.getByTestId('gcal-export-message')).toHaveText('Turned on: 3 tasks updated in Google Calendar.');
    expect(gx.calls('enable')).toHaveLength(1);
    expect(gx.calls('enable')[0].body).toEqual({ timeZone: 'Europe/Berlin' });
    await expect(toggle).toBeChecked();
    await expect(page.getByTestId('gcal-export-calendar')).toHaveText('Portfolio tasks');
    await expect(page.getByTestId('gcal-export-last-sync')).not.toHaveText('Not yet');

    await page.getByTestId('gcal-export-sync-now').click();
    await expect(page.getByTestId('gcal-export-message')).toHaveText('Synced: everything is up to date.');
    expect(gx.calls('sync')[0].body).toEqual({ dates: [], timeZone: 'Europe/Berlin', full: true });
  });

  test('a big first sync is finished in follow-up calls', async ({ page, mockApi }) => {
    const gx = installExportMock(mockApi, { enabled: false });
    gx.onEnable = () => ({ created: 50, more: true });
    let n = 0;
    gx.onSync = () => { n += 1; return n === 1 ? { created: 50, more: true } : { created: 7 }; };
    await page.goto('/settings');
    await page.getByTestId('gcal-export-toggle').check();
    await expect(page.getByTestId('gcal-export-message')).toHaveText('Turned on: 7 tasks updated in Google Calendar.');
    expect(gx.calls('sync').map((c) => c.body.full)).toEqual([true, true]);
  });

  test('turn off asks first; keeps the calendar unless removal is chosen', async ({ page, mockApi }) => {
    const gx = installExportMock(mockApi, { enabled: true, exportSettings: { lastSyncAt: '2026-12-01T10:00:00Z' } });
    await page.goto('/settings');
    const toggle = page.getByTestId('gcal-export-toggle');
    await expect(toggle).toBeChecked();

    // cancel
    await toggle.uncheck();
    await expect(page.getByTestId('gcal-export-confirm-off')).toBeVisible();
    await expect(page.getByTestId('gcal-export-remove-calendar')).not.toBeChecked(); // default: keep
    await page.getByTestId('gcal-export-cancel-off').click();
    await expect(page.getByTestId('gcal-export-confirm-off')).toHaveCount(0);
    await expect(toggle).toBeChecked();
    expect(gx.calls('disable')).toHaveLength(0);

    // keep the calendar
    await toggle.uncheck();
    await page.getByTestId('gcal-export-turn-off').click();
    await expect(page.getByTestId('gcal-export-message')).toHaveText('Turned off. Your tasks stay in the Google calendar.');
    expect(gx.calls('disable')[0].body).toEqual({ removeCalendar: false });
    await expect(toggle).not.toBeChecked();
    await expect(page.getByTestId('gcal-export-sync-now')).toHaveCount(0);

    // on again, then off with removal
    await toggle.check();
    await expect(toggle).toBeChecked();
    await toggle.uncheck();
    await page.getByTestId('gcal-export-remove-calendar').check();
    await page.getByTestId('gcal-export-turn-off').click();
    await expect(page.getByTestId('gcal-export-message')).toHaveText('Turned off and removed the calendar from Google.');
    expect(gx.calls('disable')[1].body).toEqual({ removeCalendar: true });
    expect(gx.exportSettings).toMatchObject({ enabled: false, calendarId: null });
  });

  test('shows the last error and a failed turn-on', async ({ page, mockApi }) => {
    const gx = installExportMock(mockApi, {
      enabled: true,
      exportSettings: { lastError: { code: 'rate_limited', message: 'Google Calendar is busy (rate limit). Syncing will resume automatically.', at: '2026-12-01T10:00:00Z' } },
    });
    await page.goto('/settings');
    await expect(page.getByTestId('gcal-export-error')).toHaveText('Google Calendar is busy (rate limit). Syncing will resume automatically.');

    mockApi.google.settings.export = { enabled: false, calendarId: null, lastError: null };
    await page.reload();
    await expect(page.getByTestId('gcal-export-error')).toHaveCount(0);
    gx.fail('enable', 502, 'google_error');
    await page.getByTestId('gcal-export-toggle').click(); // (check() would insist it stays checked)
    await expect(page.getByTestId('gcal-export-error')).toHaveText('Turning on failed. Please try again.');
    await expect(page.getByTestId('gcal-export-toggle')).not.toBeChecked();
  });

  test('not connected: no export settings and no export calls', async ({ page, mockApi }) => {
    installExportMock(mockApi, { connected: false });
    await page.goto('/settings');
    await expect(page.getByTestId('gcal-connect')).toBeVisible();
    await expect(page.getByTestId('gcal-export-settings')).toHaveCount(0);
    expect(exportCalls(mockApi)).toHaveLength(0);
  });
});
