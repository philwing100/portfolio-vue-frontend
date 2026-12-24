// T-039: a dashboard edit whose backend save fails (API error, offline) is kept, marked "not saved
// yet", retried, and never replaced by an older backend copy; a failed load keeps saves held.
// Desktop and mobile. Time runs only via page.clock.runFor once a day has loaded.
const { test, expect } = require('./support/fixtures');
const { expectFitsMobile } = require('./support/mobile-layout');

const DAY = '2026-12-09';
const OTHER_DAY = '2026-12-07';
const KEY = (date) => `dashboard-list-object:${date}`;
const CONFLICT_KEY = (date) => `dashboard-list-conflict:${date}`;

const item = (text, id, extra = {}) => ({
  itemId: id, textString: text, scheduledDate: DAY, scheduledTime: '9:00am', scheduledStartTime: '9:00am',
  scheduledEndTime: '9:30am', taskTimeEstimate: 30, complete: false, createdAt: '2026-12-01T08:00:00.000Z', ...extra,
});
const dayList = (items) => [{ title: 'Daily List', items, visible: true, color: '#2196f3' }];
const BACKEND_LISTS = dayList([item('Buy milk', 'id-milk'), item('Walk dog', 'id-dog')]);

const texts = (lists) => (lists || []).flatMap((l) => l.items || []).map((i) => i.textString);
const savedTexts = (mockApi, date = DAY) => texts(mockApi.getLists(date));
const saves = (mockApi, date = DAY) => mockApi.requests
  .filter((r) => r.body?.action === 'createList' && JSON.parse(r.body.data).date === date)
  .map((r) => JSON.parse(r.body.data));
const rowTexts = (page) => page.locator('.ListItem li .item-text');
const pill = (page) => page.getByTestId('day-sync-status');
const stored = (page, key) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || 'null'), key);

/** Run fn(vm) against the dashboard component in the page. */
const withVm = (page, fn, arg) => page.evaluate(([src, a]) => {
  const vm = document.querySelector('.page-container').parentElement.__vueParentComponent.proxy;
  return new Function('vm', 'arg', `return (${src})(vm, arg);`)(vm, a); // eslint-disable-line no-new-func
}, [fn.toString(), arg]);

/** Edit the open day through the app's own state (like a user edit): append `suffix` to the first item. */
const editFirst = (page, suffix) => withVm(page, (vm, s) => {
  vm.dailyLists = vm.dailyLists.map((l, li) => ({
    ...l, items: l.items.map((i, ii) => (li === 0 && ii === 0 ? { ...i, textString: `${i.textString}${s}` } : i)),
  }));
}, suffix);

// The day list's own small row buttons / "Add Task" (34 px) predate T-039 and no mobile ticket covers
// the list view yet; the board columns scroll sideways by design (as in mobile-dashboard.spec.js).
const LIST_TARGETS = ['.ListContainer'];

/** The phone layout check (mobile project only). It needs animation frames, so time runs again from here. */
async function fitsMobile(page, opts) {
  if (!test.info().project.name.includes('mobile')) return;
  await page.clock.resume();
  await expectFitsMobile(page, { allowSmallTargets: LIST_TARGETS, ...opts });
}

/** The pill doesn't cover the page's own controls (date, << >>, view switch, menu button). */
async function expectPillClear(page) {
  const hits = await page.evaluate(() => {
    const pillEl = document.querySelector('[data-testid="day-sync-status"]');
    const a = pillEl.getBoundingClientRect();
    const others = [...document.querySelectorAll('.top-row .bigButton, .top-row .date-picker, .view-switch, .sidebar-toggle')];
    return others.filter((el) => {
      const b = el.getBoundingClientRect();
      return b.width && b.height && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    }).map((el) => el.className || el.tagName);
  });
  expect(hits).toEqual([]);
}

const loaded = (page) => withVm(page, (vm) => !!vm.backendLoaded[vm.currentDate]);

