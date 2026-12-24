// T-012: task metadata - description, ids/timestamps, attempts, history, recurring stats.
const { test, expect } = require('./support/fixtures');

const TODAY = '2026-12-09';     // a Wednesday
const YESTERDAY = '2026-12-08';
const TWO_AGO = '2026-12-07';
const BACKLOG = ['2000-01-01', 'backlog'];
const RULES = ['2000-01-01', 'recurring-tasks'];
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const item = (text, date, extra = {}) => ({
  textString: text, scheduledDate: date, scheduledTime: '9:00am', scheduledStartTime: '9:00am',
  scheduledEndTime: '9:30am', taskTimeEstimate: 30, complete: false, ...extra,
});
const rule = (over) => ({
  id: 'rule-gym', text: 'Gym', listTitle: 'Daily List', color: '#8e24aa', startTime: '7:00am',
  durationMinutes: 30, startDate: '2026-12-01', endDate: null, type: 'daily', days: 0,
  intervalDays: 1, dayOfMonth: 1, active: true, ...over,
});
const instance = (date, extra = {}) => item('Gym', date, {
  itemId: `gym-${date}`, recurringTaskId: 'rule-gym', recurringDate: date, recurringTask: true, ...extra,
});

const dayItems = (mockApi, date) => (mockApi.getLists(date) || []).flatMap((l) => l.items || []);
const saved = (mockApi, date, text) => dayItems(mockApi, date).find((i) => i.textString === text);
const savedBacklog = (mockApi) => ((mockApi.getLists(...BACKLOG) || [])[0]?.items || []);
const savedStats = (mockApi) => ((mockApi.getLists(...RULES) || [])[0]?.stats || {});

const listRow = (page, text) => page.locator('.ListItem li').filter({ hasText: text });
const card = (page, text) => page.locator(`[data-testid="kanban-card"][data-text="${text}"]`);
const backlogRow = (page, text) => page.locator(`[data-testid="backlog-item"][data-text="${text}"]`);

/** Open `path` with "today" = TODAY and a running clock (lodash debounce needs time to pass). */
async function open(page, path = '/', { boardView = 'board' } = {}) {
  await page.addInitScript((v) => {
    if (!sessionStorage.getItem('__e2e_view')) {
      localStorage.setItem('dashboard:calendarView', 'day');
      localStorage.setItem('board:view', v);
      sessionStorage.setItem('__e2e_view', '1');
    }
  }, boardView);
  await page.clock.install({ time: new Date(`${TODAY}T08:00:00`) });
  await page.goto(path);
}

/** Dashboard (list view on phones) for TODAY, then `back` days back with "<<". */
async function openDashboard(page, back = 0) {
  await open(page, '/');
  await expect(page.locator('.ListContainer')).toBeVisible();
  for (let i = 0; i < back; i += 1) await page.locator('#previousDay').click();
}

