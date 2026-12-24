// T-002: week and month calendar views on the dashboard.
const { test, expect, ymd } = require('./support/fixtures');

// Fixed reference week so tests don't depend on today's weekday:
// Wed 2026-12-09 is in the week Mon 2026-12-07 … Sun 2026-12-13.
const MON = '2026-12-07';
const WED = '2026-12-09';
const FRI = '2026-12-11';
const SUN = '2026-12-13';
const NEXT_MON = '2026-12-14';

const item = (text, date, start, end, extra = {}) => ({
  textString: text, scheduledDate: date,
  scheduledTime: start, scheduledStartTime: start, scheduledEndTime: end,
  taskTimeEstimate: 60, complete: false, ...extra,
});

function seed(mockApi) {
  mockApi.setLists(WED, [
    { title: 'Work', color: '#e53935', visible: true, items: [
      item('Standup', WED, '9:00am', '9:30am'),
      item('Deep work', WED, '1:30pm', '3:00pm'),
      item('Done thing', WED, '4:00pm', '5:00pm', { complete: true }),
      item('No time yet', WED, '', ''),
    ] },
    { title: 'Hidden', color: '#000000', visible: false, items: [item('Secret', WED, '10:00am', '11:00am')] },
  ]);
  mockApi.setLists(FRI, [
    { title: 'Home', color: '#43a047', visible: true, items: [
      item('Groceries', FRI, '6:00pm', '7:00pm'),
      // stored under Friday but scheduled for Sunday: shows on Sunday
      item('Plan week', SUN, '8:00pm', '8:30pm'),
    ] },
  ]);
  mockApi.setLists(NEXT_MON, [
    { title: 'Work', color: '#e53935', visible: true, items: [item('Next week task', NEXT_MON, '9:00am', '10:00am')] },
  ]);
}

/** Open the dashboard on WED with the given view stored. */
async function openDashboard(page, view) {
  await page.addInitScript(([v]) => {
    if (!sessionStorage.getItem('__e2e_view')) {
      localStorage.setItem('dashboard:calendarView', v);
      sessionStorage.setItem('__e2e_view', '1');
    }
  }, [view]);
  await page.clock.setFixedTime(new Date('2026-12-09T08:00:00'));
  await page.goto('/');
}

const weekEvents = (page, date) => page.locator(`.day-column[data-date="${date}"] [data-testid="week-event"]`);

test.beforeEach(async ({ mockApi, login }) => {
  seed(mockApi);
  await login();
});

test('switching to week shows Mon–Sun with timed items at the right times, in list colours', async ({ page, isMobile }) => {
  test.skip(isMobile, 'phones show a 3-day window / dots instead (e2e/mobile-dashboard.spec.js)');
  await openDashboard(page, 'day');
  await page.getByTestId('view-week').click();
  await expect(page.getByTestId('view-week')).toHaveAttribute('aria-pressed', 'true');

  const headers = page.locator('.week-header .day-header');
  await expect(headers).toHaveCount(7);
  await expect(headers.first()).toHaveAttribute('data-date', MON);
  await expect(headers.last()).toHaveAttribute('data-date', SUN);

  const wed = weekEvents(page, WED);
  await expect(wed).toHaveCount(3); // Standup, Deep work, Done thing (hidden list excluded)
  await expect(wed.filter({ hasText: 'Standup' })).toHaveAttribute('data-start', '540');
  await expect(wed.filter({ hasText: 'Standup' })).toHaveCSS('background-color', 'rgb(229, 57, 53)');
  await expect(wed.filter({ hasText: 'Deep work' })).toHaveAttribute('data-start', '810');
  await expect(wed.filter({ hasText: 'Done thing' })).toHaveClass(/event-complete/);
  await expect(page.getByText('Secret')).toHaveCount(0);

  // untimed items go in the all-day row; items are placed by scheduledDate
  await expect(page.locator(`.all-day-cell[data-date="${WED}"]`)).toContainText('No time yet');
  await expect(weekEvents(page, SUN)).toHaveText(/Plan week/);
  await expect(weekEvents(page, FRI)).toHaveText(/Groceries/);

  // height follows duration (1.5h * 40px)
  const box = await wed.filter({ hasText: 'Deep work' }).boundingBox();
  expect(Math.round(box.height)).toBe(60);
});

test('month view lists each day\'s items with "+N more" when a day is full', async ({ page, isMobile }) => {
  test.skip(isMobile, 'phones show a 3-day window / dots instead (e2e/mobile-dashboard.spec.js)');
  await openDashboard(page, 'month');
  await expect(page.locator('.month-title')).toHaveText('December 2026');
  const cells = page.getByTestId('month-cell');
  await expect(cells).toHaveCount(42);
  await expect(cells.first()).toHaveAttribute('data-date', '2026-11-30'); // Monday-start grid

  const wed = page.locator(`[data-testid="month-cell"][data-date="${WED}"]`);
  await expect(wed.getByTestId('month-item')).toHaveCount(3);
  await expect(wed.getByTestId('month-more')).toHaveText('+1 more');
  await expect(wed).not.toContainText('Secret');
  await expect(page.locator(`[data-testid="month-cell"][data-date="${SUN}"]`)).toContainText('Plan week');
});

