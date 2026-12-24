// Stats life calendar behaviour, on both projects (T-027; T-038 adds the birth date picker test).
// Rows are ages (row 0 = "Birth" = the first year), 52 squares a row; filled = weeks lived.
const { test, expect } = require('./support/fixtures');

const NOW = new Date('2026-12-23T12:00:00Z');
const BIRTH = '1995-06-15';
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const weeksLived = (birth) => Math.floor((NOW - new Date(birth)) / WEEK_MS);

test.beforeEach(async ({ page, mockApi }) => {
  await page.clock.setFixedTime(NOW);
  await page.addInitScript((d) => {
    // seed once per test, so a reload shows what the test stored
    if (!sessionStorage.getItem('__e2e_birth_set')) {
      localStorage.setItem('lifecalendar-birth-date', d);
      sessionStorage.setItem('__e2e_birth_set', '1');
    }
  }, BIRTH);
  await page.goto('/Stats');
  await expect(page.locator('.calendar-cell').first()).toBeVisible();
});

test('filled squares are the weeks lived and "weeks remaining" matches', async ({ page }) => {
  const lived = weeksLived(BIRTH);
  await expect(page.locator('.calendar-cell.filled')).toHaveCount(lived);
  await expect(page.locator('.calendar-cell.on-fire')).toHaveCount(1);
  await expect(page.locator('.weeks-remaining')).toHaveText(`${91 * 52 - lived} weeks remaining, the future approaches`);
  // the first year ("Birth") is lived, and the year of age 90 is not
  await expect(page.locator('[data-row="0"] .calendar-cell.filled')).toHaveCount(52);
  await expect(page.locator('[data-row="90"] .calendar-cell.filled')).toHaveCount(0);
});

test('every 10th year starts after a gap (calendar-row-gap)', async ({ page }) => {
  // Regression test for the two-object :class binding in LifeCalendar.vue (T-038).
  const top = async (row) => (await page.locator(`[data-row="${row}"] .calendar-cell`).first().boundingBox()).y;
  const [r8, r9, r10, r11] = [await top(8), await top(9), await top(10), await top(11)];
  const step = r9 - r8;
  expect(r11 - r10).toBeCloseTo(step, 0);
  expect(r10 - r9).toBeGreaterThan(step + 2);

  for (const row of [10, 20, 90]) {
    await expect(page.locator(`[data-row="${row}"].calendar-row-gap, [data-row="${row}"] .calendar-row-gap`).first()).toBeAttached();
  }
  for (const row of [0, 9, 11]) {
    await expect(page.locator(`[data-row="${row}"].calendar-row-gap, [data-row="${row}"] .calendar-row-gap`)).toHaveCount(0);
  }
});

test('clicking a square shows its week and dates', async ({ page }) => {
  await expect(page.locator('.calendar-selection')).toHaveCount(0);
  // week 11 of age 1 (a middle square: on desktop the first columns can sit under the open sidebar)
  await page.locator('[data-row="1"] .calendar-cell').nth(10).click();
  const fmt = (ms) => new Date(ms).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });
  const from = new Date(BIRTH).getTime() + (52 + 10) * WEEK_MS;
  await expect(page.locator('.calendar-selection')).toHaveText(`Age 1, week 11: ${fmt(from)} – ${fmt(from + 6 * 864e5)} (lived)`);
  await expect(page.locator('.calendar-cell.selected')).toHaveCount(1);
});

test('picking a birth date saves lifecalendar-birth-date and redraws the calendar; a reload keeps it', async ({ page }) => {
  await page.locator('.date-picker-container .date-input').click();
  const calendar = page.locator('.date-picker-container .calendar');
  await expect(calendar).toBeVisible();
  await calendar.locator('.dropdown-button').click();
  await calendar.locator('.dropdown-item', { hasText: /^\s*2000\s*$/ }).click();
  // the picker opens on the current month (December); pick the 1st
  await calendar.locator('.day', { hasText: /^\s*1\s*$/ }).first().click();
  await expect(calendar).toHaveCount(0);

  const lived = weeksLived('2000-12-01');
  expect(await page.evaluate(() => localStorage.getItem('lifecalendar-birth-date'))).toBe('2000-12-01');
  await expect(page.locator('.calendar-cell.filled')).toHaveCount(lived);
  await expect(page.locator('.weeks-remaining')).toHaveText(`${91 * 52 - lived} weeks remaining, the future approaches`);

  await page.reload();
  await expect(page.locator('.calendar-cell.filled')).toHaveCount(lived);
  await expect(page.locator('.date-picker-container .date-input')).toHaveValue(/2000/);
});
