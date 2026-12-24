// T-011: backlog view on the board page.
const { test, expect } = require('./support/fixtures');

const DAY = '2026-12-09';          // "today" (a Wednesday; its week is Mon 7 – Sun 13 Dec)
const LATER = '2026-12-11';        // another day of the same week
const BACKLOG = ['2000-01-01', 'backlog'];

const dayItem = (text, date = DAY) => ({
  textString: text, scheduledDate: date, scheduledTime: '9:00am', scheduledStartTime: '9:00am',
  scheduledEndTime: '9:30am', taskTimeEstimate: 30, complete: false,
});
const backlogItem = (id, text, createdAt) => ({ id, textString: text, createdAt });

async function openBacklog(page) {
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('__e2e_view')) {
      localStorage.setItem('board:view', 'backlog');
      sessionStorage.setItem('__e2e_view', '1');
    }
  });
  await page.clock.setFixedTime(new Date(`${DAY}T08:05:00`));
  await page.goto('/board');
  await expect(page.getByTestId('backlog')).toBeVisible();
}

const rows = (page) => page.getByTestId('backlog-item');
const row = (page, text) => page.locator(`[data-testid="backlog-item"][data-text="${text}"]`);
const savedBacklog = (mockApi) => ((mockApi.getLists(...BACKLOG) || [])[0]?.items || []).map((i) => i.textString);
const savedDay = (mockApi, date) => (mockApi.getLists(date) || []).flatMap((l) => l.items).map((i) => i.textString);