/** Seed localStorage once (not again on reload). */
async function seedStorage(page, entries) {
  await page.addInitScript((e) => {
    if (sessionStorage.getItem('__e2e_seeded')) return;
    Object.entries(e).forEach(([k, v]) => localStorage.setItem(k, JSON.stringify(v)));
    sessionStorage.setItem('__e2e_seeded', '1');
  }, entries);
}

/** Open the dashboard's day view at 08:00 on DAY; the clock is paused once the page shows. */
async function openDashboard(page, { waitLoaded = true } = {}) {
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('__e2e_view')) {
      localStorage.setItem('dashboard:calendarView', 'day');
      sessionStorage.setItem('__e2e_view', '1');
    }
  });
  await page.clock.install({ time: new Date(`${DAY}T08:00:00`) });
  await page.goto('/');
  await expect(page.locator('.page-container')).toBeVisible();
  if (waitLoaded) await expect.poll(() => loaded(page)).toBe(true);
  await page.clock.pauseAt(new Date(`${DAY}T08:01:00`));
}

test.beforeEach(async ({ mockApi, login }) => {
  mockApi.setLists(DAY, BACKEND_LISTS);
  await login();
});

test('a failed save shows "Not saved yet", survives a reload and is sent when the API recovers', async ({ page, mockApi }) => {
  await openDashboard(page);
  await expect(rowTexts(page).first()).toHaveText('Buy milk');
  await expect(pill(page)).toHaveCount(0); // everything saved: no pill

  mockApi.listFailures.createList = 500;
  await editFirst(page, ' and eggs');
  await page.clock.runFor(2000); // the debounced save goes out and fails
  await expect.poll(() => saves(mockApi).length).toBeGreaterThan(0);
  await expect(pill(page)).toHaveAttribute('aria-label', 'Not saved yet');
  await expect(pill(page)).toContainText('Not saved');
  expect(savedTexts(mockApi)).toEqual(['Buy milk', 'Walk dog']);
  const local = await stored(page, KEY(DAY));
  expect(texts(local.lists)).toEqual(['Buy milk and eggs', 'Walk dog']);
  expect(local).toMatchObject({ synced: false, userId: 1 });

  // reload: the edit stays on screen; the backend's older copy doesn't replace it
  page.on('dialog', (dialog) => dialog.accept()); // the "leave site?" prompt, if the browser shows it
  await page.reload();
  await expect(rowTexts(page).first()).toHaveText('Buy milk and eggs');
  await expect.poll(() => loaded(page)).toBe(true);
  await expect(rowTexts(page).first()).toHaveText('Buy milk and eggs');
  const before = saves(mockApi).length;
  await page.clock.runFor(2000); // re-sent on open (debounced like any save), fails again
  await expect.poll(() => saves(mockApi).length).toBeGreaterThan(before);
  await expect(pill(page)).toHaveAttribute('aria-label', 'Not saved yet');
  expect(savedTexts(mockApi)).toEqual(['Buy milk', 'Walk dog']);

  // the API recovers: the back-off retry (5 s) sends the newest copy and the pill goes away
  delete mockApi.listFailures.createList;
  await page.clock.runFor(6000);
  await expect.poll(() => savedTexts(mockApi)).toEqual(['Buy milk and eggs', 'Walk dog']);
  await expect(pill(page)).toHaveCount(0);
  expect(await stored(page, KEY(DAY))).toMatchObject({ synced: true });
});

test('retries back off (5 s, 10 s, ...) and only the newest copy is sent', async ({ page, mockApi }) => {
  await openDashboard(page);
  mockApi.listFailures.createList = 'network';
  await editFirst(page, ' 1');
  await page.clock.runFor(2000);
  await expect.poll(() => saves(mockApi).length).toBe(1);
  await editFirst(page, ' 2');
  await page.clock.runFor(2000);
  await expect.poll(() => saves(mockApi).length).toBe(2);
  await page.clock.runFor(5500); // first back-off step
  await expect.poll(() => saves(mockApi).length).toBe(3);
  await page.clock.runFor(5000); // the next step is 10 s: nothing yet
  expect(saves(mockApi).length).toBe(3);
  delete mockApi.listFailures.createList;
  await page.clock.runFor(6000);
  await expect.poll(() => savedTexts(mockApi)).toEqual(['Buy milk 1 2', 'Walk dog']);
  // every retry sent the newest copy, never the older ' 1' version again
  expect(saves(mockApi).slice(1).map((s) => texts(s.lists)[0])).toEqual(saves(mockApi).slice(1).map(() => 'Buy milk 1 2'));
  await expect(pill(page)).toHaveCount(0);
});

