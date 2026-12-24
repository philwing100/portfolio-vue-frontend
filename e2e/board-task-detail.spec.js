// T-056: opening a board card (or a backlog row) in the task sheet to see and edit everything about
// the task. Both projects.
const { test, expect } = require('./support/fixtures');
const { expectFitsMobile } = require('./support/mobile-layout');

const DAY = '2026-12-09';   // "today", a Wednesday
const LATER = '2026-12-11'; // Friday of the same week
const BACKLOG = ['2000-01-01', 'backlog'];

const dayItem = (text, date = DAY, extra = {}) => ({
  textString: text, scheduledDate: date, scheduledTime: '9:00am', scheduledStartTime: '9:00am',
  scheduledEndTime: '9:30am', taskTimeEstimate: 30, complete: false, itemId: `id-${text.replace(/\W+/g, '-')}`,
  createdAt: '2026-12-01T10:00:00.000Z', ...extra,
});
const REPORT = dayItem('Write report', DAY, {
  description: 'Outline first', attempts: 2, history: [{ date: '2026-12-07', outcome: 'missed' }], source: 'backlog',
});

async function openBoard(page, view = 'board') {
  await page.addInitScript((v) => {
    if (!sessionStorage.getItem('__e2e_view')) {
      localStorage.setItem('board:view', v);
      sessionStorage.setItem('__e2e_view', '1');
    }
  }, view);
  await page.clock.install({ time: new Date(`${DAY}T08:00:00`) });
  await page.goto('/board');
  await expect(page.getByTestId(view === 'board' ? 'kanban' : 'backlog')).toBeVisible();
}

const sheet = (page) => page.getByRole('dialog', { name: 'Edit task' });
const field = (page, name) => sheet(page).getByLabel(name, { exact: true });
const column = (page, status) => page.getByTestId(`kanban-column-${status}`);
const card = (page, text) => page.locator(`[data-testid="kanban-card"][data-text="${text}"]`);
const savedDayItems = (mockApi, date) => (mockApi.getLists(date) || []).flatMap((l) => l.items);
const savedItem = (mockApi, date, id) => savedDayItems(mockApi, date).find((i) => i.itemId === id);
const savedBacklog = (mockApi) => (mockApi.getLists(...BACKLOG) || [])[0]?.items || [];

/** Open a card by clicking (desktop) or tapping (phone) its text. */
async function openCard(page, text, isMobile) {
  const target = card(page, text).locator('.kanban-card-text');
  if (isMobile) await target.tap(); else await target.click();
  await expect(sheet(page)).toBeVisible();
}

async function pickDay(page, dayOfMonth) {
  await sheet(page).getByRole('textbox', { name: 'Day' }).click();
  await sheet(page).locator('.calendar .day').filter({ hasText: new RegExp(`^\\s*${dayOfMonth}\\s*$`) }).click();
}

