// T-037: one look per button variant across pages, and one set of dialog rules for every modal
// (GenericModal and the calendar Drawer, both on src/dialog.js). Both projects.
const { test, expect } = require('./support/fixtures');

const DAY = '2026-12-09'; // "today", a Wednesday

const dayItem = (text, extra = {}) => ({
  textString: text, scheduledDate: DAY, scheduledTime: '10:00am', scheduledStartTime: '10:00am',
  scheduledEndTime: '11:00am', taskTimeEstimate: 60, complete: false, ...extra,
});

/** Fixed "today" with a running clock (debounced saves and Vue click timing need time to pass). */
async function openAt(page, path, { boardView = 'board' } = {}) {
  await page.addInitScript((v) => {
    if (!sessionStorage.getItem('__e2e_view')) {
      localStorage.setItem('dashboard:calendarView', 'day');
      localStorage.setItem('board:view', v);
      sessionStorage.setItem('__e2e_view', '1');
    }
  }, boardView);
  await page.clock.install({ time: new Date(`${DAY}T08:00:00`) });
  await page.goto(path);
}

/** Variant + size and the computed look of every visible BaseButton (round icon-only buttons aside: ×, the board's +). */
async function buttonLooks(page) {
  await page.addStyleTag({ content: '*, *::before, *::after { transition: none !important; }' });
  await page.mouse.move(0, 0); // no hover state
  return page.$$eval('.base-btn', (els) => els
    .filter((el) => el.getClientRects().length && !['Close', 'Add task'].includes(el.getAttribute('aria-label')))
    .map((el) => {
      const cs = getComputedStyle(el);
      const pick = (re) => ([...el.classList].find((c) => re.test(c)) || '?').replace('base-btn--', '');
      return {
        key: `${pick(/^base-btn--(primary|secondary|danger|ghost)$/)} ${pick(/^base-btn--(sm|md)$/)}`,
        text: el.textContent.trim(),
        look: { background: cs.backgroundColor, radius: cs.borderRadius, padding: cs.padding },
      };
    }));
}

/** A point on the overlay that isn't covered by the dialog or anything else. */
async function backdropPoint(page, overlaySelector) {
  const point = await page.evaluate((sel) => {
    const overlay = document.querySelector(sel);
    const w = window.innerWidth;
    const h = window.innerHeight;
    const candidates = [[w - 6, h - 6], [6, h - 6], [w - 6, 6], [w / 2, h - 6], [w / 2, 6], [w * 0.1, h / 2]];
    return candidates.find(([x, y]) => document.elementFromPoint(x, y) === overlay) || null;
  }, overlaySelector);
  expect(point, 'a visible patch of backdrop').not.toBeNull();
  return point;
}

const focusInDialog = (page) => page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]'));

/**
 * The dialog rules: role=dialog with a name, focus moves in, Tab and Shift+Tab stay in, Escape closes
 * and gives focus back to the opener, and the backdrop closes it unless it is persistent.
 */
async function expectDialogRules(page, { open, opener, name, overlay = '.modal-overlay', persistent = false }) {
  await open();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAttribute('aria-modal', 'true');
  await expect(dialog).toHaveAccessibleName(name);
  await expect.poll(() => focusInDialog(page)).toBe(true);

  for (let i = 0; i < 12; i += 1) {
    await page.keyboard.press('Tab');
    expect(await focusInDialog(page), `Tab ${i + 1} stays in the dialog`).toBe(true);
  }
  for (let i = 0; i < 4; i += 1) {
    await page.keyboard.press('Shift+Tab');
    expect(await focusInDialog(page), `Shift+Tab ${i + 1} stays in the dialog`).toBe(true);
  }

  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();

  await open();
  await expect(dialog).toBeVisible();
  const [x, y] = await backdropPoint(page, overlay);
  await page.mouse.click(x, y);
  if (persistent) {
    await expect(dialog).toBeVisible(); // a stray click doesn't throw the form away
    await page.keyboard.press('Escape'); // Escape still works, even with focus pulled out by the click
    await expect(dialog).toHaveCount(0);
  } else {
    await expect(dialog).toHaveCount(0);
  }
}

test.describe('logged out', () => {
  test('settings: one look per variant; Save (primary) and Revert (secondary) differ', async ({ page }) => {
    await page.goto('/settings');
    const save = page.getByRole('button', { name: 'Save', exact: true });
    const revert = page.getByRole('button', { name: 'Revert' });
    await expect(save).toBeVisible();
    await expect(save).toHaveClass(/base-btn--primary/);
    await expect(revert).toHaveClass(/base-btn--secondary/);
    const looks = await buttonLooks(page);
    const of = (text) => looks.find((b) => b.text === text).look;
    expect(of('Save')).not.toEqual(of('Revert'));
  });

  test('study: the folder and study settings modals follow the dialog rules', async ({ page }) => {
    await page.goto('/study');
    const newFolder = page.getByRole('button', { name: 'New Folder' });
    const gear = page.getByRole('button', { name: 'Study settings' });
    await expect(newFolder).toBeVisible();

    await expectDialogRules(page, { open: () => newFolder.click(), opener: newFolder, name: 'New Folder' });
    await expectDialogRules(page, { open: () => gear.click(), opener: gear, name: 'Study Settings' });
  });
});

