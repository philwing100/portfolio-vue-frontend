// T-026: the dashboard's Week and Month views and the Board on a phone (mobile project only).
// Week shows a 3-day window paged by << >> and a swipe, Month shows dots and the tapped day's
// items below the grid, the Board snaps one column at a time and cards move by touch.
const { test, expect } = require('./support/fixtures');
const { expectFitsMobile } = require('./support/mobile-layout');

test.skip(({ isMobile }) => !isMobile, 'mobile only');

const WED = '2026-12-09';
const THU = '2026-12-10';
const FRI = '2026-12-11';
const SAT = '2026-12-12';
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
      item('Standup', WED, '9:00am', '9:15am'),          // 15 minutes: still a 40 px block
      item('Code review', WED, '9:15am', '9:45am'),      // right after it: own lane, no overlap
      item('Deep work', WED, '1:30pm', '3:00pm'),
      item('Done thing', WED, '4:00pm', '5:00pm', { complete: true }),
      item('No time yet', WED, '', ''),
    ] },
  ]);
  mockApi.setLists(FRI, [
    { title: 'Home', color: '#43a047', visible: true, items: [item('Groceries', FRI, '6:00pm', '7:00pm')] },
  ]);
  mockApi.setLists(NEXT_MON, [
    { title: 'Work', color: '#e53935', visible: true, items: [item('Next week task', NEXT_MON, '9:00am', '10:00am')] },
  ]);
}

async function openDashboard(page, view) {
  await page.addInitScript(([v]) => {
    if (!sessionStorage.getItem('__e2e_view')) {
      localStorage.setItem('dashboard:calendarView', v);
      localStorage.setItem('board:view', 'board');
      sessionStorage.setItem('__e2e_view', '1');
    }
  }, [view]);
  await page.clock.setFixedTime(new Date(`${WED}T08:00:00`));
  await page.goto(view === 'board' ? '/board' : '/');
}

/** A horizontal swipe on the dashboard (touch events, like a finger). */
async function swipe(page, direction) {
  await page.locator('.lists-container').evaluate((el, dir) => {
    const [from, to] = dir === 'left' ? [330, 80] : [80, 330];
    const touch = (type, x) => {
      const t = new Touch({ identifier: 1, target: el, clientX: x, clientY: 500, screenX: x, screenY: 500 });
      el.dispatchEvent(new TouchEvent(type, { changedTouches: [t], touches: type === 'touchstart' ? [t] : [], bubbles: true }));
    };
    touch('touchstart', from);
    touch('touchend', to);
  }, direction);
}

const headers = (page) => page.locator('.week-header .day-header');
const weekEvent = (page, date, text) =>
  page.locator(`.day-column[data-date="${date}"] [data-testid="week-event"]`).filter({ hasText: text });

test.beforeEach(async ({ mockApi, login }) => {
  seed(mockApi);
  await login();
});

test('week: a 3-day window that fits, with tappable blocks and fixed day headers', async ({ page }) => {
  await openDashboard(page, 'day');
  await page.getByTestId('view-week').tap();
  await expect(headers(page)).toHaveCount(3);
  expect(await headers(page).evaluateAll((els) => els.map((e) => e.dataset.date))).toEqual([WED, THU, FRI]);
  await expect(weekEvent(page, WED, 'Standup')).toBeVisible();
  await expect(weekEvent(page, FRI, 'Groceries')).toBeVisible();
  await expectFitsMobile(page, { name: 'dashboard-week' });

  // short items are still at least 40 px tall, and back-to-back ones do not overlap
  const standup = await weekEvent(page, WED, 'Standup').boundingBox();
  const review = await weekEvent(page, WED, 'Code review').boundingBox();
  expect(standup.height).toBeGreaterThanOrEqual(39.5);
  expect(review.height).toBeGreaterThanOrEqual(39.5);
  const apart = standup.x + standup.width <= review.x + 1 || review.x + review.width <= standup.x + 1
    || standup.y + standup.height <= review.y + 1;
  expect(apart).toBe(true);

  // the hours scroll under the day headers, which stay where they are
  const before = await headers(page).first().boundingBox();
  await page.locator('.week-grid').evaluate((el) => { el.scrollTop += 400; });
  await expect.poll(async () => (await headers(page).first().boundingBox()).y).toBe(before.y);
  await expect(headers(page).first()).toBeInViewport();
});

