// T-003: kanban board for the day's list items (on its own page, /board, since T-011).
const { test, expect } = require('./support/fixtures');

const DAY = '2026-12-09';
const item = (text, extra = {}) => ({
  textString: text, scheduledDate: DAY, scheduledTime: '9:00am', scheduledStartTime: '9:00am',
  scheduledEndTime: '9:30am', taskTimeEstimate: 30, complete: false, ...extra,
});

function seed(mockApi) {
  mockApi.setLists(DAY, [
    { title: 'Work', color: '#e53935', visible: true, items: [
      item('Write report'),
      item('Fix bug', { status: 'in-progress' }),
      item('Ship it', { complete: true }),
      item('', {}), // empty placeholder rows are not cards
    ] },
    { title: 'Home', color: '#43a047', visible: true, items: [item('Laundry')] },
    { title: 'Hidden', color: '#000000', visible: false, items: [item('Secret')] },
  ]);
}

/** Open the board page (`path` '/board') or the dashboard ('/') in day view, on DAY. */
async function openBoard(page, path = '/board') {
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('__e2e_view')) {
      localStorage.setItem('dashboard:calendarView', 'day');
      localStorage.setItem('board:view', 'board');
      sessionStorage.setItem('__e2e_view', '1');
    }
  });
  await page.clock.setFixedTime(new Date(`${DAY}T08:00:00`));
  await page.goto(path);
}

const column = (page, status) => page.getByTestId(`kanban-column-${status}`);
const card = (page, text) => page.locator(`[data-testid="kanban-card"][data-text="${text}"]`);
const savedItem = (mockApi, text) =>
  (mockApi.getLists(DAY) || []).flatMap((l) => l.items).find((i) => i.textString === text);

test.beforeEach(async ({ mockApi, login }) => {
  seed(mockApi);
  await login();
});

test('each item appears in exactly one column by status; hidden lists and empty rows are left out', async ({ page }) => {
  await openBoard(page);
  await expect(column(page, 'todo').getByTestId('kanban-card')).toHaveText([/Write report/, /Laundry/]);
  await expect(column(page, 'in-progress').getByTestId('kanban-card')).toHaveText([/Fix bug/]);
  await expect(column(page, 'done').getByTestId('kanban-card')).toHaveText([/Ship it/]);
  await expect(page.getByTestId('kanban-card')).toHaveCount(4);
  await expect(page.getByText('Secret')).toHaveCount(0);
  // cards show list colour/title and time
  await expect(card(page, 'Laundry')).toContainText('Home');
  await expect(card(page, 'Laundry')).toContainText('9:00am – 9:30am');
  await expect(card(page, 'Laundry')).toHaveCSS('border-left-color', 'rgb(67, 160, 71)');
});

test('moving a card updates status/complete and is saved to the backend and survives a reload', async ({ page, mockApi }) => {
  await openBoard(page);
  await card(page, 'Write report').getByTestId('kanban-move-right').click();
  await expect(column(page, 'in-progress').locator('[data-text="Write report"]')).toBeVisible();
  await expect.poll(() => savedItem(mockApi, 'Write report')?.status, { timeout: 5000 }).toBe('in-progress');
  expect(savedItem(mockApi, 'Write report').complete).toBe(false);

  await card(page, 'Write report').getByTestId('kanban-move-right').click();
  await expect(column(page, 'done').locator('[data-text="Write report"]')).toBeVisible();
  await expect.poll(() => savedItem(mockApi, 'Write report')?.complete, { timeout: 5000 }).toBe(true);

  await page.reload();
  await expect(column(page, 'done').locator('[data-text="Write report"]')).toBeVisible();
});

test('dragging a card to another column moves it', async ({ page, mockApi, isMobile }) => {
  test.skip(isMobile, 'drag with a mouse on desktop; phones use the move buttons');
  await openBoard(page);
  await card(page, 'Laundry').dragTo(column(page, 'done').locator('.kanban-cards'));
  await expect(column(page, 'done').locator('[data-text="Laundry"]')).toBeVisible();
  await expect(column(page, 'todo').locator('[data-text="Laundry"]')).toHaveCount(0);
  await expect.poll(() => savedItem(mockApi, 'Laundry')?.complete, { timeout: 5000 }).toBe(true);
});

