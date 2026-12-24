// T-036: Streaks page (/Streaks). The fake backend returns snake_case rows like the real one
// (e2e/support/mock-api.js handleStreaks: server ids, ownership 404s, once-per-day check-in).
const { test, expect } = require('./support/fixtures');

const DAY = '2026-12-09';        // "today", a Wednesday
const YESTERDAY = '2026-12-08';

const cards = (page) => page.getByTestId('habit-card');
const card = (page, title) => cards(page).filter({ has: page.getByTestId('habit-title').getByText(title, { exact: true }) });
const streakOf = (page, title) => card(page, title).getByTestId('habit-current-streak');

async function openStreaks(page, mockApi) {
  mockApi.streaksToday = DAY;
  // install (time keeps running), not setFixedTime: with a frozen Date.now Vue 3 drops a click that
  // bubbles from AddButton's own handler to the add tile (event time <= handler attach time).
  await page.clock.install({ time: new Date(`${DAY}T10:00:00`) });
  await page.goto('/Streaks');
}

async function fillAndSave(page, title) {
  const input = page.locator('.modal-content input.text-input').first();
  await input.fill(title);
  await page.getByTestId('habit-save').click();
}

test.describe('logged in', () => {
  test.beforeEach(async ({ mockApi, login }) => {
    mockApi.setStreaks([
      { streak_id: 11, title: 'Read', goal: 5, current_streak: 3, highest_streak: 7, days: 127, last_updated: YESTERDAY, color: '#FF0000' },
      { streak_id: 12, title: 'Run', goal: 4, current_streak: 2, highest_streak: 2, days: 127, last_updated: DAY, color: '#00BFFF' },
    ]);
    await login();
  });

  test('habits show their streaks from the snake_case rows', async ({ page, mockApi }) => {
    await openStreaks(page, mockApi);
    await expect(cards(page)).toHaveCount(2);
    await expect(streakOf(page, 'Read')).toHaveText('🔥 3');
    await expect(card(page, 'Read').getByTestId('habit-highest-streak')).toHaveText('🏆 7');
    await expect(card(page, 'Read')).toHaveAttribute('data-habit-id', '11');
    await expect(streakOf(page, 'Run')).toHaveText('🔥 2');
    // 3 of 5 -> 60%, not NaN%
    await expect(card(page, 'Read').locator('.habit-bar-fill')).toHaveAttribute('style', /width: 60%/);
    await expect(page.getByText('Exercise')).toHaveCount(0); // no demo habits
  });

  test('create sends no id; a later edit uses the server id', async ({ page, mockApi }) => {
    await openStreaks(page, mockApi);
    await page.getByTestId('habit-add').click();
    await expect(page.getByTestId('habit-modal-title')).toHaveText('Create habit');
    await expect(page.getByTestId('habit-save')).toBeDisabled();
    await expect(page.getByTestId('habit-delete')).toHaveCount(0);
    await fillAndSave(page, 'Meditate');

    await expect(card(page, 'Meditate')).toBeVisible();
    await expect(page.getByTestId('habit-modal-title')).toHaveCount(0);
    const [created] = mockApi.streakCalls('updateStreak');
    expect(created.updatedHabit.title).toBe('Meditate');
    expect(created.updatedHabit).not.toHaveProperty('id');
    const serverId = mockApi.streaks.find((s) => s.title === 'Meditate').streak_id;
    expect(serverId).toBe(13);
    await expect(card(page, 'Meditate')).toHaveAttribute('data-habit-id', String(serverId));

    await card(page, 'Meditate').getByTestId('habit-edit').click();
    await expect(page.getByTestId('habit-modal-title')).toHaveText('Edit habit');
    await fillAndSave(page, 'Meditate daily');
    await expect(card(page, 'Meditate daily')).toBeVisible();
    const edit = mockApi.streakCalls('updateStreak')[1];
    expect(edit.updatedHabit.id).toBe(serverId);
    expect(mockApi.streaks.find((s) => s.streak_id === serverId).title).toBe('Meditate daily');
  });

  test('the edit modal says "Edit habit" and Save is disabled while the title is empty', async ({ page, mockApi }) => {
    await openStreaks(page, mockApi);
    await card(page, 'Read').getByTestId('habit-edit').click();
    await expect(page.getByTestId('habit-modal-title')).toHaveText('Edit habit');
    await expect(page.getByTestId('habit-save')).toBeEnabled();
    await page.locator('.modal-content input.text-input').first().fill('   ');
    await expect(page.getByTestId('habit-save')).toBeDisabled();
    await page.getByTestId('habit-cancel').click();
    await expect(page.getByTestId('habit-modal-title')).toHaveCount(0);
    expect(mockApi.streakCalls('updateStreak')).toHaveLength(0);
  });

  test('check in: the count goes up once and survives a reload', async ({ page, mockApi }) => {
    await openStreaks(page, mockApi);
    await card(page, 'Read').click();
    await expect(streakOf(page, 'Read')).toHaveText('🔥 4');
    // the count updates before the request is sent, so wait for the call to be recorded
    await expect.poll(() => mockApi.streakCalls('incrementStreak')).toEqual([{ id: 11 }]);

    await card(page, 'Read').click(); // already done today: nothing happens
    await expect(streakOf(page, 'Read')).toHaveText('🔥 4');
    expect(mockApi.streakCalls('incrementStreak')).toHaveLength(1);

    await card(page, 'Run').click(); // checked in earlier today
    expect(mockApi.streakCalls('incrementStreak')).toHaveLength(1);

    await page.reload();
    await expect(streakOf(page, 'Read')).toHaveText('🔥 4');
  });

  test('check in with the request failing rolls back and shows an error', async ({ page, mockApi }) => {
    mockApi.streakFailures.incrementStreak = 500;
    await openStreaks(page, mockApi);
    await card(page, 'Read').click();
    await expect(page.getByTestId('habits-error')).toContainText("Couldn't save your check-in");
    await expect(streakOf(page, 'Read')).toHaveText('🔥 3');

    // It can be tried again once the backend is back.
    delete mockApi.streakFailures.incrementStreak;
    await card(page, 'Read').click();
    await expect(streakOf(page, 'Read')).toHaveText('🔥 4');
    await expect(page.getByTestId('habits-error')).toHaveCount(0);
  });

  test('a network error on check-in also rolls back', async ({ page, mockApi }) => {
    await openStreaks(page, mockApi);
    await expect(cards(page)).toHaveCount(2);
    mockApi.failNetworkFor.add('/streaks');
    await card(page, 'Read').click();
    await expect(page.getByTestId('habits-error')).toBeVisible();
    await expect(streakOf(page, 'Read')).toHaveText('🔥 3');
  });

  test('a failed save keeps the modal open with an error', async ({ page, mockApi }) => {
    mockApi.streakFailures.updateStreak = 500;
    await openStreaks(page, mockApi);
    await page.getByTestId('habit-add').click();
    await fillAndSave(page, 'Will fail');
    await expect(page.getByTestId('habit-modal-error')).toContainText("Couldn't save");
    await expect(page.getByTestId('habit-modal-title')).toBeVisible();
    await expect(card(page, 'Will fail')).toHaveCount(0);
  });

  test('delete removes the habit on the server', async ({ page, mockApi }) => {
    await openStreaks(page, mockApi);
    await card(page, 'Run').getByTestId('habit-edit').click();
    await page.getByTestId('habit-delete').click();
    await page.getByTestId('habit-delete-yes').click();
    await expect(card(page, 'Run')).toHaveCount(0);
    expect(mockApi.streakCalls('deleteStreak')).toEqual([{ habitId: 12 }]);
    expect(mockApi.streaks.map((s) => s.streak_id)).toEqual([11]);
  });

  test('the load failing shows an error state with Retry, never the demo habits', async ({ page, mockApi }) => {
    mockApi.streakFailures.getStreaks = 500;
    await openStreaks(page, mockApi);
    await expect(page.getByTestId('habits-load-error')).toBeVisible();
    await expect(cards(page)).toHaveCount(0);
    await expect(page.getByText('Exercise')).toHaveCount(0);
    await expect(page.getByTestId('habit-add')).toHaveCount(0);

    delete mockApi.streakFailures.getStreaks;
    await page.getByTestId('habits-retry').click();
    await expect(cards(page)).toHaveCount(2);
    await expect(page.getByTestId('habits-load-error')).toHaveCount(0);
  });
});

