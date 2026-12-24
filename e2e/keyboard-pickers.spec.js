// T-077: the shared Dropdown (WAI-ARIA listbox) and DateInput (calendar grid) work from the keyboard,
// and DateInput reaches years after the current one. Driven on the Board page: the filter bar's List
// dropdown, the top row's Day picker and the Add task sheet (a dialog around both widgets).
const { test, expect } = require('./support/fixtures');

const DAY = '2026-12-09'; // a Wednesday
const MAX_YEAR = String(new Date(`${DAY}T12:00:00`).getFullYear() + 10);

const item = (id, text) => ({
  itemId: id, textString: text, scheduledDate: DAY, scheduledTime: '9:00am', scheduledStartTime: '9:00am',
  scheduledEndTime: '9:30am', taskTimeEstimate: 30, complete: false,
});

test.beforeEach(async ({ page, mockApi, login }) => {
  mockApi.setLists(DAY, [
    { title: 'Work', color: '#e53935', visible: true, items: [item('w1', 'Write report')] },
    { title: 'Home', color: '#43a047', visible: true, items: [item('h1', 'Laundry')] },
  ]);
  await login();
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('__e2e_view')) {
      localStorage.setItem('board:view', 'board');
      sessionStorage.setItem('__e2e_view', '1');
    }
  });
  await page.clock.setFixedTime(new Date(`${DAY}T08:00:00`));
  await page.goto('/board');
  await expect(page.getByTestId('kanban-card')).toHaveCount(2);
});

const listButton = (page) => page.getByTestId('filter-list').locator('.dropdown-button');
const listbox = (page) => page.getByTestId('filter-list').getByRole('listbox');
const cards = (page) => page.getByTestId('kanban-card');

/** The option the listbox's aria-activedescendant points at. */
async function activeOption(page, box) {
  const id = await box.getAttribute('aria-activedescendant');
  return id ? page.locator(`[id="${id}"]`) : null;
}

test.describe('Dropdown', () => {
  test('arrows, Home/End, Enter, Escape and Tab choose options; ARIA follows', async ({ page }) => {
    const button = listButton(page);
    await expect(button).toHaveAttribute('aria-haspopup', 'listbox');
    await expect(button).toHaveAttribute('aria-expanded', 'false');
    await expect(button).toContainText('All lists');

    // ArrowDown opens on the selected option; focus moves onto the list
    await button.focus();
    await page.keyboard.press('ArrowDown');
    await expect(listbox(page)).toBeFocused();
    await expect(button).toHaveAttribute('aria-expanded', 'true');
    await expect(button).toHaveAttribute('aria-controls', await listbox(page).getAttribute('id'));
    await expect(listbox(page).getByRole('option')).toHaveText([/All lists/, /Work/, /Home/]);
    await expect(listbox(page).getByRole('option', { name: 'All lists' })).toHaveAttribute('aria-selected', 'true');
    await expect(await activeOption(page, listbox(page))).toHaveText(/All lists/);

    await page.keyboard.press('ArrowDown');
    await expect(await activeOption(page, listbox(page))).toHaveText(/Work/);
    await page.keyboard.press('End');
    await expect(await activeOption(page, listbox(page))).toHaveText(/Home/);
    await page.keyboard.press('ArrowDown'); // stays on the last
    await expect(await activeOption(page, listbox(page))).toHaveText(/Home/);
    await page.keyboard.press('Home');
    await expect(await activeOption(page, listbox(page))).toHaveText(/All lists/);
    await page.keyboard.press('ArrowDown');

    // Enter chooses; the list closes and focus is back on the button
    await page.keyboard.press('Enter');
    await expect(listbox(page)).toHaveCount(0);
    await expect(button).toBeFocused();
    await expect(button).toHaveAttribute('aria-expanded', 'false');
    await expect(button).toContainText('Work');
    await expect(cards(page)).toHaveText([/Write report/]);

    // Escape closes without choosing
    await page.keyboard.press('Enter'); // the button opens it
    await expect(listbox(page)).toBeFocused();
    await expect(listbox(page).getByRole('option', { name: 'Work' })).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Escape');
    await expect(listbox(page)).toHaveCount(0);
    await expect(button).toBeFocused();
    await expect(button).toContainText('Work');

    // Tab keeps the highlighted option (like a native select) and moves on
    await page.keyboard.press('ArrowUp');
    await expect(listbox(page)).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(await activeOption(page, listbox(page))).toHaveText(/Home/);
    await page.keyboard.press('Tab');
    await expect(listbox(page)).toHaveCount(0);
    await expect(button).toContainText('Home');
    await expect(cards(page)).toHaveText([/Laundry/]);
    await expect(button).not.toBeFocused();

    // typing jumps to a matching option
    await button.focus();
    await page.keyboard.press('Space');
    await page.keyboard.type('w');
    await expect(await activeOption(page, listbox(page))).toHaveText(/Work/);
    await page.keyboard.press('Enter');
    await expect(button).toContainText('Work');
  });

  test('Escape in a dropdown inside the Add task sheet closes only the dropdown', async ({ page, isMobile }) => {
    if (isMobile) await page.getByTestId('board-fab').tap();
    else await page.getByTestId('kanban-column-todo').getByTestId('kanban-add-todo').click();
    const sheet = page.getByRole('dialog', { name: 'Add task' });
    await expect(sheet).toBeVisible();
    const button = sheet.getByTestId('task-sheet-list').locator('.dropdown-button');
    await button.focus();
    await page.keyboard.press('Enter');
    const box = sheet.getByTestId('task-sheet-list').getByRole('listbox');
    await expect(box).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(box).toHaveCount(0);
    await expect(sheet).toBeVisible();
    await expect(button).toBeFocused();
  });
});

