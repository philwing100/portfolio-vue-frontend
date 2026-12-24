// T-041: automated accessibility check (axe-core) on every page, desktop and mobile.
// Fails on serious/critical violations; see e2e/support/a11y.js for the rule set and the allowlist.
const { test, expect } = require('./support/fixtures');
const { expectNoA11yViolations, USER_COLOURS, THIRD_PARTY } = require('./support/a11y');

const TODAY = '2026-12-09';
const SET_ID = '7d0c1d4e-1111-4e7a-9a63-000000000001';

const item = (text, extra = {}) => ({
  textString: text, scheduledDate: TODAY, scheduledTime: '9:00am', scheduledStartTime: '9:00am',
  scheduledEndTime: '9:30am', taskTimeEstimate: 30, complete: false, ...extra,
});

/** A logged-in deck with two cards (GET /flashcards/sets/:id). */
function fakeDeck(mockApi) {
  const card = (n, term, definition) => ({
    card_id: `7d0c1d4e-2222-4e7a-9a63-00000000000${n}`, set_id: SET_ID, user_id: 1, term, definition,
    content_hash: 'x'.repeat(64), ease_factor: '2.50', interval_days: 0, repetitions: 0, due_date: TODAY, last_reviewed: null,
  });
  const set = { set_id: SET_ID, user_id: 1, title: 'Networks', description: null, tags: [], folder_id: null };
  mockApi.on('GET', `/flashcards/sets/${SET_ID}`, (route) => route.fulfill({
    status: 200, contentType: 'application/json', headers: mockApi.cors(),
    body: JSON.stringify({ success: true, data: { ...set, cards: [card(1, 'Latency', 'Delay'), card(2, 'Jitter', 'Variation')] } }),
  }));
}

/** Opens `path` with "today" = TODAY and the Day view (the list is on screen on both projects). */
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

test.describe('logged in', () => {
  test.beforeEach(async ({ login }) => { await login(); });

  test('dashboard: Day view, then with the item editor open', async ({ page, mockApi }) => {
    mockApi.setLists(TODAY, [{ title: 'Daily List', color: '#2196f3', visible: true, items: [
      item('Write report', { description: 'notes', attempts: 1 }), item('Gym', { complete: true }),
    ] }]);
    await open(page, '/');
    const row = page.locator('.ListItem li').filter({ hasText: 'Write report' });
    await expect(row).toBeVisible();
    await expectNoA11yViolations(page, { name: 'dashboard' });

    await row.locator('.item-text').click();
    await expect(page.getByRole('button', { name: 'Delete task' })).toBeVisible();
    // Move the mouse off the row: its grey :hover background is a known contrast issue (KNOWN_HOVER in support/a11y.js).
    await page.mouse.move(1, 1);
    await expectNoA11yViolations(page, { name: 'dashboard-editor' });

    // the list menu (rename / switch / add lists)
    await page.getByTestId('list-dropdown').click();
    await expect(page.locator('.list-dropdown-menu')).toBeVisible();
    await page.mouse.move(1, 1);
    await expectNoA11yViolations(page, { name: 'dashboard-list-menu' });
  });

  test('board', async ({ page, mockApi }) => {
    mockApi.setLists(TODAY, [{ title: 'Daily List', color: '#2196f3', visible: true, items: [item('Write report')] }]);
    await open(page, '/board');
    await expect(page.locator('[data-testid="kanban-card"]').first()).toBeVisible();
    // The list name on a card is drawn in the list's own (user-picked) colour, so its contrast
    // can't be guaranteed; see USER_COLOURS in support/a11y.js.
    await expectNoA11yViolations(page, { name: 'board', exclude: USER_COLOURS });
  });

  test('study home and a deck', async ({ page, mockApi }) => {
    fakeDeck(mockApi);
    await open(page, '/study');
    await expect(page.getByRole('button', { name: 'Study settings' })).toBeVisible();
    await page.waitForLoadState('networkidle');
    await expectNoA11yViolations(page, { name: 'study' });

    await page.goto(`/study/set/${SET_ID}`);
    await expect(page.getByPlaceholder('Front')).toHaveCount(2);
    await expectNoA11yViolations(page, { name: 'study-set' });
  });

  test('streaks, stats, settings', async ({ page, mockApi }) => {
    mockApi.streaksToday = TODAY;
    mockApi.setStreaks([
      { streak_id: 11, title: 'Read', goal: 5, current_streak: 3, highest_streak: 7, days: 127, last_updated: TODAY, color: '#FF0000' },
    ]);
    await open(page, '/Streaks');
    await expect(page.getByTestId('habit-edit').first()).toBeVisible();
    await expectNoA11yViolations(page, { name: 'streaks' });

    await page.goto('/Stats');
    await page.waitForLoadState('networkidle');
    await expectNoA11yViolations(page, { name: 'stats' });

    await page.goto('/settings');
    await expect(page.getByRole('button', { name: 'Save' }).first()).toBeVisible();
    // vue-color's picker internals break two ARIA rules we can't fix (THIRD_PARTY in support/a11y.js)
    await expectNoA11yViolations(page, { name: 'settings', exclude: THIRD_PARTY });
    await expect(page.getByRole('group', { name: 'Primary', exact: true })).toBeVisible();
  });
});

test('login page (logged out)', async ({ page }) => {
  await page.goto('/login');
  await page.waitForLoadState('networkidle');
  await expectNoA11yViolations(page, { name: 'login' });
});

test('About Me: every section', async ({ page, isMobile }) => {
  await page.goto('/about-me');
  await expect(page.locator('[data-section="0"]').getByRole('heading', { name: "Hi I'm Phillip" })).toBeVisible();
  if (isMobile) {
    // every section is rendered in one scrolling column on a phone
    await expect(page.locator('[data-section="2"] .project-card')).toHaveCount(4);
    await expectNoA11yViolations(page, { name: 'about-me' });
    return;
  }
  // desktop shows one section at a time: open each with the section buttons on the right
  const buttons = page.getByTestId('about-section-button');
  await expect(buttons).toHaveCount(4);
  for (let i = 0; i < 4; i += 1) {
    await buttons.nth(i).click();
    await expect(buttons.nth(i)).toHaveAttribute('aria-current', 'true');
    await page.waitForTimeout(700); // section fade-in
    await expectNoA11yViolations(page, { name: `about-me-${i}` });
  }
});

test('a project page and the 404 page', async ({ page }) => {
  await page.goto('/projects/gpu-kmeans');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expectNoA11yViolations(page, { name: 'project' });

  await page.goto('/no-such-page');
  await page.waitForLoadState('networkidle');
  await expectNoA11yViolations(page, { name: '404' });
});
