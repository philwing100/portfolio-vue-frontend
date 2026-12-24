// T-057: deleting a task from the Board (card "⋯" menu and the task sheet) with "Task deleted · Undo",
// and the card menu's other actions (Edit, Move to backlog, Move to today). Both projects.
const { test, expect } = require('./support/fixtures');
const { expectFitsMobile } = require('./support/mobile-layout');

const DAY = '2026-12-09';      // "today", a Wednesday
const TOMORROW = '2026-12-10';
const BACKLOG = ['2000-01-01', 'backlog'];
const RULES = ['2000-01-01', 'recurring-tasks'];

const dayItem = (text, date = DAY, extra = {}) => ({
  textString: text, scheduledDate: date, scheduledTime: '9:00am', scheduledStartTime: '9:00am',
  scheduledEndTime: '9:30am', taskTimeEstimate: 30, complete: false, itemId: `id-${text.replace(/\W+/g, '-')}`,
  createdAt: '2026-12-01T10:00:00.000Z', ...extra,
});
const EMAIL = dayItem('Answer email');
const REPORT = dayItem('Write report', DAY, {
  description: 'Outline first', attempts: 2, history: [{ date: '2026-12-07', outcome: 'missed' }], source: 'backlog',
  scheduledStartTime: '10:00am', scheduledTime: '10:00am', scheduledEndTime: '11:00am', taskTimeEstimate: 60,
});
const DESK = dayItem('Clean desk');
const SHOP = dayItem('Buy milk', DAY, { status: 'in-progress' });

async function openBoard(page, view = 'board') {
  await page.addInitScript((v) => {
    if (!sessionStorage.getItem('__e2e_view')) {
      localStorage.setItem('board:view', v);
      sessionStorage.setItem('__e2e_view', '1');
    }
  }, view);
  // a running clock: the day's backend save is debounced with lodash
  await page.clock.install({ time: new Date(`${DAY}T08:00:00`) });
  await page.goto('/board');
  await expect(page.getByTestId(view === 'board' ? 'kanban' : 'backlog')).toBeVisible();
}

const card = (page, text) => page.locator(`[data-testid="kanban-card"][data-text="${text}"]`);
const menuButton = (page, text) => card(page, text).getByRole('button', { name: `Actions for '${text}'` });
const toast = (page) => page.getByTestId('toast');
const sheet = (page) => page.getByRole('dialog', { name: 'Edit task' });
const savedLists = (mockApi, date) => mockApi.getLists(date) || [];
const savedTexts = (mockApi, date) => savedLists(mockApi, date).map((l) => (l.items || []).map((i) => i.textString));
const savedItem = (mockApi, date, id) => savedLists(mockApi, date).flatMap((l) => l.items || []).find((i) => i.itemId === id);
const savedBacklog = (mockApi) => (mockApi.getLists(...BACKLOG) || [])[0]?.items || [];

async function tapOrClick(locator, isMobile) {
  if (isMobile) await locator.tap(); else await locator.click();
}

/** Open a card's "⋯" menu and pick an entry. */
async function pickFromMenu(page, text, testid, isMobile) {
  await tapOrClick(menuButton(page, text), isMobile);
  await expect(menuButton(page, text)).toHaveAttribute('aria-expanded', 'true');
  await tapOrClick(card(page, text).getByTestId(testid), isMobile);
}

