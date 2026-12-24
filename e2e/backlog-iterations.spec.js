// T-068: weekly iterations as collapsible sections above the backlog (This week, Next week, later
// weeks, Backlog): plan by drag or "Move to", inline create (+ paste several lines), collapse,
// rename + goal, all saved in the backlog list object (lists[1] = iteration metadata).
const { test, expect } = require('./support/fixtures');
const { expectFitsMobile } = require('./support/mobile-layout');
const { expectNoA11yViolations } = require('./support/a11y');
const {
  backlogSections, planItems, tasksFromPaste, iterationIdFor, iterationRange, setIterationMeta, defaultIterationName,
} = require('../src/backlogIterations.js');

const DAY = '2026-12-09';            // "today", a Wednesday: this week is Mon 7 – Sun 13 Dec
const THIS_WEEK = 'wk-2026-12-07';
const NEXT_WEEK = 'wk-2026-12-14';
const LATER_WEEK = 'wk-2026-12-28';
const PAST_WEEK = 'wk-2026-11-30';
const BACKLOG = ['2000-01-01', 'backlog'];

const backlogItem = (id, text, extra = {}) => ({ id, textString: text, createdAt: '2026-12-01T10:00:00.000Z', ...extra });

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

const sectionKeys = (page) => page.getByTestId('backlog-section').evaluateAll((els) => els.map((el) => el.dataset.section));
const section = (page, key) => page.locator(`[data-testid="backlog-section"][data-section="${key}"]`);
const sectionRows = (page, key) => section(page, key).getByTestId('backlog-item');
const sectionHeader = (page, key) => section(page, key).locator('.header');
const row = (page, text) => page.locator(`[data-testid="backlog-item"][data-text="${text}"]`);
const createInput = (page, key) => section(page, key).getByTestId('backlog-create-input').locator('input');
const saved = (mockApi) => mockApi.getLists(...BACKLOG) || [];
const savedItems = (mockApi) => (saved(mockApi)[0]?.items || []).map((i) => ({ text: i.textString, iterationId: i.iterationId || null }));
const savedMeta = (mockApi) => saved(mockApi).find((l) => l.title === 'Iterations')?.items || [];

/** Paste `text` into `input` the way a browser does (a ClipboardEvent carrying the text). */
async function paste(input, text) {
  await input.evaluate((el, t) => {
    const data = new DataTransfer();
    data.setData('text/plain', t);
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  }, text);
}

/** Drag `source` onto `target` with real mouse moves (Sortable needs several dragovers). */
async function dragOnto(page, source, target) {
  const from = await source.boundingBox();
  const to = await target.boundingBox();
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2 + 5, { steps: 3 });
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 20 });
  for (let i = 0; i < 6; i += 1) {
    await page.mouse.move(to.x + to.width / 2, to.y + to.height / (i % 2 ? 3 : 2), { steps: 2 });
  }
  await page.mouse.up();
}

