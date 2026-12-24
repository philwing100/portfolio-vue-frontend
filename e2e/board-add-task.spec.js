// T-055: adding tasks on the Board page: the phone's floating + button, "+ Add task" at the foot of
// each column, and the "Add task" sheet (bottom sheet on phones, dialog on desktop). Both projects.
const { test, expect } = require('./support/fixtures');
const { expectFitsMobile } = require('./support/mobile-layout');
const { expectNoA11yViolations, USER_COLOURS } = require('./support/a11y');

const DAY = '2026-12-09';   // "today", a Wednesday
const LATER = '2026-12-11'; // Friday of the same week
const BACKLOG = ['2000-01-01', 'backlog'];

const dayItem = (text, date = DAY, extra = {}) => ({
  textString: text, scheduledDate: date, scheduledTime: '9:00am', scheduledStartTime: '9:00am',
  scheduledEndTime: '9:30am', taskTimeEstimate: 30, complete: false, itemId: `id-${text.replace(/\W+/g, '-')}`, ...extra,
});

/** /board on DAY (08:00, running clock) in the Board or Backlog view. */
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

const sheet = (page) => page.getByRole('dialog', { name: 'Add task' });
const taskField = (page) => sheet(page).getByLabel('Task', { exact: true });
const column = (page, status) => page.getByTestId(`kanban-column-${status}`);
const card = (page, text) => page.locator(`[data-testid="kanban-card"][data-text="${text}"]`);
const toast = (page) => page.getByTestId('toast');
const savedDayItems = (mockApi, date) => (mockApi.getLists(date) || []).flatMap((l) => l.items);
const savedDay = (mockApi, date) => savedDayItems(mockApi, date).map((i) => i.textString);
const savedBacklog = (mockApi) => (mockApi.getLists(...BACKLOG) || [])[0]?.items || [];
const localDay = (page, date) => page.evaluate((d) => {
  const raw = JSON.parse(localStorage.getItem(`dashboard-list-object:${d}`) || 'null');
  return raw ? raw.lists.flatMap((l) => l.items).map((i) => i.textString) : null;
}, date);

/** Open the sheet the way a user would: the + button on a phone, a column's "+ Add task" on desktop. */
async function openSheet(page, isMobile, status = 'todo') {
  if (isMobile && status === 'todo') await page.getByTestId('board-fab').tap();
  else await column(page, status).getByTestId(`kanban-add-${status}`).click();
  await expect(sheet(page)).toBeVisible();
  await expect(taskField(page)).toBeFocused();
}

/** Pick a day of December 2026 in the sheet's date picker. */
async function pickDay(page, dayOfMonth) {
  await sheet(page).getByRole('textbox', { name: 'Day' }).click();
  await sheet(page).locator('.calendar .day').filter({ hasText: new RegExp(`^\\s*${dayOfMonth}\\s*$`) }).click();
}

