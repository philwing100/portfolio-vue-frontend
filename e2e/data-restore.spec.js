// T-042: Settings → Your data → Restore. The file is checked in the browser, the preview comes from
// POST /import?dryRun=1 (the fake answers it like the backend), Restore sends the chosen policy, and
// the restored days show on the dashboard. Signed out, only the device part is restored.
const { test, expect } = require('./support/fixtures');

const DAY = '2026-12-09';      // "today", a Wednesday
const NEXT = '2026-12-10';

const dayLists = (text) => [{ title: 'Daily List', color: '#2196f3', visible: true, items: [{
  textString: text, scheduledDate: DAY, scheduledTime: '9:00am', scheduledStartTime: '9:00am',
  scheduledEndTime: '9:30am', taskTimeEstimate: 30, complete: false, itemId: `id-${text.replace(/\W/g, '')}`,
}] }];

const backupFile = (over = {}) => ({
  format: 'portfolio-backup',
  version: 1,
  exportedAt: '2026-12-08T10:00:00.000Z',
  account: { email: 'test@example.com' },
  lists: [
    { parent_page: 'dashboard', date: DAY, lists: dayLists('From the backup'), timestamp: '2026-12-08T09:00:00.000Z' },
    { parent_page: 'dashboard', date: NEXT, lists: dayLists('Only in the backup'), timestamp: '2026-12-08T09:00:00.000Z' },
  ],
  streaks: [{ streak_id: 7, title: 'Meditate', goal: 3, current_streak: 2, highest_streak: 5, days: 127, last_updated: '2026-12-08', color: '#00BFFF' }],
  flashcards: { folders: [], sets: [], cards: [] },
  googleCalendar: { connected: false, email: null, settings: {} },
  device: { localStorage: {} },
  ...over,
});

async function openSettings(page) {
  await page.clock.install({ time: new Date(`${DAY}T08:00:00`) });
  await page.goto('/settings');
  await expect(page.getByTestId('data-settings')).toBeVisible();
}

const pickFile = (page, content, name = 'portfolio-backup-2026-12-08.json') => page.getByTestId('data-restore-file').setInputFiles({
  name, mimeType: 'application/json', buffer: Buffer.from(typeof content === 'string' ? content : JSON.stringify(content)),
});

const importCalls = (mockApi) => mockApi.calls('/import', 'POST');

test.describe('logged in', () => {
  test.beforeEach(async ({ mockApi, login }) => {
    mockApi.setLists(DAY, dayLists('Here now'));
    mockApi.setStreaks([{ streak_id: 11, title: 'Read', goal: 5, current_streak: 3, highest_streak: 7, days: 127, last_updated: '2026-12-08', color: '#FF0000' }]);
    await login();
  });

  test('a file that is not a backup, and one from a newer version, are refused before anything is sent', async ({ page, mockApi }) => {
    await openSettings(page);
    await pickFile(page, { hello: 'world' }, 'notes.json');
    await expect(page.getByTestId('data-restore-error')).toHaveText("This isn't a Portfolio backup.");
    await pickFile(page, 'not json at all', 'notes.json');
    await expect(page.getByTestId('data-restore-error')).toHaveText("This file isn't a Portfolio backup (it isn't JSON).");
    await pickFile(page, backupFile({ version: 2 }));
    await expect(page.getByTestId('data-restore-error')).toHaveText(/made by a newer version/);
    await expect(page.getByTestId('restore-preview')).toHaveCount(0);
    expect(importCalls(mockApi)).toHaveLength(0);
  });

  test('a valid file shows the counts and the differing days; Keep sends keep and leaves the day as it is', async ({ page, mockApi }) => {
    await openSettings(page);
    await pickFile(page, backupFile());
    await expect(page.getByTestId('restore-counts'))
      .toHaveText("Adds 1 day, 1 habit, 0 decks (0 cards). 1 day differs from what's here now.");
    await expect(page.getByTestId('restore-conflict-dates')).toHaveText(`Days that differ: ${DAY}`);
    await expect(page.getByTestId('restore-account')).toHaveText(/backup of test@example\.com/);
    await expect(page.getByTestId('restore-account-warning')).toHaveCount(0);
    await expect(page.getByTestId('restore-keep')).toBeChecked();

    const preview = importCalls(mockApi);
    expect(preview).toHaveLength(1);
    expect(preview[0].body.policy).toEqual({ lists: 'keep' });
    expect(preview[0].body.device).toBeUndefined(); // the device part stays in the browser

    await page.getByTestId('restore-apply').click();
    await expect(page.getByTestId('data-restore-summary')).toHaveText('Restored: 1 day added, 1 habit, 0 decks (0 cards).');
    const calls = importCalls(mockApi);
    expect(calls).toHaveLength(2);
    expect(calls[1].body.policy).toEqual({ lists: 'keep' });
    expect(mockApi.getLists(DAY)[0].items[0].textString).toBe('Here now');
    expect(mockApi.getLists(NEXT)[0].items[0].textString).toBe('Only in the backup');
    expect(mockApi.streaks.map((s) => s.title).sort()).toEqual(['Meditate', 'Read']);
    await expect(page.getByTestId('restore-preview')).toHaveCount(0);
  });

  test('"Use the backup\'s" asks first, sends replace, and today shows the restored lists', async ({ page, mockApi }) => {
    // today is cached on this device first, so the restore must drop that copy
    await page.clock.install({ time: new Date(`${DAY}T08:00:00`) });
    await page.goto('/');
    await expect(page.locator('.ListItem li').filter({ hasText: 'Here now' })).toBeVisible();
    await page.goto('/settings');
    await expect(page.getByTestId('data-settings')).toBeVisible();

    await pickFile(page, backupFile());
    await expect(page.getByTestId('restore-counts')).toContainText('1 day differs');
    await page.getByTestId('restore-replace').check();
    await page.getByTestId('restore-apply').click();
    const dialog = page.getByRole('dialog', { name: "Replace with the backup's copy?" });
    await expect(dialog).toBeVisible();
    expect(importCalls(mockApi)).toHaveLength(1); // only the preview so far

    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toHaveCount(0);
    expect(importCalls(mockApi)).toHaveLength(1);

    await page.getByTestId('restore-apply').click();
    await page.getByRole('dialog').getByRole('button', { name: 'Replace' }).click();
    await expect(page.getByTestId('data-restore-summary')).toHaveText('Restored: 1 day added, 1 replaced, 1 habit, 0 decks (0 cards).');
    expect(importCalls(mockApi)[1].body.policy).toEqual({ lists: 'replace' });
    expect(mockApi.getLists(DAY)[0].items[0].textString).toBe('From the backup');

    await page.goto('/');
    await expect(page.locator('.ListItem li').filter({ hasText: 'From the backup' })).toBeVisible();
    await expect(page.locator('.ListItem li').filter({ hasText: 'Here now' })).toHaveCount(0);
  });

  test("another account's backup shows a warning; Cancel sends nothing", async ({ page, mockApi }) => {
    await openSettings(page);
    await pickFile(page, backupFile({ account: { email: 'someone@else.com' } }));
    await expect(page.getByTestId('restore-account-warning')).toContainText('someone@else.com');
    await page.getByTestId('restore-cancel').click();
    await expect(page.getByTestId('restore-preview')).toHaveCount(0);
    expect(importCalls(mockApi)).toHaveLength(1); // the preview only
  });

  test('a failed restore says nothing was restored', async ({ page, mockApi }) => {
    await openSettings(page);
    await pickFile(page, backupFile());
    await expect(page.getByTestId('restore-preview')).toBeVisible();
    mockApi.importFailure = 500;
    await page.getByTestId('restore-apply').click();
    await expect(page.getByTestId('data-restore-error')).toHaveText("The restore didn't go through. Nothing was restored.");
    expect(mockApi.getLists(NEXT)).toBeUndefined();
  });
});