test('completing in the list view moves the card to Done, and moving it out unchecks it', async ({ page, mockApi, isMobile }) => {
  test.skip(isMobile, 'list + board switching checked on desktop');
  await openBoard(page, '/');
  // the list view shows the first list ("Work")
  const row = page.locator('.ListItem li').filter({ hasText: 'Write report' });
  await expect(row).toBeVisible();
  await row.locator('.item-container > *').first().click(); // the item's checkbox
  await expect(row.locator('.item-text')).toHaveClass(/completed-text/);

  const nav = (name) => page.getByTestId('sidebar').getByRole('link', { name, exact: true }).click();
  await nav('Board'); // right away: the dashboard's last (debounced) edit must still be saved
  await expect(page).toHaveURL(/\/board$/);
  await expect.poll(() => savedItem(mockApi, 'Write report')?.complete, { timeout: 5000 }).toBe(true);
  await expect(column(page, 'done').locator('[data-text="Write report"]')).toBeVisible();

  await card(page, 'Write report').getByTestId('kanban-move-left').click();
  await expect(column(page, 'in-progress').locator('[data-text="Write report"]')).toBeVisible();
  await nav('Dashboard');
  await expect(page.locator('.ListItem li').filter({ hasText: 'Write report' }).locator('.item-text'))
    .not.toHaveClass(/completed-text/);
});

test('on a phone the columns scroll sideways and cards can be moved with the buttons', async ({ page, mockApi, isMobile }) => {
  test.skip(!isMobile, 'mobile only');
  await openBoard(page);
  const board = page.getByTestId('kanban');
  const { scrollWidth, clientWidth } = await board.evaluate((el) => ({ scrollWidth: el.scrollWidth, clientWidth: el.clientWidth }));
  expect(scrollWidth).toBeGreaterThan(clientWidth);
  await card(page, 'Laundry').getByTestId('kanban-move-right').tap();
  await expect.poll(() => savedItem(mockApi, 'Laundry')?.status, { timeout: 5000 }).toBe('in-progress');
});

test('the board has its own sidebar page; the dashboard switch no longer has Board', async ({ page, isMobile }) => {
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('__e2e_view')) {
      localStorage.setItem('dashboard:calendarView', 'board'); // saved before T-011
      sessionStorage.setItem('__e2e_view', '1');
    }
  });
  await page.clock.setFixedTime(new Date(`${DAY}T08:00:00`));
  await page.goto('/');
  await expect(page.getByTestId('view-day')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('view-board')).toHaveCount(0);
  await expect(page.getByTestId('kanban')).toHaveCount(0);

  if (isMobile) await page.getByTestId('sidebar-toggle').tap();
  await page.getByTestId('sidebar').getByRole('link', { name: 'Board', exact: true }).click();
  await expect(page).toHaveURL(/\/board$/);
  await expect(column(page, 'todo').getByTestId('kanban-card')).toHaveText([/Write report/, /Laundry/]);
});

test('previous/next change the day shown on the board', async ({ page, mockApi }) => {
  mockApi.setLists('2026-12-10', [
    { title: 'Work', color: '#e53935', visible: true, items: [item('Tomorrow task', { scheduledDate: '2026-12-10' })] },
  ]);
  await openBoard(page);
  await expect(card(page, 'Write report')).toBeVisible();
  await page.getByTestId('board-next-day').click();
  await expect(card(page, 'Tomorrow task')).toBeVisible();
  await expect(card(page, 'Write report')).toHaveCount(0);
  await page.getByTestId('board-prev-day').click();
  await expect(card(page, 'Write report')).toBeVisible();
  // the days were only read, never written back
  expect(mockApi.calls('/lists', 'POST').filter((c) => c.body?.action === 'createList'
    && String(c.body.data).includes('"parent_page":"dashboard"'))).toHaveLength(0);
});