test('"Retry" in the pill sends the save at once', async ({ page, mockApi }) => {
  await openDashboard(page);
  mockApi.listFailures.createList = 503;
  await editFirst(page, '!');
  await page.clock.runFor(2000);
  await expect(pill(page)).toHaveAttribute('aria-label', 'Not saved yet');
  await expectPillClear(page);
  await fitsMobile(page, { name: 'dashboard-not-saved-yet' });
  const before = saves(mockApi).length;
  delete mockApi.listFailures.createList;
  await page.clock.resume(); // (clicks wait for animation frames; the 5 s retry isn't due before the click)
  await page.getByTestId('day-sync-status-retry').click(); // sent right away
  await expect.poll(() => saves(mockApi).length).toBeGreaterThan(before);
  await expect.poll(() => savedTexts(mockApi)).toEqual(['Buy milk!', 'Walk dog']);
  await expect(pill(page)).toHaveCount(0);
});

test('a slow save shows "Saving…" after about a second, then the pill goes away', async ({ page, mockApi }) => {
  await openDashboard(page);
  mockApi.latencyMs = 3000; // real time, in the fake backend
  await editFirst(page, ' (slow)');
  await page.clock.runFor(1700); // the debounced save goes out
  await expect.poll(() => mockApi.inFlight).toBe(1);
  await expect(pill(page)).toHaveCount(0); // not for a quick save
  await page.clock.runFor(1100);
  await expect(pill(page)).toHaveAttribute('aria-label', 'Saving…');
  await expect.poll(() => savedTexts(mockApi), { timeout: 8000 }).toEqual(['Buy milk (slow)', 'Walk dog']);
  await expect(pill(page)).toHaveCount(0);
});

test('offline: the edit is kept, the pill says Offline, and it is sent when the browser is back online', async ({ page, mockApi, context }) => {
  await openDashboard(page);
  await context.setOffline(true);
  await expect(pill(page)).toHaveAttribute('aria-label', 'Offline');
  await editFirst(page, ' (offline)');
  await page.clock.runFor(2000);
  await expect(pill(page)).toHaveAttribute('aria-label', 'Offline · not saved yet');
  expect(saves(mockApi)).toHaveLength(0);

  await context.setOffline(false); // `online` event: sent without a reload or a timer
  await expect.poll(() => savedTexts(mockApi)).toEqual(['Buy milk (offline)', 'Walk dog']);
  await expect(pill(page)).toHaveCount(0);
});

test('an unsent local copy older than the backend copy: the backend wins, the local copy is kept aside', async ({ page, mockApi }) => {
  // this device edited the day offline at 07:00; another device saved it at 07:30
  mockApi.setLists(DAY, dayList([item('Edited on phone', 'id-phone')]), 'dashboard', '2026-12-09T07:30:00.000Z');
  await seedStorage(page, {
    [KEY(DAY)]: {
      parent_page: 'dashboard', date: DAY, lists: dayList([item('Offline laptop edit', 'id-laptop')]),
      timestamp: '2026-12-09T07:00:00.000Z', synced: false, baseTimestamp: '2026-12-08T20:00:00.000Z', userId: 1,
    },
  });
  await openDashboard(page);
  await expect(rowTexts(page)).toHaveText(['Edited on phone']);
  const notice = page.getByTestId('day-sync-conflict');
  await expect(notice).toContainText('This day changed on another device; your offline edits were kept aside.');
  expect(texts((await stored(page, CONFLICT_KEY(DAY))).lists)).toEqual(['Offline laptop edit']);
  expect(await stored(page, KEY(DAY))).toMatchObject({ synced: true });
  expect(saves(mockApi)).toHaveLength(0); // the newer backend copy wasn't overwritten
  await expect(pill(page)).toHaveCount(0);
  await fitsMobile(page, { name: 'dashboard-sync-conflict' });

  // "Use my version" puts the kept copy back and sends it
  await page.clock.resume(); // (clicks wait for animation frames)
  await page.getByTestId('day-sync-restore').click();
  await expect(rowTexts(page)).toHaveText(['Offline laptop edit']);
  await expect(notice).toHaveCount(0);
  await expect.poll(() => savedTexts(mockApi)).toEqual(['Offline laptop edit']);
  expect(await stored(page, CONFLICT_KEY(DAY))).toBeNull();
});