test.describe('logged in', () => {
  test.beforeEach(async ({ mockApi, login }) => {
    mockApi.setLists(DAY, [{ title: 'Work', color: '#e53935', visible: true, items: [dayItem('Write report')] }]);
    await login();
  });

  test('adding "Pay rent" as In progress shows the card, saves the day and survives a reload', async ({ page, mockApi, isMobile }) => {
    await openBoard(page);
    await openSheet(page, isMobile);
    await taskField(page).fill('Pay rent');
    await expect(sheet(page).getByTestId('task-sheet-status-todo')).toHaveAttribute('aria-pressed', 'true');
    await sheet(page).getByTestId('task-sheet-status-in-progress').click();
    await sheet(page).getByTestId('task-sheet-submit').click();

    await expect(sheet(page)).toHaveCount(0);
    await expect(toast(page)).toContainText("Added 'Pay rent' to In progress · Wed 9 Dec");
    const added = column(page, 'in-progress').locator('[data-text="Pay rent"]');
    await expect(added).toBeVisible();
    await expect(added).toHaveClass(/kanban-card--new/);
    if (isMobile) {
      // the board scrolled sideways to the In progress column
      await expect.poll(() => page.getByTestId('kanban').evaluate((el) => el.scrollLeft)).toBeGreaterThan(100);
    }

    await expect.poll(() => savedDay(mockApi, DAY), { timeout: 5000 }).toEqual(['Write report', 'Pay rent']);
    const saved = savedDayItems(mockApi, DAY)[1];
    expect(saved).toMatchObject({
      status: 'in-progress', complete: false, scheduledDate: DAY, scheduledStartTime: '8:00am',
      scheduledEndTime: '8:30am', taskTimeEstimate: 30, source: 'manual', color: '#e53935',
    });
    expect(saved.itemId).toBeTruthy();
    expect(saved.createdAt).toBeTruthy();

    await page.reload();
    await expect(column(page, 'in-progress').locator('[data-text="Pay rent"]')).toBeVisible();
  });

  test('Done, a start time and an estimate are saved; the List picker chooses the list', async ({ page, mockApi, isMobile }) => {
    mockApi.setLists(DAY, [
      { title: 'Work', color: '#e53935', visible: true, items: [dayItem('Write report')] },
      { title: 'Home', color: '#43a047', visible: true, items: [dayItem('Laundry')] },
    ]);
    await openBoard(page);
    await openSheet(page, isMobile);
    await taskField(page).fill('Water plants');
    await sheet(page).getByTestId('task-sheet-status-done').click();
    await sheet(page).getByTestId('task-sheet-list').getByRole('button', { name: /Work/ }).click();
    await sheet(page).locator('.dropdown-item', { hasText: 'Home' }).click();
    await sheet(page).getByRole('button', { name: 'More details' }).click();
    const start = sheet(page).getByRole('textbox', { name: 'Start' });
    await expect(start).toHaveValue('8:00am');
    await start.fill('6:30pm');
    await start.blur();
    await sheet(page).getByLabel('Estimate (minutes)').fill('45');
    await sheet(page).getByTestId('task-sheet-submit').click();

    await expect(column(page, 'done').locator('[data-text="Water plants"]')).toBeVisible();
    await expect.poll(() => (mockApi.getLists(DAY) || [])[1]?.items.map((i) => i.textString), { timeout: 5000 })
      .toEqual(['Laundry', 'Water plants']);
    const saved = mockApi.getLists(DAY)[1].items[1];
    expect(saved).toMatchObject({
      status: 'done', complete: true, scheduledStartTime: '6:30pm', scheduledEndTime: '7:15pm', taskTimeEstimate: 45,
    });
    expect(saved.completedAt).toBeTruthy();
    expect(saved.history).toEqual([{ date: DAY, outcome: 'completed' }]);
  });

  test('another day gets the task without losing what it had; the board stays on its day', async ({ page, mockApi, isMobile }) => {
    mockApi.setLists(LATER, [{ title: 'Errands', color: '#43a047', visible: true, items: [dayItem('Buy milk', LATER)] }]);
    await openBoard(page);
    await openSheet(page, isMobile);
    await taskField(page).fill('Pay rent');
    await pickDay(page, 11);
    await expect(sheet(page).getByTestId('task-sheet-list')).toHaveCount(0);
    await sheet(page).getByTestId('task-sheet-submit').click();

    await expect(sheet(page)).toHaveCount(0);
    await expect(toast(page)).toContainText("Added 'Pay rent' to To do · Fri 11 Dec");
    await expect.poll(() => savedDay(mockApi, LATER)).toEqual(['Buy milk', 'Pay rent']);
    expect(savedDayItems(mockApi, LATER)[1]).toMatchObject({ scheduledDate: LATER, scheduledStartTime: '9:00am', status: 'todo' });
    await expect(card(page, 'Write report')).toBeVisible();
    await expect(card(page, 'Pay rent')).toHaveCount(0);
    expect(savedDay(mockApi, DAY)).toEqual(['Write report']);
  });

  test("if the other day can't be loaded the sheet shows an error and keeps the text", async ({ page, mockApi, isMobile }) => {
    await openBoard(page);
    // registered after the fake backend, so it runs first: only loading LATER fails
    await page.route(/\/api\/lists\/?$/, (route) => {
      const body = route.request().postDataJSON();
      if (body?.action === 'getList' && body.params?.date === LATER) return route.abort('failed');
      return route.fallback();
    });
    await openSheet(page, isMobile);
    await taskField(page).fill('Pay rent');
    await pickDay(page, 11);
    await sheet(page).getByTestId('task-sheet-submit').click();

    await expect(sheet(page).getByTestId('task-sheet-error')).toContainText("Couldn't add 'Pay rent' to Fri 11 Dec");
    await expect(sheet(page)).toBeVisible();
    await expect(taskField(page)).toHaveValue('Pay rent');
    expect(mockApi.getLists(LATER)).toBeUndefined();
    await expect(toast(page)).toHaveCount(0);
  });

  test('Backlog adds it to the backlog with its description', async ({ page, mockApi, isMobile }) => {
    await openBoard(page);
    await openSheet(page, isMobile);
    await taskField(page).fill('Pay rent');
    await sheet(page).getByTestId('task-sheet-where-backlog').click();
    await expect(sheet(page).getByTestId('task-sheet-status-todo')).toHaveCount(0);
    await expect(sheet(page).getByRole('textbox', { name: 'Day' })).toHaveCount(0);
    await sheet(page).getByRole('button', { name: 'More details' }).click();
    await sheet(page).getByLabel('Description').fill('Bank transfer, ref 42');
    await sheet(page).getByTestId('task-sheet-submit').click();

    await expect(toast(page)).toContainText("Added 'Pay rent' to the backlog");
    await expect.poll(() => savedBacklog(mockApi).map((i) => [i.textString, i.description]))
      .toEqual([['Pay rent', 'Bank transfer, ref 42']]);
    expect(savedDay(mockApi, DAY)).toEqual(['Write report']);

    await page.getByTestId('board-view-backlog').click();
    await expect(page.locator('[data-testid="backlog-item"][data-text="Pay rent"]')).toBeVisible();
  });

  test('"Add another" keeps the sheet open, clears Task and keeps Where / Day / Status', async ({ page, mockApi, isMobile }) => {
    mockApi.setLists(LATER, [{ title: 'Errands', color: '#43a047', visible: true, items: [dayItem('Buy milk', LATER)] }]);
    await openBoard(page);
    await openSheet(page, isMobile);
    await taskField(page).fill('One');
    await pickDay(page, 11);
    await sheet(page).getByTestId('task-sheet-status-in-progress').click();
    await sheet(page).getByTestId('task-sheet-add-another').click();

    await expect(sheet(page).getByTestId('task-sheet-added')).toContainText("Added 'One' to In progress · Fri 11 Dec");
    await expect(taskField(page)).toHaveValue('');
    await expect(taskField(page)).toBeFocused();
    await expect(sheet(page).getByTestId('task-sheet-where-day')).toHaveAttribute('aria-pressed', 'true');
    await expect(sheet(page).getByTestId('task-sheet-status-in-progress')).toHaveAttribute('aria-pressed', 'true');
    await expect(sheet(page).getByRole('textbox', { name: 'Day' })).toHaveValue(/Dec 11, 2026/);
    await expect(toast(page)).toHaveCount(0); // the note in the sheet has the Undo instead

    await taskField(page).fill('Two');
    await taskField(page).press('Enter');
    await expect(sheet(page)).toHaveCount(0);
    await expect.poll(() => savedDay(mockApi, LATER)).toEqual(['Buy milk', 'One', 'Two']);
    expect(savedDayItems(mockApi, LATER).slice(1).map((i) => i.status)).toEqual(['in-progress', 'in-progress']);
  });

  test("each column's \"+ Add task\" opens the sheet with that column's status", async ({ page }) => {
    await openBoard(page);
    for (const status of ['todo', 'in-progress', 'done']) {
      const button = column(page, status).getByTestId(`kanban-add-${status}`);
      await button.click();
      await expect(sheet(page)).toBeVisible();
      await expect(sheet(page).getByTestId(`task-sheet-status-${status}`)).toHaveAttribute('aria-pressed', 'true');
      await expect(sheet(page).getByTestId('task-sheet-where-day')).toHaveAttribute('aria-pressed', 'true');
      await page.keyboard.press('Escape');
      await expect(sheet(page)).toHaveCount(0);
      await expect(button).toBeFocused();
    }
  });

  test('Undo removes the new task again: board day, other day, backlog, and "Add another"', async ({ page, mockApi, isMobile }) => {
    mockApi.setLists(LATER, [{ title: 'Errands', color: '#43a047', visible: true, items: [dayItem('Buy milk', LATER)] }]);
    await openBoard(page);
    const undo = () => toast(page).filter({ hasText: 'Added' }).getByRole('button', { name: 'Undo' }).click();

    // the board's day
    await openSheet(page, isMobile);
    await taskField(page).fill('Pay rent');
    await taskField(page).press('Enter');
    await expect(card(page, 'Pay rent')).toBeVisible();
    await expect.poll(() => savedDay(mockApi, DAY), { timeout: 5000 }).toEqual(['Write report', 'Pay rent']);
    await undo();
    await expect(card(page, 'Pay rent')).toHaveCount(0);
    await expect.poll(() => savedDay(mockApi, DAY), { timeout: 5000 }).toEqual(['Write report']);

    // another day
    await openSheet(page, isMobile);
    await taskField(page).fill('Call bank');
    await pickDay(page, 11);
    await taskField(page).press('Enter');
    await expect.poll(() => savedDay(mockApi, LATER)).toEqual(['Buy milk', 'Call bank']);
    await undo();
    await expect.poll(() => savedDay(mockApi, LATER)).toEqual(['Buy milk']);

    // the backlog
    await openSheet(page, isMobile);
    await taskField(page).fill('Someday');
    await sheet(page).getByTestId('task-sheet-where-backlog').click();
    await taskField(page).press('Enter');
    await expect.poll(() => savedBacklog(mockApi).map((i) => i.textString)).toEqual(['Someday']);
    await undo();
    await expect.poll(() => savedBacklog(mockApi).map((i) => i.textString)).toEqual([]);

    // the note in the sheet after "Add another"
    await openSheet(page, isMobile);
    await taskField(page).fill('Oops');
    await sheet(page).getByTestId('task-sheet-add-another').click();
    await expect(card(page, 'Oops')).toBeVisible();
    await sheet(page).getByTestId('task-sheet-undo').click();
    await expect(card(page, 'Oops')).toHaveCount(0);
    await expect(sheet(page).getByTestId('task-sheet-added')).toHaveCount(0);
  });

  test('a blank Task disables both Add buttons and Enter does nothing; closing asks only when something was typed', async ({ page, mockApi, isMobile }) => {
    await openBoard(page);
    await openSheet(page, isMobile);
    const submit = sheet(page).getByTestId('task-sheet-submit');
    const another = sheet(page).getByTestId('task-sheet-add-another');
    await expect(submit).toBeDisabled();
    await expect(another).toBeDisabled();
    await taskField(page).press('Enter');
    await taskField(page).fill('   ');
    await expect(submit).toBeDisabled();
    await taskField(page).press('Enter');
    await expect(sheet(page)).toBeVisible();
    await expect(page.getByTestId('kanban-card')).toHaveCount(1);

    // blank: Escape just closes
    await page.keyboard.press('Escape');
    await expect(sheet(page)).toHaveCount(0);

    // typed: × asks first; Cancel keeps it, Discard closes without saving
    await openSheet(page, isMobile);
    await taskField(page).fill('Half a thought');
    await sheet(page).getByTestId('modal-close').click();
    const confirm = page.getByRole('dialog', { name: 'Discard this task?' });
    await expect(confirm).toBeVisible();
    await confirm.getByRole('button', { name: 'Cancel' }).click();
    await expect(confirm).toHaveCount(0);
    await expect(taskField(page)).toHaveValue('Half a thought');
    await page.keyboard.press('Escape');
    await confirm.getByRole('button', { name: 'Discard' }).click();
    await expect(sheet(page)).toHaveCount(0);
    await expect(page.getByTestId('kanban-card')).toHaveCount(1);
    await page.waitForTimeout(1800); // past the debounced backend save
    expect(savedDay(mockApi, DAY)).toEqual(['Write report']);
  });

  test('the sheet has no axe violations and its controls are at least 44 px on a phone', async ({ page, isMobile }) => {
    await openBoard(page);
    await openSheet(page, isMobile);
    await sheet(page).getByRole('button', { name: 'More details' }).click();
    await page.mouse.move(1, 1);
    await expectNoA11yViolations(page, { name: 'board-add-sheet', exclude: USER_COLOURS });
    if (isMobile) {
      const small = await sheet(page).evaluate((dialog) => [...dialog.querySelectorAll('button, input, textarea')]
        .filter((el) => el.getClientRects().length)
        .map((el) => ({ text: el.textContent.trim() || el.getAttribute('aria-label') || el.className, h: el.getBoundingClientRect().height }))
        .filter((t) => t.h < 43.5));
      expect(small).toEqual([]);
    }
  });
});

