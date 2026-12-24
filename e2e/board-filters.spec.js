// T-059: search and quick filters on the Board page (Board and Backlog views).
const { test, expect } = require('./support/fixtures');
const { expectFitsMobile } = require('./support/mobile-layout');
const { expectNoA11yViolations, USER_COLOURS } = require('./support/a11y');
const { matchesFilters, isFiltering, loadFilters, emptyFilters, dayTasks, dayListTitles } = require('../src/boardFilters.js');

const DAY = '2026-12-09';
const NEXT = '2026-12-10';

const item = (id, text, extra = {}, date = DAY) => ({
  itemId: id, textString: text, scheduledDate: date, scheduledTime: '9:00am', scheduledStartTime: '9:00am',
  scheduledEndTime: '9:30am', taskTimeEstimate: 30, complete: false, ...extra,
});

function seed(mockApi) {
  mockApi.setLists(DAY, [
    { title: 'Work', color: '#e53935', visible: true, items: [
      item('w1', 'Write report', { description: 'Quarterly numbers' }),
      item('w2', 'Fix bug', { status: 'in-progress', attempts: 2 }),
      item('w3', 'Ship it', { complete: true }),
    ] },
    { title: 'Home', color: '#43a047', visible: true, items: [
      item('h1', 'Laundry'),
      item('h2', 'Call bank', { description: 'Ask about the REPORT fee', attempts: 1 }),
    ] },
    { title: 'Hidden', color: '#000000', visible: false, items: [item('x1', 'Secret report')] },
  ]);
  mockApi.setLists(NEXT, [
    { title: 'Work', color: '#e53935', visible: true, items: [
      item('n1', 'Tomorrow report', {}, NEXT),
      item('n2', 'Tomorrow other', {}, NEXT),
    ] },
  ]);
  mockApi.setLists('2000-01-01', [
    { title: 'Backlog', visible: false, color: '#000000', ordered: true, items: [
      { id: 'b1', textString: 'Plan trip', createdAt: '2026-12-01T10:00:00.000Z', description: 'Book the report flights' },
      { id: 'b2', textString: 'Read book', createdAt: '2026-12-02T10:00:00.000Z', attempts: 3 },
      { id: 'b3', textString: 'Fix bike', createdAt: '2026-12-03T10:00:00.000Z' },
    ] },
  ], 'backlog');
}

async function openBoard(page, view = 'board') {
  await page.addInitScript((v) => {
    if (!sessionStorage.getItem('__e2e_view')) {
      localStorage.setItem('board:view', v);
      sessionStorage.setItem('__e2e_view', '1');
    }
  }, view);
  await page.clock.setFixedTime(new Date(`${DAY}T08:00:00`));
  await page.goto('/board');
  if (view === 'board') await expect(page.getByTestId('kanban-card').first()).toBeVisible();
  else await expect(page.getByTestId('backlog')).toBeVisible();
}

const cards = (page, status) => page.getByTestId(`kanban-column-${status}`).getByTestId('kanban-card');
const allCards = (page) => page.getByTestId('kanban-card');
const rows = (page) => page.locator('[data-testid="backlog-item"]:visible');
const count = (page) => page.getByTestId('filter-count');
const chip = (page, key) => page.getByTestId(`filter-chip-${key}`);
const search = (page) => page.getByRole('searchbox', { name: 'Search tasks' });

/** Type into the search box (on a phone, open it with the search button first). */
async function searchFor(page, text) {
  if (!(await search(page).isVisible())) await page.getByTestId('filter-search-toggle').click();
  await search(page).fill(text);
}

async function pickList(page, title) {
  await page.getByTestId('filter-list').locator('.dropdown-button').click();
  await page.getByTestId('filter-list').locator('.dropdown-item', { hasText: title }).click();
}

