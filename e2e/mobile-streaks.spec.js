// T-030: the Streaks (habits) page on a phone. Empty and with five habits it fits (T-025's
// expectFitsMobile: no sideways overflow, 40 px tap targets, 12 px+ text); long names wrap; the
// habit modal fits, also when the keyboard leaves only half the screen; add a habit and tick it.
const { test, expect } = require('./support/fixtures');
const { expectFitsMobile } = require('./support/mobile-layout');

test.skip(({ isMobile }) => !isMobile, 'phone layout');

const DAY = '2026-12-09';        // "today", a Wednesday
const YESTERDAY = '2026-12-08';
const LONG = 'Practise the guitar scales and chord changes for twenty minutes before dinner';

const cards = (page) => page.getByTestId('habit-card');
const card = (page, title) => cards(page).filter({ has: page.getByTestId('habit-title').getByText(title, { exact: true }) });

const row = (id, title, over = {}) => ({
  streak_id: id, title, goal: 5, current_streak: 2, highest_streak: 4, days: 127, last_updated: YESTERDAY, color: '#FF0000', ...over,
});

async function openStreaks(page, mockApi) {
  mockApi.streaksToday = DAY;
  await page.clock.install({ time: new Date(`${DAY}T10:00:00`) });
  await page.goto('/Streaks');
}

test.describe('logged in', () => {
  test.beforeEach(async ({ login }) => { await login(); });

  test('empty, the page fits', async ({ page, mockApi }) => {
    await openStreaks(page, mockApi);
    await expect(page.getByTestId('habit-add')).toBeVisible();
    await expectFitsMobile(page, { name: 'streaks-empty' });
  });

  test('five habits stack in one column, fit, and a long name wraps', async ({ page, mockApi }) => {
    mockApi.setStreaks([
      row(1, 'Read'), row(2, LONG, { current_streak: 120, highest_streak: 365, goal: 365 }), row(3, 'Run', { last_updated: DAY }),
      row(4, 'Meditate', { days: 0b0000010 }), row(5, 'Water'),
    ]);
    await openStreaks(page, mockApi);
    await expect(cards(page)).toHaveCount(5);
    await expectFitsMobile(page, { name: 'streaks-five' });

    const boxes = await cards(page).evaluateAll((els) => els.map((el) => el.getBoundingClientRect().toJSON()));
    const width = page.viewportSize().width;
    for (let i = 1; i < boxes.length; i += 1) expect(boxes[i].top, 'cards stack').toBeGreaterThanOrEqual(boxes[i - 1].bottom - 1);
    boxes.forEach((b) => expect(b.width, 'a card fills the width').toBeGreaterThan(width * 0.85));

    await expect(card(page, LONG).locator('.tick')).toHaveCount(0); // 365 ticks ran into a solid band
    await expect(card(page, 'Read').locator('.tick')).toHaveCount(6);
    // name and streaks share the top row; the bar is full width under them
    const [top, bar] = await Promise.all([card(page, 'Read').getByTestId('habit-title').boundingBox(), card(page, 'Read').locator('.habit-bar-container').boundingBox()]);
    expect(bar.y, 'the bar sits under the name').toBeGreaterThan(top.y + top.height - 1);
    expect(bar.width, 'the bar is about the card width').toBeGreaterThan(width * 0.75);

    const title = card(page, LONG).getByTestId('habit-title');
    const { height, fontSize, width: titleWidth } = await title.evaluate((el) => ({
      height: el.getBoundingClientRect().height, width: el.getBoundingClientRect().width, fontSize: parseFloat(getComputedStyle(el).fontSize),
    }));
    expect(height, 'the long name wraps onto a few lines').toBeGreaterThan(fontSize * 2);
    expect(height, 'not one word per line').toBeLessThan(fontSize * 6);
    expect(titleWidth, 'the name gets most of the card').toBeGreaterThan(width * 0.4);
  });

  test('the habit modal fits, with the weekday picker on and with half the screen left by the keyboard', async ({ page, mockApi }) => {
    mockApi.setStreaks([row(1, 'Read')]);
    await openStreaks(page, mockApi);
    await card(page, 'Read').getByTestId('habit-edit').click();
    const modal = page.getByTestId('modal');
    await expect(modal).toBeVisible();
    // the every-day switch is visible and can be turned off, which turns the weekday buttons on
    const everyDay = modal.getByRole('switch', { name: 'Every day' });
    await expect(everyDay).toBeVisible();
    await expect(everyDay).toHaveAttribute('aria-checked', 'true');
    await expect(modal.getByRole('button', { name: 'Monday' })).toBeDisabled();
    await everyDay.tap();
    await expect(everyDay).toHaveAttribute('aria-checked', 'false');
    const monday = modal.getByRole('button', { name: 'Monday' });
    await expect(monday).toBeEnabled();
    const before = await monday.getAttribute('aria-pressed');
    await monday.tap();
    await expect(monday).toHaveAttribute('aria-pressed', before === 'true' ? 'false' : 'true');
    // pressed and unpressed days look different once the fade is over
    const bg = (day) => modal.getByRole('button', { name: day }).evaluate((el) => getComputedStyle(el).backgroundColor);
    await expect.poll(async () => {
      const [mon, tue] = await Promise.all([bg('Monday'), bg('Tuesday')]);
      const pressed = await modal.getByRole('button', { name: 'Tuesday' }).getAttribute('aria-pressed');
      return pressed === (await monday.getAttribute('aria-pressed')) ? 'same state' : mon !== tue;
    }).toBe(true);
    await expectFitsMobile(page, { name: 'habit-modal' });
    // the footer stays in view while the body scrolls
    await expect(page.getByTestId('habit-save')).toBeInViewport({ ratio: 1 });

    // a soft keyboard leaves about half the height: the dialog still fits and its fields scroll into view
    const { width, height } = page.viewportSize();
    await page.setViewportSize({ width, height: Math.round(height / 2) });
    const title = modal.locator('input.text-input').first();
    await title.focus();
    await expect(title).toBeInViewport();
    await expect(page.getByTestId('habit-save')).toBeInViewport({ ratio: 1 }); // no scrolling needed
    const box = await modal.boundingBox();
    expect(box.height, 'the dialog is no taller than what is left').toBeLessThanOrEqual(Math.round(height / 2) + 1);
    await expectFitsMobile(page, { name: 'habit-modal-keyboard' });
  });

  test('add a habit through the modal, tick today, the streak goes up', async ({ page, mockApi }) => {
    await openStreaks(page, mockApi);
    await page.getByTestId('habit-add').click();
    await page.locator('.modal-content input.text-input').first().fill('Stretch');
    await page.getByTestId('habit-save').click();
    await expect(card(page, 'Stretch')).toBeVisible();
    await expect(card(page, 'Stretch').getByTestId('habit-current-streak')).toHaveText('🔥 0');

    await card(page, 'Stretch').tap();
    await expect(card(page, 'Stretch').getByTestId('habit-current-streak')).toHaveText('🔥 1');
    await expect.poll(() => mockApi.streaks.find((s) => s.title === 'Stretch')?.current_streak).toBe(1);
  });
});
