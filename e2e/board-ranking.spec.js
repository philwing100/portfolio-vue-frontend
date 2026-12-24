// T-058: board and backlog ranking. The order cards are dragged (or Alt+Up/Down-ed) into within a
// column, and the backlog's order, is saved and synced; the dashboard lists keep their own order.
const { test, expect } = require('./support/fixtures');
const { rankMove, sortByRank, RANK_STEP } = require('../src/boardRank.js');

const DAY = '2026-12-09';
const BACKLOG = ['2000-01-01', 'backlog'];

const item = (id, text, extra = {}) => ({
  ...(id ? { itemId: id } : {}),
  textString: text, scheduledDate: DAY, scheduledTime: '9:00am', scheduledStartTime: '9:00am',
  scheduledEndTime: '9:30am', taskTimeEstimate: 30, complete: false, ...extra,
});

/** Work: A, B, C (to do), Fix bug (in progress); Home: Laundry (to do), Mop (in progress). */
function seedDay(mockApi, withIds = true) {
  const id = (s) => (withIds ? s : null);
  mockApi.setLists(DAY, [
    { title: 'Work', color: '#e53935', visible: true, items: [
      item(id('a'), 'Task A'),
      item(id('b'), 'Task B'),
      item(id('fix'), 'Fix bug', { status: 'in-progress' }),
      item(id('c'), 'Task C'),
    ] },
    { title: 'Home', color: '#43a047', visible: true, items: [
      item(id('l'), 'Laundry'),
      item(id('m'), 'Mop', { status: 'in-progress' }),
    ] },
  ]);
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
}

const column = (page, status) => page.getByTestId(`kanban-column-${status}`);
const columnCards = (page, status) => column(page, status).getByTestId('kanban-card');
const card = (page, text) => page.locator(`[data-testid="kanban-card"][data-text="${text}"]`);
const savedItems = (mockApi) => (mockApi.getLists(DAY) || []).flatMap((l) => l.items);
const savedItem = (mockApi, text) => savedItems(mockApi).find((i) => i.textString === text);
const savedListOrder = (mockApi) => (mockApi.getLists(DAY) || []).map((l) => l.items.map((i) => i.textString));
const ORIGINAL_LIST_ORDER = [['Task A', 'Task B', 'Fix bug', 'Task C'], ['Laundry', 'Mop']];

/** Drag `source` onto the top half of `target` with real mouse moves (Sortable needs several dragovers). */
async function dragAbove(page, source, target) {
  const from = await source.boundingBox();
  const to = await target.boundingBox();
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2 + 5, { steps: 3 });
  // glide over the cards in between, then wiggle on the target's top part
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 4, { steps: 20 });
  for (let i = 0; i < 6; i += 1) {
    await page.mouse.move(to.x + to.width / 2, to.y + to.height / (i % 2 ? 4 : 6), { steps: 2 });
  }
  await page.mouse.up();
}

test.describe('ranking rules (unit)', () => {
  test.skip(({ isMobile }) => isMobile, 'Node-only unit tests run once');

  const c = (key, rank = null) => ({ key, rank });

  test('a column shows ranked cards by rank, then unranked cards in list order', () => {
    const sorted = sortByRank([c('x'), c('p', 30), c('y'), c('q', 10), c('r', 10)]);
    expect(sorted.map((x) => x.key)).toEqual(['q', 'r', 'p', 'x', 'y']);
  });

  test('only the moved card gets a rank when its neighbours allow it', () => {
    expect(rankMove([c('a', 100), c('b', 200)], 'm', 1)).toEqual({ m: 150 });
    expect(rankMove([c('a', 100), c('b', 200)], 'm', 0)).toEqual({ m: 100 - RANK_STEP });
    expect(rankMove([c('a', 100), c('b', 200)], 'm', 2)).toEqual({ m: 200 + RANK_STEP });
    expect(rankMove([], 'm', 0)).toEqual({ m: RANK_STEP });
    // to the top of a never-ranked column, or just below the last ranked card: no renumber
    expect(rankMove([c('a'), c('b')], 'm', 0)).toEqual({ m: RANK_STEP });
    expect(rankMove([c('a', 100), c('b')], 'm', 1)).toEqual({ m: 100 + RANK_STEP });
  });

  test('the column is renumbered when the card goes below an unranked card or the gap is too small', () => {
    expect(rankMove([c('a'), c('b')], 'm', 1)).toEqual({ a: RANK_STEP, m: 2 * RANK_STEP, b: 3 * RANK_STEP });
    expect(rankMove([c('a', 1), c('b', 1 + 1e-7)], 'm', 1)).toEqual({ a: RANK_STEP, m: 2 * RANK_STEP, b: 3 * RANK_STEP });
    expect(rankMove([c('a', 5), c('b', 5)], 'm', 1)).toEqual({ a: RANK_STEP, m: 2 * RANK_STEP, b: 3 * RANK_STEP });
  });

  test('ranks against the given (visible) neighbours only', () => {
    // a filter hides the card ranked 150: the move ranks between the visible 100 and 200
    expect(rankMove([c('a', 100), c('b', 200)], 'm', 1)).toEqual({ m: 150 });
  });

  test('repeated moves into the same gap stay ordered until a renumber', () => {
    let column = [c('a', RANK_STEP), c('b', 2 * RANK_STEP)];
    for (let i = 0; i < 60; i += 1) {
      const ranks = rankMove(column, `m${i}`, 1); // always just below 'a'
      column = sortByRank([...column.map((x) => ({ ...x, rank: ranks[x.key] ?? x.rank })), c(`m${i}`, ranks[`m${i}`])]);
      expect(column[0].key).toBe('a');
      expect(column[1].key).toBe(`m${i}`);
    }
  });
});