test.describe('logged in', () => {
  test.beforeEach(async ({ mockApi, login }) => {
    mockApi.setLists('2000-01-01', [
      { title: 'Backlog', visible: false, color: '#000000', ordered: true, items: [
        backlogItem('a', 'Write report'),
        backlogItem('b', 'Fix the bike'),
        backlogItem('c', 'Call the bank'),
      ] },
    ], 'backlog');
    await login();
  });

  test('with nothing planned: This week and Next week are empty, the Backlog keeps its order', async ({ page }) => {
    await openBacklog(page);
    expect(await sectionKeys(page)).toEqual([THIS_WEEK, NEXT_WEEK, 'backlog']);
    await expect(section(page, THIS_WEEK).getByTestId('backlog-section-name')).toHaveText('This week');
    await expect(section(page, THIS_WEEK).getByTestId('backlog-section-range')).toHaveText('7 – 13 Dec');
    await expect(section(page, NEXT_WEEK).getByTestId('backlog-section-name')).toHaveText('Next week');
    await expect(section(page, NEXT_WEEK).getByTestId('backlog-section-range')).toHaveText('14 – 20 Dec');
    await expect(section(page, THIS_WEEK).getByTestId('backlog-section-count')).toHaveText('0');
    await expect(section(page, THIS_WEEK).getByTestId('backlog-dropzone')).toHaveText('Plan tasks here');
    await expect(section(page, NEXT_WEEK).getByTestId('backlog-dropzone')).toBeVisible();
    await expect(sectionRows(page, 'backlog')).toHaveText([/Write report/, /Fix the bike/, /Call the bank/]);
    await expect(section(page, 'backlog').getByTestId('backlog-section-count')).toHaveText('3');
    await expect(page.getByTestId('backlog-count')).toHaveText('3');
  });

  test('Move to plans a task into Next week; it stays there after a reload and from the backend alone', async ({ page, mockApi }) => {
    await openBacklog(page);
    await row(page, 'Fix the bike').getByTestId('backlog-expand').click();
    const move = row(page, 'Fix the bike').getByTestId('backlog-move');
    await expect(move.locator('option')).toHaveText(['Backlog', 'This week (7 – 13 Dec)', 'Next week (14 – 20 Dec)']);
    await move.selectOption(NEXT_WEEK);
    await expect(sectionRows(page, NEXT_WEEK)).toHaveText([/Fix the bike/]);
    await expect(sectionRows(page, 'backlog')).toHaveText([/Write report/, /Call the bank/]);
    await expect(section(page, NEXT_WEEK).getByTestId('backlog-section-count')).toHaveText('1');
    await expect.poll(() => savedItems(mockApi)).toEqual([
      { text: 'Write report', iterationId: null },
      { text: 'Call the bank', iterationId: null },
      { text: 'Fix the bike', iterationId: NEXT_WEEK }, // into an empty week: the end of the array
    ]);

    await page.reload();
    await expect(sectionRows(page, NEXT_WEEK)).toHaveText([/Fix the bike/]);
    // the backend copy alone (a fresh device)
    await page.evaluate(() => localStorage.removeItem('backlog'));
    await page.reload();
    await expect(sectionRows(page, NEXT_WEEK)).toHaveText([/Fix the bike/]);

    // and back: Move to > Backlog puts it on top of the Backlog
    await row(page, 'Fix the bike').getByTestId('backlog-expand').click();
    await row(page, 'Fix the bike').getByTestId('backlog-move').selectOption('backlog');
    await expect(sectionRows(page, 'backlog')).toHaveText([/Fix the bike/, /Write report/, /Call the bank/]);
    await expect.poll(() => savedItems(mockApi).find((i) => i.text === 'Fix the bike').iterationId).toBe(null);
  });

  test('dragging a row into Next week plans it there (desktop)', async ({ page, mockApi, isMobile }) => {
    test.skip(isMobile, 'mouse drag on desktop; phones use Move to or a long press');
    await openBacklog(page);
    await dragOnto(page, row(page, 'Call the bank'), section(page, NEXT_WEEK).getByTestId('backlog-dropzone'));
    await expect(sectionRows(page, NEXT_WEEK)).toHaveText([/Call the bank/]);
    await expect.poll(() => savedItems(mockApi).find((i) => i.text === 'Call the bank')?.iterationId).toBe(NEXT_WEEK);
    await page.reload();
    await expect(sectionRows(page, NEXT_WEEK)).toHaveText([/Call the bank/]);
    await expect(sectionRows(page, 'backlog')).toHaveText([/Write report/, /Fix the bike/]);
  });

  test('+ Create task adds at the bottom of This week and stays open; pasting 3 lines adds 3 after a confirm', async ({ page, mockApi }) => {
    await openBacklog(page);
    await section(page, THIS_WEEK).getByTestId('backlog-create').click();
    const input = createInput(page, THIS_WEEK);
    await expect(input).toBeFocused();
    await input.fill('Book flights');
    await input.press('Enter');
    await expect(input).toHaveValue('');
    await expect(input).toBeFocused();
    await input.fill('Renew passport');
    await input.press('Enter');
    await expect(sectionRows(page, THIS_WEEK)).toHaveText([/Book flights/, /Renew passport/]);

    await paste(input, '- Pack bags\n\n2. Water plants\n* Lock up  \n');
    await expect(section(page, THIS_WEEK).getByTestId('backlog-paste-confirm')).toContainText('Add 3 tasks?');
    await section(page, THIS_WEEK).getByTestId('backlog-paste-add').click();
    await expect(sectionRows(page, THIS_WEEK)).toHaveText([/Book flights/, /Renew passport/, /Pack bags/, /Water plants/, /Lock up/]);
    await expect(input).toBeFocused();
    await expect(sectionRows(page, 'backlog')).toHaveCount(3); // the Backlog is untouched

    await input.press('Escape');
    await expect(section(page, THIS_WEEK).getByTestId('backlog-create-input')).toHaveCount(0);
    await expect.poll(() => savedItems(mockApi).filter((i) => i.iterationId === THIS_WEEK).map((i) => i.text))
      .toEqual(['Book flights', 'Renew passport', 'Pack bags', 'Water plants', 'Lock up']);

    // leaving the field empty closes it; the header field still adds to the top of the Backlog
    await section(page, 'backlog').getByTestId('backlog-create').click();
    await page.getByTestId('backlog-input').click();
    await expect(section(page, 'backlog').getByTestId('backlog-create-input')).toHaveCount(0);
    await page.getByTestId('backlog-input').fill('Top of backlog');
    await page.getByTestId('backlog-input').press('Enter');
    await expect(sectionRows(page, 'backlog').first()).toHaveText(/Top of backlog/);
  });

  test('collapsing a section hides its rows, keeps the count and is remembered', async ({ page }) => {
    await openBacklog(page);
    await expect(sectionHeader(page, 'backlog')).toHaveAttribute('aria-expanded', 'true');
    await sectionHeader(page, 'backlog').click();
    await expect(sectionHeader(page, 'backlog')).toHaveAttribute('aria-expanded', 'false');
    await expect(row(page, 'Write report')).toBeHidden();
    await expect(section(page, 'backlog').getByTestId('backlog-section-count')).toHaveText('3');
    await page.reload();
    await expect(sectionHeader(page, 'backlog')).toHaveAttribute('aria-expanded', 'false');
    await expect(row(page, 'Write report')).toBeHidden();
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('backlog:collapsed')))).toEqual({ backlog: true });
    await sectionHeader(page, 'backlog').click();
    await expect(row(page, 'Write report')).toBeVisible();
  });

  test('renaming a week and giving it a goal survives a reload', async ({ page, mockApi }) => {
    await openBacklog(page);
    await section(page, NEXT_WEEK).getByTestId('backlog-section-edit').click();
    await section(page, NEXT_WEEK).getByTestId('backlog-section-name-input').locator('input').fill('Launch week');
    await section(page, NEXT_WEEK).getByTestId('backlog-section-goal-input').locator('input').fill('Ship v2 to everyone');
    await section(page, NEXT_WEEK).getByTestId('backlog-section-editor-save').click();
    await expect(section(page, NEXT_WEEK).getByTestId('backlog-section-name')).toHaveText('Launch week');
    await expect(section(page, NEXT_WEEK).getByTestId('backlog-section-goal')).toHaveText('Ship v2 to everyone');
    await expect.poll(() => savedMeta(mockApi)).toEqual([{ id: NEXT_WEEK, name: 'Launch week', goal: 'Ship v2 to everyone' }]);
    await page.reload();
    await expect(section(page, NEXT_WEEK).getByTestId('backlog-section-name')).toHaveText('Launch week');
    await expect(section(page, NEXT_WEEK).getByTestId('backlog-section-goal')).toHaveText('Ship v2 to everyone');

    // a blank name goes back to the default
    await section(page, NEXT_WEEK).getByTestId('backlog-section-edit').click();
    await section(page, NEXT_WEEK).getByTestId('backlog-section-name-input').locator('input').fill('');
    await section(page, NEXT_WEEK).getByTestId('backlog-section-name-input').locator('input').press('Enter');
    await expect(section(page, NEXT_WEEK).getByTestId('backlog-section-name')).toHaveText('Next week');
  });

  test('+ Plan a later week adds an empty section for the chosen week', async ({ page, mockApi }) => {
    await openBacklog(page);
    await page.getByTestId('backlog-plan-week').click();
    await page.getByTestId('backlog-plan-week-picker').locator('input').click();
    await page.getByTestId('backlog-plan-week-picker').locator('.calendar .day', { hasText: /^\s*30\s*$/ }).click();
    expect(await sectionKeys(page)).toEqual([THIS_WEEK, NEXT_WEEK, LATER_WEEK, 'backlog']);
    await expect(section(page, LATER_WEEK).getByTestId('backlog-section-name')).toHaveText('Week of 28 Dec');
    await expect(section(page, LATER_WEEK).getByTestId('backlog-section-range')).toHaveText('28 Dec – 3 Jan');
    await expect.poll(() => savedMeta(mockApi)).toEqual([{ id: LATER_WEEK }]);
  });
});