test.describe('filter rules (unit)', () => {
  test.skip(({ isMobile }) => isMobile, 'Node-only unit tests run once');
  const f = (patch) => ({ ...emptyFilters(), ...patch });
  const task = { text: 'Write Report', description: 'numbers', attempts: 0, listTitle: 'Work', done: false };

  test('search matches title or description, case-insensitive; chips and list narrow', () => {
    expect(matchesFilters(f({ search: '  report ' }), task, 'board')).toBe(true);
    expect(matchesFilters(f({ search: 'NUMB' }), task, 'board')).toBe(true);
    expect(matchesFilters(f({ search: 'laundry' }), task, 'board')).toBe(false);
    expect(matchesFilters(f({ hasNotes: true }), task, 'board')).toBe(true);
    expect(matchesFilters(f({ hasNotes: true }), { ...task, description: '  ' }, 'board')).toBe(false);
    expect(matchesFilters(f({ missed: true }), task, 'board')).toBe(false);
    expect(matchesFilters(f({ missed: true }), { ...task, attempts: 1 }, 'board')).toBe(true);
    expect(matchesFilters(f({ hideDone: true }), { ...task, done: true }, 'board')).toBe(false);
    expect(matchesFilters(f({ list: 'Home' }), task, 'board')).toBe(false);
    // list and Hide done don't apply to the backlog
    expect(matchesFilters(f({ list: 'Home', hideDone: true }), { ...task, done: true }, 'backlog')).toBe(true);
    expect(isFiltering(f({ list: 'Home' }), 'backlog')).toBe(false);
    expect(isFiltering(f({ list: 'Home' }), 'board')).toBe(true);
    expect(isFiltering(f({ search: '   ' }), 'board')).toBe(false);
  });

  test('stored filters are read safely', () => {
    const storage = (value) => ({ getItem: () => value });
    expect(loadFilters(storage('{bad json'))).toEqual(emptyFilters());
    expect(loadFilters(storage(JSON.stringify({ search: 5, hasNotes: 'yes', list: 'Work', missed: true }))))
      .toEqual({ ...emptyFilters(), list: 'Work', missed: true });
  });

  test('day tasks and list titles follow what the board shows', () => {
    const lists = [
      { title: 'Work', items: [{ textString: 'a', complete: true }, { textString: ' ' }] },
      { title: 'Work', items: [{ textString: 'b' }] },
      { title: 'Off', visible: false, items: [{ textString: 'c' }] },
    ];
    expect(dayTasks(lists).map((t) => [t.text, t.done])).toEqual([['a', true], ['b', false]]);
    expect(dayListTitles(lists)).toEqual(['Work']);
  });
});