test.describe('board', () => {
  test.beforeEach(async ({ login }) => { await login(); });

  test('old items without boardRank show in list order, as before', async ({ page, mockApi }) => {
    seedDay(mockApi, false);
    await openBoard(page);
    await expect(columnCards(page, 'todo')).toHaveText([/Task A/, /Task B/, /Task C/, /Laundry/]);
    await expect(columnCards(page, 'in-progress')).toHaveText([/Fix bug/, /Mop/]);
  });

  test('dragging a card above another in its column keeps that order after a reload', async ({ page, mockApi, isMobile }) => {
    test.skip(isMobile, 'mouse drag on desktop; phones: Alt+arrows / long press');
    seedDay(mockApi);
    await openBoard(page);
    await expect(columnCards(page, 'todo')).toHaveText([/Task A/, /Task B/, /Task C/, /Laundry/]);
    await dragAbove(page, card(page, 'Task C'), card(page, 'Task A'));
    await expect(columnCards(page, 'todo')).toHaveText([/Task C/, /Task A/, /Task B/, /Laundry/]);
    await expect.poll(() => typeof savedItem(mockApi, 'Task C')?.boardRank, { timeout: 5000 }).toBe('number');
    // only the moved card changed; the dashboard lists keep their order
    expect(savedItems(mockApi).filter((i) => i.boardRank !== undefined).map((i) => i.textString)).toEqual(['Task C']);
    expect(savedListOrder(mockApi)).toEqual(ORIGINAL_LIST_ORDER);
    expect(savedItem(mockApi, 'Task C')).toMatchObject({ complete: false });

    await page.reload();
    await expect(columnCards(page, 'todo')).toHaveText([/Task C/, /Task A/, /Task B/, /Laundry/]);
  });

  test('dragging a card into another column at a position keeps that position', async ({ page, mockApi, isMobile }) => {
    test.skip(isMobile, 'mouse drag on desktop');
    seedDay(mockApi);
    await openBoard(page);
    await expect(columnCards(page, 'in-progress')).toHaveText([/Fix bug/, /Mop/]);
    // list order would put Laundry (Home) after Fix bug (Work): the drop position wins
    await dragAbove(page, card(page, 'Laundry'), card(page, 'Fix bug'));
    await expect(columnCards(page, 'in-progress')).toHaveText([/Laundry/, /Fix bug/, /Mop/]);
    await expect.poll(() => savedItem(mockApi, 'Laundry')?.status, { timeout: 5000 }).toBe('in-progress');
    expect(savedListOrder(mockApi)).toEqual(ORIGINAL_LIST_ORDER);

    await page.reload();
    await expect(columnCards(page, 'in-progress')).toHaveText([/Laundry/, /Fix bug/, /Mop/]);
    await expect(columnCards(page, 'todo')).toHaveText([/Task A/, /Task B/, /Task C/]);
  });

  test('Alt+Up / Alt+Down move a focused card and the order is saved', async ({ page, mockApi }) => {
    seedDay(mockApi);
    await openBoard(page);
    await expect(columnCards(page, 'todo')).toHaveText([/Task A/, /Task B/, /Task C/, /Laundry/]);

    await card(page, 'Task B').focus();
    await page.keyboard.press('Alt+ArrowUp');
    await expect(columnCards(page, 'todo')).toHaveText([/Task B/, /Task A/, /Task C/, /Laundry/]);
    await expect(card(page, 'Task B')).toBeFocused(); // keep pressing to keep moving
    await page.keyboard.press('Alt+ArrowUp'); // already on top: nothing happens
    await expect(columnCards(page, 'todo')).toHaveText([/Task B/, /Task A/, /Task C/, /Laundry/]);

    await card(page, 'Laundry').focus();
    await page.keyboard.press('Alt+ArrowUp');
    await page.keyboard.press('Alt+ArrowUp');
    await expect(columnCards(page, 'todo')).toHaveText([/Task B/, /Laundry/, /Task A/, /Task C/]);
    await page.keyboard.press('Alt+ArrowDown');
    await expect(columnCards(page, 'todo')).toHaveText([/Task B/, /Task A/, /Laundry/, /Task C/]);
    await expect(card(page, 'Laundry')).toBeFocused();

    await expect.poll(() => typeof savedItem(mockApi, 'Laundry')?.boardRank, { timeout: 5000 }).toBe('number');
    expect(savedListOrder(mockApi)).toEqual(ORIGINAL_LIST_ORDER);
    expect(savedItem(mockApi, 'Fix bug').boardRank).toBeUndefined(); // other columns untouched

    await page.reload();
    await expect(columnCards(page, 'todo')).toHaveText([/Task B/, /Task A/, /Laundry/, /Task C/]);
  });

  test('Alt+arrows on a button inside a card do nothing; the arrow buttons still move columns', async ({ page, mockApi }) => {
    seedDay(mockApi);
    await openBoard(page);
    await card(page, 'Task B').getByTestId('kanban-move-right').focus();
    await page.keyboard.press('Alt+ArrowUp');
    await expect(columnCards(page, 'todo')).toHaveText([/Task A/, /Task B/, /Task C/, /Laundry/]);
    await card(page, 'Task B').getByTestId('kanban-move-right').click();
    await expect(column(page, 'in-progress').locator('[data-text="Task B"]')).toBeVisible();
    await expect.poll(() => savedItem(mockApi, 'Task B')?.status, { timeout: 5000 }).toBe('in-progress');
  });
});