test('an unsent local copy newer than the backend copy stays on screen and is re-sent', async ({ page, mockApi }) => {
  // the backend's copy (07:00, from another device) is older than this device's unsent edit (07:30)
  mockApi.setLists(DAY, dayList([item('Edited on phone', 'id-phone')]), 'dashboard', '2026-12-09T07:00:00.000Z');
  await seedStorage(page, {
    [KEY(DAY)]: {
      parent_page: 'dashboard', date: DAY, lists: dayList([item('Newer laptop edit', 'id-laptop')]),
      timestamp: '2026-12-09T07:30:00.000Z', synced: false, baseTimestamp: '2026-12-08T20:00:00.000Z', userId: 1,
    },
  });
  await openDashboard(page);
  await expect(rowTexts(page)).toHaveText(['Newer laptop edit']);
  await page.clock.runFor(2000);
  await expect.poll(() => savedTexts(mockApi)).toEqual(['Newer laptop edit']);
  await expect(page.getByTestId('day-sync-conflict')).toHaveCount(0);
  expect(await stored(page, CONFLICT_KEY(DAY))).toBeNull();
});

test('GET /lists fails on a fresh device: nothing is saved over the day until it loads', async ({ page, mockApi }) => {
  mockApi.listFailures.getList = 'network';
  await openDashboard(page, { waitLoaded: false });
  await expect.poll(() => mockApi.requests.filter((r) => r.body?.action === 'getList').length).toBeGreaterThan(0);
  await page.clock.runFor(4000); // longer than the debounced save; the load retry isn't due yet
  expect(saves(mockApi)).toHaveLength(0);
  expect(await loaded(page)).toBe(false);

  await page.clock.runFor(8000); // the load is retried (and fails again); still nothing saved
  expect(saves(mockApi)).toHaveLength(0);

  delete mockApi.listFailures.getList;
  await page.clock.runFor(11000); // next back-off step: the load succeeds
  await expect.poll(() => loaded(page)).toBe(true);
  await expect(rowTexts(page)).toHaveText(['Buy milk', 'Walk dog']);
  await page.clock.runFor(2000);
  for (const save of saves(mockApi)) expect(texts(save.lists)).toEqual(['Buy milk', 'Walk dog']);
  expect(savedTexts(mockApi)).toEqual(['Buy milk', 'Walk dog']);
  await expect(page.getByTestId('day-sync-conflict')).toHaveCount(0);
});

test('GET /lists fails with a local copy: the day stays editable and the edit is saved once it loads', async ({ page, mockApi }) => {
  await openDashboard(page); // first visit: the day is cached
  await expect(rowTexts(page).first()).toHaveText('Buy milk');

  mockApi.listFailures.getList = 503;
  page.on('dialog', (dialog) => dialog.accept());
  await page.reload();
  await expect(rowTexts(page).first()).toHaveText('Buy milk'); // from the local copy
  await expect.poll(() => mockApi.requests.filter((r) => r.body?.action === 'getList').length).toBeGreaterThan(1);
  await editFirst(page, ' (edited while the API is down)');
  await page.clock.runFor(3000);
  expect(saves(mockApi)).toHaveLength(0); // held until the day loads
  await expect(pill(page)).toHaveAttribute('aria-label', 'Not saved yet');

  delete mockApi.listFailures.getList;
  await page.clock.runFor(6000); // the load retry succeeds; the unsent edit wins
  await expect.poll(() => loaded(page)).toBe(true);
  await page.clock.runFor(2000); // ...and is saved (debounced like any save)
  await expect.poll(() => savedTexts(mockApi)).toEqual(['Buy milk (edited while the API is down)', 'Walk dog']);
  await expect(rowTexts(page).first()).toHaveText('Buy milk (edited while the API is down)');
  await expect(pill(page)).toHaveCount(0);
});

