// T-046: the dashboard's Day view (the lists) on a phone. T-026 checked Week, Month and the Board;
// this runs T-025's expectFitsMobile (no sideways overflow, 40 px tap targets, 12 px+ text) on the
// lists with items, with a task's editor open and with the list menu open, and ticks a task by touch.
const { test, expect } = require('./support/fixtures');
const { expectFitsMobile } = require('./support/mobile-layout');

test.skip(({ isMobile }) => !isMobile, 'mobile only');

const WED = '2026-12-09';
const item = (text, start, end, extra = {}) => ({
  textString: text, scheduledDate: WED, scheduledTime: start, scheduledStartTime: start, scheduledEndTime: end,
  taskTimeEstimate: 30, complete: false, ...extra,
});

test.beforeEach(async ({ mockApi, login }) => {
  mockApi.setLists(WED, [
    { title: 'Work', color: '#e53935', visible: true, items: [
      item('Standup', '9:00am', '9:15am'),
      item('A task with a long name that has to wrap onto a second line on a phone', '10:00am', '11:00am', { description: 'Notes' }),
      item('Done thing', '4:00pm', '5:00pm', { complete: true }),
      item('No time yet', '', ''),
    ] },
    { title: 'Home', color: '#43a047', visible: true, items: [item('Groceries', '6:00pm', '7:00pm')] },
  ]);
  await login();
});

async function openDay(page) {
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('__e2e_view')) {
      localStorage.setItem('dashboard:calendarView', 'day');
      sessionStorage.setItem('__e2e_view', '1');
    }
  });
  // install (time runs on), not setFixedTime: the list save is a lodash debounce, which reads Date.now
  await page.clock.install({ time: new Date(`${WED}T08:00:00`) });
  await page.goto('/');
  await expect(page.locator('.ListItem li').filter({ hasText: 'Standup' })).toBeVisible();
}

const row = (page, text) => page.locator('.ListItem li').filter({ hasText: text }).first();

test('the lists fit, with every control big enough to tap', async ({ page }) => {
  await openDay(page);
  await expectFitsMobile(page, { name: 'day-lists' });

  // the long name wraps between words, never inside one
  const split = await row(page, 'A task with a long name').locator('.item-text').evaluate((el) => {
    const node = [...el.childNodes].find((n) => n.nodeType === Node.TEXT_NODE && n.textContent.trim());
    const out = [];
    for (const m of node.textContent.matchAll(/\S+/g)) {
      const range = document.createRange();
      range.setStart(node, m.index);
      range.setEnd(node, m.index + m[0].length);
      const rects = [...range.getClientRects()].filter((r) => r.width > 0);
      if (rects.length > 1) out.push(m[0]);
    }
    return { out, multiline: el.getBoundingClientRect().height > parseFloat(getComputedStyle(el).fontSize) * 2 };
  });
  expect(split.out, 'words split across lines').toEqual([]);
  expect(split.multiline, 'the long name does wrap').toBe(true);
});

test("a task's editor fits", async ({ page }) => {
  await openDay(page);
  await row(page, 'Standup').locator('.item-container').click();
  await expect(page.locator('.inline-editor')).toBeVisible();
  await expectFitsMobile(page, { name: 'day-editor' });
});

test('the list menu fits', async ({ page }) => {
  await openDay(page);
  await page.getByTestId('list-dropdown').first().tap();
  await expect(page.locator('.list-dropdown-menu').first()).toBeVisible();
  await expectFitsMobile(page, { name: 'day-list-menu' });
});

test('a task is ticked by touch', async ({ page, mockApi }) => {
  await openDay(page);
  const box = row(page, 'Standup').getByRole('checkbox');
  await expect(box).toHaveAttribute('aria-checked', 'false');
  await box.tap();
  await expect(box).toHaveAttribute('aria-checked', 'true');
  await expect.poll(() => mockApi.getLists(WED)?.[0].items.find((i) => i.textString === 'Standup')?.complete).toBe(true);
});