test('planned weeks without metadata still show; unknown ids and ended weeks are handled', async ({ page, mockApi, login }) => {
  // as an older app version would save it: lists[0] only, no iteration metadata
  mockApi.setLists('2000-01-01', [
    { title: 'Backlog', visible: false, color: '#000000', ordered: true, items: [
      backlogItem('a', 'Later thing', { iterationId: LATER_WEEK }),
      backlogItem('b', 'Odd id', { iterationId: 'sprint-7' }),
      backlogItem('c', 'Leftover', { iterationId: PAST_WEEK }),
      backlogItem('d', 'Plain'),
    ] },
  ], 'backlog');
  await login();
  await openBacklog(page);
  expect(await sectionKeys(page)).toEqual([PAST_WEEK, THIS_WEEK, NEXT_WEEK, LATER_WEEK, 'backlog']);
  await expect(section(page, PAST_WEEK).getByTestId('backlog-section-ended')).toHaveText('Ended');
  await expect(sectionRows(page, PAST_WEEK)).toHaveText([/Leftover/]);
  await expect(sectionRows(page, LATER_WEEK)).toHaveText([/Later thing/]);
  await expect(section(page, LATER_WEEK).getByTestId('backlog-section-name')).toHaveText('Week of 28 Dec');
  await expect(sectionRows(page, 'backlog')).toHaveText([/Odd id/, /Plain/]);
});