test('logged in: rows with the old camelCase names still map (fallback)', async ({ page, mockApi, login }) => {
  mockApi.setStreaks([]);
  mockApi.on('POST', '/streaks', (route) => route.fulfill({
    status: 200, contentType: 'application/json', headers: mockApi.cors(),
    body: JSON.stringify({ success: true, data: [{ streakID: 7, title: 'Legacy', goal: 2, currentStreak: 1, highestStreak: 3, days: 127, lastUpdated: YESTERDAY, color: '#123456' }] }),
  }));
  await login();
  await openStreaks(page, mockApi);
  await expect(card(page, 'Legacy')).toHaveAttribute('data-habit-id', '7');
  await expect(streakOf(page, 'Legacy')).toHaveText('🔥 1');
});

test.describe('logged out', () => {
  test('a stored streak with a missed day is reset on load', async ({ page, mockApi }) => {
    await page.addInitScript(() => {
      if (!sessionStorage.getItem('__e2e_streaks')) {
        localStorage.setItem('streaks', JSON.stringify({ habits: [
          { id: 1, title: 'Kept', goal: 5, currentStreak: 3, highestStreak: 3, days: 127, lastUpdated: '2026-12-08', color: '#FF0000' },
          { id: 2, title: 'Missed', goal: 5, currentStreak: 6, highestStreak: 6, days: 127, lastUpdated: '2026-12-06', color: '#00BFFF' },
        ] }));
        sessionStorage.setItem('__e2e_streaks', '1');
      }
    });
    await openStreaks(page, mockApi);
    await expect(cards(page)).toHaveCount(2);
    await expect(streakOf(page, 'Kept')).toHaveText('🔥 3');
    await expect(streakOf(page, 'Missed')).toHaveText('🔥 0');
    await expect(card(page, 'Missed').getByTestId('habit-highest-streak')).toHaveText('🏆 6');
  });

  test('shows the demo habits when nothing is stored', async ({ page, mockApi }) => {
    await openStreaks(page, mockApi);
    await expect(cards(page)).toHaveCount(3);
    await expect(streakOf(page, 'Exercise')).toHaveText('🔥 4');
    expect(mockApi.calls('/streaks')).toHaveLength(0);
  });

  test('a new habit and a check-in are kept in localStorage across a reload', async ({ page, mockApi }) => {
    await openStreaks(page, mockApi);
    await expect(cards(page)).toHaveCount(3);
    await page.getByTestId('habit-add').click();
    await fillAndSave(page, 'Stretch');
    await expect(card(page, 'Stretch')).toBeVisible();
    await card(page, 'Exercise').click();
    await expect(streakOf(page, 'Exercise')).toHaveText('🔥 5');

    await page.reload();
    await expect(cards(page)).toHaveCount(4);
    await expect(card(page, 'Stretch')).toBeVisible();
    await expect(streakOf(page, 'Exercise')).toHaveText('🔥 5');
    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('streaks')));
    expect(stored.habits.map((h) => h.title)).toContain('Stretch');
    expect(mockApi.calls('/streaks')).toHaveLength(0);
  });

  test('a deleted habit stays deleted after a reload', async ({ page, mockApi }) => {
    await openStreaks(page, mockApi);
    await card(page, 'Daily Reading').getByTestId('habit-edit').click();
    await expect(page.getByTestId('habit-modal-title')).toHaveText('Edit habit');
    await page.getByTestId('habit-delete').click();
    await page.getByTestId('habit-delete-yes').click();
    await expect(cards(page)).toHaveCount(2);
    await page.reload();
    await expect(cards(page)).toHaveCount(2);
    await expect(card(page, 'Daily Reading')).toHaveCount(0);
  });
});
