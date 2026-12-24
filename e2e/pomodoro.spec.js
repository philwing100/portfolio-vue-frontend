// Pomodoro timer on the dashboard day view (T-038). Desktop only: the dashboard hides the
// timer on phones (Dashboard.vue `v-if="!isMobile && calendarView === 'day'"`).
// Time is moved with page.clock (install + runFor/fastForward), never setFixedTime: the timer
// reads Date.now() in setInterval callbacks.
const { test, expect } = require('./support/fixtures');

const START = new Date('2026-12-23T09:00:00');
const MIN = 60 * 1000;

test.skip(({ isMobile }) => isMobile, 'the Pomodoro is hidden on phones');

test.beforeEach(async ({ page, mockApi }) => {
  await page.clock.install({ time: START });
  // Paused: time moves only with runFor, never with the real clock (a busy machine made the
  // readings drift by seconds).
  await page.clock.pauseAt(START.getTime() + 1000);
  await page.addInitScript(() => {
    // the day view, whatever an earlier test left (each test has a fresh context anyway)
    if (!sessionStorage.getItem('__e2e_view_set')) {
      localStorage.setItem('dashboard:calendarView', 'day');
      sessionStorage.setItem('__e2e_view_set', '1');
    }
  });
  await page.goto('/');
  await expect(timer(page)).toBeVisible();
});

const pomodoro = (page) => page.locator('.pomodoro');
const timer = (page) => pomodoro(page).locator('.ring-center .time');
const mode = (page) => pomodoro(page).locator('.ring-center .modeSmall');
const startPause = (page) => pomodoro(page).locator('.controls button').first();
const seconds = (text) => { const [m, s] = text.split(':').map(Number); return m * 60 + s; };
// The clock is paused, but a reload re-installs it in the page: readings after a reload are
// checked to within a few seconds below the expected value.
const expectAbout = (page, mmss, slack = 20) => expect.poll(async () => {
  const left = seconds(await timer(page).innerText());
  return left <= seconds(mmss) && left >= seconds(mmss) - slack;
}, { message: `timer about ${mmss}` }).toBe(true);
const storedState = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('pomodoro_state') || 'null'));

test('starts at 50:00 and counts down: 40:00 after 10 minutes', async ({ page }) => {
  await expect(timer(page)).toHaveText('50:00');
  await expect(mode(page)).toHaveText('Work');
  await startPause(page).click();
  await expect(startPause(page)).toHaveText('Pause');
  await page.clock.runFor(10 * MIN);
  await expect(timer(page)).toHaveText('40:00');
});

test('Pause freezes the time and Start continues from the paused value', async ({ page }) => {
  await startPause(page).click();
  await page.clock.runFor(10 * MIN);
  await startPause(page).click(); // Pause
  await expect(startPause(page)).toHaveText('Start');
  await expect(timer(page)).toHaveText('40:00');

  await page.clock.runFor(5 * MIN); // paused: nothing moves
  await expect(timer(page)).toHaveText('40:00');

  await startPause(page).click(); // resume
  await expect(startPause(page)).toHaveText('Pause');
  await page.clock.runFor(2 * MIN);
  await expect(timer(page)).toHaveText('38:00');
});

test('Restart resets the period and keeps running; Skip switches to the break, paused', async ({ page }) => {
  await startPause(page).click();
  await page.clock.runFor(7 * MIN);
  await expect(timer(page)).toHaveText('43:00');

  await pomodoro(page).getByRole('button', { name: 'restart' }).click();
  await expect(timer(page)).toHaveText('50:00');
  await expect(startPause(page)).toHaveText('Pause');
  await page.clock.runFor(1 * MIN);
  await expect(timer(page)).toHaveText('49:00');

  await pomodoro(page).getByRole('button', { name: 'skip' }).click();
  await expect(mode(page)).toHaveText('Break');
  await expect(timer(page)).toHaveText('10:00');
  await expect(startPause(page)).toHaveText('Start');
  await page.clock.runFor(1 * MIN);
  await expect(timer(page)).toHaveText('10:00');
});

test('when the work period ends it switches to the break by itself, and back after the break', async ({ page }) => {
  await startPause(page).click();
  await page.clock.runFor(49 * MIN);
  await expect(timer(page)).toHaveText('01:00');
  await expect(mode(page)).toHaveText('Work');

  await page.clock.runFor(1 * MIN + 1000);
  await expect(mode(page)).toHaveText('Break');
  await expect(timer(page)).toHaveText(/^(10:00|09:59)$/);
  await expect(startPause(page)).toHaveText('Pause'); // the break runs on its own

  await page.clock.runFor(10 * MIN + 1000);
  await expect(mode(page)).toHaveText('Work');
});

test('a reload mid-period restores the remaining time from pomodoro_state', async ({ page }) => {
  await startPause(page).click();
  await page.clock.runFor(10 * MIN);
  await expect(timer(page)).toHaveText('40:00');
  await expect.poll(async () => (await storedState(page))?.isRunning).toBe(true);
  const saved = await storedState(page);
  expect(saved).toMatchObject({ mode: 'work', workDuration: 50 * 60, breakDuration: 10 * 60, pausedAt: null });
  // started one second after START (pauseAt)
  expect(saved.startTimestamp - START.getTime()).toBeGreaterThanOrEqual(0);
  expect(saved.startTimestamp - START.getTime()).toBeLessThan(MIN);

  await page.reload();
  await expect(timer(page)).toBeVisible();
  await page.clock.runFor(1000);
  await expectAbout(page, '40:00');
  await expect(startPause(page)).toHaveText('Pause');
  await page.clock.runFor(5 * MIN);
  await expectAbout(page, '35:00');
});

test('a paused timer is restored paused after a reload', async ({ page }) => {
  await startPause(page).click();
  await page.clock.runFor(3 * MIN);
  await startPause(page).click(); // Pause at 47:00
  await expect(timer(page)).toHaveText('47:00');
  await expect.poll(async () => (await storedState(page))?.isRunning).toBe(false);

  await page.reload();
  await expect(timer(page)).toHaveText('47:00');
  await expect(startPause(page)).toHaveText('Start');
  await page.clock.runFor(2 * MIN);
  await expect(timer(page)).toHaveText('47:00');
});