test.describe('logged in', () => {
  test.beforeEach(async ({ mockApi, login }) => {
    mockApi.setLists('2000-01-01', [
      { title: 'Backlog', visible: false, color: '#000000', items: [{ id: 'a', textString: 'Old idea', createdAt: '2026-12-01T10:00:00.000Z' }] },
    ], 'backlog');
    mockApi.setLists(DAY, [{ title: 'Daily List', color: '#2196f3', visible: true, items: [dayItem('Dentist', { itemId: 'de' })] }]);
    mockApi.setStreaks([
      { streak_id: 11, title: 'Read', goal: 5, current_streak: 3, highest_streak: 7, days: 127, last_updated: '2026-12-08', color: '#FF0000' },
    ]);
    mockApi.streaksToday = DAY;
    await login();
  });

  test('buttons of one variant look the same on Settings, the backlog confirm, Study and the habit modal', async ({ page }) => {
    const all = [];
    const collect = async (where) => {
      for (const b of await buttonLooks(page)) all.push({ ...b, where });
    };

    await page.goto('/settings');
    await expect(page.getByRole('button', { name: 'Revert' })).toBeVisible();
    await collect('settings');

    await openAt(page, '/board', { boardView: 'backlog' });
    await page.locator('[data-testid="backlog-item"][data-text="Old idea"]').getByTestId('backlog-delete').click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await collect('backlog confirm');
    await page.keyboard.press('Escape');

    await page.goto('/study');
    await page.getByRole('button', { name: 'New Folder' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await collect('folder modal');
    await page.keyboard.press('Escape');

    await page.goto('/Streaks');
    await page.getByTestId('habit-add').locator('button').click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await collect('habit modal');

    // every variant shows up somewhere, and each (variant, size) has exactly one look
    const keys = new Set(all.map((b) => b.key));
    for (const v of ['primary md', 'secondary md', 'danger md']) expect(keys, v).toContain(v);
    expect(all.filter((b) => b.key.includes('?')), 'BaseButtons without a variant/size class').toEqual([]);
    for (const key of keys) {
      const looks = new Map();
      for (const b of all.filter((x) => x.key === key)) {
        const id = JSON.stringify(b.look);
        if (!looks.has(id)) looks.set(id, []);
        looks.get(id).push(`${b.where}: ${b.text}`);
      }
      expect([...looks.entries()], `${key} buttons share one look`).toHaveLength(1);
    }
  });

  test('backlog delete confirm and habit modal (persistent) follow the dialog rules', async ({ page }) => {
    await openAt(page, '/board', { boardView: 'backlog' });
    const del = page.locator('[data-testid="backlog-item"][data-text="Old idea"]').getByTestId('backlog-delete');
    await expectDialogRules(page, { open: () => del.click(), opener: del, name: 'Delete backlog task' });
    await expect(page.locator('[data-testid="backlog-item"][data-text="Old idea"]')).toBeVisible(); // Escape = cancel

    await page.goto('/Streaks'); // the clock from openAt keeps running
    const add = page.getByTestId('habit-add').locator('button');
    await expectDialogRules(page, { open: () => add.click(), opener: add, name: 'Create habit', persistent: true });
  });

  test('the board\'s "Add task" sheet follows the dialog rules (T-055)', async ({ page, isMobile }) => {
    await openAt(page, '/board');
    const opener = isMobile ? page.getByTestId('board-fab') : page.getByTestId('kanban-add-todo');
    await expectDialogRules(page, { open: () => opener.click(), opener, name: 'Add task' });
  });

  test('the list colour drawer follows the dialog rules and leaves the event card open', async ({ page, isMobile }) => {
    test.skip(isMobile, 'the day calendar is beside the list on desktop only');
    await openAt(page, '/');
    await page.locator('.events .event').filter({ hasText: 'Dentist' }).click();
    const more = page.locator('.event-card').getByRole('button', { name: 'List settings' });
    await expect(more).toBeVisible();
    await expectDialogRules(page, {
      open: () => more.click(), opener: more, name: /^(Daily List|List Settings)$/, overlay: '.drawer-overlay',
    });
    await expect(page.locator('.event-card')).toBeVisible();
  });
});
