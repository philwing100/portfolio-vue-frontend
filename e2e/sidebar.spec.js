// T-005: sidebar toggle works on mobile; desktop sidebar can collapse and be resized.
const { test, expect } = require('./support/fixtures');

const toggle = (page) => page.getByTestId('sidebar-toggle');
const sidebar = (page) => page.getByTestId('sidebar');
const width = async (locator) => (await locator.boundingBox()).width;
const contentPaddingLeft = (page) =>
  page.locator('.app-content').evaluate((el) => parseFloat(getComputedStyle(el).paddingLeft));

function overlaps(a, b) {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

test.describe('desktop', () => {
  test.skip(({ isMobile }) => isMobile, 'desktop only');

  test('toggle is an accessible button that collapses to a rail and expands again', async ({ page, mockApi }) => {
    await page.goto('/About-me');
    const btn = toggle(page);
    await expect(btn).toHaveJSProperty('tagName', 'BUTTON');
    await expect(btn).toHaveAttribute('aria-expanded', 'true');
    await expect(btn).toHaveAttribute('aria-label', 'Close menu');
    await expect.poll(() => width(sidebar(page))).toBe(180);
    await expect.poll(() => contentPaddingLeft(page)).toBe(180);

    await btn.click();
    await expect(btn).toHaveAttribute('aria-expanded', 'false');
    await expect(btn).toHaveAttribute('aria-label', 'Open menu');
    await expect.poll(() => width(sidebar(page))).toBe(52);
    await expect.poll(() => contentPaddingLeft(page)).toBe(52);
    await expect(btn).toBeVisible(); // the rail keeps the toggle reachable

    await btn.press('Enter'); // keyboard works too
    await expect(btn).toHaveAttribute('aria-expanded', 'true');
  });

  test('collapsed state survives a reload', async ({ page, mockApi }) => {
    await page.goto('/About-me');
    await toggle(page).click();
    await page.reload();
    await expect(toggle(page)).toHaveAttribute('aria-expanded', 'false');
    await expect.poll(() => width(sidebar(page))).toBe(52);
  });

  test('dragging the edge resizes the sidebar, content follows, and the width persists', async ({ page, mockApi }) => {
    await page.goto('/About-me');
    const handle = page.getByTestId('sidebar-resizer');
    const box = await handle.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + 200);
    await page.mouse.down();
    await page.mouse.move(300, box.y + 220, { steps: 5 });
    await page.mouse.up();

    await expect.poll(() => width(sidebar(page))).toBe(300);
    await expect.poll(() => contentPaddingLeft(page)).toBe(300);
    await page.reload();
    await expect.poll(() => width(sidebar(page))).toBe(300);
  });

  test('resizing is clamped and keyboard accessible; double-click resets', async ({ page, mockApi }) => {
    await page.goto('/About-me');
    const handle = page.getByTestId('sidebar-resizer');
    const box = await handle.boundingBox();
    await page.mouse.move(box.x + 2, box.y + 100);
    await page.mouse.down();
    await page.mouse.move(900, box.y + 100, { steps: 4 });
    await page.mouse.up();
    await expect.poll(() => width(sidebar(page))).toBe(400);

    await handle.focus();
    await page.keyboard.press('ArrowLeft');
    await expect(handle).toHaveAttribute('aria-valuenow', '384');

    await handle.dblclick();
    await expect.poll(() => width(sidebar(page))).toBe(180);
  });

  test('Escape never opens a collapsed sidebar', async ({ page, mockApi }) => {
    await page.goto('/About-me');
    await toggle(page).click();
    await page.keyboard.press('Escape');
    await expect(toggle(page)).toHaveAttribute('aria-expanded', 'false');
  });

  test('old saved state ("isSideBarExtended" = collapsed) is migrated', async ({ page, mockApi }) => {
    await page.addInitScript(() => localStorage.setItem('isSideBarExtended', 'true'));
    await page.goto('/About-me');
    await expect(toggle(page)).toHaveAttribute('aria-expanded', 'false');
  });
});