test('logged out: planning, creating and collapsing work from localStorage', async ({ page, mockApi }) => {
  await openBacklog(page);
  await expect(page.getByTestId('backlog-empty')).toBeVisible();
  await section(page, NEXT_WEEK).getByTestId('backlog-create').click();
  await createInput(page, NEXT_WEEK).fill('Offline plan');
  await createInput(page, NEXT_WEEK).press('Enter');
  await page.getByTestId('backlog-input').fill('Unplanned');
  await page.getByTestId('backlog-input').press('Enter');
  await row(page, 'Unplanned').getByTestId('backlog-expand').click();
  await row(page, 'Unplanned').getByTestId('backlog-move').selectOption(THIS_WEEK);
  await section(page, THIS_WEEK).getByTestId('backlog-section-edit').click();
  await section(page, THIS_WEEK).getByTestId('backlog-section-goal-input').locator('input').fill('Rest');
  await section(page, THIS_WEEK).getByTestId('backlog-section-editor-save').click();
  await page.reload();
  await expect(sectionRows(page, NEXT_WEEK)).toHaveText([/Offline plan/]);
  await expect(sectionRows(page, THIS_WEEK)).toHaveText([/Unplanned/]);
  await expect(section(page, THIS_WEEK).getByTestId('backlog-section-goal')).toHaveText('Rest');
  const local = await page.evaluate(() => JSON.parse(localStorage.getItem('backlog')));
  expect(local.iterations).toEqual([{ id: THIS_WEEK, goal: 'Rest' }]);
  expect(mockApi.calls('/lists')).toHaveLength(0);
});

