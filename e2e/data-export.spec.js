// T-035: Settings → Your data → Download backup (src/backup.js, DataSettings.vue).
const fs = require('fs');
const { test, expect, ymd } = require('./support/fixtures');

const TODAY = ymd();
const DAY_LISTS = [{ title: 'Daily List', visible: true, color: '#1f8a70', items: [{ textString: 'Local task', complete: false }] }];
const STUDY_DATA = {
  folders: [{ id: 1, title: 'Languages', color: '#4CAF50', parentFolderId: null }],
  sets: [
    { id: 1, title: 'Spanish', folderId: 1, cards: [{ id: 1, front: 'Hola', back: 'Hello', anki: null }, { id: 2, front: 'Adiós', back: 'Bye', anki: null }] },
    { id: 2, title: 'Empty deck', folderId: null, cards: [] },
  ],
};

/** Seed this device's localStorage once (not again on reload). */
async function seedDevice(page, extra = {}) {
  await page.addInitScript(([date, lists, study, more]) => {
    if (sessionStorage.getItem('__e2e_device_seeded')) return;
    localStorage.setItem(`dashboard-list-object:${date}`, JSON.stringify({ parent_page: 'dashboard', date, lists }));
    localStorage.setItem('study-data', JSON.stringify(study));
    localStorage.setItem('siteColors', JSON.stringify({ primary: 'black', secondary: '#343541', accent: 'white' }));
    Object.entries(more).forEach(([k, v]) => localStorage.setItem(k, v));
    sessionStorage.setItem('__e2e_device_seeded', '1');
  }, [TODAY, DAY_LISTS, STUDY_DATA, extra]);
}

/** Click Download backup and return the saved file's name and parsed JSON (+ raw text). */
async function downloadBackup(page) {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('data-download').click(),
  ]);
  const text = fs.readFileSync(await download.path(), 'utf8');
  return { name: download.suggestedFilename(), text, json: JSON.parse(text) };
}

const SERVER_BACKUP = {
  format: 'portfolio-backup',
  version: 1,
  exportedAt: '2026-12-23T08:00:00.000Z',
  account: { email: 'test@example.com' },
  lists: [
    { parent_page: 'backlog', date: '2000-01-01', lists: [{ title: 'Backlog', items: [] }], timestamp: null, last_modified: null },
    { parent_page: 'dashboard', date: '2026-12-01', lists: DAY_LISTS, timestamp: null, last_modified: null },
    { parent_page: 'dashboard', date: '2026-12-02', lists: DAY_LISTS, timestamp: null, last_modified: null },
    { parent_page: 'dashboard', date: TODAY, lists: DAY_LISTS, timestamp: null, last_modified: null },
    { parent_page: 'recurring-tasks', date: '2000-01-01', lists: [{ rules: [], ledger: {} }], timestamp: null, last_modified: null },
  ],
  streaks: [{ streak_id: 1, title: 'Run' }, { streak_id: 2, title: 'Read' }, { streak_id: 3, title: 'Sleep' }],
  flashcards: {
    folders: [{ folder_id: 'f1', title: 'Languages' }],
    sets: [{ set_id: 's1', title: 'Spanish' }, { set_id: 's2', title: 'German' }],
    cards: [
      { card_id: 'c1', set_id: 's1', ease_factor: 2.5, interval_days: 1, repetitions: 1, due_date: '2026-12-24' },
      { card_id: 'c2', set_id: 's1', ease_factor: 2.5, interval_days: 0, repetitions: 0, due_date: null },
      { card_id: 'c3', set_id: 's2', ease_factor: 2.6, interval_days: 6, repetitions: 2, due_date: '2026-12-30' },
    ],
  },
  googleCalendar: { connected: false, email: null, settings: {} },
};

test('logged out: the backup holds this device\'s data and no credentials', async ({ page, mockApi }) => {
  await seedDevice(page, { 'some-api-secret': 'should-never-be-exported', 'pomodoro_show_pip': 'true' });
  await page.goto('/settings');
  await expect(page.getByTestId('data-last-backup')).toHaveText('Last backup: never');

  const { name, text, json } = await downloadBackup(page);
  expect(name).toBe(`portfolio-backup-${TODAY}.json`);
  expect(json).toMatchObject({ format: 'portfolio-backup', version: 1, account: null });
  expect(Date.parse(json.exportedAt)).not.toBeNaN();
  const local = json.device.localStorage;
  expect(local[`dashboard-list-object:${TODAY}`].lists[0].items[0].textString).toBe('Local task');
  expect(local['study-data']).toEqual(STUDY_DATA);
  expect(local.siteColors).toMatchObject({ primary: 'black' });
  expect(local.pomodoro_show_pip).toBe(true);
  expect(local).not.toHaveProperty('token');
  expect(local).not.toHaveProperty('some-api-secret');
  expect(text).not.toContain('should-never-be-exported');
  expect(json).not.toHaveProperty('lists');

  await expect(page.getByTestId('data-summary')).toHaveText('Saved 1 day, 0 habits, 2 decks (2 cards)');
  expect(mockApi.calls('/export')).toHaveLength(0);
});

// Integration (T-035 + T-036): logged-out habits live in localStorage 'streaks'; they are in the file and counted.
test('logged out: habits kept on this device are in the backup and the summary', async ({ page, mockApi }) => {
  const habits = [{ id: 1, title: 'Run', days: 127, currentStreak: 2 }, { id: 2, title: 'Read', days: 127, currentStreak: 0 }];
  await seedDevice(page, { streaks: JSON.stringify({ habits, updatedAt: '2026-12-20T10:00:00.000Z' }) });
  await page.goto('/settings');
  const { json } = await downloadBackup(page);
  expect(json.device.localStorage.streaks.habits.map((h) => h.title)).toEqual(['Run', 'Read']);
  await expect(page.getByTestId('data-summary')).toHaveText('Saved 1 day, 2 habits, 2 decks (2 cards)');
  expect(mockApi.calls('/export')).toHaveLength(0);
});

