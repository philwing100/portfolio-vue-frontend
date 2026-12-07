// T-024: regressions from the production smoke test (2026-12-06, Chrome on phillip-ring.vercel.app).
// Every page loads without uncaught exceptions or console errors, the auth token never reaches the
// console, and the specific bugs found there stay fixed.
const { test, expect } = require('./support/fixtures');

const ROUTES = [
  '/', '/Streaks', '/study', '/study/folder/1', '/study/set/new', '/study/session',
  '/about-me', '/Stats', '/settings', '/login', '/projects/does-not-exist', '/no-such-page',
];

/** Collects console output and uncaught exceptions for the page. */
function watchConsole(page) {
  const seen = { problems: [], messages: [] };
  page.on('pageerror', (err) => seen.problems.push(`uncaught: ${err.message}`));
  page.on('console', (msg) => {
    seen.messages.push(`${msg.type()}: ${msg.text()}`);
    if (msg.type() === 'error') seen.problems.push(`console.error: ${msg.text()}`);
  });
  return seen;
}

async function visit(page, route) {
  try {
    await page.goto(route);
  } catch (err) {
    // the previous page may still be redirecting (e.g. /login when logged in): let it finish, retry
    if (!/ERR_ABORTED|interrupted/.test(err.message)) throw err;
    await page.waitForLoadState('load');
    await page.goto(route);
  }
  await page.waitForLoadState('networkidle');
}

test.describe('every page loads cleanly', () => {
  test.describe.configure({ timeout: 120_000 }); // 12 page loads per test

  test('logged out: no uncaught exceptions or console errors', async ({ page }) => {
    const seen = watchConsole(page);
    for (const route of ROUTES) {
      await visit(page, route);
      expect(seen.problems, `after ${route}`).toEqual([]);
    }
  });

  test('logged in: the auth token is never written to the console', async ({ page, login }) => {
    const token = await login();
    const seen = watchConsole(page);
    for (const route of ROUTES) {
      await visit(page, route);
    }
    const signature = token.split('.')[1]; // any piece of the JWT is a leak
    expect(seen.messages.filter((m) => m.includes(signature))).toEqual([]);
    expect(seen.messages.filter((m) => /^log: token:/.test(m))).toEqual([]);
    expect(seen.problems.filter((p) => p.startsWith('uncaught'))).toEqual([]);
  });
});

test.describe('logged out, local decks', () => {
  test('a local folder shows its own decks (route id "1" vs stored id 1)', async ({ page }) => {
    await page.goto('/study');
    await page.locator('.folder-card', { hasText: 'Languages' }).first().click();
    await expect(page).toHaveURL(/\/study\/folder\/1$/);
    await expect(page.locator('.set-card', { hasText: 'Spanish Vocabulary' })).toBeVisible();
    await expect(page.locator('.set-card', { hasText: 'Data Structures' })).toHaveCount(0);

    await page.reload(); // straight to the folder URL
    await expect(page.locator('.set-card', { hasText: 'Spanish Vocabulary' })).toBeVisible();
  });

  test('a first deck made inside a local folder is saved there, and the sample decks survive', async ({ page }) => {
    await page.goto('/study/folder/1');
    await page.locator('.set-card', { hasText: 'Spanish Vocabulary' }).waitFor();
    await page.locator('.add-tile', { hasText: 'New Set' }).click(); // opens /study/set/new?folderId=1
    await expect(page).toHaveURL(/\/study\/set\/new\?folderId=1$/);
    await page.locator('.text-input').first().fill('Italian');
    await page.locator('.save-btn').click();
    await expect(page).toHaveURL(/\/study/);

    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('study-data')).sets.find((s) => s.title === 'Italian'));
    expect(stored.folderId).toBe(1);
    await page.goto('/study/folder/1');
    await expect(page.locator('.set-card', { hasText: 'Italian' })).toBeVisible();
    // the first save keeps the sample decks (it used to write { folders: [], sets: [deck] })
    await expect(page.locator('.set-card', { hasText: 'Spanish Vocabulary' })).toBeVisible();
    await page.goto('/study');
    await expect(page.locator('.folder-card', { hasText: 'Computer Science' })).toBeVisible();
  });

  test('reloading straight onto a local deck editor opens that deck (store empty, id "1" vs 1)', async ({ page }) => {
    await page.goto('/study/set/1');
    await expect(page).toHaveURL(/\/study\/set\/1$/);
    await expect(page.locator('.text-input').first()).toHaveValue('Spanish Vocabulary');
  });

  test('opening /study/session without a session goes back to Study without an error', async ({ page }) => {
    const seen = watchConsole(page);
    await page.goto('/study/session');
    await expect(page).toHaveURL(/\/study$/);
    expect(seen.problems).toEqual([]);
  });
});

test('the Settings heading is readable (text colour differs from the background)', async ({ page }) => {
  await page.goto('/settings');
  const heading = page.getByRole('heading', { name: 'Select Site Themes' });
  await expect(heading).toBeVisible();
  const { color, background } = await heading.evaluate((el) => ({
    color: getComputedStyle(el).color,
    background: getComputedStyle(el.closest('.settings-root')).backgroundColor,
  }));
  expect(color).not.toBe(background);
});

test('a plain visit to /login logs no warnings', async ({ page }) => {
  const seen = watchConsole(page);
  await visit(page, '/login');
  expect(seen.messages.filter((m) => /^(warning|error):/.test(m))).toEqual([]);
});
