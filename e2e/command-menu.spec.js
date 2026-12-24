// T-053: the command menu (Ctrl/Cmd+K, or the search button in the phone's top bar). Type a task and
// press Enter to add it to a day ("Dentist tomorrow 3pm"), or pick a page / dashboard view / "New
// recurring task" with the keyboard or the mouse. Node unit tests of src/commandParse.js first.
const { test, expect } = require('./support/fixtures');
const { expectFitsMobile } = require('./support/mobile-layout');
const { expectNoA11yViolations } = require('./support/a11y');
const { parseTaskLine, filterCommands, resolveDayWord } = require('../src/commandParse.js');

const TODAY = '2026-12-09';    // a Wednesday
const TOMORROW = '2026-12-10';

const item = (text, start, end, extra = {}) => ({
  textString: text, scheduledDate: TODAY, scheduledTime: start, scheduledStartTime: start,
  scheduledEndTime: end, taskTimeEstimate: 30, complete: false, ...extra,
});

const menu = (page) => page.getByRole('dialog', { name: 'Command menu' });
const input = (page) => menu(page).getByRole('combobox');
const option = (page, name) => menu(page).getByRole('option', { name, exact: typeof name === 'string' });
const savedItems = (mockApi, date) => (mockApi.getLists(date) || []).flatMap((l) => l.items || []);
const saved = (mockApi, date, text) => savedItems(mockApi, date).find((i) => i.textString === text);

/** `path` with "today" = TODAY 08:00 (running clock: list saves are a lodash debounce), Day view. */
async function open(page, path) {
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('__e2e_view')) {
      localStorage.setItem('dashboard:calendarView', 'day');
      sessionStorage.setItem('__e2e_view', '1');
    }
  });
  await page.clock.install({ time: new Date(`${TODAY}T08:00:00`) });
  await page.goto(path);
}

/** Open the menu the way a user would: the top bar's search button on a phone, Ctrl+K on desktop. */
async function openMenu(page, isMobile) {
  if (isMobile) await page.getByTestId('command-menu-open').tap();
  else await page.keyboard.press('Control+k');
  await expect(menu(page)).toBeVisible();
  await expect(input(page)).toBeFocused();
}

test.describe('parser (unit)', () => {
  test.skip(({ isMobile }) => isMobile, 'Node-only unit tests run once');

  test('day words, times and durations', () => {
    expect(parseTaskLine('Dentist tomorrow 3pm', TODAY)).toMatchObject({
      text: 'Dentist', date: TOMORROW, dayGiven: true, startTime: '3:00pm', minutes: null,
    });
    expect(parseTaskLine('Plan sprint', TODAY)).toMatchObject({ text: 'Plan sprint', date: TODAY, dayGiven: false, startTime: null });
    expect(parseTaskLine('Gym today 6pm 45m', TODAY)).toMatchObject({ text: 'Gym', date: TODAY, startTime: '6:00pm', minutes: 45 });
    expect(parseTaskLine('Call mum tmrw', TODAY)).toMatchObject({ text: 'Call mum', date: TOMORROW });
    // weekdays: the next one, today included; "next <day>" is that day in next week (Monday start)
    expect(parseTaskLine('Pay rent fri', TODAY)).toMatchObject({ text: 'Pay rent', date: '2026-12-11' });
    expect(parseTaskLine('Review on Monday at 9', TODAY)).toMatchObject({ text: 'Review', date: '2026-12-14', startTime: '9:00am' });
    expect(parseTaskLine('Standup wed', TODAY)).toMatchObject({ date: TODAY });
    expect(parseTaskLine('Retro next fri', TODAY)).toMatchObject({ text: 'Retro', date: '2026-12-18' });
    expect(resolveDayWord('mon', '2026-12-13', 'next')).toBe('2026-12-14'); // from a Sunday
    expect(resolveDayWord('sun', '2026-12-14', 'next')).toBe('2026-12-27'); // from a Monday
    // the last day word counts; a lone day word stays the title
    expect(parseTaskLine('Plan Monday meeting tomorrow', TODAY)).toMatchObject({ text: 'Plan Monday meeting', date: TOMORROW });
    expect(parseTaskLine('Tomorrow', TODAY)).toMatchObject({ text: 'Tomorrow', date: TODAY, dayGiven: false });
    // whole words only
    expect(parseTaskLine('Saturn report', TODAY)).toMatchObject({ text: 'Saturn report', date: TODAY });
  });

  test('command filter: every typed word starts a word of the label or keywords', () => {
    const cmds = [{ label: 'Settings', keywords: 'theme' }, { label: 'Week view', keywords: 'switch calendar' }, { label: 'Board' }];
    expect(filterCommands(cmds, '').map((c) => c.label)).toEqual(['Settings', 'Week view', 'Board']);
    expect(filterCommands(cmds, 'sett').map((c) => c.label)).toEqual(['Settings']);
    expect(filterCommands(cmds, 'THEME').map((c) => c.label)).toEqual(['Settings']);
    expect(filterCommands(cmds, 'switch wee').map((c) => c.label)).toEqual(['Week view']);
    expect(filterCommands(cmds, 'oard')).toEqual([]);
  });
});