test.describe('logged in', () => {
  test.beforeEach(async ({ mockApi, login }) => {
    mockApi.setLists(DAY, [
      { title: 'Work', color: '#e53935', visible: true, items: [EMAIL, REPORT, DESK] },
      { title: 'Errands', color: '#43a047', visible: true, items: [SHOP] },
    ]);
    await login();
  });

  test('the card menu deletes a task at once; Undo puts it back in place with all its fields', async ({ page, mockApi, isMobile }) => {
    await openBoard(page);
    await tapOrClick(menuButton(page, 'Write report'), isMobile);
    const menu = card(page, 'Write report').locator('.context-menu');
    await expect(menu).toBeVisible();
    await expect(menu.getByRole('button')).toHaveText(['Edit', 'Move to backlog', 'Delete']); // today: no "Move to today"
    if (isMobile) await expectFitsMobile(page, { name: 'board-card-menu', allow: ['.kanban', '.filter-chips'] });
    await tapOrClick(card(page, 'Write report').getByTestId('kanban-menu-delete'), isMobile);

    await expect(card(page, 'Write report')).toHaveCount(0);
    await expect(toast(page)).toContainText('Task deleted');
    await expect.poll(() => savedTexts(mockApi, DAY), { timeout: 6000 })
      .toEqual([['Answer email', 'Clean desk'], ['Buy milk']]);

    await tapOrClick(toast(page).getByRole('button', { name: 'Undo' }), isMobile);
    await expect(card(page, 'Write report')).toBeVisible();
    await expect(toast(page)).toHaveCount(0);
    await expect.poll(() => savedTexts(mockApi, DAY), { timeout: 6000 })
      .toEqual([['Answer email', 'Write report', 'Clean desk'], ['Buy milk']]);
    expect(savedItem(mockApi, DAY, REPORT.itemId)).toMatchObject(REPORT); // id, description, attempts, history, times

    await page.reload();
    await expect(card(page, 'Write report')).toBeVisible();
  });

  test('Delete in the task sheet removes the task with Undo; the old "Backlog" card button is gone', async ({ page, mockApi, isMobile }) => {
    await openBoard(page);
    await expect(card(page, 'Buy milk').getByTestId('kanban-to-backlog')).toHaveCount(0);
    await expect(card(page, 'Buy milk').getByTestId('kanban-move-left')).toBeVisible(); // ◀ ▶ stay
    await tapOrClick(card(page, 'Buy milk').locator('.kanban-card-text'), isMobile);
    await expect(sheet(page)).toBeVisible();
    const del = sheet(page).getByTestId('task-sheet-delete');
    await expect(del).toBeVisible();
    if (isMobile) await expectFitsMobile(page, { name: 'board-edit-sheet-delete', allow: ['.kanban', '.filter-chips'] });
    await tapOrClick(del, isMobile);

    await expect(sheet(page)).toHaveCount(0);
    await expect(card(page, 'Buy milk')).toHaveCount(0);
    await expect(toast(page)).toContainText('Task deleted');
    // the list is empty now; it stays (empty) so Undo puts the task back into it
    await expect.poll(() => savedTexts(mockApi, DAY), { timeout: 6000 })
      .toEqual([['Answer email', 'Write report', 'Clean desk'], []]);

    await tapOrClick(toast(page).getByRole('button', { name: 'Undo' }), isMobile);
    await expect(page.getByTestId('kanban-column-in-progress').locator('[data-text="Buy milk"]')).toBeVisible();
    await expect.poll(() => savedTexts(mockApi, DAY), { timeout: 6000 })
      .toEqual([['Answer email', 'Write report', 'Clean desk'], ['Buy milk']]);
    expect(savedItem(mockApi, DAY, SHOP.itemId)).toMatchObject({ ...SHOP, status: 'in-progress' });
  });

  test('changing the day drops the Undo and the delete stands', async ({ page, mockApi, isMobile }) => {
    await openBoard(page);
    await pickFromMenu(page, 'Clean desk', 'kanban-menu-delete', isMobile);
    await expect(toast(page)).toContainText('Task deleted');
    await tapOrClick(page.getByTestId('board-next-day'), isMobile);
    await expect(toast(page)).toHaveCount(0);
    await tapOrClick(page.getByTestId('board-prev-day'), isMobile);
    await expect(card(page, 'Answer email')).toBeVisible();
    await expect(card(page, 'Clean desk')).toHaveCount(0);
    await expect.poll(() => savedTexts(mockApi, DAY)[0], { timeout: 6000 }).toEqual(['Answer email', 'Write report']);
  });

  test('Move to backlog and Move to today work from the card menu', async ({ page, mockApi, isMobile }) => {
    mockApi.setLists(TOMORROW, [{ title: 'Work', color: '#e53935', visible: true, items: [dayItem('Plan sprint', TOMORROW)] }]);
    await openBoard(page);
    await pickFromMenu(page, 'Answer email', 'kanban-menu-backlog', isMobile);
    await expect(page.getByTestId('board-notice')).toContainText("Moved 'Answer email' to the backlog");
    await expect(card(page, 'Answer email')).toHaveCount(0);
    await expect.poll(() => savedBacklog(mockApi).map((i) => i.id), { timeout: 6000 }).toEqual([EMAIL.itemId]);

    await tapOrClick(page.getByTestId('board-next-day'), isMobile);
    await expect(card(page, 'Plan sprint')).toBeVisible();
    await tapOrClick(menuButton(page, 'Plan sprint'), isMobile);
    await expect(card(page, 'Plan sprint').locator('.context-menu').getByRole('button'))
      .toHaveText(['Edit', 'Move to backlog', 'Move to today', 'Delete']);
    await tapOrClick(card(page, 'Plan sprint').getByTestId('kanban-menu-today'), isMobile);
    await expect(page.getByTestId('board-notice')).toContainText("Moved 'Plan sprint' to Wed 9 Dec");
    await expect(card(page, 'Plan sprint')).toHaveCount(0);
    await expect.poll(() => savedTexts(mockApi, DAY)[0], { timeout: 6000 }).toEqual(['Write report', 'Clean desk', 'Plan sprint']);
    expect(savedItem(mockApi, DAY, 'id-Plan-sprint')).toMatchObject({ scheduledDate: DAY, createdAt: '2026-12-01T10:00:00.000Z' });
    await expect.poll(() => savedTexts(mockApi, TOMORROW)[0], { timeout: 6000 }).toEqual([]);
  });

  test('a deleted recurring instance stays deleted after a reload', async ({ page, mockApi, isMobile }) => {
    mockApi.setLists(...RULES.slice(0, 1), [{ title: '__recurring_rules__', visible: false, color: '#000000', ledger: {}, items: [{
      id: 'rule-stretch', text: 'Stretch', listTitle: 'Work', color: '#8e24aa', startTime: '7:00am', durationMinutes: 15,
      startDate: '2026-12-01', endDate: null, type: 'daily', days: 0, intervalDays: 1, dayOfMonth: 1, active: true,
    }] }], RULES[1]);
    await openBoard(page);
    await expect(card(page, 'Stretch')).toBeVisible();
    await expect.poll(() => (mockApi.getLists(...RULES) || [])[0]?.ledger?.['rule-stretch'], { timeout: 6000 }).toContain(DAY);

    await pickFromMenu(page, 'Stretch', 'kanban-menu-delete', isMobile);
    await expect(card(page, 'Stretch')).toHaveCount(0);
    await expect.poll(() => savedTexts(mockApi, DAY).flat().includes('Stretch'), { timeout: 6000 }).toBe(false);

    await page.reload();
    await expect(card(page, 'Answer email')).toBeVisible();
    await page.waitForTimeout(500); // recurring instances are added after the day's load
    await expect(card(page, 'Stretch')).toHaveCount(0);
  });

  test('a backlog task deleted from the sheet still asks first', async ({ page, mockApi, isMobile }) => {
    mockApi.setLists(...BACKLOG.slice(0, 1), [{ title: 'Backlog', visible: false, color: '#000000', items: [
      { id: 'b1', textString: 'Plan trip', createdAt: '2026-12-02T00:00:00.000Z' },
    ] }], BACKLOG[1]);
    await openBoard(page, 'backlog');
    await tapOrClick(page.getByTestId('backlog-open').first(), isMobile);
    await expect(sheet(page)).toBeVisible();
    await tapOrClick(sheet(page).getByTestId('task-sheet-delete'), isMobile);
    await expect(page.getByText("Delete 'Plan trip' from the backlog?")).toBeVisible();
    await tapOrClick(page.getByTestId('confirm-ok'), isMobile);
    await expect.poll(() => savedBacklog(mockApi).length, { timeout: 6000 }).toBe(0);
  });
});

