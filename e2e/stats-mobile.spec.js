// T-027: the Stats life calendar fits a phone (one row per year, 52 small squares across).
const { test, expect } = require('./support/fixtures');
const { expectFitsMobile } = require('./support/mobile-layout');

const NOW = new Date('2026-12-23T12:00:00Z');
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

test.describe('Stats on a phone', () => {
  test.skip(({ isMobile }) => !isMobile, 'mobile only');

  test.beforeEach(async ({ page }) => {
    await page.clock.setFixedTime(NOW);
    await page.addInitScript(() => localStorage.setItem('lifecalendar-birth-date', '1995-06-15'));
  });

  async function open(page) {
    await page.goto('/Stats');
    await expect(page.locator('.compact-calendar')).toBeVisible();
  }

  test('fits logged out', async ({ page, mockApi }) => {
    await open(page);
    await expectFitsMobile(page, { name: 'stats' });
  });

  test('fits logged in, with the date picker open and a square selected', async ({ page, mockApi, login }) => {
    await login();
    await open(page);
    await expectFitsMobile(page, { name: 'stats-logged-in' });

    await page.locator('.compact-row[data-row="5"] .calendar-cell').nth(20).tap();
    await expect(page.locator('.calendar-selection')).toBeVisible();
    await expectFitsMobile(page, { name: 'stats-selected' });

    await page.locator('.date-picker-container .date-input').tap();
    await expect(page.locator('.date-picker-container .calendar')).toBeVisible();
    await expectFitsMobile(page, { name: 'stats-date-picker' });
  });

  test('the grid is 52 squares across inside the screen; labels are readable', async ({ page, mockApi }) => {
    await open(page);
    const width = page.viewportSize().width;
    const cells = page.locator('.compact-row[data-row="0"] .calendar-cell');
    await expect(cells).toHaveCount(52);
    const first = await cells.first().boundingBox();
    const last = await cells.last().boundingBox();
    expect(first.x).toBeGreaterThanOrEqual(0);
    expect(last.x + last.width).toBeLessThanOrEqual(width);
    expect(first.width).toBeGreaterThanOrEqual(5);
    // the bottom row can be scrolled into view (nothing cut off below the top bar)
    const bottom = page.locator('.compact-row[data-row="90"]');
    await bottom.scrollIntoViewIfNeeded();
    await expect(bottom).toBeInViewport();
    // "Age" reads horizontally, at least 12px
    const age = page.locator('.compact-age-label');
    await expect(age).toHaveText(/Age/);
    const ageFont = await age.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
    expect(ageFont).toBeGreaterThanOrEqual(12);
  });

  test('changing the birth date updates "weeks remaining"; tapping a square shows its date', async ({ page, mockApi }) => {
    await open(page);
    const remaining = page.locator('.weeks-remaining');
    const before = await remaining.textContent();

    await page.locator('.date-picker-container .date-input').tap();
    const calendar = page.locator('.date-picker-container .calendar');
    await expect(calendar).toBeVisible();
    await calendar.locator('.dropdown-button').tap();
    await calendar.locator('.dropdown-item', { hasText: /^\s*2000\s*$/ }).tap();
    // the picker opens on the current month (December); pick the 1st
    await calendar.locator('.day', { hasText: /^\s*1\s*$/ }).first().tap();
    await expect(calendar).toHaveCount(0);

    const lived = Math.floor((NOW - new Date('2000-12-01')) / WEEK_MS);
    await expect(remaining).toHaveText(`${91 * 52 - lived} weeks remaining, the future approaches`);
    expect(await remaining.textContent()).not.toBe(before);
    expect(await page.evaluate(() => localStorage.getItem('lifecalendar-birth-date'))).toBe('2000-12-01');
    await expect(page.locator('.calendar-cell.filled')).toHaveCount(lived);

    await page.locator('.compact-row[data-row="0"] .calendar-cell').first().tap();
    await expect(page.locator('.calendar-selection')).toHaveText('Age 0, week 1: Dec 1, 2000 – Dec 7, 2000 (lived)');
    await page.locator('.compact-row[data-row="60"] .calendar-cell').last().tap();
    await expect(page.locator('.calendar-selection')).toContainText('Age 60, week 52');
    await expect(page.locator('.calendar-selection')).toContainText('(ahead)');
    await expect(page.locator('.calendar-cell.selected')).toHaveCount(1);
  });
});