test.describe('logged in', () => {
  test.beforeEach(async ({ login, mockApi }) => {
    await login();
    mockApi.setLists(TODAY, [{ title: 'Daily List', color: '#2196f3', visible: true, items: [
      item('Write report', '10:00am', '11:00am'),
    ] }]);
  });

  test('Ctrl+K opens and closes the menu on every page; Escape closes it and focus returns', async ({ page, isMobile }) => {
    test.skip(isMobile, 'keyboard shortcut: desktop');
    await open(page, '/settings');
    const save = page.getByTestId('settings-save');
    await save.focus();
    await page.keyboard.press('Control+k');
    await expect(menu(page)).toBeVisible();
    await expect(input(page)).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(menu(page)).toHaveCount(0);
    await expect(save).toBeFocused();
    // Ctrl+K again closes it, focus back too
    await page.keyboard.press('Control+k');
    await expect(menu(page)).toBeVisible();
    await page.keyboard.press('Control+k');
    await expect(menu(page)).toHaveCount(0);
    await expect(save).toBeFocused();
    // Cmd+K (Mac) works too
    await page.keyboard.press('Meta+k');
    await expect(menu(page)).toBeVisible();
    await page.keyboard.press('Escape');

    for (const path of ['/', '/board', '/Streaks', '/study', '/Stats', '/about-me']) {
      await page.goto(path);
      await expect(page.locator('.app-content')).toBeVisible();
      await page.keyboard.press('Control+k');
      await expect(menu(page), path).toBeVisible();
      await expect(input(page), path).toBeFocused();
      await page.keyboard.press('Control+k');
      await expect(menu(page), path).toHaveCount(0);
    }
  });

  test('"Dentist tomorrow 3pm" + Enter saves it on tomorrow at 3:00pm; the toast opens that day', async ({ page, mockApi, isMobile }) => {
    await open(page, '/settings');
    await openMenu(page, isMobile);
    await input(page).fill('Dentist tomorrow 3pm');
    const add = option(page, /Add task: Dentist/);
    await expect(add).toHaveAttribute('aria-selected', 'true'); // first item while typing
    await expect(add.getByTestId('command-add-day')).toHaveText('Tomorrow');
    await expect(add).toContainText('3:00pm');
    await page.keyboard.press('Enter');

    await expect(menu(page)).toHaveCount(0);
    const toast = page.getByTestId('toast');
    await expect(toast).toContainText("Added 'Dentist' to Thu 10 Dec");
    await expect.poll(() => saved(mockApi, TOMORROW, 'Dentist'), { timeout: 6000 }).toMatchObject({
      textString: 'Dentist', scheduledDate: TOMORROW, scheduledStartTime: '3:00pm', scheduledEndTime: '3:30pm',
      taskTimeEstimate: 30, source: 'manual', complete: false,
    });
    expect(savedItems(mockApi, TODAY).map((i) => i.textString)).toEqual(['Write report']);

    await toast.getByRole('button', { name: 'View' }).click();
    await expect(page).toHaveURL(/\/$/); // the ?date= / ?view= request is removed once applied
    await expect(page.locator('.ListItem li .item-text')).toHaveText(['Dentist']);
  });

  test('a task for the open day goes into the open list and is saved with it', async ({ page, mockApi, isMobile }) => {
    await open(page, '/');
    await expect(page.locator('.ListItem li .item-text')).toHaveText(['Write report']);
    await openMenu(page, isMobile);
    await input(page).fill('Gym 6pm 45m');
    await expect(option(page, /Add task: Gym/).getByTestId('command-add-day')).toHaveText('Today');
    await page.keyboard.press('Enter');
    await expect(page.locator('.ListItem li .item-text')).toHaveText(['Write report', 'Gym']);
    await expect.poll(() => saved(mockApi, TODAY, 'Gym'), { timeout: 6000 }).toMatchObject({
      scheduledStartTime: '6:00pm', scheduledEndTime: '6:45pm', taskTimeEstimate: 45,
    });
    expect(saved(mockApi, TODAY, 'Write report')).toBeTruthy();
  });

  test('navigation with the keyboard alone: pages, dashboard views, new recurring task', async ({ page, isMobile }) => {
    test.skip(isMobile, 'keyboard: desktop');
    await open(page, '/settings');

    // with nothing typed, every command is listed; ↑ from the first wraps to the last
    await page.keyboard.press('Control+k');
    await expect(option(page, 'Dashboard')).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('ArrowUp');
    await expect(option(page, 'New recurring task')).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await expect(option(page, 'Board')).toHaveAttribute('aria-selected', 'true');
    await expect(input(page)).toHaveAttribute('aria-activedescendant', 'command-option-go-board');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/board$/);
    await expect(page.getByTestId('kanban')).toBeVisible();

    // typing filters; "Add task" stays first, ↓ picks the match
    await page.keyboard.press('Control+k');
    await page.keyboard.type('week');
    await expect(menu(page).getByRole('option')).toHaveCount(2);
    await page.keyboard.press('ArrowDown');
    await expect(option(page, 'Week view')).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByTestId('view-week')).toHaveAttribute('aria-pressed', 'true');

    // already on the dashboard: switch view again
    await page.keyboard.press('Control+k');
    await page.keyboard.type('day view');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('view-day')).toHaveAttribute('aria-pressed', 'true');
    await expect(page).toHaveURL(/\/$/);

    // New recurring task: Settings with the new-rule form open and its Task field focused
    await page.keyboard.press('Control+k');
    await page.keyboard.type('recurring');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('rt-form')).toBeVisible();
    await expect(page.getByTestId('rt-text')).toBeFocused();
    await expect(page).toHaveURL(/\/settings$/);
  });

  test('the mouse works too; it doesn\'t open over another dialog', async ({ page, isMobile }) => {
    await open(page, '/settings');
    await openMenu(page, isMobile);
    await option(page, 'Streaks').click();
    await expect(page).toHaveURL(/\/Streaks$/);
    await expect(menu(page)).toHaveCount(0);

    if (isMobile) return; // Ctrl+K: desktop
    await page.goto('/board');
    await page.getByTestId('kanban-add-todo').click();
    await expect(page.getByRole('dialog', { name: 'Add task' })).toBeVisible();
    await page.keyboard.press('Control+k');
    await expect(menu(page)).toHaveCount(0);
    await expect(page.getByRole('dialog')).toHaveCount(1);
  });

  test('a day that can\'t be loaded: an error, the text stays, nothing is lost', async ({ page, mockApi, isMobile }) => {
    await open(page, '/settings');
    await openMenu(page, isMobile);
    mockApi.listFailures = { getList: 500 };
    await input(page).fill('Dentist tomorrow 3pm');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('command-error')).toContainText("Couldn't add 'Dentist' to Thu 10 Dec");
    await expect(input(page)).toHaveValue('Dentist tomorrow 3pm');
    expect(savedItems(mockApi, TOMORROW)).toEqual([]);

    mockApi.listFailures = {};
    await page.keyboard.press('Enter');
    await expect(menu(page)).toHaveCount(0);
    await expect.poll(() => saved(mockApi, TOMORROW, 'Dentist'), { timeout: 6000 }).toBeTruthy();
  });

  test('axe passes with the menu open', async ({ page, isMobile }) => {
    await open(page, '/');
    await expect(page.locator('.ListItem li .item-text')).toHaveText(['Write report']);
    await openMenu(page, isMobile);
    await expectNoA11yViolations(page, { name: 'command-menu', include: '.command-menu [data-testid="modal"]' });
    await input(page).fill('Dentist tomorrow 3pm 45m');
    await expect(option(page, /Add task: Dentist/)).toBeVisible();
    await expectNoA11yViolations(page, { name: 'command-menu-typed', include: '.command-menu [data-testid="modal"]' });
  });

  test('phones: the top bar button opens a full-width sheet', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'phones only');
    await open(page, '/');
    const button = page.getByTestId('command-menu-open');
    await expect(button).toBeVisible();
    // it sits in the top bar, clear of the dashboard's view switch
    const b = await button.boundingBox();
    const v = await page.locator('.view-switch').boundingBox();
    expect(b.y + b.height).toBeLessThanOrEqual(52);
    expect(v.x + v.width).toBeLessThanOrEqual(b.x);
    await expectFitsMobile(page, { name: 'command-menu-dashboard' });

    await openMenu(page, true);
    const viewport = page.viewportSize();
    const sheet = await menu(page).boundingBox();
    expect(Math.round(sheet.width)).toBe(viewport.width);
    expect(Math.round(sheet.y + sheet.height)).toBe(viewport.height); // docked to the bottom
    await expectFitsMobile(page, { name: 'command-menu-open' });

    await menu(page).getByRole('button', { name: 'Close' }).tap();
    await expect(menu(page)).toHaveCount(0);
    await expect(button).toBeFocused();
  });
});
