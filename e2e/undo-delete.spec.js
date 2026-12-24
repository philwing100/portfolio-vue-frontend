// T-034: deleting a task, a whole list or a recurring rule shows a toast with Undo.
// Undo puts back exactly what was deleted (ids, metadata, position, stats); letting the toast
// expire, changing day or reloading leaves the delete in place.
const { test, expect } = require('./support/fixtures');
const { expectFitsMobile } = require('./support/mobile-layout');

const TODAY = '2026-12-09';     // a Wednesday
const TOMORROW = '2026-12-10';
const RULES = ['2000-01-01', 'recurring-tasks'];

const item = (text, extra = {}) => ({
  textString: text, scheduledDate: TODAY, scheduledTime: '9:00am', scheduledStartTime: '9:00am',
  scheduledEndTime: '9:30am', taskTimeEstimate: 30, complete: false, color: '#2196f3',
  itemId: `id-${text.toLowerCase().replace(/\W+/g, '-')}`, createdAt: '2026-12-01T10:00:00.000Z', ...extra,
});
const A = item('Answer email', { scheduledStartTime: '8:00am', scheduledTime: '8:00am', scheduledEndTime: '8:30am' });
const B = item('Book dentist', {
  scheduledStartTime: '10:00am', scheduledTime: '10:00am', scheduledEndTime: '11:00am', taskTimeEstimate: 60,
  description: 'Call before noon', attempts: 2, source: 'backlog',
  history: [{ date: '2026-12-07', outcome: 'missed' }, { date: '2026-12-08', outcome: 'moved' }],
});
const C = item('Clean desk', { scheduledStartTime: '2:00pm', scheduledTime: '2:00pm', scheduledEndTime: '2:30pm' });
const dailyList = (items) => ({ title: 'Daily List', color: '#2196f3', visible: true, items });

const saves = (mockApi, date) => mockApi.requests
  .filter((r) => r.body?.action === 'createList')
  .map((r) => JSON.parse(r.body.data))
  .filter((d) => d.parent_page === 'dashboard' && d.date === date);
const lastSave = (mockApi, date) => saves(mockApi, date).slice(-1)[0];
const lastSavedTexts = (mockApi, date) => {
  const s = lastSave(mockApi, date);
  return s ? s.lists.map((l) => l.items.map((i) => i.textString)) : null;
};

const rows = (page) => page.locator('.ListItem li .item-text');
const row = (page, text) => page.locator('.ListItem li').filter({ hasText: text });
const toast = (page) => page.getByTestId('toast');

/** Dashboard day view for TODAY with a running clock (lodash debounce needs time to pass). */
async function openDashboard(page) {
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('__e2e_view')) {
      localStorage.setItem('dashboard:calendarView', 'day');
      sessionStorage.setItem('__e2e_view', '1');
    }
  });
  await page.clock.install({ time: new Date(`${TODAY}T08:00:00`) });
  await page.goto('/');
  await expect(page.locator('.ListContainer')).toBeVisible();
}

/** Open a task's editor and press its trash button. */
async function deleteTask(page, text) {
  await row(page, text).locator('.item-text').click();
  await row(page, text).locator('.delete-btn').click();
  await expect(row(page, text)).toHaveCount(0);
}

