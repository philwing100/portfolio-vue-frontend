// T-049: the dashboard's daily list never escapes a phone screen. T-046 checked the lists on a
// Pixel 7 (412 px); this runs the same expectFitsMobile check at 320, 375 and 430 px wide with
// hard content (long list names, a long unbroken URL, badges, a past day's "Move to today" bar)
// and in every state that opens something: the task editor, its time dropdown, the repeat menu,
// the list menu, the date picker and the "Task deleted · Undo" toast. It also checks that nothing
// in the list scrolls sideways inside its own box (a horizontal scrollbar in the list). On the
// desktop project one test checks the list keeps its 25rem width (the fixes are phone-only).
const { test, expect } = require('./support/fixtures');
const { expectFitsMobile } = require('./support/mobile-layout');

const TODAY = '2026-12-09';
const PAST = '2026-12-08';
const LONG_URL = 'https://example.com/a/really/long/link/that/has/no/spaces/anywhere/in/it/at/all';
const LONG_LIST = 'Household errands and weekend chores for the whole family';
const item = (date, text, start, end, extra = {}) => ({
  textString: text, scheduledDate: date, scheduledTime: start, scheduledStartTime: start, scheduledEndTime: end,
  taskTimeEstimate: 60, complete: false, ...extra,
});
const dayLists = (date) => [
  { title: LONG_LIST, color: '#e53935', visible: true, items: [
    item(date, 'Standup', '9:00am', '9:15am'),
    item(date, LONG_URL, '10:00am', '11:00am', { description: 'Notes' }),
    item(date, 'A task with a long name that has to wrap onto a second line on a small phone', '11:00am', '12:00pm', {
      description: 'Has notes', attempts: 3, createdAt: `${date}T08:00:00.000Z`,
      recurringTaskId: 'rule-1', recurringFrequency: 'interval',
    }),
    item(date, 'Done thing', '4:00pm', '5:00pm', { complete: true, completedAt: `${date}T17:00:00.000Z` }),
  ] },
  { title: 'Another list whose name is also far too long to fit on one line', color: '#43a047', visible: false,
    items: [item(date, 'Groceries', '6:00pm', '7:00pm')] },
];

const WIDTHS = [
  { width: 320, height: 568 }, // iPhone SE (1st gen), the narrowest phone in use
  { width: 375, height: 667 }, // iPhone SE (2nd/3rd gen)
  { width: 430, height: 932 }, // iPhone Pro Max
];

async function openDay(page, date = TODAY) {
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('__e2e_view')) {
      localStorage.setItem('dashboard:calendarView', 'day');
      sessionStorage.setItem('__e2e_view', '1');
    }
  });
  // install (time runs on), not setFixedTime: the list save is a lodash debounce, which reads Date.now
  await page.clock.install({ time: new Date(`${TODAY}T08:00:00`) });
  await page.goto('/');
  if (date !== TODAY) await page.locator('#previousDay').tap();
  await expect(page.locator('.ListItem li').filter({ hasText: 'Standup' })).toBeVisible();
}

const row = (page, text) => page.locator('.ListItem li').filter({ hasText: text }).first();

/** Elements in the daily list that scroll sideways inside their own box (a horizontal scrollbar). */
async function sidewaysScrollers(page) {
  return page.evaluate(() => [...document.querySelectorAll('.template-container, .template-container *')]
    .filter((el) => {
      const s = getComputedStyle(el);
      return ['auto', 'scroll'].includes(s.overflowX) && el.scrollWidth > el.clientWidth + 1;
    })
    .map((el) => `${el.tagName.toLowerCase()}.${[...el.classList].join('.')} (${el.scrollWidth} > ${el.clientWidth})`));
}

/** Fixed things (toasts, notices) are skipped by expectFitsMobile; check they are on screen. */
async function expectOnScreen(locator) {
  const box = await locator.boundingBox();
  const vw = await locator.page().evaluate(() => document.documentElement.clientWidth);
  expect(box, 'is shown').not.toBeNull();
  expect(box.x, 'left edge on screen').toBeGreaterThanOrEqual(0);
  expect(box.x + box.width, 'right edge on screen').toBeLessThanOrEqual(vw + 0.5);
}

async function expectFits(page, name) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
    'page scrolls sideways').toBeLessThanOrEqual(0);
  expect(await sidewaysScrollers(page), 'parts of the list scroll sideways').toEqual([]);
  await expectFitsMobile(page, { name });
}