test.describe('board', () => {
  test.beforeEach(async ({ mockApi, login }) => {
    seed(mockApi);
    await login();
  });

  test('search shows only matching cards; column counts and the total update', async ({ page, mockApi }) => {
    await openBoard(page);
    await expect(allCards(page)).toHaveCount(5);
    await expect(count(page)).toHaveText('');
    await expect(page.getByTestId('filter-clear')).toHaveCount(0);

    await searchFor(page, 'report');
    // title match + description match (any case); the hidden list stays out
    await expect(cards(page, 'todo')).toHaveText([/Write report/, /Call bank/]);
    await expect(allCards(page)).toHaveCount(2);
    await expect(page.getByTestId('kanban-count-todo')).toHaveText('2 / 3');
    await expect(page.getByTestId('kanban-count-done')).toHaveText('0 / 1');
    await expect(count(page)).toHaveText('2 of 5 tasks');
    await expect(page.getByTestId('kanban-column-done')).toContainText('No matching tasks');
    await expect(page.getByTestId('kanban-column-done')).not.toContainText('Drop tasks here');

    // filtering never saves anything
    expect(mockApi.calls('/lists', 'POST').filter((c) => c.body?.action === 'createList'
      && String(c.body.data).includes('"parent_page":"dashboard"'))).toHaveLength(0);
  });

  test('each chip and the list filter narrow the cards; Clear resets them', async ({ page }) => {
    await openBoard(page);
    await chip(page, 'hasNotes').click();
    await expect(chip(page, 'hasNotes')).toHaveAttribute('aria-pressed', 'true');
    await expect(allCards(page)).toHaveText([/Write report/, /Call bank/]);
    await chip(page, 'hasNotes').click();
    await expect(chip(page, 'hasNotes')).toHaveAttribute('aria-pressed', 'false');

    await chip(page, 'missed').click();
    await expect(allCards(page)).toHaveText([/Call bank/, /Fix bug/]);
    await chip(page, 'missed').click();

    await chip(page, 'hideDone').click();
    await expect(allCards(page)).toHaveCount(4);
    await expect(page.locator('[data-text="Ship it"]')).toHaveCount(0);
    await expect(count(page)).toHaveText('4 of 5 tasks');

    await pickList(page, 'Home');
    await expect(allCards(page)).toHaveText([/Laundry/, /Call bank/]);
    await expect(page.getByTestId('filter-list').locator('.dropdown-button')).toContainText('Home');

    await page.getByTestId('filter-clear').click();
    await expect(allCards(page)).toHaveCount(5);
    await expect(chip(page, 'hideDone')).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByTestId('filter-list').locator('.dropdown-button')).toContainText('All lists');
    await expect(page.getByTestId('filter-clear')).toHaveCount(0);
  });

  test('no match: every column says "No matching tasks"', async ({ page }) => {
    await openBoard(page);
    await searchFor(page, 'zzz nothing');
    for (const status of ['todo', 'in-progress', 'done']) {
      await expect(page.getByTestId(`kanban-column-${status}`).locator('.kanban-empty')).toHaveText('No matching tasks');
    }
    await expect(count(page)).toHaveText('0 of 5 tasks');
  });

  test('filters survive changing the day, switching Board/Backlog and a reload', async ({ page }) => {
    await openBoard(page);
    await searchFor(page, 'report');
    await chip(page, 'hideDone').click();
    await expect(allCards(page)).toHaveCount(2);

    await page.getByTestId('board-next-day').click();
    await expect(allCards(page)).toHaveText([/Tomorrow report/]);
    await expect(count(page)).toHaveText('1 of 2 tasks');

    await page.getByTestId('board-view-backlog').click();
    await expect(search(page)).toHaveValue('report');
    await expect(rows(page)).toHaveText([/Plan trip/]);
    await expect(chip(page, 'hideDone')).toHaveCount(0); // Board view only

    await page.reload();
    await expect(page.getByTestId('backlog')).toBeVisible();
    await expect(search(page)).toHaveValue('report');
    await expect(rows(page)).toHaveText([/Plan trip/]);
    await page.getByTestId('board-view-board').click();
    await expect(chip(page, 'hideDone')).toHaveAttribute('aria-pressed', 'true');
  });

  test('a filtered card can still be moved with the arrow buttons', async ({ page, mockApi }) => {
    await openBoard(page);
    await chip(page, 'hasNotes').click();
    await page.locator('[data-text="Write report"]').getByTestId('kanban-move-right').click();
    await expect(cards(page, 'in-progress')).toHaveText([/Write report/]);
    await expect.poll(() => (mockApi.getLists(DAY) || []).flatMap((l) => l.items)
      .find((i) => i.textString === 'Write report')?.status, { timeout: 5000 }).toBe('in-progress');
    // everything else is still there
    expect((mockApi.getLists(DAY) || []).flatMap((l) => l.items)).toHaveLength(6);
  });

  test('a filtered card can still be dragged to another column', async ({ page, mockApi, isMobile }) => {
    test.skip(isMobile, 'mouse drag on desktop');
    await openBoard(page);
    await chip(page, 'missed').click();
    await page.locator('[data-text="Call bank"]').dragTo(page.getByTestId('kanban-column-done').locator('.kanban-cards'));
    await expect.poll(() => (mockApi.getLists(DAY) || []).flatMap((l) => l.items)
      .find((i) => i.textString === 'Call bank')?.complete, { timeout: 5000 }).toBe(true);
  });

  test('"/" focuses the search box unless focus is in a text field', async ({ page, isMobile }) => {
    test.skip(isMobile, 'keyboard shortcut on desktop');
    await openBoard(page);
    await page.locator('[data-text="Laundry"]').focus();
    await page.keyboard.press('/');
    await expect(search(page)).toBeFocused();
    await expect(search(page)).toHaveValue('');
    await page.keyboard.type('a/b');
    await expect(search(page)).toHaveValue('a/b');

    await page.getByTestId('board-view-backlog').click();
    await page.getByTestId('backlog-input').fill('x');
    await page.getByTestId('backlog-input').press('/');
    await expect(page.getByTestId('backlog-input')).toHaveValue('x/');
    await expect(page.getByTestId('backlog-input')).toBeFocused();
  });
});