test('the card menu works by keyboard', async ({ page, mockApi, login, isMobile }) => {
  test.skip(isMobile, 'keyboard: desktop');
  mockApi.setLists(DAY, [{ title: 'Work', color: '#e53935', visible: true, items: [EMAIL, REPORT, DESK] }]);
  await login();
  await openBoard(page);

  const trigger = menuButton(page, 'Write report');
  await card(page, 'Write report').focus();
  await page.keyboard.press('Tab'); // card -> its "⋯"
  await expect(trigger).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  const items = card(page, 'Write report').locator('.context-item');
  await expect(items.first()).toBeFocused(); // opened from the keyboard: focus on the first entry
  await page.keyboard.press('ArrowUp'); // wraps round
  await expect(card(page, 'Write report').getByTestId('kanban-menu-delete')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(card(page, 'Write report').locator('.context-menu')).toHaveCount(0);
  await expect(trigger).toBeFocused();

  // Edit opens the sheet; closing it puts focus back on the "⋯"
  await page.keyboard.press('Enter');
  await expect(items.first()).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(sheet(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(sheet(page)).toHaveCount(0);
  await expect(trigger).toBeFocused();

  // Delete: the card goes and focus moves to the next card
  await page.keyboard.press('Enter');
  await expect(items.first()).toBeFocused();
  await page.keyboard.press('End');
  await expect(card(page, 'Write report').getByTestId('kanban-menu-delete')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(card(page, 'Write report')).toHaveCount(0);
  await expect(card(page, 'Clean desk')).toBeFocused();
  await expect(toast(page)).toContainText('Task deleted');
  await expect.poll(() => savedTexts(mockApi, DAY), { timeout: 6000 }).toEqual([['Answer email', 'Clean desk']]);
});