test.describe('logged in', () => {
  test.beforeEach(async ({ login }) => { await login(); });

  test('delete a task, press Undo: it is back in place with all its data, and saved', async ({ page, mockApi }) => {
    mockApi.setLists(TODAY, [dailyList([A, B, C])]);
    await openDashboard(page);
    await expect(rows(page)).toHaveText([A.textString, B.textString, C.textString]);

    await deleteTask(page, B.textString);
    await expect(toast(page)).toHaveCount(1);
    await expect(toast(page).getByTestId('toast-message')).toHaveText('Task deleted');
    await expect(page.getByTestId('toast-host')).toHaveAttribute('role', 'status');
    await expect(page.getByTestId('toast-host')).toHaveAttribute('aria-live', 'polite');
    await expect.poll(() => lastSavedTexts(mockApi, TODAY), { timeout: 6000 }).toEqual([[A.textString, C.textString]]);

    await toast(page).getByRole('button', { name: 'Undo' }).click();
    await expect(toast(page)).toHaveCount(0);
    await expect(rows(page)).toHaveText([A.textString, B.textString, C.textString]);
    await expect(row(page, B.textString).getByTestId('item-has-description')).toBeVisible();
    await expect(row(page, B.textString).getByTestId('item-attempts')).toHaveText('↻2');

    // the last /lists save has it back, same position, same id, times and metadata
    await expect.poll(() => lastSavedTexts(mockApi, TODAY), { timeout: 6000 }).toEqual([[A.textString, B.textString, C.textString]]);
    const restored = lastSave(mockApi, TODAY).lists[0].items[1];
    expect(restored).toMatchObject(B);
    expect(restored.scheduledStartTime).toBe('10:00am');
    expect(restored.scheduledEndTime).toBe('11:00am');

    // and it survives a reload
    await page.reload();
    await expect(rows(page)).toHaveText([A.textString, B.textString, C.textString]);
  });

  test('delete a task and let the toast expire: the delete stands and is saved; no undo after a reload', async ({ page, mockApi }) => {
    mockApi.setLists(TODAY, [dailyList([A, B, C])]);
    await openDashboard(page);
    await deleteTask(page, A.textString);
    await expect(toast(page)).toHaveCount(1);

    await page.clock.runFor(5000);
    await expect(toast(page)).toHaveCount(1); // 6 s by default
    await page.clock.runFor(1500);
    await expect(toast(page)).toHaveCount(0);
    await expect(rows(page)).toHaveText([B.textString, C.textString]);
    await expect.poll(() => lastSavedTexts(mockApi, TODAY), { timeout: 6000 }).toEqual([[B.textString, C.textString]]);

    await page.reload();
    await expect(rows(page)).toHaveText([B.textString, C.textString]);
    await expect(toast(page)).toHaveCount(0);
  });

  test('deleting the only task restores it without the blank row the list got meanwhile', async ({ page, mockApi }) => {
    mockApi.setLists(TODAY, [dailyList([B])]);
    await openDashboard(page);
    await deleteTask(page, B.textString);
    await expect(rows(page)).toHaveCount(1); // an empty row to type in
    await toast(page).getByRole('button', { name: 'Undo' }).click();
    await expect(rows(page)).toHaveText([B.textString]);
    await expect.poll(() => lastSavedTexts(mockApi, TODAY), { timeout: 6000 }).toEqual([[B.textString]]);
  });

  test('remove a list with 3 tasks, press Undo: the list, its tasks and colour are back and shown', async ({ page, mockApi }) => {
    const errands = { title: 'Errands', color: '#e53935', visible: false, items: [
      item('Post office', { color: '#e53935' }), item('Pharmacy', { color: '#e53935', description: 'Prescription' }),
      item('Groceries', { color: '#e53935' }),
    ] };
    mockApi.setLists(TODAY, [dailyList([A]), errands, { title: 'Work', color: '#43a047', visible: false, items: [item('Standup')] }]);
    await openDashboard(page);
    await expect(rows(page)).toHaveText([A.textString]);

    await page.locator('.list-dropdown').click();
    await page.locator('.list-dropdown-item').filter({ hasText: 'Errands' }).locator('.remove-list-btn-dropdown').click();
    await expect(page.locator('.list-dropdown-item').filter({ hasText: 'Errands' })).toHaveCount(0);
    await expect(toast(page).getByTestId('toast-message')).toHaveText('List "Errands" deleted (3 tasks)');
    await expect.poll(() => lastSave(mockApi, TODAY)?.lists.map((l) => l.title), { timeout: 6000 }).toEqual(['Daily List', 'Work']);

    await toast(page).getByRole('button', { name: 'Undo' }).click();
    await expect(toast(page)).toHaveCount(0);
    await expect(page.locator('.current-list-title')).toHaveText('Errands'); // the visible list again
    await expect(rows(page)).toHaveText(['Post office', 'Pharmacy', 'Groceries']);

    await expect.poll(() => lastSave(mockApi, TODAY)?.lists.map((l) => l.title), { timeout: 6000 }).toEqual(['Daily List', 'Errands', 'Work']);
    const saved = lastSave(mockApi, TODAY).lists[1];
    expect(saved).toMatchObject({ title: 'Errands', color: '#e53935', visible: true });
    expect(saved.items).toHaveLength(3);
    saved.items.forEach((it, i) => expect(it).toMatchObject(errands.items[i]));
  });

  test('delete a task, change day: Undo is no longer offered and neither day gets it back', async ({ page, mockApi }) => {
    mockApi.setLists(TODAY, [dailyList([A, B])]);
    mockApi.setLists(TOMORROW, [dailyList([item('Tomorrow task', { scheduledDate: TOMORROW })])]);
    await openDashboard(page);
    await deleteTask(page, B.textString);
    await expect(toast(page)).toHaveCount(1);

    await page.locator('#nextDay').click();
    await expect(rows(page)).toHaveText(['Tomorrow task']);
    await expect(toast(page)).toHaveCount(0);
    await page.keyboard.press('Control+z'); // no toast, nothing to undo
    await page.clock.runFor(2500);
    await expect(rows(page)).toHaveText(['Tomorrow task']);
    expect((lastSavedTexts(mockApi, TOMORROW) || [['Tomorrow task']]).flat()).toEqual(['Tomorrow task']);

    await page.locator('#previousDay').click();
    await expect(rows(page)).toHaveText([A.textString]);
    await expect.poll(() => lastSavedTexts(mockApi, TODAY), { timeout: 6000 }).toEqual([[A.textString]]);
  });

  test('keyboard: Tab reaches Undo and Enter runs it; Escape dismisses; Ctrl+Z undoes outside text fields', async ({ page, mockApi }) => {
    mockApi.setLists(TODAY, [dailyList([A, B, C])]);
    await openDashboard(page);

    await deleteTask(page, C.textString);
    const undo = toast(page).getByRole('button', { name: 'Undo' });
    await page.getByRole('button', { name: 'Add Task' }).focus();
    for (let i = 0; i < 25 && !(await undo.evaluate((el) => el === document.activeElement)); i += 1) {
      await page.keyboard.press('Tab');
    }
    await expect(undo).toBeFocused();
    await page.clock.runFor(10_000); // focused: the timer is paused
    await expect(toast(page)).toHaveCount(1);
    await page.keyboard.press('Enter');
    await expect(toast(page)).toHaveCount(0);
    await expect(rows(page)).toHaveText([A.textString, B.textString, C.textString]);

    await deleteTask(page, A.textString);
    await expect(toast(page)).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(toast(page)).toHaveCount(0);
    await expect(rows(page)).toHaveText([B.textString, C.textString]);

    // Ctrl+Z inside a task's text is left to the text; elsewhere it undoes the delete
    await deleteTask(page, B.textString);
    await expect(page.locator('.item-text:focus')).toHaveCount(1); // focus went to a task's text
    await page.keyboard.press('Control+z');
    await expect(toast(page)).toHaveCount(1);
    await page.evaluate(() => document.activeElement && document.activeElement.blur());
    await page.keyboard.press('Control+z');
    await expect(toast(page)).toHaveCount(0);
    await expect(rows(page)).toHaveText([B.textString, C.textString]);
  });

  test('delete a recurring rule, press Undo: same id, fields, position and stats; no second instance', async ({ page, mockApi }) => {
    const gym = {
      id: 'rule-gym', text: 'Gym', listTitle: 'Daily List', color: '#8e24aa', startTime: '7:00am',
      durationMinutes: 45, startDate: '2026-12-01', endDate: null, type: 'daily', days: 0,
      intervalDays: 1, dayOfMonth: 1, active: true, createdAt: '2026-12-01T09:00:00.000Z', updatedAt: '2026-12-01T09:00:00.000Z',
    };
    const read = { ...gym, id: 'rule-read', text: 'Read', startTime: '9:00pm' };
    const stats = {
      'rule-gym': { completedCount: 4, missedCount: 1, lastCompletedDate: '2026-12-08', currentStreak: 2,
        outcomes: { '2026-12-05': 'completed', '2026-12-06': 'missed', '2026-12-07': 'completed', '2026-12-08': 'completed' } },
    };
    const ledger = { 'rule-gym': [TODAY], 'rule-read': [TODAY] };
    mockApi.setLists(RULES[0], [{ title: '__recurring_rules__', visible: false, color: '#000000', items: [gym, read], ledger, stats }], RULES[1]);
    const instance = item('Gym', { itemId: 'gym-today', recurringTaskId: 'rule-gym', recurringDate: TODAY, recurringTask: true, scheduledStartTime: '7:00am' });
    const readInstance = item('Read', { itemId: 'read-today', recurringTaskId: 'rule-read', recurringDate: TODAY, recurringTask: true });
    mockApi.setLists(TODAY, [dailyList([instance, readInstance])]);
    const savedRules = () => (mockApi.getLists(...RULES) || [])[0];

    await page.clock.install({ time: new Date(`${TODAY}T08:00:00`) });
    await page.goto('/settings');
    const gymRow = page.locator('[data-testid="rt-rule"][data-rule-text="Gym"]');
    await expect(gymRow.getByTestId('rt-rule-stats')).not.toBeEmpty();
    const statsText = await gymRow.getByTestId('rt-rule-stats').textContent();

    await gymRow.getByTestId('rt-delete').click();
    await expect(gymRow).toHaveCount(0);
    await expect(toast(page).getByTestId('toast-message')).toHaveText('Recurring task deleted');
    await expect.poll(() => savedRules().items.map((r) => r.id)).toEqual(['rule-read']);

    await toast(page).getByRole('button', { name: 'Undo' }).click();
    await expect(toast(page)).toHaveCount(0);
    await expect(page.getByTestId('rt-rule')).toHaveCount(2);
    expect(await page.getByTestId('rt-rule').evaluateAll((els) => els.map((e) => e.dataset.ruleText))).toEqual(['Gym', 'Read']);
    await expect(gymRow.getByTestId('rt-rule-stats')).toHaveText(statsText);
    await expect.poll(() => savedRules().items.map((r) => r.id)).toEqual(['rule-gym', 'rule-read']);
    expect(savedRules().items[0]).toEqual(gym);
    expect(savedRules().stats['rule-gym']).toEqual(stats['rule-gym']);
    expect(savedRules().ledger).toEqual(ledger);

    // opening the day doesn't add a second Gym
    await page.goto('/');
    await expect(page.locator('.ListContainer')).toBeVisible();
    await expect(rows(page)).toHaveText(['Gym', 'Read']);
    await page.clock.runFor(2500);
    await expect(rows(page)).toHaveText(['Gym', 'Read']);
    const items = (mockApi.getLists(TODAY) || []).flatMap((l) => l.items);
    expect(items.filter((i) => i.recurringTaskId === 'rule-gym')).toHaveLength(1);
  });

  test('leaving Settings before Undo: the rule stays deleted', async ({ page, mockApi }) => {
    const gym = { id: 'rule-gym', text: 'Gym', listTitle: 'Daily List', color: '#8e24aa', startTime: '7:00am',
      durationMinutes: 30, startDate: '2026-12-01', endDate: null, type: 'daily', days: 0, intervalDays: 1, dayOfMonth: 1, active: true };
    mockApi.setLists(RULES[0], [{ title: '__recurring_rules__', visible: false, color: '#000000', items: [gym], ledger: {} }], RULES[1]);
    await page.clock.install({ time: new Date(`${TODAY}T08:00:00`) });
    await page.goto('/settings');
    await page.locator('[data-testid="rt-rule"][data-rule-text="Gym"]').getByTestId('rt-delete').click();
    await expect(toast(page)).toHaveCount(1);
    // in-app navigation (a reload would drop the toast anyway)
    const go = (path) => page.evaluate((p) => document.querySelector('#app').__vue_app__.config.globalProperties.$router.push(p), path);
    await go('/Stats');
    await expect(toast(page)).toHaveCount(0);
    await page.keyboard.press('Control+z');
    await go('/settings');
    await expect(page.getByTestId('rt-new')).toBeVisible();
    await page.clock.runFor(1000);
    await expect(page.getByTestId('rt-rule')).toHaveCount(0);
    expect((mockApi.getLists(...RULES) || [])[0].items).toEqual([]);
  });
});