test.describe('logged in', () => {
  test.beforeEach(async ({ login }) => { await login(); });

  test('old items load and keep their data; they get createdAt on the next save, not an extra save', async ({ page, mockApi }) => {
    const old = item('Saved before T-012', TODAY, { itemId: 'old-1', color: '#e53935' });
    const noId = item('Saved before T-010', YESTERDAY, { color: '#e53935' });
    mockApi.setLists(TODAY, [{ title: 'Daily List', color: '#2196f3', visible: true, items: [old] }]);
    mockApi.setLists(YESTERDAY, [{ title: 'Daily List', color: '#2196f3', visible: true, items: [noId] }]);
    const saves = (date) => mockApi.requests.filter((r) => r.body?.action === 'createList' && JSON.parse(r.body.data).date === date);
    await openDashboard(page);
    await expect(listRow(page, 'Saved before T-012')).toBeVisible();
    await page.waitForTimeout(2200); // longer than the debounced backend save
    expect(saves(TODAY)).toHaveLength(0); // viewing an old day doesn't rewrite it

    await listRow(page, 'Saved before T-012').locator('.item-text').click();
    await page.keyboard.press('End');
    await page.keyboard.type('!');
    await expect.poll(() => saved(mockApi, TODAY, 'Saved before T-012!')?.createdAt, { timeout: 6000 }).toMatch(ISO);
    const s = saved(mockApi, TODAY, 'Saved before T-012!');
    expect(s).toMatchObject({ ...old, textString: 'Saved before T-012!' });
    expect(s).not.toHaveProperty('attempts');
    expect(s).not.toHaveProperty('completedAt');

    // an item without an id is saved right away with one (T-010) and so gets createdAt too
    await page.locator('#previousDay').click();
    await expect.poll(() => saved(mockApi, YESTERDAY, 'Saved before T-010')?.createdAt, { timeout: 6000 }).toMatch(ISO);
    expect(saved(mockApi, YESTERDAY, 'Saved before T-010')).toMatchObject({ ...noId, itemId: expect.stringMatching(UUID) });
  });

  test('new items get an id, createdAt and source; a description is edited in the item editor and survives a reload', async ({ page, mockApi }) => {
    mockApi.setLists(TODAY, [{ title: 'Daily List', color: '#2196f3', visible: true, items: [item('Write report', TODAY)] }]);
    await openDashboard(page);
    await page.getByRole('button', { name: 'Add Task' }).click(); // T-050: focuses the quick-add field
    await page.keyboard.type('Plan sprint');
    await page.keyboard.press('Enter');
    await expect.poll(() => saved(mockApi, TODAY, 'Plan sprint'), { timeout: 6000 }).toBeTruthy();
    const created = saved(mockApi, TODAY, 'Plan sprint');
    expect(created.itemId).toMatch(UUID);
    expect(created.createdAt).toMatch(ISO);
    expect(created.source).toBe('manual');

    await listRow(page, 'Write report').locator('.item-text').click();
    const desc = page.getByTestId('item-description');
    await desc.fill('Sections:\n- intro\n- results');
    await expect.poll(() => saved(mockApi, TODAY, 'Write report')?.description, { timeout: 6000 }).toBe('Sections:\n- intro\n- results');
    expect(saved(mockApi, TODAY, 'Write report').updatedAt).toMatch(ISO);
    await expect(listRow(page, 'Write report').getByTestId('item-has-description')).toBeVisible();
    await expect(page.getByTestId('item-meta')).toContainText('Created');

    await page.reload();
    await listRow(page, 'Write report').locator('.item-text').click();
    await expect(page.getByTestId('item-description')).toHaveValue('Sections:\n- intro\n- results');

    // clearing it removes the field
    await page.getByTestId('item-description').fill('   ');
    await expect.poll(() => 'description' in (saved(mockApi, TODAY, 'Write report') || {}), { timeout: 6000 }).toBe(false);
  });

  test('completing sets completedAt and a history entry; un-completing clears them', async ({ page, mockApi }) => {
    mockApi.setLists(TODAY, [{ title: 'Daily List', color: '#2196f3', visible: true, items: [item('Gym bag', TODAY, { itemId: 'bag' })] }]);
    await openDashboard(page);
    const row = listRow(page, 'Gym bag');
    await row.locator('.item-container > *').first().click();
    await expect.poll(() => saved(mockApi, TODAY, 'Gym bag')?.completedAt, { timeout: 6000 }).toMatch(ISO);
    expect(saved(mockApi, TODAY, 'Gym bag')).toMatchObject({ complete: true, history: [{ date: TODAY, outcome: 'completed' }] });

    await listRow(page, 'Gym bag').locator('.item-container > *').first().click();
    await expect.poll(() => saved(mockApi, TODAY, 'Gym bag')?.complete, { timeout: 6000 }).toBe(false);
    const s = saved(mockApi, TODAY, 'Gym bag');
    expect(s).not.toHaveProperty('completedAt');
    expect(s.history).toEqual([]);
  });

  test('a past day\'s unfinished tasks move to today with one attempt each; done tasks and recurring instances stay', async ({ page, mockApi }) => {
    mockApi.setLists(YESTERDAY, [
      { title: 'Work', color: '#e53935', visible: true, items: [
        item('Write report', YESTERDAY, { itemId: 'wr', description: 'keep me', createdAt: '2026-12-01T09:00:00.000Z', status: 'in-progress' }),
        item('Shipped', YESTERDAY, { itemId: 'sh', complete: true }),
        item('', YESTERDAY, { itemId: 'blank' }),
      ] },
      { title: 'Home', color: '#43a047', visible: false, items: [item('Laundry', YESTERDAY, { itemId: 'la', attempts: 1, history: [{ date: '2026-12-05', outcome: 'missed' }] })] },
    ]);
    mockApi.setLists(TODAY, [{ title: 'Work', color: '#e53935', visible: true, items: [item('Standup', TODAY, { itemId: 'su' })] }]);
    await openDashboard(page, 1);
    await expect(page.getByTestId('rollover-bar')).toContainText('2 unfinished tasks');
    await page.getByTestId('rollover-button').click();
    await expect(page.getByTestId('rollover-bar')).toHaveCount(0);

    await expect.poll(() => dayItems(mockApi, TODAY).map((i) => i.textString).sort(), { timeout: 6000 })
      .toEqual(['Laundry', 'Standup', 'Write report']);
    const today = mockApi.getLists(TODAY);
    expect(today.map((l) => l.title)).toEqual(['Work', 'Home']); // same list titles
    expect(saved(mockApi, TODAY, 'Write report')).toMatchObject({
      itemId: 'wr', description: 'keep me', createdAt: '2026-12-01T09:00:00.000Z', attempts: 1, scheduledDate: TODAY,
      status: 'in-progress', history: [{ date: YESTERDAY, outcome: 'missed' }],
    });
    expect(saved(mockApi, TODAY, 'Laundry')).toMatchObject({
      itemId: 'la', attempts: 2, history: [{ date: '2026-12-05', outcome: 'missed' }, { date: YESTERDAY, outcome: 'missed' }],
    });
    await expect.poll(() => dayItems(mockApi, YESTERDAY).map((i) => i.itemId), { timeout: 6000 }).toEqual(['sh', 'blank']);

    // today isn't a past day: no roll-over offered there
    await page.locator('#nextDay').click();
    await expect(listRow(page, 'Write report')).toBeVisible();
    await expect(listRow(page, 'Write report').getByTestId('item-attempts')).toHaveText('↻1');
    await expect(page.getByTestId('rollover-bar')).toHaveCount(0);
  });

  test('if today can\'t be loaded, roll-over changes nothing and says so', async ({ page, mockApi }) => {
    mockApi.setLists(YESTERDAY, [{ title: 'Work', color: '#e53935', visible: true, items: [item('Write report', YESTERDAY, { itemId: 'wr' })] }]);
    await openDashboard(page, 1);
    await expect(page.getByTestId('rollover-bar')).toBeVisible();
    mockApi.on('POST', '/lists', (route, body) => {
      if (body?.action === 'getList' && body.params?.date === TODAY) return route.abort('failed');
      return route.fallback();
    });
    await page.getByTestId('rollover-button').click();
    await expect(page.getByTestId('day-action-error')).toContainText("Couldn't move the tasks to today");
    await expect(listRow(page, 'Write report')).toBeVisible();
    await page.waitForTimeout(2000);
    expect(dayItems(mockApi, YESTERDAY).map((i) => i.itemId)).toEqual(['wr']);
    expect(mockApi.getLists(TODAY)).toBeUndefined();
  });

  test('"Backlog" in the item editor keeps the id, description, attempts and history; a past day counts an attempt', async ({ page, mockApi }) => {
    mockApi.setLists(YESTERDAY, [{ title: 'Work', color: '#e53935', visible: true, items: [
      item('Old task', YESTERDAY, { itemId: 'ot', description: 'notes', attempts: 1, createdAt: '2026-12-01T09:00:00.000Z', source: 'manual' }),
      item('Other', YESTERDAY, { itemId: 'oo' }),
    ] }]);
    mockApi.setLists(...BACKLOG.slice(0, 1), [{ title: 'Backlog', visible: false, color: '#000000', items: [
      { id: 'b0', textString: 'Already there', createdAt: '2026-12-02T00:00:00.000Z' },
    ] }], BACKLOG[1]);
    await openDashboard(page, 1);
    await listRow(page, 'Old task').locator('.item-text').click();
    await page.getByTestId('item-to-backlog').click();
    await expect(listRow(page, 'Old task')).toHaveCount(0);

    await expect.poll(() => savedBacklog(mockApi).map((i) => i.id), { timeout: 6000 }).toEqual(['b0', 'ot']);
    expect(savedBacklog(mockApi)[1]).toMatchObject({
      id: 'ot', textString: 'Old task', description: 'notes', attempts: 2, createdAt: '2026-12-01T09:00:00.000Z',
      source: 'manual', history: [{ date: YESTERDAY, outcome: 'missed' }],
    });
    expect(savedBacklog(mockApi)[1]).not.toHaveProperty('scheduledStartTime');
    await expect.poll(() => dayItems(mockApi, YESTERDAY).map((i) => i.itemId), { timeout: 6000 }).toEqual(['oo']);

    // ...and back onto today from the backlog: same id, metadata kept, no extra attempt
    await page.goto('/board');
    await page.getByTestId('board-view-backlog').click();
    await expect(backlogRow(page, 'Old task').getByTestId('backlog-attempts')).toHaveText('↻2');
    await expect(backlogRow(page, 'Old task').getByTestId('backlog-description-preview')).toHaveText('notes');
    await backlogRow(page, 'Old task').getByTestId('backlog-today').click();
    await expect.poll(() => saved(mockApi, TODAY, 'Old task'), { timeout: 6000 }).toBeTruthy();
    expect(saved(mockApi, TODAY, 'Old task')).toMatchObject({
      itemId: 'ot', backlogId: 'ot', description: 'notes', attempts: 2, source: 'manual', scheduledDate: TODAY,
      createdAt: '2026-12-01T09:00:00.000Z', history: [{ date: YESTERDAY, outcome: 'missed' }],
    });
  });

  test('board cards are keyed by id and show the description and attempts; "Backlog" on a card moves it', async ({ page, mockApi }) => {
    mockApi.setLists(TODAY, [{ title: 'Work', color: '#e53935', visible: true, items: [
      item('Write report', TODAY, { itemId: 'wr', description: 'Line one\nLine two', attempts: 2 }),
      item('Fix bug', TODAY, { itemId: 'fb' }),
      item('Legacy', TODAY), // no id yet: gets one on load
    ] }]);
    await open(page, '/board');
    await expect(card(page, 'Write report')).toHaveAttribute('data-key', 'wr');
    await expect(card(page, 'Write report').getByTestId('kanban-card-description')).toHaveText('Line one\nLine two');
    await expect(card(page, 'Write report').getByTestId('kanban-card-attempts')).toHaveText('↻2');
    await expect(card(page, 'Fix bug').getByTestId('kanban-card-description')).toHaveCount(0);
    await expect(card(page, 'Legacy')).toHaveAttribute('data-key', UUID);

    // moving to Done sets completedAt; the card keeps its key
    await card(page, 'Fix bug').getByTestId('kanban-move-right').click();
    await card(page, 'Fix bug').getByTestId('kanban-move-right').click();
    await expect(page.getByTestId('kanban-column-done').locator('[data-key="fb"]')).toBeVisible();
    await expect.poll(() => saved(mockApi, TODAY, 'Fix bug')?.completedAt, { timeout: 6000 }).toMatch(ISO);
    await card(page, 'Fix bug').getByTestId('kanban-move-left').click();
    await expect.poll(() => saved(mockApi, TODAY, 'Fix bug')?.complete, { timeout: 6000 }).toBe(false);
    expect(saved(mockApi, TODAY, 'Fix bug')).not.toHaveProperty('completedAt');

    // today is not a past day: moving to the backlog doesn't count an attempt
    await card(page, 'Write report').getByRole('button', { name: "Actions for 'Write report'" }).click(); // card menu (T-057)
    await card(page, 'Write report').getByTestId('kanban-menu-backlog').click();
    await expect(page.getByTestId('board-notice')).toContainText("Moved 'Write report' to the backlog");
    await expect(card(page, 'Write report')).toHaveCount(0);
    await expect.poll(() => savedBacklog(mockApi).map((i) => i.id), { timeout: 6000 }).toEqual(['wr']);
    expect(savedBacklog(mockApi)[0]).toMatchObject({ attempts: 2, description: 'Line one\nLine two', history: [{ date: TODAY, outcome: 'moved' }] });
    await page.getByTestId('board-view-backlog').click();
    await expect(backlogRow(page, 'Write report')).toBeVisible();
  });

  test('backlog rows expand to edit a description, which goes along to the day', async ({ page, mockApi }) => {
    mockApi.setLists(...BACKLOG.slice(0, 1), [{ title: 'Backlog', visible: false, color: '#000000', items: [
      { id: 'b1', textString: 'Plan trip', createdAt: '2026-12-02T00:00:00.000Z' },
    ] }], BACKLOG[1]);
    await open(page, '/board', { boardView: 'backlog' });
    const row = backlogRow(page, 'Plan trip');
    await row.getByTestId('backlog-expand').click();
    await expect(row.getByTestId('backlog-meta')).toContainText('Added');
    await row.getByTestId('backlog-description').fill('Book flights\nHotel near the station');
    await row.getByTestId('backlog-expand').click(); // "Done"
    await expect(row.getByTestId('backlog-description-preview')).toHaveText('Book flights\nHotel near the station');
    await expect.poll(() => savedBacklog(mockApi)[0]?.description, { timeout: 6000 }).toBe('Book flights\nHotel near the station');

    await page.reload();
    await expect(backlogRow(page, 'Plan trip').getByTestId('backlog-description-preview')).toHaveText('Book flights\nHotel near the station');

    // a new backlog task is tagged as coming from the backlog
    await page.getByTestId('backlog-input').fill('Read book');
    await page.getByTestId('backlog-input').press('Enter');
    await expect.poll(() => savedBacklog(mockApi).find((i) => i.textString === 'Read book')?.source, { timeout: 6000 }).toBe('backlog');

    await backlogRow(page, 'Plan trip').getByTestId('backlog-today').click();
    await expect.poll(() => saved(mockApi, TODAY, 'Plan trip')?.description, { timeout: 6000 }).toBe('Book flights\nHotel near the station');
    expect(saved(mockApi, TODAY, 'Plan trip')).toMatchObject({ itemId: 'b1', source: 'backlog', createdAt: '2026-12-02T00:00:00.000Z' });
    await page.getByTestId('board-view-board').click();
    await expect(card(page, 'Plan trip').getByTestId('kanban-card-description')).toContainText('Book flights');
  });

  test('recurring rule stats count completed and missed instances and are shown in Settings', async ({ page, mockApi }) => {
    mockApi.setLists(...RULES.slice(0, 1), [{
      title: '__recurring_rules__', visible: false, color: '#000000', items: [rule({})],
      ledger: { 'rule-gym': [TWO_AGO, YESTERDAY, TODAY] },
    }], RULES[1]);
    mockApi.setLists(TWO_AGO, [{ title: 'Daily List', color: '#2196f3', visible: true, items: [instance(TWO_AGO, { complete: true })] }]);
    mockApi.setLists(YESTERDAY, [{ title: 'Daily List', color: '#2196f3', visible: true, items: [instance(YESTERDAY)] }]);
    mockApi.setLists(TODAY, [{ title: 'Daily List', color: '#2196f3', visible: true, items: [instance(TODAY)] }]);

    // today's open instance has no outcome yet
    await openDashboard(page);
    await expect(listRow(page, 'Gym')).toBeVisible();
    // opening yesterday finds its instance unfinished: one miss
    await page.locator('#previousDay').click();
    await expect.poll(() => savedStats(mockApi)['rule-gym']?.missedCount, { timeout: 6000 }).toBe(1);
    // the day before was completed; reopening yesterday doesn't count it twice
    await page.locator('#previousDay').click();
    await expect.poll(() => savedStats(mockApi)['rule-gym']?.completedCount, { timeout: 6000 }).toBe(1);
    // back to today: a fresh load, so the click can't land on the previous day's row
    // while ">>" is still switching days (that made this test flaky under load)
    await page.goto('/');
    await expect(page.locator('.ListContainer')).toBeVisible();
    // completing today's instance
    await listRow(page, 'Gym').locator('.item-container > *').first().click();
    await expect.poll(() => savedStats(mockApi)['rule-gym']?.completedCount, { timeout: 6000 }).toBe(2);
    expect(savedStats(mockApi)['rule-gym']).toMatchObject({
      completedCount: 2, missedCount: 1, lastCompletedDate: TODAY, currentStreak: 1,
      outcomes: { [TWO_AGO]: 'completed', [YESTERDAY]: 'missed', [TODAY]: 'completed' },
    });
    // rules and ledger are untouched by stats saves
    const stored = mockApi.getLists(...RULES)[0];
    expect(stored.items).toEqual([rule({})]);
    expect(stored.ledger['rule-gym']).toEqual([TWO_AGO, YESTERDAY, TODAY]);

    await page.goto('/settings');
    await expect(page.locator('[data-testid="rt-rule"][data-rule-text="Gym"]').getByTestId('rt-rule-stats'))
      .toHaveText(`2 done · 1 missed · streak 1 · last done ${TODAY}`);

    // un-completing today takes the completion back
    await page.goto('/');
    await listRow(page, 'Gym').locator('.item-container > *').first().click();
    await expect.poll(() => savedStats(mockApi)['rule-gym']?.completedCount, { timeout: 6000 }).toBe(1);
    expect(savedStats(mockApi)['rule-gym']).toMatchObject({ lastCompletedDate: TWO_AGO, currentStreak: 0 });
  });

  test('the calendar event card edits the description', async ({ page, mockApi, isMobile }) => {
    test.skip(isMobile, 'the day calendar and list are side by side on desktop');
    mockApi.setLists(TODAY, [{ title: 'Daily List', color: '#2196f3', visible: true, items: [
      item('Dentist', TODAY, { itemId: 'de', description: 'Bring card', attempts: 1, scheduledTime: '10:00am', scheduledStartTime: '10:00am', scheduledEndTime: '11:00am' }),
    ] }]);
    await openDashboard(page);
    await page.locator('.events .event').filter({ hasText: 'Dentist' }).click();
    await expect(page.getByTestId('event-description')).toHaveValue('Bring card');
    await expect(page.getByTestId('event-attempts')).toHaveText('Missed 1×');
    await page.getByTestId('event-description').fill('Bring card and form');
    await page.locator('.event-card .save-btn').click();
    await expect.poll(() => saved(mockApi, TODAY, 'Dentist')?.description, { timeout: 6000 }).toBe('Bring card and form');
    expect(saved(mockApi, TODAY, 'Dentist')).toMatchObject({ itemId: 'de', attempts: 1 });
  });
});

