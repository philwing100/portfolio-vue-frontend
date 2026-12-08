// T-008: after a reload (day cached in localStorage) the list showed a blank row instead of
// the day's items, and that blank list was then saved over the real data.
const { test, expect } = require('./support/fixtures');

const DAY = '2026-12-09';
const item = (text) => ({
  textString: text, scheduledDate: DAY, scheduledTime: '9:00am', scheduledStartTime: '9:00am',
  scheduledEndTime: '9:30am', taskTimeEstimate: 30, complete: false,
});
const savedTexts = (mockApi) => (mockApi.getLists(DAY) || []).flatMap((l) => l.items || []).map((i) => i.textString);
const rowTexts = (page) => page.locator('.ListItem li .item-text');

test.beforeEach(async ({ page, mockApi, login }) => {
  mockApi.setLists(DAY, [{ title: 'Daily List', color: '#2196f3', visible: true, items: [item('Buy milk'), item('Walk dog')] }]);
  await login();
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('__e2e_view')) {
      localStorage.setItem('dashboard:calendarView', 'day');
      sessionStorage.setItem('__e2e_view', '1');
    }
  });
  await page.clock.setFixedTime(new Date(`${DAY}T08:00:00`));
});

test('items still show after a reload, when the day comes from the local cache', async ({ page }) => {
  await page.goto('/');
  await expect(rowTexts(page)).toHaveText(['Buy milk', 'Walk dog']);
  await page.reload();
  await expect(rowTexts(page)).toHaveText(['Buy milk', 'Walk dog']);
});

test('switching views after a reload does not save a blank list over the day', async ({ page, mockApi, isMobile }) => {
  test.skip(isMobile, 'view switching checked on desktop');
  await page.goto('/');
  await expect(rowTexts(page)).toHaveText(['Buy milk', 'Walk dog']);
  await page.reload();
  await expect(rowTexts(page)).toHaveText(['Buy milk', 'Walk dog']);
  await page.getByTestId('view-week').click(); // unmounts the list, which emits its state
  await page.waitForTimeout(2200); // longer than the debounced save
  expect(savedTexts(mockApi)).toEqual(['Buy milk', 'Walk dog']);
  await page.getByTestId('view-day').click();
  await expect(rowTexts(page)).toHaveText(['Buy milk', 'Walk dog']);
});

test('editing an item after a reload keeps the other items', async ({ page, mockApi }) => {
  await page.goto('/');
  await expect(rowTexts(page)).toHaveText(['Buy milk', 'Walk dog']);
  await page.reload();
  const first = rowTexts(page).first();
  await expect(first).toHaveText('Buy milk');
  await first.click();
  await page.keyboard.press('End');
  await page.keyboard.type(' and eggs');
  await expect.poll(() => savedTexts(mockApi), { timeout: 6000 }).toEqual(['Buy milk and eggs', 'Walk dog']);
});
