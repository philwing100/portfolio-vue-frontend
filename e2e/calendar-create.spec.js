// T-052: creating a task by clicking the day calendar. The time under the pointer counts the
// scrolled-away hours and snaps to the quarter hour; Enter saves, Escape cancels; an untitled
// task isn't saved (desktop, where the day calendar is beside the list). On a phone the card fits.
const { test, expect } = require('./support/fixtures');

const TODAY = '2026-12-09';
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const savedItems = (mockApi) => (mockApi.getLists(TODAY) || []).flatMap((l) => l.items || []);
const saved = (mockApi, text) => savedItems(mockApi).find((i) => i.textString === text);
const card = (page) => page.getByTestId('event-card');
/** The card's start and end times. */
async function expectTimes(page, start, end) {
  await expect(card(page).locator('.time-input').nth(0)).toHaveValue(start);
  await expect(card(page).locator('.time-input').nth(1)).toHaveValue(end);
}

test.beforeEach(async ({ page, login, mockApi }) => {
  await login();
  mockApi.setLists(TODAY, [{ title: 'Daily List', color: '#2196f3', visible: true, items: [
    { textString: 'Standup', scheduledDate: TODAY, scheduledTime: '9:00am', scheduledStartTime: '9:00am',
      scheduledEndTime: '9:15am', taskTimeEstimate: 15, complete: false, itemId: 'standup' },
  ] }]);
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('__e2e_view')) {
      localStorage.setItem('dashboard:calendarView', 'day');
      sessionStorage.setItem('__e2e_view', '1');
    }
  });
  await page.clock.install({ time: new Date(`${TODAY}T08:00:00`) });
  await page.goto('/');
  await expect(page.getByText('Standup', { exact: true }).first()).toBeVisible(); // the day has loaded
});

/** Click the empty calendar at `minuteOfDay`, wherever the calendar is scrolled to. */
async function clickAt(page, minuteOfDay, x = 200) {
  const cal = page.locator('.calendar-container');
  const { scrollTop, pxPerMinute } = await cal.evaluate((el) => {
    el.scrollTop = 7 * 60 * ((3.75 * parseFloat(getComputedStyle(document.documentElement).fontSize)) / 60);
    return { scrollTop: el.scrollTop, pxPerMinute: (3.75 * parseFloat(getComputedStyle(document.documentElement).fontSize)) / 60 };
  });
  expect(scrollTop).toBeGreaterThan(0); // the point of the test: the calendar is scrolled
  await cal.click({ position: { x, y: minuteOfDay * pxPerMinute - scrollTop } });
  await expect(card(page)).toBeVisible();
}

test.describe('desktop', () => {
  test.skip(({ isMobile }) => isMobile, 'the day calendar is beside the list on desktop only');

  test('the click time counts the scroll and snaps to the quarter hour; Enter saves a new task with metadata', async ({ page, mockApi }) => {
    await clickAt(page, 9 * 60 + 40); // about 9:40
    await expectTimes(page, '9:30am', '10:30am');
    await expect(card(page).getByRole('textbox', { name: 'Task title' })).toBeFocused();
    await expect(card(page).getByRole('textbox', { name: 'Task title' })).toHaveAttribute('placeholder', 'Add title');

    await page.keyboard.type('  Review PR  ');
    await page.keyboard.press('Enter');
    await expect(card(page)).toHaveCount(0);
    await expect(page.locator('.events .event').filter({ hasText: 'Review PR' })).toBeVisible();
    await expect.poll(() => saved(mockApi, 'Review PR'), { timeout: 6000 }).toMatchObject({
      itemId: expect.stringMatching(UUID),
      createdAt: expect.stringMatching(ISO),
      source: 'manual',
      scheduledDate: TODAY,
      scheduledStartTime: '9:30am',
      scheduledEndTime: '10:30am',
      taskTimeEstimate: 60,
    });
  });

  test('Escape closes the card and adds nothing', async ({ page, mockApi }) => {
    await clickAt(page, 14 * 60 + 5);
    await expectTimes(page, '2:00pm', '3:00pm');
    await page.keyboard.type('Never mind');
    await page.keyboard.press('Escape');
    await expect(card(page)).toHaveCount(0);
    await page.clock.runFor(2000);
    expect(savedItems(mockApi).map((i) => i.textString)).not.toContain('Never mind');
    await expect(page.locator('.events .event')).toHaveCount(1);
  });

  test('an untitled new task is not saved; the hint goes once a title is typed', async ({ page, mockApi }) => {
    await clickAt(page, 11 * 60);
    await card(page).locator('.save-btn').click();
    await expect(page.getByTestId('event-title-error')).toHaveText('Add a title');
    await expect(card(page).getByRole('textbox', { name: 'Task title' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(card(page)).toBeVisible();
    await expect(page.locator('.events .event')).toHaveCount(1);

    await page.keyboard.type('Lunch');
    await expect(page.getByTestId('event-title-error')).toHaveCount(0);
    // Ctrl+Enter from the description saves too
    await card(page).getByTestId('event-description').fill('Somewhere new');
    await page.keyboard.press('Control+Enter');
    await expect(card(page)).toHaveCount(0);
    await expect.poll(() => saved(mockApi, 'Lunch'), { timeout: 6000 }).toMatchObject({
      scheduledStartTime: '11:00am', description: 'Somewhere new',
    });
  });
});

test('phone: the card fits the screen when the calendar is tapped near its edge', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'mobile only');
  // phones show the list or the calendar (swipe); switch through the dashboard's own state
  await page.evaluate(() => {
    document.querySelector('.page-container').parentElement.__vueParentComponent.proxy.activeMobileView = 'calendar';
  });
  await expect(page.locator('.calendar-container')).toBeVisible();
  await clickAt(page, 12 * 60, 30);
  await expect(card(page).getByRole('textbox', { name: 'Task title' })).toBeVisible();
  await page.waitForTimeout(200); // the card's 140 ms entrance
  const vw = await page.evaluate(() => document.documentElement.clientWidth);
  const box = await card(page).boundingBox();
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(vw + 0.5);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(vw);
});