test.describe('logged out', () => {
  test('the device part restores localStorage keys (never the token); no request is sent', async ({ page, mockApi }) => {
    await page.addInitScript((day) => {
      if (sessionStorage.getItem('__seeded')) return;
      sessionStorage.setItem('__seeded', '1');
      localStorage.setItem('lifecalendar-birth-date', '1990-01-01');
      localStorage.setItem(`dashboard-list-object:${day}`, JSON.stringify({ parent_page: 'dashboard', date: day, lists: [], timestamp: '2026-12-01T00:00:00.000Z' }));
    }, DAY);
    await openSettings(page);
    const file = {
      format: 'portfolio-backup', version: 1, exportedAt: '2026-12-08T10:00:00.000Z', account: null,
      device: {
        localStorage: {
          token: 'not-a-real-token',
          siteColors: { primary: '#102030', secondary: '#405060', accent: '#ffffff' },
          'lifecalendar-birth-date': '1985-05-05',
          [`dashboard-list-object:${NEXT}`]: { parent_page: 'dashboard', date: NEXT, lists: dayLists('Device day'), timestamp: '2026-12-08T09:00:00.000Z' },
          'study-review-queue': [{ id: 'old-review' }],
        },
      },
    };
    await pickFile(page, file);
    await expect(page.getByTestId('restore-counts'))
      .toHaveText("Adds 1 day and 1 other item on this device. 1 item differs from what's here now.");
    await page.getByTestId('restore-apply').click();
    await expect(page.getByTestId('data-restore-summary')).toHaveText('Restored: 2 items on this device.');

    const stored = await page.evaluate((next) => ({
      token: localStorage.getItem('token'),
      colors: JSON.parse(localStorage.getItem('siteColors') || 'null'),
      birth: localStorage.getItem('lifecalendar-birth-date'),
      day: JSON.parse(localStorage.getItem(`dashboard-list-object:${next}`) || 'null'),
      queue: localStorage.getItem('study-review-queue'),
      primary: getComputedStyle(document.documentElement).getPropertyValue('--primaryColor').trim(),
    }), NEXT);
    expect(stored.token).toBeNull();
    expect(stored.colors).toEqual({ primary: '#102030', secondary: '#405060', accent: '#ffffff' });
    expect(stored.birth).toBe('1990-01-01'); // differs, and "Keep what's here" was the choice
    expect(stored.day.lists[0].items[0].textString).toBe('Device day');
    expect(stored.queue).toBeNull();
    expect(stored.primary).toBe('#102030'); // applied right away
    expect(importCalls(mockApi)).toHaveLength(0);
  });
});
