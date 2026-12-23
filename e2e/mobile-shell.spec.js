// T-025: the app shell (sidebar), Login and the not-found pages on a phone.
// Layout rules: e2e/support/mobile-layout.js (expectFitsMobile).
const { test, expect } = require('./support/fixtures');
const { expectFitsMobile } = require('./support/mobile-layout');

const toggle = (page) => page.getByTestId('sidebar-toggle');
const sidebar = (page) => page.getByTestId('sidebar');
const overlay = (page) => page.getByTestId('sidebar-overlay');

const LINKS = [
  { name: 'Dashboard', url: /\/$/ },
  { name: 'Board', url: /\/board$/ },
  { name: 'Streaks', url: /\/Streaks$/ },
  { name: 'Study', url: /\/study$/ },
  { name: 'About Me', url: /\/About-me$/ },
  { name: 'Stats', url: /\/Stats$/ },
  { name: 'Settings', url: /\/Settings$/ },
  { name: 'Login', url: /\/login$/ },
];

const LONG_EMAIL = 'firstname.middlename.lastname.for-testing@a-long-company-domain.example.com';

// Swipe with a finger (Chromium DevTools protocol touch events; positive dy scrolls content up).
async function swipe(page, x, y, dy = 200) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  for (let i = 1; i <= 10; i += 1) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y - (dy * i) / 10 }] });
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}