test.describe('logged in', () => {
  test.beforeEach(async ({ login }) => { await login(); });

  test('the file merges the server backup with the device block; summary counts', async ({ page, mockApi }) => {
    mockApi.on('GET', '/export', (route) => route.fulfill({
      status: 200, contentType: 'application/json', headers: mockApi.cors(), body: JSON.stringify(SERVER_BACKUP),
    }));
    await seedDevice(page);
    await page.goto('/settings');
    await expect(page.getByTestId('gcal-connect')).toBeVisible(); // auth check done

    const { text, json } = await downloadBackup(page);
    const { device, ...server } = json;
    expect(server).toEqual(SERVER_BACKUP);
    expect(device.localStorage[`dashboard-list-object:${TODAY}`].lists).toEqual(DAY_LISTS);
    expect(device.localStorage['study-data']).toEqual(STUDY_DATA);
    expect(device.localStorage).not.toHaveProperty('token');
    const token = await page.evaluate(() => localStorage.getItem('token'));
    expect(token).toBeTruthy();
    expect(text).not.toContain(token);

    // 3 server days + today (also cached on the device, counted once); decks/cards from the server.
    await expect(page.getByTestId('data-summary')).toHaveText('Saved 3 days, 3 habits, 2 decks (3 cards)');
    expect(mockApi.calls('/export', 'GET')).toHaveLength(1);
  });

  test('the default mock export works end to end (seeded lists)', async ({ page, mockApi }) => {
    mockApi.setLists('2026-11-30', DAY_LISTS);
    await page.goto('/settings');
    await expect(page.getByTestId('gcal-connect')).toBeVisible();
    const { json } = await downloadBackup(page);
    expect(json.lists.map((l) => l.date)).toContain('2026-11-30');
    expect(json.account).toEqual({ email: 'test@example.com' });
  });

  // Integration (T-035 + T-036): the user's habits (the stateful /streaks fake) are in the backup, counted, without user_id.
  test('the user\'s habits are in the backup and the summary', async ({ page, mockApi }) => {
    mockApi.setStreaks([{ streak_id: 1, title: 'Run', current_streak: 4, highest_streak: 6, last_updated: '2026-12-20' }]);
    await page.goto('/settings');
    await expect(page.getByTestId('gcal-connect')).toBeVisible();
    const { json } = await downloadBackup(page);
    expect(json.streaks).toEqual([expect.objectContaining({ streak_id: 1, title: 'Run', current_streak: 4, highest_streak: 6 })]);
    expect(json.streaks[0]).not.toHaveProperty('user_id');
    await expect(page.getByTestId('data-summary')).toContainText('1 habit,');
  });

  test('while preparing the button is disabled; a failed export shows Retry and saves nothing', async ({ page, mockApi }) => {
    let release;
    const gate = new Promise((r) => { release = r; });
    let fail = true;
    mockApi.on('GET', '/export', async (route) => {
      await gate;
      if (fail) {
        return route.fulfill({ status: 500, contentType: 'application/json', headers: mockApi.cors(), body: '{"success":false}' });
      }
      return route.fulfill({ status: 200, contentType: 'application/json', headers: mockApi.cors(), body: JSON.stringify(SERVER_BACKUP) });
    });
    const downloads = [];
    page.on('download', (d) => downloads.push(d));

    await page.goto('/settings');
    await expect(page.getByTestId('gcal-connect')).toBeVisible();
    await page.getByTestId('data-download').click();
    await expect(page.getByTestId('data-download')).toBeDisabled();
    await expect(page.getByTestId('data-download')).toHaveText('Preparing…');
    release();

    await expect(page.getByTestId('data-error')).toContainText("Couldn't prepare the backup");
    await expect(page.getByTestId('data-download')).toBeEnabled();
    await expect(page.getByTestId('data-download')).toHaveText('Download backup');
    await expect(page.getByTestId('data-summary')).toHaveCount(0);
    await expect(page.getByTestId('data-last-backup')).toHaveText('Last backup: never');
    expect(await page.evaluate(() => localStorage.getItem('backup:lastExportedAt'))).toBeNull();
    await page.waitForTimeout(300); // give a stray download time to show up
    expect(downloads).toHaveLength(0);

    fail = false;
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('data-retry').click()]);
    expect(download.suggestedFilename()).toBe(`portfolio-backup-${TODAY}.json`);
    await expect(page.getByTestId('data-error')).toHaveCount(0);
    await expect(page.getByTestId('data-summary')).toBeVisible();
  });

  test('"Last backup" updates after a download and is remembered', async ({ page }) => {
    await page.goto('/settings');
    await expect(page.getByTestId('gcal-connect')).toBeVisible();
    await expect(page.getByTestId('data-last-backup')).toHaveText('Last backup: never');

    await downloadBackup(page);
    await expect(page.getByTestId('data-last-backup')).not.toHaveText('Last backup: never');
    const stored = await page.evaluate(() => localStorage.getItem('backup:lastExportedAt'));
    expect(Date.now() - Date.parse(stored)).toBeLessThan(60_000);
    const shown = await page.getByTestId('data-last-backup').textContent();

    await page.reload();
    await expect(page.getByTestId('data-last-backup')).toHaveText(shown);
  });
});