test('phone: sections fit the screen, headers stick while scrolling, Move to works', async ({ page, mockApi, login, isMobile }) => {
  test.skip(!isMobile, 'phone layout');
  const many = Array.from({ length: 14 }, (_, i) => backlogItem(`t${i}`, `Task number ${i + 1} with a fairly long title to wrap`));
  mockApi.setLists('2000-01-01', [
    { title: 'Backlog', visible: false, color: '#000000', ordered: true, items: many },
    { title: 'Iterations', visible: false, color: '#000000', items: [{ id: THIS_WEEK, goal: 'A goal long enough to wrap onto a second line on a phone screen' }] },
  ], 'backlog');
  await login();
  await openBacklog(page);
  await expectFitsMobile(page, { name: 'backlog-iterations' });

  // scroll down into the Backlog: its header sticks to the top of the scrolling list
  const scroller = page.getByTestId('backlog-sections');
  await scroller.evaluate((el) => { el.scrollTop = el.scrollHeight / 2; });
  const top = (await scroller.boundingBox()).y;
  const headerBox = await section(page, 'backlog').locator('.header-row').boundingBox();
  expect(Math.abs(headerBox.y - top)).toBeLessThan(2);

  await row(page, 'Task number 3 with a fairly long title to wrap').getByTestId('backlog-expand').click();
  await row(page, 'Task number 3 with a fairly long title to wrap').getByTestId('backlog-move').selectOption(THIS_WEEK);
  await expect(sectionRows(page, THIS_WEEK)).toHaveText([/Task number 3/]);
  await expect.poll(() => savedItems(mockApi).find((i) => i.text.startsWith('Task number 3')).iterationId).toBe(THIS_WEEK);
  await scroller.evaluate((el) => { el.scrollTop = 0; });
  await section(page, THIS_WEEK).getByTestId('backlog-create').click();
  await expectFitsMobile(page, { name: 'backlog-iterations-create' });
});

test('a11y: the sections view has no violations', async ({ page, mockApi, login }) => {
  mockApi.setLists('2000-01-01', [
    { title: 'Backlog', visible: false, color: '#000000', ordered: true, items: [
      backlogItem('a', 'Planned', { iterationId: THIS_WEEK }), backlogItem('b', 'Unplanned'),
    ] },
    { title: 'Iterations', visible: false, color: '#000000', items: [{ id: THIS_WEEK, goal: 'Focus' }] },
  ], 'backlog');
  await login();
  await openBacklog(page);
  await section(page, NEXT_WEEK).getByTestId('backlog-create').click();
  await expectNoA11yViolations(page, { name: 'backlog-iterations' });
});