test.describe('logged in', () => {
  test.beforeEach(async ({ mockApi, login }) => {
    mockApi.setLists(DAY, [
      { title: 'Work', color: '#e53935', visible: true, items: [REPORT, dayItem('Laundry', DAY, { status: 'in-progress' })] },
    ]);
    await login();
  });

  test('tapping a card opens the sheet with its values', async ({ page, isMobile }) => {
    await openBoard(page);
    await openCard(page, 'Write report', isMobile);
    await expect(field(page, 'Task')).toHaveValue('Write report');
    await expect(sheet(page).getByTestId('task-sheet-status-todo')).toHaveAttribute('aria-pressed', 'true');
    await expect(sheet(page).getByTestId('task-sheet-where-day')).toHaveCount(0); // a day task has no Where
    await expect(sheet(page).getByRole('textbox', { name: 'Day' })).toHaveValue('Dec 9, 2026');
    await expect(field(page, 'Description')).toHaveValue('Outline first');
    await expect(sheet(page).getByRole('textbox', { name: 'Start' })).toHaveValue('9:00am');
    await expect(sheet(page).getByRole('textbox', { name: 'End' })).toHaveValue('9:30am');
    await expect(field(page, 'Estimate (minutes)')).toHaveValue('30');
    await expect(sheet(page).getByTestId('task-sheet-meta')).toHaveText(/Created 1 Dec \d\d:00 · Missed 2×/);
    await expect(sheet(page).getByTestId('task-sheet-save')).toBeVisible();
    await expect(sheet(page).getByTestId('task-sheet-cancel')).toBeVisible();

    if (isMobile) {
      const box = await sheet(page).boundingBox();
      expect(Math.round(box.y + box.height)).toBe(page.viewportSize().height);
      await expectFitsMobile(page, { name: 'board-edit-sheet', allow: ['.kanban', '.filter-chips'] });
    }
    // the card's own buttons don't open it
    await page.keyboard.press('Escape');
    await expect(sheet(page)).toHaveCount(0);
    await card(page, 'Write report').getByTestId('kanban-move-right').click();
    await expect(column(page, 'in-progress').locator('[data-text="Write report"]')).toBeVisible();
    await expect(sheet(page)).toHaveCount(0);
  });

  test('Save applies title, description, times and status; it survives a reload. Cancel changes nothing', async ({ page, mockApi, isMobile }) => {
    await openBoard(page);
    await openCard(page, 'Write report', isMobile);
    await field(page, 'Task').fill('Write the report');
    await field(page, 'Description').fill('Outline, then draft');
    const start = sheet(page).getByRole('textbox', { name: 'Start' });
    await start.fill('10:00am');
    await start.blur();
    await expect(sheet(page).getByRole('textbox', { name: 'End' })).toHaveValue('10:30am'); // keeps its length
    await field(page, 'Estimate (minutes)').fill('45');
    await expect(sheet(page).getByRole('textbox', { name: 'End' })).toHaveValue('10:45am');
    await sheet(page).getByTestId('task-sheet-status-done').click();
    await sheet(page).getByTestId('task-sheet-save').click();

    await expect(sheet(page)).toHaveCount(0);
    await expect(column(page, 'done').locator('[data-text="Write the report"]')).toBeVisible();
    await expect.poll(() => savedItem(mockApi, DAY, REPORT.itemId)?.textString, { timeout: 5000 }).toBe('Write the report');
    const saved = savedItem(mockApi, DAY, REPORT.itemId);
    expect(saved).toMatchObject({
      description: 'Outline, then draft', scheduledStartTime: '10:00am', scheduledTime: '10:00am',
      scheduledEndTime: '10:45am', taskTimeEstimate: 45, status: 'done', complete: true, attempts: 2,
    });
    expect(saved.completedAt).toBeTruthy();
    expect(saved.updatedAt).toBeTruthy();
    expect(savedDayItems(mockApi, DAY).map((i) => i.textString)).toEqual(['Write the report', 'Laundry']); // same place

    await page.reload();
    await expect(column(page, 'done').locator('[data-text="Write the report"]')).toBeVisible();

    // Cancel: nothing changes, nothing is saved
    const dayWrites = () => mockApi.calls('/lists', 'POST').filter((c) => c.body?.action === 'createList').length;
    const writes = dayWrites();
    await openCard(page, 'Laundry', isMobile);
    await field(page, 'Task').fill('Changed my mind');
    await sheet(page).getByTestId('task-sheet-cancel').click();
    await expect(sheet(page)).toHaveCount(0);
    await expect(card(page, 'Laundry')).toBeVisible();
    await page.waitForTimeout(1800); // past the debounced backend save
    expect(dayWrites()).toBe(writes);
  });

  test('changing the day moves the task there (id, description, attempts kept) without overwriting it', async ({ page, mockApi, isMobile }) => {
    mockApi.setLists(LATER, [{ title: 'Errands', color: '#43a047', visible: true, items: [dayItem('Buy milk', LATER)] }]);
    await openBoard(page);
    await openCard(page, 'Write report', isMobile);
    await pickDay(page, 11);
    await sheet(page).getByTestId('task-sheet-save').click();

    await expect(sheet(page)).toHaveCount(0);
    await expect(card(page, 'Write report')).toHaveCount(0);
    await expect(page.getByTestId('board-notice')).toContainText("Moved 'Write report' to Fri 11 Dec");
    await expect.poll(() => savedDayItems(mockApi, LATER).map((i) => i.textString)).toEqual(['Buy milk', 'Write report']);
    const moved = savedItem(mockApi, LATER, REPORT.itemId);
    expect(moved).toMatchObject({ scheduledDate: LATER, description: 'Outline first', attempts: 2, createdAt: REPORT.createdAt });
    expect(moved.history.slice(-1)[0]).toEqual({ date: DAY, outcome: 'moved' });
    await expect.poll(() => savedDayItems(mockApi, DAY).map((i) => i.textString), { timeout: 5000 }).toEqual(['Laundry']);
  });

  test("if the new day can't be loaded the task stays where it was and the sheet shows an error", async ({ page, mockApi, isMobile }) => {
    await openBoard(page);
    await page.route(/\/api\/lists\/?$/, (route) => {
      const body = route.request().postDataJSON();
      if (body?.action === 'getList' && body.params?.date === LATER) return route.abort('failed');
      return route.fallback();
    });
    await openCard(page, 'Write report', isMobile);
    await field(page, 'Task').fill('Write report v2');
    await pickDay(page, 11);
    await sheet(page).getByTestId('task-sheet-save').click();

    await expect(sheet(page).getByTestId('task-sheet-error')).toContainText("Couldn't move 'Write report v2' to Fri 11 Dec");
    await expect(sheet(page)).toBeVisible();
    await expect(card(page, 'Write report')).toBeVisible();
    expect(mockApi.getLists(LATER)).toBeUndefined();
    expect(savedItem(mockApi, DAY, REPORT.itemId).textString).toBe('Write report');
  });

  test('closing with unsaved changes asks first; without changes it just closes', async ({ page, mockApi, isMobile }) => {
    await openBoard(page);
    await openCard(page, 'Write report', isMobile);
    await page.keyboard.press('Escape');
    await expect(sheet(page)).toHaveCount(0);

    await openCard(page, 'Write report', isMobile);
    await field(page, 'Description').fill('Something else');
    await page.keyboard.press('Escape');
    const confirm = page.getByRole('dialog', { name: 'Discard changes?' });
    await expect(confirm).toBeVisible();
    await confirm.getByRole('button', { name: 'Cancel' }).click();
    await expect(field(page, 'Description')).toHaveValue('Something else');
    await sheet(page).getByTestId('modal-close').click();
    await confirm.getByRole('button', { name: 'Discard' }).click();
    await expect(sheet(page)).toHaveCount(0);
    await expect(card(page, 'Write report').getByTestId('kanban-card-description')).toHaveText('Outline first');
  });

  test('a recurring instance shows how often it repeats', async ({ page, mockApi, isMobile }) => {
    mockApi.setLists(DAY, [{ title: 'Work', color: '#e53935', visible: true, items: [
      dayItem('Gym', DAY, { recurringTaskId: 'rule-gym', recurringDate: DAY, recurringTask: true, recurringFrequency: 'daily' }),
    ] }]);
    await openBoard(page);
    await openCard(page, 'Gym', isMobile);
    await expect(sheet(page).getByTestId('task-sheet-meta')).toContainText('Repeats daily');
  });

  test('a backlog row opens the same sheet; its title can be edited, or it can be put on a day', async ({ page, mockApi, isMobile }) => {
    mockApi.setLists(BACKLOG[0], [{ title: 'Backlog', visible: false, color: '#000000', items: [
      { id: 'b1', textString: 'Old idea', createdAt: '2026-12-01T10:00:00.000Z', description: 'Maybe' },
      { id: 'b2', textString: 'Other idea', createdAt: '2026-12-02T10:00:00.000Z' },
    ] }], 'backlog');
    mockApi.setLists(LATER, [{ title: 'Errands', color: '#43a047', visible: true, items: [dayItem('Buy milk', LATER)] }]);
    await openBoard(page, 'backlog');
    const open = (text) => page.locator(`[data-testid="backlog-item"][data-text="${text}"]`).getByTestId('backlog-open');
    if (isMobile) await open('Old idea').tap(); else await open('Old idea').click();
    await expect(sheet(page)).toBeVisible();
    await expect(field(page, 'Task')).toHaveValue('Old idea');
    await expect(field(page, 'Description')).toHaveValue('Maybe');
    await expect(sheet(page).getByTestId('task-sheet-where-backlog')).toHaveAttribute('aria-pressed', 'true');
    await field(page, 'Task').fill('Better idea');
    await field(page, 'Task').press('Enter');
    await expect(sheet(page)).toHaveCount(0);
    await expect(page.locator('[data-testid="backlog-item"][data-text="Better idea"]')).toBeVisible();
    await expect.poll(() => savedBacklog(mockApi).map((i) => [i.id, i.textString, i.description]))
      // a backlog saved before T-058 (no `ordered` flag) is sorted newest first once, then kept
      .toEqual([['b2', 'Other idea', undefined], ['b1', 'Better idea', 'Maybe']]);

    // Where: Day schedules it, like "This week…"
    await open('Other idea').click();
    await sheet(page).getByTestId('task-sheet-where-day').click();
    await expect(sheet(page).getByTestId('task-sheet-status-todo')).toHaveCount(0);
    await pickDay(page, 11);
    await sheet(page).getByTestId('task-sheet-save').click();
    await expect(sheet(page)).toHaveCount(0);
    await expect.poll(() => savedDayItems(mockApi, LATER).map((i) => i.textString)).toEqual(['Buy milk', 'Other idea']);
    expect(savedItem(mockApi, LATER, 'b2')).toMatchObject({ scheduledDate: LATER, scheduledStartTime: '9:00am' });
    await expect.poll(() => savedBacklog(mockApi).map((i) => i.id)).toEqual(['b1']);
  });

  test('keyboard: Tab to a card, Enter opens it, Escape closes and focus returns to the card', async ({ page, isMobile }) => {
    test.skip(isMobile, 'keyboard on desktop');
    await openBoard(page);
    await card(page, 'Write report').focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    await expect(card(page, 'Write report')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(sheet(page)).toBeVisible();
    await expect(field(page, 'Task')).toHaveValue('Write report');
    await page.keyboard.press('Escape');
    await expect(sheet(page)).toHaveCount(0);
    await expect(card(page, 'Write report')).toBeFocused();
    await page.keyboard.press('Space');
    await expect(sheet(page)).toBeVisible();
    await page.keyboard.press('Escape');
    // Enter on a card's button does that button's job only
    await card(page, 'Write report').getByTestId('kanban-move-right').focus();
    await page.keyboard.press('Enter');
    await expect(column(page, 'in-progress').locator('[data-text="Write report"]')).toBeVisible();
    await expect(sheet(page)).toHaveCount(0);
  });

  test("a long-press drag on a phone moves the card and doesn't open the sheet", async ({ page, mockApi, isMobile }) => {
    test.skip(!isMobile, 'touch drag on a phone');
    await openBoard(page);
    const from = await card(page, 'Write report').locator('.kanban-card-text').boundingBox();
    const target = await column(page, 'in-progress').boundingBox();
    const cdp = await page.context().newCDPSession(page);
    const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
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
    await expect.poll(() => savedItem(mockApi, DAY, REPORT.itemId)?.status, { timeout: 5000 }).toBe('in-progress');
    await page.waitForTimeout(300);
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });
});