test('week: >> / << and swipes move the window by 3 days', async ({ page }) => {
  await openDashboard(page, 'week');
  await expect(headers(page).first()).toHaveAttribute('data-date', WED);
  await expect(page.locator('#nextDay')).toHaveAttribute('title', 'Next 3 days');

  await page.locator('#nextDay').tap();
  await expect(headers(page).first()).toHaveAttribute('data-date', SAT);
  await expect(headers(page).last()).toHaveAttribute('data-date', NEXT_MON);
  await expect(weekEvent(page, NEXT_MON, 'Next week task')).toBeVisible(); // a day of the next week is loaded too

  await page.locator('#previousDay').tap();
  await expect(headers(page).first()).toHaveAttribute('data-date', WED);

  await swipe(page, 'left');
  await expect(headers(page).first()).toHaveAttribute('data-date', SAT);
  await expect(headers(page).nth(1)).toHaveAttribute('data-date', SUN);
  await swipe(page, 'right');
  await expect(headers(page).first()).toHaveAttribute('data-date', WED);
  await expect(page.getByTestId('view-week')).toHaveAttribute('aria-pressed', 'true');
});

test('week: tapping a block opens its details; "Open day" goes to that day', async ({ page }) => {
  await openDashboard(page, 'week');
  await weekEvent(page, WED, 'Deep work').tap();
  const sheet = page.getByTestId('event-sheet');
  await expect(sheet).toBeVisible();
  await expect(sheet).toContainText('Deep work');
  await expect(sheet.getByTestId('event-sheet-when')).toHaveText('Wed 9 Dec, 1:30pm – 3:00pm');
  await expect(sheet).toContainText('Work');
  await expect(page.getByTestId('view-week')).toHaveAttribute('aria-pressed', 'true'); // still in week view
  await expectFitsMobile(page, { name: 'dashboard-week-event' });

  await sheet.getByTestId('event-sheet-close').tap();
  await expect(sheet).toHaveCount(0);

  // untimed items open the sheet too
  await page.locator(`.all-day-cell[data-date="${WED}"] [data-testid="week-event"]`).tap();
  await expect(sheet.getByTestId('event-sheet-when')).toHaveText('Wed 9 Dec, no time set');
  await sheet.getByTestId('event-sheet-open-day').tap();
  await expect(page.getByTestId('view-day')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('week-calendar')).toHaveCount(0);
});