test.describe('DateInput', () => {
  const field = (page) => page.locator('.top-row').getByRole('textbox', { name: 'Day' });
  const calendar = (page) => page.locator('.top-row .calendar');
  const grid = (page) => calendar(page).getByRole('grid');
  const focusedDate = (page) => page.evaluate(() => document.activeElement?.getAttribute('data-date'));

  test('the calendar works from the keyboard and goes past the current year', async ({ page }) => {
    await field(page).focus();
    await page.keyboard.press('ArrowDown');
    await expect(calendar(page)).toBeVisible();
    await expect(grid(page)).toHaveAttribute('aria-label', 'December 2026');
    // focus starts on the selected day
    await expect.poll(() => focusedDate(page)).toBe(DAY);
    await expect(grid(page).locator(`[data-date="${DAY}"]`)).toHaveAttribute('aria-selected', 'true');
    await expect(grid(page).locator(`[data-date="${DAY}"]`)).toHaveAttribute('tabindex', '0');

    await page.keyboard.press('ArrowRight');
    await expect.poll(() => focusedDate(page)).toBe('2026-12-10');
    await page.keyboard.press('ArrowDown');
    await expect.poll(() => focusedDate(page)).toBe('2026-12-17');
    await page.keyboard.press('ArrowLeft');
    await expect.poll(() => focusedDate(page)).toBe('2026-12-16');
    await page.keyboard.press('ArrowUp');
    await expect.poll(() => focusedDate(page)).toBe(DAY);
    await page.keyboard.press('Home'); // Sunday
    await expect.poll(() => focusedDate(page)).toBe('2026-12-06');
    await page.keyboard.press('End'); // Saturday
    await expect.poll(() => focusedDate(page)).toBe('2026-12-12');

    // into next year (the year list used to stop at the current one)
    await page.keyboard.press('PageDown');
    await expect.poll(() => focusedDate(page)).toBe('2027-01-12');
    await expect(grid(page)).toHaveAttribute('aria-label', 'January 2027');
    await page.keyboard.press('Shift+PageDown');
    await expect.poll(() => focusedDate(page)).toBe('2028-01-12');
    await page.keyboard.press('PageUp');
    await expect.poll(() => focusedDate(page)).toBe('2027-12-12');

    // Enter picks it: the calendar closes, focus is back on the field, the board shows that day
    await page.keyboard.press('Enter');
    await expect(calendar(page)).toHaveCount(0);
    await expect(field(page)).toBeFocused();
    await expect(field(page)).toHaveValue(/Dec 12, 2027/);

    // Escape closes without changing the day
    await page.keyboard.press('Enter');
    await expect.poll(() => focusedDate(page)).toBe('2027-12-12');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Escape');
    await expect(calendar(page)).toHaveCount(0);
    await expect(field(page)).toBeFocused();
    await expect(field(page)).toHaveValue(/Dec 12, 2027/);
  });

  test(`the year list runs to ${MAX_YEAR} and is keyboard-usable`, async ({ page }) => {
    await field(page).focus();
    await page.keyboard.press('Enter');
    await expect.poll(() => focusedDate(page)).toBe(DAY);
    // Shift+Tab: Next month, then the year dropdown
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Shift+Tab');
    const yearButton = calendar(page).locator('.dropdown-button');
    await expect(yearButton).toBeFocused();
    await expect(yearButton).toHaveAccessibleName('Year, 2026');
    await page.keyboard.press('Enter');
    const years = calendar(page).getByRole('listbox', { name: 'Year' });
    await expect(years).toBeFocused();
    await expect(years.getByRole('option').first()).toHaveText(MAX_YEAR);
    await page.keyboard.press('Home');
    await page.keyboard.press('Enter');
    await expect(years).toHaveCount(0);
    await expect(grid(page)).toHaveAttribute('aria-label', `December ${MAX_YEAR}`);
    await expect(yearButton).toBeFocused();

    // Tab back to the grid: it lands on one day of the shown month, Space picks it
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await expect.poll(() => focusedDate(page)).toBe(`${MAX_YEAR}-12-01`);
    await page.keyboard.press('Space');
    await expect(calendar(page)).toHaveCount(0);
    await expect(field(page)).toHaveValue(new RegExp(`Dec 1, ${MAX_YEAR}`));
  });

  test('Escape in the date picker inside the Add task sheet closes only the calendar', async ({ page, isMobile }) => {
    if (isMobile) await page.getByTestId('board-fab').tap();
    else await page.getByTestId('kanban-column-todo').getByTestId('kanban-add-todo').click();
    const sheet = page.getByRole('dialog', { name: 'Add task' });
    await expect(sheet).toBeVisible();
    const dayField = sheet.getByRole('textbox', { name: 'Day' });
    await dayField.focus();
    await page.keyboard.press('ArrowDown');
    await expect(sheet.locator('.calendar')).toBeVisible();
    await expect.poll(() => focusedDate(page)).toBe(DAY);
    await page.keyboard.press('Escape');
    await expect(sheet.locator('.calendar')).toHaveCount(0);
    await expect(sheet).toBeVisible();
    await expect(dayField).toBeFocused();
  });
});