test.describe('logged in', () => {
  test.beforeEach(async ({ mockApi, login }) => {
    mockApi.setLists('2000-01-01', [
      { title: 'Backlog', visible: false, color: '#000000', items: [
        backlogItem('a', 'Old idea', '2026-12-01T10:00:00.000Z'),
        backlogItem('b', 'Newer idea', '2026-12-05T10:00:00.000Z'),
      ] },
    ], 'backlog');
    mockApi.setLists(DAY, [{ title: 'Work', color: '#e53935', visible: true, items: [dayItem('Existing today')] }]);
    await login();
  });

  test('lists backlog tasks newest first, and adding one saves it', async ({ page, mockApi }) => {
    await openBacklog(page);
    await expect(rows(page)).toHaveText([/Newer idea/, /Old idea/]);
    await expect(page.getByTestId('backlog-count')).toHaveText('2');

    await page.getByTestId('backlog-input').fill('   ');
    await expect(page.getByTestId('backlog-add')).toBeDisabled();
    await page.getByTestId('backlog-input').fill('Plan trip');
    await page.getByTestId('backlog-input').press('Enter');
    await expect(rows(page).first()).toHaveText(/Plan trip/);
    await expect(page.getByTestId('backlog-input')).toHaveValue('');
    await expect.poll(() => savedBacklog(mockApi)).toEqual(['Plan trip', 'Newer idea', 'Old idea']); // shown order (T-058)

    await page.reload();
    await expect(rows(page)).toHaveText([/Plan trip/, /Newer idea/, /Old idea/]);
  });

  test('delete asks first; cancel keeps the task, confirm removes and saves', async ({ page, mockApi }) => {
    await openBacklog(page);
    await row(page, 'Old idea').getByTestId('backlog-delete').click();
    await expect(page.getByText("Delete 'Old idea' from the backlog?")).toBeVisible();
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(row(page, 'Old idea')).toBeVisible();

    await row(page, 'Old idea').getByTestId('backlog-delete').click();
    await page.getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(row(page, 'Old idea')).toHaveCount(0);
    await expect.poll(() => savedBacklog(mockApi)).toEqual(['Newer idea']);
  });

  test("'Today' moves the task onto today's lists and out of the backlog", async ({ page, mockApi }) => {
    await openBacklog(page);
    await row(page, 'Newer idea').getByTestId('backlog-today').click();
    await expect(row(page, 'Newer idea')).toHaveCount(0);
    await expect(page.getByTestId('backlog-notice')).toContainText("Moved 'Newer idea' to Wed 9 Dec");
    await expect.poll(() => savedBacklog(mockApi)).toEqual(['Old idea']);
    await expect.poll(() => savedDay(mockApi, DAY), { timeout: 5000 }).toEqual(['Existing today', 'Newer idea']);
    const moved = mockApi.getLists(DAY)[0].items[1];
    expect(moved).toMatchObject({ scheduledDate: DAY, scheduledStartTime: '8:15am', scheduledEndTime: '8:45am', complete: false, backlogId: 'b' });

    // it's a To do card on the board
    await page.getByTestId('board-view-board').click();
    await expect(page.getByTestId('kanban-column-todo').locator('[data-text="Newer idea"]')).toBeVisible();
  });

  test('a day of this week gets the task without losing what that day already had', async ({ page, mockApi }) => {
    mockApi.setLists(LATER, [{ title: 'Errands', color: '#43a047', visible: true, items: [dayItem('Buy milk', LATER)] }]);
    await openBacklog(page);
    const picker = row(page, 'Old idea').getByTestId('backlog-day');
    await expect(picker.locator('option')).toHaveText(['This week…', 'Mon 7 Dec', 'Tue 8 Dec', 'Wed 9 Dec (today)', 'Thu 10 Dec', 'Fri 11 Dec', 'Sat 12 Dec', 'Sun 13 Dec']);
    await picker.selectOption(LATER);
    await expect(row(page, 'Old idea')).toHaveCount(0);
    await expect.poll(() => savedDay(mockApi, LATER)).toEqual(['Buy milk', 'Old idea']);
    expect(mockApi.getLists(LATER)[0].items[1]).toMatchObject({ scheduledDate: LATER, scheduledStartTime: '9:00am' });
    await expect.poll(() => savedBacklog(mockApi)).toEqual(['Newer idea']);
    expect(savedDay(mockApi, DAY)).toEqual(['Existing today']); // today untouched
  });

  test("if the day can't be loaded the task stays in the backlog and an error is shown", async ({ page, mockApi }) => {
    await openBacklog(page);
    await expect(rows(page)).toHaveCount(2);
    mockApi.on('POST', '/lists', (route) => route.abort('failed'));
    await row(page, 'Old idea').getByTestId('backlog-day').selectOption(LATER);
    await expect(page.getByTestId('backlog-error')).toContainText("Couldn't add 'Old idea' to Fri 11 Dec");
    await expect(row(page, 'Old idea')).toBeVisible();
    expect(mockApi.getLists(LATER)).toBeUndefined();
    expect(savedBacklog(mockApi)).toEqual(['Old idea', 'Newer idea']);
  });

  test('the Board / Backlog choice is remembered', async ({ page }) => {
    await openBacklog(page);
    await page.getByTestId('board-view-board').click();
    await expect(page.getByTestId('kanban')).toBeVisible();
    await page.reload();
    await expect(page.getByTestId('kanban')).toBeVisible();
    await page.getByTestId('board-view-backlog').click();
    await page.reload();
    await expect(page.getByTestId('backlog')).toBeVisible();
  });
});

test('logged out: the backlog and moves use localStorage only', async ({ page, mockApi }) => {
  await openBacklog(page);
  await expect(page.getByTestId('backlog-empty')).toBeVisible();
  await page.getByTestId('backlog-input').fill('Offline task');
  await page.getByTestId('backlog-add').click();
  await page.getByTestId('backlog-input').fill('Another');
  await page.getByTestId('backlog-add').click();
  await page.reload();
  await expect(rows(page)).toHaveText([/Another/, /Offline task/]);

  await row(page, 'Offline task').getByTestId('backlog-day').selectOption(LATER);
  await expect(row(page, 'Offline task')).toHaveCount(0);
  const day = await page.evaluate((d) => JSON.parse(localStorage.getItem(`dashboard-list-object:${d}`)), LATER);
  expect(day.lists.flatMap((l) => l.items).map((i) => i.textString)).toEqual(['Offline task']);
  expect(mockApi.calls('/lists')).toHaveLength(0);
});