test('month: dots in the cells, the tapped day\'s items listed below', async ({ page }) => {
  await openDashboard(page, 'month');
  const wed = page.locator(`[data-testid="month-cell"][data-date="${WED}"]`);
  await expect(wed.getByTestId('month-dot')).toHaveCount(3);
  await expect(wed.getByTestId('month-more')).toHaveText('+2');
  await expect(wed).toHaveAttribute('aria-pressed', 'true'); // the selected date starts selected
  const agenda = page.getByTestId('month-agenda');
  await expect(agenda.getByTestId('month-agenda-title')).toHaveText('Wed 9 Dec');
  await expect(agenda.getByTestId('month-agenda-item')).toHaveCount(5);
  await expectFitsMobile(page, { name: 'dashboard-month' });

  const fri = page.locator(`[data-testid="month-cell"][data-date="${FRI}"]`);
  await fri.tap();
  await expect(fri).toHaveAttribute('aria-pressed', 'true');
  await expect(wed).toHaveAttribute('aria-pressed', 'false');
  await expect(agenda.getByTestId('month-agenda-title')).toHaveText('Fri 11 Dec');
  await expect(agenda.getByTestId('month-agenda-item')).toHaveText([/6:00pm\s*Groceries\s*Home/]);
  await expect(page.getByTestId('month-calendar')).toBeVisible(); // a tap selects, it does not leave the month

  await page.locator(`[data-testid="month-cell"][data-date="${THU}"]`).tap();
  await expect(agenda.getByTestId('month-agenda-empty')).toBeVisible();

  await fri.tap();
  await agenda.getByTestId('month-agenda-open').tap();
  await expect(page.getByTestId('view-day')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.date-input')).toHaveValue(/Dec 11, 2026/);
});

test('month: swipes change the month', async ({ page }) => {
  await openDashboard(page, 'month');
  await expect(page.locator('.month-title')).toHaveText('December 2026');
  await swipe(page, 'left');
  await expect(page.locator('.month-title')).toHaveText('January 2027');
  await swipe(page, 'right');
  await swipe(page, 'right');
  await expect(page.locator('.month-title')).toHaveText('November 2026');
});

test('the view switch and the date controls fit without overlapping', async ({ page }) => {
  await openDashboard(page, 'week');
  await expect(headers(page)).toHaveCount(3);
  const vw = page.viewportSize().width;
  const boxes = {};
  for (const [name, loc] of Object.entries({
    toggle: page.getByTestId('sidebar-toggle'),
    switch: page.locator('.view-switch'),
    prev: page.locator('#previousDay'),
    date: page.locator('.top-row .date-input'),
    next: page.locator('#nextDay'),
  })) {
    boxes[name] = await loc.boundingBox();
    expect(boxes[name].x, name).toBeGreaterThanOrEqual(0);
    expect(boxes[name].x + boxes[name].width, name).toBeLessThanOrEqual(vw);
  }
  // the switch is one row of buttons
  const tops = await page.locator('.view-switch-button').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
  expect(new Set(tops).size).toBe(1);
  // << date >> are one row too
  const mid = (b) => b.y + b.height / 2;
  expect(Math.abs(mid(boxes.prev) - mid(boxes.date))).toBeLessThan(4);
  expect(Math.abs(mid(boxes.next) - mid(boxes.date))).toBeLessThan(4);
  // nothing overlaps
  const names = Object.keys(boxes);
  const overlap = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
  for (let i = 0; i < names.length; i += 1) {
    for (let j = i + 1; j < names.length; j += 1) {
      expect(overlap(boxes[names[i]], boxes[names[j]]), `${names[i]} overlaps ${names[j]}`).toBe(false);
    }
  }
});

test.describe('board', () => {
  const DAY = WED;
  const boardItem = (text, extra = {}) => item(text, DAY, '9:00am', '9:30am', extra);
  test.beforeEach(async ({ mockApi }) => {
    mockApi.setLists(DAY, [
      { title: 'Work', color: '#e53935', visible: true, items: [boardItem('Write report'), boardItem('Fix bug', { status: 'in-progress' })] },
      { title: 'Home', color: '#43a047', visible: true, items: [boardItem('Laundry')] },
    ]);
  });
  const column = (page, status) => page.getByTestId(`kanban-column-${status}`);
  const card = (page, text) => page.locator(`[data-testid="kanban-card"][data-text="${text}"]`);
  const savedItem = (mockApi, text) => (mockApi.getLists(DAY) || []).flatMap((l) => l.items).find((i) => i.textString === text);

  test('fits (the columns scroll sideways) and snaps one column at a time', async ({ page }) => {
    await openDashboard(page, 'board');
    await expect(card(page, 'Write report')).toBeVisible();
    await expectFitsMobile(page, { name: 'board', allow: ['.kanban'] });

    const board = page.getByTestId('kanban');
    await expect(board).toHaveCSS('scroll-snap-type', 'x mandatory');
    await expect(column(page, 'todo')).toHaveCSS('scroll-snap-align', 'start');
    // a sideways scroll settles on the nearest column's start, never between two columns
    const offset = async (status) => {
      const [b, c] = await Promise.all([board.boundingBox(), column(page, status).boundingBox()]);
      return Math.round(c.x - b.x);
    };
    await board.evaluate((el) => el.scrollTo({ left: 220, behavior: 'instant' }));
    await expect.poll(() => offset('in-progress')).toBeLessThan(20);
    expect(await offset('in-progress')).toBeGreaterThanOrEqual(0);
    await board.evaluate((el) => el.scrollTo({ left: 100, behavior: 'instant' }));
    await expect.poll(() => offset('todo')).toBeLessThan(20);
  });

  test('a card moves to another column with the arrow buttons or a long-press drag', async ({ page, mockApi }) => {
    await openDashboard(page, 'board');
    await card(page, 'Laundry').getByTestId('kanban-move-right').tap();
    await expect(column(page, 'in-progress').locator('[data-text="Laundry"]')).toBeVisible();
    await expect.poll(() => savedItem(mockApi, 'Laundry')?.status, { timeout: 5000 }).toBe('in-progress');

    // touch drag: press and hold, then move onto the next column (peeking in at the right)
    const from = await card(page, 'Write report').boundingBox();
    const target = await column(page, 'in-progress').boundingBox();
    const cdp = await page.context().newCDPSession(page);
    const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', {
      type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }],
    });
    const x0 = from.x + from.width / 2;
    const y0 = from.y + from.height / 2;
    const x1 = Math.min(target.x + 30, page.viewportSize().width - 5);
    const y1 = target.y + 80;
    await touch('touchStart', x0, y0);
    await page.waitForTimeout(400); // longer than the drag delay
    for (let i = 1; i <= 10; i += 1) {
      await touch('touchMove', x0 + ((x1 - x0) * i) / 10, y0 + ((y1 - y0) * i) / 10);
      await page.waitForTimeout(30);
    }
    await touch('touchEnd');
    await expect(column(page, 'in-progress').locator('[data-text="Write report"]')).toBeVisible();
    await expect.poll(() => savedItem(mockApi, 'Write report')?.status, { timeout: 5000 }).toBe('in-progress');
  });
});