test('at app start, another day\'s unsent copy is checked against the backend and sent', async ({ page, mockApi }) => {
  mockApi.setLists(OTHER_DAY, dayList([item('Old copy', 'id-old')]));
  await seedStorage(page, {
    [KEY(OTHER_DAY)]: {
      parent_page: 'dashboard', date: OTHER_DAY, lists: dayList([item('Unsent edit from last visit', 'id-old')]),
      timestamp: '2026-12-08T09:00:00.000Z', synced: false, baseTimestamp: new Date(0).toISOString(), userId: 1,
    },
  });
  await openDashboard(page);
  await expect.poll(() => savedTexts(mockApi, OTHER_DAY)).toEqual(['Unsent edit from last visit']);
  expect(await stored(page, KEY(OTHER_DAY))).toMatchObject({ synced: true });
});

test('another user\'s unsent copy is not sent; the backend copy shows and the copy is kept aside quietly', async ({ page, mockApi }) => {
  await seedStorage(page, {
    [KEY(DAY)]: {
      parent_page: 'dashboard', date: DAY, lists: dayList([item('User 2 offline edit', 'id-u2')]),
      timestamp: '2026-12-09T07:30:00.000Z', synced: false, baseTimestamp: new Date(0).toISOString(), userId: 2,
    },
  });
  await openDashboard(page);
  await expect(rowTexts(page)).toHaveText(['Buy milk', 'Walk dog']);
  await page.clock.runFor(6000);
  expect(saves(mockApi)).toHaveLength(0);
  expect(texts((await stored(page, CONFLICT_KEY(DAY))).lists)).toEqual(['User 2 offline edit']);
  await expect(page.getByTestId('day-sync-conflict')).toHaveCount(0);
});

test('leaving the page with an unsent edit asks first', async ({ page, mockApi }) => {
  await openDashboard(page);
  mockApi.listFailures.createList = 500;
  await editFirst(page, '?');
  await page.clock.runFor(2000);
  await expect(pill(page)).toHaveAttribute('aria-label', 'Not saved yet');
  const dialog = new Promise((resolve) => page.once('dialog', (d) => { resolve(d.type()); d.dismiss(); }));
  await page.close({ runBeforeUnload: true });
  expect(await dialog).toBe('beforeunload');
});

test('the Board page shows the same pill', async ({ page, mockApi }) => {
  await page.clock.install({ time: new Date(`${DAY}T08:00:00`) });
  await page.goto('/board');
  await expect(page.locator('.kanban')).toBeVisible();
  await expect.poll(() => page.evaluate(() => {
    const vm = document.querySelector('.board-page').__vueParentComponent.proxy;
    return !!vm.backendLoaded[vm.currentDate];
  })).toBe(true);
  await page.clock.pauseAt(new Date(`${DAY}T08:01:00`));
  mockApi.listFailures.createList = 500;
  await page.evaluate(() => {
    const vm = document.querySelector('.board-page').__vueParentComponent.proxy;
    vm.dailyLists = [...vm.dailyLists, { title: 'New list', items: [{ textString: 'Board edit', itemId: 'id-board' }], visible: true, color: '#e53935' }];
  });
  await page.clock.runFor(2000);
  await expect(pill(page)).toHaveAttribute('aria-label', 'Not saved yet');
  await expectPillClear(page);
  await fitsMobile(page, { name: 'board-not-saved-yet', allow: ['.kanban'] });
});
