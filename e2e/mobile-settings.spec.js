// T-028: Settings on a phone. Every section fits the width (T-025's expectFitsMobile: no sideways
// overflow, 40 px tap targets, 12 px+ text), the colour pickers stack, and the page background
// reaches the bottom of the page.
const { test, expect } = require('./support/fixtures');
const { expectFitsMobile } = require('./support/mobile-layout');

const RULES = ['2000-01-01', 'recurring-tasks'];
const rule = (over = {}) => ({
  id: 'rule-gym', text: 'Gym', listTitle: 'Daily List', color: '#8e24aa', startTime: '7:00am',
  durationMinutes: 30, startDate: '2026-12-01', endDate: null, type: 'daily', days: 0,
  intervalDays: 1, dayOfMonth: 1, active: true, ...over,
});

async function openSettings(page) {
  await page.goto('/settings');
  await expect(page.getByRole('heading', { name: 'Select Site Themes' })).toBeVisible();
  await expect(page.getByTestId('testing-settings')).toBeVisible();
}

/** The dark page background covers the page down to its last pixel (no white strip below). */
async function expectBackgroundToTheBottom(page) {
  const gap = await page.evaluate(() => {
    const root = document.querySelector('.settings-root');
    const scroller = root.closest('.app-content') || document.scrollingElement;
    scroller.scrollTop = scroller.scrollHeight;
    const rootBottom = root.getBoundingClientRect().bottom;
    const viewBottom = Math.min(window.innerHeight, scroller.getBoundingClientRect().bottom);
    return viewBottom - rootBottom;
  });
  expect(gap, 'px of page below the Settings background').toBeLessThanOrEqual(1);
}

test.describe('Settings on a phone', () => {
  test.skip(({ isMobile }) => !isMobile, 'mobile only');

  test('fits logged out; the colour pickers are stacked and fill the width', async ({ page }) => {
    await openSettings(page);
    await expectFitsMobile(page, { name: 'settings' });

    const boxes = await page.locator('.ColorPickerContainer .colorpicker').evaluateAll((els) => els.map((el) => {
      const r = el.getBoundingClientRect();
      return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
    }));
    expect(boxes).toHaveLength(3);
    for (let i = 1; i < boxes.length; i += 1) expect(boxes[i].top).toBeGreaterThanOrEqual(boxes[i - 1].bottom - 1);
    const width = page.viewportSize().width;
    for (const b of boxes) expect(b.right - b.left).toBeGreaterThan(width * 0.75);

    // Save and Revert sit right after the pickers, side by side
    const save = await page.getByTestId('settings-save').boundingBox();
    const revert = await page.getByTestId('settings-revert').boundingBox();
    expect(Math.abs(save.y - revert.y)).toBeLessThan(2);
    expect(save.y).toBeGreaterThan(boxes[2].bottom - 1);
    await expectBackgroundToTheBottom(page);
  });

  test('fits logged in with Google Calendar connected and a recurring task; the new-task form fits', async ({ page, mockApi, login }) => {
    mockApi.connectGoogle();
    mockApi.setLists(RULES[0], [{ title: 'Recurring tasks', visible: false, color: '#000000', items: [rule()] }], RULES[1]);
    await login();
    await openSettings(page);
    await expect(page.locator('[data-testid="rt-rule"][data-rule-text="Gym"]')).toBeVisible();
    await expect(page.getByTestId('gcal-disconnect')).toBeVisible();
    await expectFitsMobile(page, { name: 'settings-logged-in' });

    await page.getByTestId('rt-new').tap();
    await expect(page.getByTestId('rt-save')).toBeVisible();
    await expectFitsMobile(page, { name: 'settings-recurring-form' });
    await expectBackgroundToTheBottom(page);
  });

  test('change the primary colour and save', async ({ page }) => {
    await openSettings(page);
    const primary = page.locator('.colorpicker.primary');
    // vue-color shows its R/G/B fields first (see e2e/settings-theme.spec.js setRgb)
    await primary.getByRole('textbox', { name: 'Red', exact: true }).fill('18');
    await primary.getByRole('textbox', { name: 'Green', exact: true }).fill('52');
    await primary.getByRole('textbox', { name: 'Blue', exact: true }).fill('86');
    await page.getByTestId('settings-save').tap();
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('siteColors') || '{}').primary))
      .toMatch(/^#123456$/i);
    await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--primaryColor').trim()))
      .toMatch(/^#123456$/i);
  });

  test('the Testing section opens the car audio test', async ({ page }) => {
    await openSettings(page);
    await page.getByTestId('testing-car-audio-open').tap();
    await expect(page).toHaveURL(/\/car-test\//);
  });
});