test.describe('backlog', () => {
  test.beforeEach(async ({ mockApi, login }) => {
    seed(mockApi);
    await login();
  });

  test('search and chips narrow the rows; counts update; no match says so', async ({ page }) => {
    await openBacklogAnd(page);
    await expect(rows(page)).toHaveCount(3);
    await expect(page.getByTestId('filter-list')).toHaveCount(0); // Board view only
    await expect(chip(page, 'hideDone')).toHaveCount(0);

    await searchFor(page, 'REPORT');
    await expect(rows(page)).toHaveText([/Plan trip/]);
    await expect(page.getByTestId('backlog-count')).toHaveText('1 / 3');
    await expect(count(page)).toHaveText('1 of 3 tasks');

    await search(page).fill('');
    await chip(page, 'missed').click();
    await expect(rows(page)).toHaveText([/Read book/]);
    await chip(page, 'hasNotes').click();
    await expect(rows(page)).toHaveCount(0);
    await expect(page.getByTestId('backlog-no-match')).toHaveText('No matching tasks');
    await expect(page.getByTestId('backlog-empty')).toHaveCount(0);

    await page.getByTestId('filter-clear').click();
    await expect(rows(page)).toHaveCount(3);
    await expect(page.getByTestId('backlog-count')).toHaveText('3');
  });

  async function openBacklogAnd(page) {
    await openBoard(page, 'backlog');
  }
});

test.describe('phone', () => {
  test.skip(({ isMobile }) => !isMobile, 'mobile only');
  test.beforeEach(async ({ mockApi, login }) => {
    seed(mockApi);
    await login();
  });

  test('the bar is one row that fits; chips are 44 px; search opens from its button; axe clean', async ({ page }) => {
    await openBoard(page);
    const bar = page.getByTestId('board-filters');
    await expect(search(page)).toBeHidden();
    const barBox = await bar.boundingBox();
    expect(barBox.height).toBeLessThan(60); // one row
    for (const key of ['hasNotes', 'missed', 'hideDone']) {
      const box = await chip(page, key).boundingBox();
      expect(box.height).toBeGreaterThanOrEqual(44);
    }
    await chip(page, 'hideDone').click(); // Clear + the count join the scrolling row
    await expectFitsMobile(page, { name: 'board-filters', allow: ['.kanban', '.filter-chips'] });
    // the chips scroll sideways inside their row, not the page
    const chips = page.getByTestId('filter-chips');
    const { scrollWidth, clientWidth } = await chips.evaluate((el) => ({ scrollWidth: el.scrollWidth, clientWidth: el.clientWidth }));
    expect(scrollWidth).toBeGreaterThan(clientWidth);

    await page.getByTestId('filter-search-toggle').click();
    await expect(search(page)).toBeVisible();
    await expect(search(page)).toBeFocused();
    await search(page).fill('report');
    await expect(allCards(page)).toHaveCount(2);
    expect((await bar.boundingBox()).height).toBeLessThan(60);
    await expectFitsMobile(page, { name: 'board-filters-search', allow: ['.kanban', '.filter-chips'] });
    await page.mouse.move(1, 1);
    await expectNoA11yViolations(page, { name: 'board-filters', exclude: USER_COLOURS });
  });

  test('the list menu fits the screen', async ({ page }) => {
    await openBoard(page);
    await page.getByTestId('filter-list').locator('.dropdown-button').click();
    await expect(page.getByTestId('filter-list').locator('.dropdown-item').first()).toBeVisible();
    await expectFitsMobile(page, { name: 'board-filters-list', allow: ['.kanban', '.filter-chips'] });
  });
});

test('desktop: axe clean with filters on', async ({ page, mockApi, login, isMobile }) => {
  test.skip(isMobile, 'phone checked above');
  seed(mockApi);
  await login();
  await openBoard(page);
  await searchFor(page, 'report');
  await chip(page, 'hideDone').click();
  await page.mouse.move(1, 1);
  await expectNoA11yViolations(page, { name: 'board-filters-desktop', exclude: USER_COLOURS });
});