test.beforeEach(async ({ mockApi, login }) => {
  mockApi.setLists(TODAY, dayLists(TODAY));
  mockApi.setLists(PAST, dayLists(PAST));
  await login();
});

test('desktop: the list keeps its 25rem width next to the calendar', async ({ page, isMobile }) => {
  test.skip(isMobile, 'desktop only');
  await openDay(page);
  const box = await page.locator('.template-container').boundingBox();
  const rootPx = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize));
  // 25rem plus padding and border, shrunk a little by the row (392 px before and after T-049)
  expect(box.width).toBeGreaterThan(23 * rootPx);
  expect(box.width).toBeLessThan(26.5 * rootPx);
  const calendar = await page.locator('.daily-calendar').boundingBox();
  expect(calendar.x + calendar.width, 'the calendar is beside the list').toBeLessThanOrEqual(box.x + 1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

for (const size of WIDTHS) {
  test.describe(`${size.width} px wide`, () => {
    test.skip(({ isMobile }) => !isMobile, 'mobile only');
    test.use({ viewport: size });
    const w = size.width;

    test('the lists fit', async ({ page }) => {
      await openDay(page);
      await expectFits(page, `daily-list-${w}`);
    });

    test("a past day's \"Move to today\" bar fits", async ({ page }) => {
      await openDay(page, PAST);
      await expect(page.getByTestId('rollover-bar')).toBeVisible();
      await expectFits(page, `daily-list-past-${w}`);
    });

    test("a task's editor fits, with its time dropdown and repeat menu", async ({ page }) => {
      await openDay(page);
      await row(page, 'A task with a long name').locator('.item-container').click();
      await expect(page.locator('.inline-editor')).toBeVisible();
      await expect(page.getByTestId('item-meta')).toBeVisible();
      await expectFits(page, `daily-list-editor-${w}`);

      await page.getByRole('textbox', { name: 'End time' }).click();
      await expect(page.locator('.time-dropdown')).toBeVisible();
      await expectFits(page, `daily-list-time-dropdown-${w}`);
      await page.keyboard.press('Escape');

      await page.getByTestId('repeat-button').click();
      await expect(page.locator('.inline-editor .context-menu')).toBeVisible();
      await expectFits(page, `daily-list-repeat-menu-${w}`);
    });

    test('the repeat menu of a task that does not repeat yet fits', async ({ page }) => {
      await openDay(page);
      await row(page, 'Standup').locator('.item-container').click();
      await expect(page.getByTestId('repeat-button')).toHaveText(/repeat\?/);
      await page.getByTestId('repeat-button').click();
      await expect(page.locator('.inline-editor .context-menu')).toBeVisible();
      await expectFits(page, `daily-list-repeat-menu-new-${w}`);
    });

    test('the list menu fits', async ({ page }) => {
      await openDay(page);
      await page.getByTestId('list-dropdown').tap();
      await expect(page.locator('.list-dropdown-menu')).toBeVisible();
      await expectFits(page, `daily-list-menu-${w}`);
    });

    test('the date picker fits', async ({ page }) => {
      await openDay(page);
      await page.getByRole('textbox', { name: 'Day' }).click();
      await expect(page.locator('.top-row .calendar')).toBeVisible();
      await expectFits(page, `daily-list-date-picker-${w}`);
    });

    test("the day's calendar (swipe left from the list) fits", async ({ page }) => {
      await openDay(page);
      await page.locator('.lists-container').evaluate((el) => {
        const touch = (type, x) => {
          const t = new Touch({ identifier: 1, target: el, clientX: x, clientY: 300, screenX: x, screenY: 300 });
          el.dispatchEvent(new TouchEvent(type, { changedTouches: [t], touches: type === 'touchstart' ? [t] : [], bubbles: true }));
        };
        touch('touchstart', 280);
        touch('touchend', 60);
      });
      await expect(page.locator('.daily-calendar')).toBeVisible();
      await expectFits(page, `daily-list-calendar-${w}`);
    });

    test('the "Task deleted · Undo" toast stays on screen', async ({ page }) => {
      await openDay(page);
      await row(page, 'Standup').locator('.item-container').click();
      await page.getByTestId('item-delete').tap();
      const toast = page.getByTestId('toast');
      await expect(toast).toBeVisible();
      await expectOnScreen(toast);
      await expectFits(page, `daily-list-toast-${w}`);
    });
  });
}