test.describe('iteration rules (unit)', () => {
  test.skip(({ isMobile }) => isMobile, 'Node-only unit tests run once');

  test('week ids and ranges', () => {
    expect(iterationIdFor('2026-12-09')).toBe(THIS_WEEK);
    expect(iterationIdFor('2026-12-13')).toBe(THIS_WEEK);
    expect(iterationIdFor('2026-12-14')).toBe(NEXT_WEEK);
    expect(iterationRange(LATER_WEEK)).toEqual({ start: '2026-12-28', end: '2027-01-03' });
    expect(iterationRange('wk-2026-12-09')).toBeNull(); // not a Monday
    expect(iterationRange('wk-2026-02-30')).toBeNull();
    expect(iterationRange('sprint-1')).toBeNull();
    expect(defaultIterationName(THIS_WEEK, DAY)).toBe('This week');
    expect(defaultIterationName(NEXT_WEEK, DAY)).toBe('Next week');
    expect(defaultIterationName(LATER_WEEK, DAY)).toBe('Week of 28 Dec');
  });

  test('sections: order, empty weeks, metadata-only later weeks, closed weeks', () => {
    const items = [
      { id: '1', iterationId: LATER_WEEK }, { id: '2' }, { id: '3', iterationId: PAST_WEEK }, { id: '4', iterationId: 'x' },
    ];
    const keys = (s) => s.map((x) => x.key);
    expect(keys(backlogSections(items, [], DAY))).toEqual([PAST_WEEK, THIS_WEEK, NEXT_WEEK, LATER_WEEK, 'backlog']);
    expect(backlogSections(items, [], DAY).at(-1).items.map((i) => i.id)).toEqual(['2', '4']);
    // metadata alone keeps a later week; an ended or closed one without items goes
    const meta = [{ id: 'wk-2027-01-11' }, { id: 'wk-2026-11-23', name: 'Old' }, { id: 'wk-2027-01-18', state: 'closed' }];
    expect(keys(backlogSections([], meta, DAY))).toEqual([THIS_WEEK, NEXT_WEEK, 'wk-2027-01-11', 'backlog']);
  });

  test('planItems moves within and between sections by section index', () => {
    const items = [
      { id: 'a' }, { id: 'w1', iterationId: THIS_WEEK }, { id: 'b' }, { id: 'w2', iterationId: THIS_WEEK }, { id: 'c' },
    ];
    const order = (list) => list.map((i) => `${i.id}${i.iterationId ? '@' : ''}`);
    expect(order(planItems(items, ['c'], THIS_WEEK, 1, [], 'now'))).toEqual(['a', 'w1@', 'b', 'c@', 'w2@']);
    expect(order(planItems(items, ['c'], THIS_WEEK, Infinity, [], 'now'))).toEqual(['a', 'w1@', 'b', 'w2@', 'c@']);
    expect(order(planItems(items, ['w2'], null, 0, [], 'now'))).toEqual(['w2', 'a', 'w1@', 'b', 'c']);
    expect(order(planItems(items, ['a'], null, 2, [], 'now'))).toEqual(['w1@', 'b', 'w2@', 'c', 'a']);
    expect(order(planItems(items, ['a'], NEXT_WEEK, 0, [], 'now'))).toEqual(['w1@', 'b', 'w2@', 'c', 'a@']);
    expect(planItems(items, ['a'], NEXT_WEEK, 0, [], 'now').at(-1)).toEqual({ id: 'a', iterationId: NEXT_WEEK, updatedAt: 'now' });
    expect(items[0]).toEqual({ id: 'a' }); // not changed in place
  });

  test('pasted lines and iteration metadata', () => {
    expect(tasksFromPaste('- one\n* two\n\n  3. three \n• four\n[ ] five\n- [x] six')).toEqual(['one', 'two', 'three', 'four', 'five', 'six']);
    expect(tasksFromPaste(Array.from({ length: 60 }, (_, i) => `t${i}`).join('\n'))).toHaveLength(50);
    let meta = setIterationMeta([], NEXT_WEEK, { name: ' Launch ', goal: '' });
    expect(meta).toEqual([{ id: NEXT_WEEK, name: 'Launch' }]);
    meta = setIterationMeta(meta, NEXT_WEEK, { goal: 'Ship' });
    expect(meta).toEqual([{ id: NEXT_WEEK, name: 'Launch', goal: 'Ship' }]);
    meta = setIterationMeta(meta, NEXT_WEEK, { name: '' });
    expect(meta).toEqual([{ id: NEXT_WEEK, goal: 'Ship' }]);
  });
});