test('prev/next move by the current view\'s period', async ({ page, isMobile }) => {
  test.skip(isMobile, 'phones page the week by 3 days (e2e/mobile-dashboard.spec.js)');
  await openDashboard(page, 'week');
  await expect(page.locator('.week-header .day-header').first()).toHaveAttribute('data-date', MON);
  await page.locator('#nextDay').click();
  await expect(page.locator('.week-header .day-header').first()).toHaveAttribute('data-date', NEXT_MON);
  await expect(weekEvents(page, NEXT_MON)).toHaveText(/Next week task/);
  await page.locator('#previousDay').click();
  await expect(page.locator('.week-header .day-header').first()).toHaveAttribute('data-date', MON);

  await page.getByTestId('view-month').click();
  await page.locator('#nextDay').click();
  await expect(page.locator('.month-title')).toHaveText('January 2027');
  await page.locator('#previousDay').click();
  await page.locator('#previousDay').click();
  await expect(page.locator('.month-title')).toHaveText('November 2026');
});

test('clicking a day in week or month view opens it in the unchanged day view', async ({ page, isMobile }) => {
  test.skip(isMobile, 'on phones a tap selects the day, "Open day" opens it (e2e/mobile-dashboard.spec.js)');
  await openDashboard(page, 'month');
  await page.locator(`[data-testid="month-cell"][data-date="${FRI}"]`).click();
  await expect(page.getByTestId('view-day')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('month-calendar')).toHaveCount(0);

  // day view: arrows still move one day
  await page.getByTestId('view-week').click();
  await page.locator(`.day-header[data-date="${WED}"]`).click();
  await expect(page.getByTestId('view-day')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#nextDay').click();
  await page.getByTestId('view-week').click();
  await expect(page.locator('.day-header.today')).toHaveCount(1);
  await expect(page.locator('.week-header .day-header').first()).toHaveAttribute('data-date', MON);
});

test('the chosen view is remembered across reloads', async ({ page }) => {
  await openDashboard(page, 'day');
  await page.getByTestId('view-month').click();
  await page.reload();
  await expect(page.getByTestId('month-calendar')).toBeVisible();
});

test('a month loads its days in parallel, not one request after another', async ({ page, mockApi, isMobile }) => {
  mockApi.latencyMs = 250;
  await openDashboard(page, 'month');
  const wed = page.locator(`[data-testid="month-cell"][data-date="${WED}"]`);
  // (phones show dots, not titles)
  if (isMobile) await expect(wed).toHaveAttribute('aria-label', `${WED}: 4 items`);
  else await expect(wed).toContainText('Standup');
  const getLists = mockApi.requests.filter((r) => r.path === '/lists' && r.body?.action === 'getList');
  expect(getLists.length).toBeGreaterThanOrEqual(42);
  expect(mockApi.maxInFlight).toBeGreaterThan(1);
  expect(mockApi.maxInFlight).toBeLessThanOrEqual(6 + 1); // limited concurrency (+ the day-view load)
});

test('week and month views work offline from the local cache when logged out', async ({ page, mockApi }) => {
  await page.addInitScript(([date, lists]) => {
    localStorage.setItem(`dashboard-list-object:${date}`, JSON.stringify({ parent_page: 'dashboard', date, lists, timestamp: new Date().toISOString() }));
  }, [WED, mockApi.getLists(WED)]);
  await page.addInitScript(() => localStorage.removeItem('token'));
  await openDashboard(page, 'week');
  await expect(weekEvents(page, WED)).toHaveCount(3);
});

test('usable on a phone: the week shows 3 days without scrolling sideways, the month fits the screen', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'mobile only');
  await openDashboard(page, 'week');
  await expect(page.locator('.week-header .day-header')).toHaveCount(3);
  const scroller = page.locator('.week-calendar');
  const { scrollWidth, clientWidth } = await scroller.evaluate((el) => ({ scrollWidth: el.scrollWidth, clientWidth: el.clientWidth }));
  expect(scrollWidth).toBeLessThanOrEqual(clientWidth);

  await page.getByTestId('view-month').click();
  const grid = await page.locator('.month-grid').boundingBox();
  const viewport = page.viewportSize();
  expect(grid.x + grid.width).toBeLessThanOrEqual(viewport.width + 1);
  expect(grid.y + grid.height).toBeLessThanOrEqual(viewport.height + 1);
});