test.describe('mobile', () => {
  test.skip(({ isMobile }) => !isMobile, 'mobile only');

  test('starts closed (even if desktop was left open) with a comfortable tap target', async ({ page, mockApi }) => {
    await page.addInitScript(() => localStorage.setItem('sidebar:desktop', JSON.stringify({ open: true, width: 300 })));
    await page.goto('/About-me');
    const btn = toggle(page);
    await expect(btn).toHaveAttribute('aria-expanded', 'false');
    await expect(page.getByTestId('sidebar-overlay')).toHaveCount(0);
    expect(await width(sidebar(page))).toBe(0);
    const box = await btn.boundingBox();
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
  });

  test('choosing a page closes the drawer and shows the page without the backdrop', async ({ page, mockApi }) => {
    await page.goto('/About-me');
    await toggle(page).click();
    await expect(page.getByTestId('sidebar-overlay')).toBeVisible();
    await sidebar(page).getByRole('link', { name: 'Settings' }).click();
    await expect(page).toHaveURL(/\/Settings$/);
    await expect(page.getByTestId('sidebar-overlay')).toHaveCount(0);
    await expect(toggle(page)).toHaveAttribute('aria-expanded', 'false');
  });

  test('backdrop tap and Escape close the drawer; Escape never opens it', async ({ page, mockApi }) => {
    await page.goto('/About-me');
    await page.keyboard.press('Escape');
    await expect(toggle(page)).toHaveAttribute('aria-expanded', 'false');

    await toggle(page).click();
    await page.getByTestId('sidebar-overlay').click({ position: { x: 370, y: 400 } });
    await expect(toggle(page)).toHaveAttribute('aria-expanded', 'false');

    await toggle(page).click();
    await page.keyboard.press('Escape');
    await expect(toggle(page)).toHaveAttribute('aria-expanded', 'false');
  });
});

test('the toggle does not cover the dashboard date buttons', async ({ page, mockApi, login }) => {
  await login();
  await page.goto('/');
  const prev = page.locator('#previousDay');
  await expect(prev).toBeVisible();
  // collapsed on desktop is the tightest layout; mobile is always closed
  if (!(await toggle(page).getAttribute('aria-expanded') === 'false')) await toggle(page).click();
  await expect(toggle(page)).toHaveAttribute('aria-expanded', 'false');
  await page.waitForTimeout(400); // let the width transition finish
  expect(overlaps(await toggle(page).boundingBox(), await prev.boundingBox())).toBe(false);
  await prev.click(); // and it is actually clickable
});

test('the sidebar Logout link really logs out', async ({ page, mockApi, login }) => {
  await login();
  await page.goto('/About-me');
  if ((await toggle(page).getAttribute('aria-expanded')) === 'false') await toggle(page).click();
  await sidebar(page).getByRole('link', { name: 'Logout' }).click();

  await expect(page.getByText('Sign in with Google')).toBeVisible();
  expect(mockApi.calls('/auth/logout', 'POST')).toHaveLength(1);
  expect(await page.evaluate(() => localStorage.getItem('token'))).toBeNull();
  await expect(sidebar(page).getByRole('link', { name: 'Login', includeHidden: true })).toHaveCount(1);
});

test('sidebar is readable for a first-time visitor (default theme colours load)', async ({ page, mockApi }) => {
  await page.goto('/About-me');
  if ((await toggle(page).getAttribute('aria-expanded')) === 'false') await toggle(page).click();
  const link = sidebar(page).getByRole('link', { name: 'Dashboard' });
  await expect(link).toHaveCSS('color', 'rgb(255, 255, 255)');
  await expect(sidebar(page)).toHaveCSS('background-color', 'rgb(0, 0, 0)');
  await expect(toggle(page)).toHaveCSS('color', 'rgb(255, 255, 255)');
});