test.describe('phone', () => {
  test.skip(({ isMobile }) => !isMobile, 'mobile only');
  test.beforeEach(async ({ mockApi, login }) => {
    mockApi.setLists(DAY, [{ title: 'Work', color: '#e53935', visible: true, items: [dayItem('Write report')] }]);
    await login();
  });

  test('the + button shows on Board and Backlog and opens a sheet docked at the bottom that fits', async ({ page }) => {
    await openBoard(page);
    const fab = page.getByTestId('board-fab');
    await expect(fab).toBeVisible();
    const fabBox = await fab.boundingBox();
    expect(fabBox.width).toBeGreaterThanOrEqual(44);
    expect(fabBox.height).toBeGreaterThanOrEqual(44);

    await fab.tap();
    await expect(sheet(page)).toBeVisible();
    await expect(taskField(page)).toBeFocused();
    const viewport = page.viewportSize();
    const box = await sheet(page).boundingBox();
    expect(Math.round(box.x)).toBe(0);
    expect(Math.round(box.width)).toBe(viewport.width);
    expect(Math.round(box.y + box.height)).toBe(viewport.height);
    await expect(sheet(page).locator('.modal-grab-bar')).toBeVisible();
    await expectFitsMobile(page, { name: 'board-add-sheet', allow: ['.kanban', '.filter-chips'] });
    await sheet(page).getByRole('button', { name: 'More details' }).tap();
    await expect(sheet(page).getByLabel('Description')).toBeVisible();
    await expectFitsMobile(page, { name: 'board-add-sheet-details', allow: ['.kanban', '.filter-chips'] });
    await sheet(page).getByTestId('modal-close').tap();
    await expect(sheet(page)).toHaveCount(0);

    await page.getByTestId('board-view-backlog').tap();
    await expect(page.getByTestId('backlog')).toBeVisible();
    await expect(fab).toBeVisible();
    await fab.tap();
    await expect(sheet(page).getByTestId('task-sheet-where-backlog')).toHaveAttribute('aria-pressed', 'true');
  });

  test("the + button moves up so it never covers a toast's Undo", async ({ page }) => {
    await openBoard(page);
    await page.getByTestId('board-fab').tap();
    await taskField(page).fill('Pay rent');
    await sheet(page).getByTestId('task-sheet-submit').tap();
    const undo = toast(page).getByRole('button', { name: 'Undo' });
    await expect(undo).toBeVisible();
    const fab = page.getByTestId('board-fab');
    await expect.poll(async () => {
      const [a, b] = [await fab.boundingBox(), await toast(page).boundingBox()];
      return a.y + a.height <= b.y;
    }).toBe(true);
    // and comes back down when the toast is gone
    await toast(page).getByRole('button', { name: /close|dismiss/i }).tap();
    await expect(toast(page)).toHaveCount(0);
    await expect.poll(async () => {
      const box = await fab.boundingBox();
      return page.viewportSize().height - (box.y + box.height);
    }).toBeLessThan(30);
  });

  test('the column "+ Add task" works on a phone too', async ({ page }) => {
    await openBoard(page);
    await column(page, 'done').getByTestId('kanban-add-done').tap();
    await expect(sheet(page).getByTestId('task-sheet-status-done')).toHaveAttribute('aria-pressed', 'true');
  });
});

test('logged out: the board day, another day and the backlog all work from localStorage', async ({ page, mockApi, isMobile }) => {
  await openBoard(page);
  await openSheet(page, isMobile);
  await taskField(page).fill('Local one');
  await taskField(page).press('Enter');
  await expect(card(page, 'Local one')).toBeVisible();
  await expect.poll(() => localDay(page, DAY)).toEqual(['Local one']);

  await openSheet(page, isMobile);
  await taskField(page).fill('Local later');
  await pickDay(page, 11);
  await taskField(page).press('Enter');
  await expect.poll(() => localDay(page, LATER)).toEqual(['Local later']);

  await openSheet(page, isMobile);
  await taskField(page).fill('Local backlog');
  await sheet(page).getByTestId('task-sheet-where-backlog').click();
  await taskField(page).press('Enter');
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('backlog')).items.map((i) => i.textString)))
    .toEqual(['Local backlog']);

  await page.reload();
  await expect(card(page, 'Local one')).toBeVisible();
  expect(mockApi.calls('/lists')).toHaveLength(0);
});