test('logged out: delete and Undo work from this device\'s copy', async ({ page }) => {
  await page.addInitScript(({ day, lists }) => {
    if (!sessionStorage.getItem('__e2e_seed')) {
      localStorage.setItem(`dashboard-list-object:${day}`, JSON.stringify({ parent_page: 'dashboard', date: day, lists, timestamp: '2026-12-09T07:00:00.000Z' }));
      sessionStorage.setItem('__e2e_seed', '1');
    }
  }, { day: TODAY, lists: [dailyList([A, B, C])] });
  await openDashboard(page);
  await expect(rows(page)).toHaveText([A.textString, B.textString, C.textString]);
  await deleteTask(page, B.textString);
  await toast(page).getByRole('button', { name: 'Undo' }).click();
  await expect(rows(page)).toHaveText([A.textString, B.textString, C.textString]);
  await expect.poll(() => page.evaluate((d) => JSON.parse(localStorage.getItem(`dashboard-list-object:${d}`)).lists[0].items.map((i) => i.itemId), TODAY))
    .toEqual([A.itemId, B.itemId, C.itemId]);
});

test.describe('mobile', () => {
  test.skip(({ isMobile }) => !isMobile, 'mobile only');

  test('the toast fits a phone, sits above the bottom edge and lets taps through around it', async ({ page, mockApi, login }) => {
    await login();
    mockApi.setLists(TODAY, [dailyList([A, B, C])]);
    await openDashboard(page);
    await deleteTask(page, B.textString);
    await expect(toast(page)).toBeVisible();
    // the list's own small controls are not part of this ticket; the toast must fit with no exemption
    await expectFitsMobile(page, { name: 'dashboard-undo-toast', allowSmallTargets: ['.template-container'], allowSmallText: ['.template-container'] });

    const box = await toast(page).boundingBox();
    const viewport = page.viewportSize();
    expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
    await expect(page.getByTestId('toast-host')).toHaveCSS('pointer-events', 'none');
    await expect(toast(page)).toHaveCSS('pointer-events', 'auto');

    await toast(page).getByRole('button', { name: 'Undo' }).tap();
    await expect(rows(page)).toHaveText([A.textString, B.textString, C.textString]);
  });
});