test.describe('mobile', () => {
  test.skip(({ isMobile }) => !isMobile, 'mobile only');

  test('sidebar opens and closes from the hamburger, and the open menu fits the screen', async ({ page, mockApi }) => {
    await page.goto('/no-such-page');
    await expect(toggle(page)).toHaveAttribute('aria-expanded', 'false');

    await toggle(page).click();
    await expect(toggle(page)).toHaveAttribute('aria-expanded', 'true');
    await expect(toggle(page)).toHaveAttribute('aria-label', 'Close menu');
    await expect(overlay(page)).toBeVisible();
    await page.waitForTimeout(400); // width transition
    for (const link of LINKS) {
      await expect(sidebar(page).getByRole('link', { name: link.name, exact: true })).toBeInViewport({ ratio: 1 });
    }
    await expectFitsMobile(page, { name: 'sidebar-open' });

    await toggle(page).click(); // the X closes it again
    await expect(toggle(page)).toHaveAttribute('aria-expanded', 'false');
    await expect(overlay(page)).toHaveCount(0);
    await expect(sidebar(page).getByRole('link', { name: 'Dashboard' })).toBeHidden();
  });

  test('every sidebar link navigates and closes the menu', async ({ page, mockApi }) => {
    await page.goto('/no-such-page');
    for (const link of LINKS) {
      await toggle(page).click();
      await expect(overlay(page)).toBeVisible();
      await sidebar(page).getByRole('link', { name: link.name, exact: true }).click();
      await expect(page, `${link.name} link`).toHaveURL(link.url);
      await expect(toggle(page)).toHaveAttribute('aria-expanded', 'false');
      await expect(overlay(page)).toHaveCount(0);
    }
  });

  test('the page behind the open menu does not scroll and cannot be reached', async ({ page, mockApi }) => {
    await page.goto('/projects/gpu-kmeans');
    const scroller = page.locator('.project-detail-page');
    const content = page.locator('.app-content');
    const scrollTop = () => scroller.evaluate((el) => el.scrollTop);

    // closed: a swipe scrolls the page (so the checks below mean something)
    await swipe(page, 200, 600);
    await expect.poll(scrollTop).toBeGreaterThan(50);
    let last = -1;
    await expect.poll(async () => { const now = await scrollTop(); const still = now === last; last = now; return still; },
      { intervals: [250] }).toBe(true); // the fling has stopped
    await scroller.evaluate((el) => { el.scrollTop = 150; });

    await toggle(page).click();
    await expect(overlay(page)).toBeVisible();
    await swipe(page, 370, 600, 200); // on the backdrop, both ways
    await swipe(page, 370, 300, -200);
    await swipe(page, 120, 700, 200); // on the menu, both ways
    await swipe(page, 120, 300, -200);
    await page.mouse.move(370, 500);
    await page.mouse.wheel(0, 400);
    await page.waitForTimeout(500);
    expect(await scrollTop()).toBe(150);
    expect(await page.evaluate(() => [window.scrollY, document.documentElement.scrollTop, document.body.scrollTop])).toEqual([0, 0, 0]);

    // the page is inert while the menu is open: keyboard focus can't land behind the backdrop
    await expect(content).toHaveJSProperty('inert', true);
    for (let i = 0; i < 12; i += 1) {
      await page.keyboard.press('Tab');
      const inMenu = await page.evaluate(() => {
        const el = document.activeElement;
        return !el || el === document.body || !!el.closest('[data-testid="sidebar"], [data-testid="sidebar-toggle"]');
      });
      expect(inMenu, `Tab #${i + 1} left the menu: ${await page.evaluate(() => document.activeElement.outerHTML.slice(0, 200))}`).toBe(true);
    }
    await page.keyboard.press('Escape');
    await expect(content).toHaveJSProperty('inert', false);
    expect(await scrollTop()).toBe(150); // closing keeps the reader's place
  });

  test('Login fits a phone when logged out', async ({ page, mockApi }) => {
    await page.goto('/login');
    await expect(page.getByRole('button', { name: 'Sign in with Google' })).toBeVisible();
    await expectFitsMobile(page, { name: 'login-logged-out' });
  });

  test('Login fits a phone when logged in, even with a long email address', async ({ page, mockApi, login }) => {
    mockApi.user.email = LONG_EMAIL;
    await login({ email: LONG_EMAIL });
    await page.goto('/login');
    await expect(page.getByText(`Welcome, ${LONG_EMAIL}`)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Logout' })).toBeVisible();
    await expectFitsMobile(page, { name: 'login-logged-in' });
  });

  test('an unknown project fits a phone', async ({ page, mockApi }) => {
    await page.goto('/projects/does-not-exist');
    await expect(page.getByRole('heading', { name: 'Project Not Found' })).toBeVisible();
    await expectFitsMobile(page, { name: 'projects-does-not-exist' });
  });

  test('a project page fits a phone with even side margins', async ({ page, mockApi }) => {
    await page.goto('/projects/gpu-kmeans');
    await expect(page.getByRole('heading', { name: 'GPU Accelerated K-Means Optimization' })).toBeVisible();
    await expect(page.locator('.hero-image')).toHaveJSProperty('complete', true);
    await expectFitsMobile(page, { name: 'projects-gpu-kmeans' });
    // same gutter on both sides (the Back button used to touch the left edge of the screen)
    const back = await page.getByRole('button', { name: '← Back' }).boundingBox();
    expect(back.x).toBeGreaterThanOrEqual(16);
  });

  test('the 404 page fits a phone', async ({ page, mockApi }) => {
    await page.goto('/no-such-page');
    await expect(page.getByRole('heading', { name: '404 - Page Not Found' })).toBeVisible();
    await expectFitsMobile(page, { name: 'no-such-page' });
  });
});

// Both projects: these were broken on desktop too.
test('a project page can be scrolled to its last section', async ({ page, mockApi }) => {
  await page.goto('/projects/gpu-kmeans');
  const last = page.locator('.project-detail .section').last();
  await expect(last).toBeAttached();
  await page.mouse.move(400, 500);
  for (let i = 0; i < 20 && !(await last.evaluate((el) => el.getBoundingClientRect().bottom <= window.innerHeight)); i += 1) {
    await page.mouse.wheel(0, 600);
    await page.waitForTimeout(50);
  }
  await expect(last).toBeInViewport({ ratio: 1 });
});

test('Login buttons are real buttons (keyboard works)', async ({ page, mockApi, login }) => {
  await login();
  await page.goto('/login');
  const logout = page.getByRole('button', { name: 'Logout' });
  await logout.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Sign in with Google' })).toBeVisible();
  expect(mockApi.calls('/auth/logout', 'POST')).toHaveLength(1);
});