test('logged out: descriptions, roll-over and recurring stats work from this device only', async ({ page, mockApi }) => {
  await page.addInitScript(({ y, t, r, inst }) => {
    if (sessionStorage.getItem('__e2e_seeded')) return;
    sessionStorage.setItem('__e2e_seeded', '1');
    localStorage.setItem(`dashboard-list-object:${y}`, JSON.stringify({ parent_page: 'dashboard', date: y, timestamp: '2026-12-08T20:00:00.000Z',
      lists: [{ title: 'Daily List', color: '#2196f3', visible: true, items: [
        { itemId: 'x1', textString: 'Offline task', scheduledDate: y, scheduledTime: '9:00am', scheduledStartTime: '9:00am', scheduledEndTime: '9:30am', taskTimeEstimate: 30, complete: false, description: 'local notes' },
        inst,
      ] }] }));
    localStorage.setItem('recurring-tasks', JSON.stringify({ rules: [r], ledger: { [r.id]: [y, t] }, updatedAt: '2026-12-01T00:00:00.000Z' }));
  }, { y: YESTERDAY, t: TODAY, r: rule({}), inst: instance(YESTERDAY) });
  await openDashboard(page, 1);
  await page.getByTestId('rollover-button').click();
  await expect(listRow(page, 'Offline task')).toHaveCount(0);

  const local = await page.evaluate((t) => JSON.parse(localStorage.getItem(`dashboard-list-object:${t}`)), TODAY);
  const moved = local.lists.flatMap((l) => l.items).find((i) => i.itemId === 'x1');
  expect(moved).toMatchObject({ description: 'local notes', attempts: 1, scheduledDate: TODAY });
  const rules = await page.evaluate(() => JSON.parse(localStorage.getItem('recurring-tasks')));
  expect(rules.stats['rule-gym']).toMatchObject({ missedCount: 1, completedCount: 0 });
  expect(mockApi.requests.filter((r) => r.path === '/lists')).toHaveLength(0);
});