test.describe('backlog', () => {
  const backlogItem = (id, text, createdAt) => ({ id, textString: text, createdAt });
  const rows = (page) => page.getByTestId('backlog-item');
  const row = (page, text) => page.locator(`[data-testid="backlog-item"][data-text="${text}"]`);
  const savedList = (mockApi) => (mockApi.getLists(...BACKLOG) || [])[0];
  const savedOrder = (mockApi) => (savedList(mockApi)?.items || []).map((i) => i.textString);

  test.beforeEach(async ({ mockApi, login }) => {
    // saved before T-058 (no `ordered` flag): shown newest first
    mockApi.setLists('2000-01-01', [
      { title: 'Backlog', visible: false, color: '#000000', items: [
        backlogItem('a', 'Oldest', '2026-12-01T10:00:00.000Z'),
        backlogItem('b', 'Middle', '2026-12-03T10:00:00.000Z'),
        backlogItem('c', 'Newest', '2026-12-05T10:00:00.000Z'),
      ] },
    ], 'backlog');
    seedDay(mockApi);
    await login();
  });

  test('Alt+Up / Alt+Down reorder the backlog; the order is synced and survives a reload', async ({ page, mockApi }) => {
    await openBoard(page, 'backlog');
    await expect(rows(page)).toHaveText([/Newest/, /Middle/, /Oldest/]);

    await row(page, 'Oldest').focus();
    await page.keyboard.press('Alt+ArrowUp');
    await expect(rows(page)).toHaveText([/Newest/, /Oldest/, /Middle/]);
    await expect(row(page, 'Oldest')).toBeFocused();
    await page.keyboard.press('Alt+ArrowUp');
    await expect(rows(page)).toHaveText([/Oldest/, /Newest/, /Middle/]);
    await page.keyboard.press('Alt+ArrowUp'); // on top already
    await row(page, 'Newest').focus();
    await page.keyboard.press('Alt+ArrowDown');
    await expect(rows(page)).toHaveText([/Oldest/, /Middle/, /Newest/]);

    await expect.poll(() => savedOrder(mockApi)).toEqual(['Oldest', 'Middle', 'Newest']);
    expect(savedList(mockApi).ordered).toBe(true);

    await page.reload();
    await expect(rows(page)).toHaveText([/Oldest/, /Middle/, /Newest/]);
    // and from the local copy alone (another load of the page with the backend copy unchanged)
    const local = await page.evaluate(() => JSON.parse(localStorage.getItem('backlog')));
    expect(local.items.map((i) => i.textString)).toEqual(['Oldest', 'Middle', 'Newest']);
    expect(local.ordered).toBe(true);

    // a new task goes on top
    await page.getByTestId('backlog-input').fill('Brand new');
    await page.getByTestId('backlog-input').press('Enter');
    await expect(rows(page)).toHaveText([/Brand new/, /Oldest/, /Middle/, /Newest/]);
    await expect.poll(() => savedOrder(mockApi)).toEqual(['Brand new', 'Oldest', 'Middle', 'Newest']);
  });

  test('with a filter on, Alt+Up / Alt+Down move past the visible neighbour, not a hidden row (T-077)', async ({ page, mockApi }) => {
    const visibleRows = (p) => p.locator('[data-testid="backlog-item"]:visible');
    const search = page.getByRole('searchbox', { name: 'Search tasks' });
    await openBoard(page, 'backlog');
    await expect(rows(page)).toHaveText([/Newest/, /Middle/, /Oldest/]);
    if (!(await search.isVisible())) await page.getByTestId('filter-search-toggle').click();
    await search.fill('est'); // Newest and Oldest; Middle is hidden between them
    await expect(visibleRows(page)).toHaveText([/Newest/, /Oldest/]);

    await row(page, 'Newest').focus();
    await page.keyboard.press('Alt+ArrowDown');
    await expect(visibleRows(page)).toHaveText([/Oldest/, /Newest/]);
    await expect(row(page, 'Newest')).toBeFocused();
    // the hidden row keeps its place relative to the others
    await expect.poll(() => savedOrder(mockApi)).toEqual(['Middle', 'Oldest', 'Newest']);

    await page.keyboard.press('Alt+ArrowUp');
    await expect(visibleRows(page)).toHaveText([/Newest/, /Oldest/]);
    await expect.poll(() => savedOrder(mockApi)).toEqual(['Middle', 'Newest', 'Oldest']);
    // top of the visible rows: only a hidden row above, so nothing moves
    await page.keyboard.press('Alt+ArrowUp');
    await expect(row(page, 'Newest')).toBeFocused();
    await page.keyboard.press('Alt+ArrowDown');
    await page.keyboard.press('Alt+ArrowDown'); // bottom already
    await expect.poll(() => savedOrder(mockApi)).toEqual(['Middle', 'Oldest', 'Newest']);

    await search.fill('');
    await expect(rows(page)).toHaveText([/Middle/, /Oldest/, /Newest/]);
  });

  test('the backlog can be reordered by dragging', async ({ page, mockApi, isMobile }) => {
    test.skip(isMobile, 'mouse drag on desktop; phones: long press');
    await openBoard(page, 'backlog');
    await expect(rows(page)).toHaveText([/Newest/, /Middle/, /Oldest/]);
    await dragAbove(page, row(page, 'Oldest'), row(page, 'Newest'));
    await expect(rows(page)).toHaveText([/Oldest/, /Newest/, /Middle/]);
    await expect.poll(() => savedOrder(mockApi)).toEqual(['Oldest', 'Newest', 'Middle']);
    await page.reload();
    await expect(rows(page)).toHaveText([/Oldest/, /Newest/, /Middle/]);
  });

  test('typing in a row\'s notes is not a drag, and Alt+arrows there move the caret, not the row', async ({ page }) => {
    await openBoard(page, 'backlog');
    await row(page, 'Middle').getByTestId('backlog-expand').click();
    const notes = row(page, 'Middle').getByTestId('backlog-description');
    await notes.fill('line one\nline two');
    await notes.press('Alt+ArrowUp');
    await expect(rows(page)).toHaveText([/Newest/, /Middle/, /Oldest/]);
    await expect(notes).toHaveValue('line one\nline two');
  });
});
