// T-050 / T-051: the day list's quick-add field. Enter adds a task before the completed ones and
// keeps the field ready; empty input adds nothing; Escape clears; N focuses it; times and durations
// in the text are shown as chips and saved. Runs on desktop and mobile (the list view on phones).
const { test, expect } = require('./support/fixtures');
const { expectFitsMobile } = require('./support/mobile-layout');

const TODAY = '2026-12-09';
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const item = (text, start, end, extra = {}) => ({
  textString: text, scheduledDate: TODAY, scheduledTime: start, scheduledStartTime: start,
  scheduledEndTime: end, taskTimeEstimate: 30, complete: false, ...extra,
});

const rows = (page) => page.locator('.ListItem li .item-text');
const field = (page) => page.getByRole('textbox', { name: 'New task' });
const savedItems = (mockApi) => (mockApi.getLists(TODAY) || []).flatMap((l) => l.items || []);
const savedTexts = (mockApi) => savedItems(mockApi).map((i) => i.textString);
const saved = (mockApi, text) => savedItems(mockApi).find((i) => i.textString === text);

/** Dashboard Day view for TODAY at 8:00 with a running clock (the list save is a lodash debounce). */
async function openDay(page) {
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('__e2e_view')) {
      localStorage.setItem('dashboard:calendarView', 'day');
      sessionStorage.setItem('__e2e_view', '1');
    }
  });
  await page.clock.install({ time: new Date(`${TODAY}T08:00:00`) });
  await page.goto('/');
  await expect(page.locator('.ListContainer')).toBeVisible();
}

test.describe('with tasks', () => {
  test.beforeEach(async ({ login, mockApi }) => {
    await login();
    mockApi.setLists(TODAY, [{ title: 'Daily List', color: '#2196f3', visible: true, items: [
      item('Standup', '9:00am', '9:15am'),
      item('Write report', '10:00am', '11:00am'),
      item('Done thing', '7:00am', '7:30am', { complete: true }),
    ] }]);
  });

  test('Enter adds before the completed tasks, clears the field and keeps it focused', async ({ page, mockApi }) => {
    await openDay(page);
    await expect(rows(page)).toHaveText(['Standup', 'Write report', 'Done thing']);

    await field(page).fill('Plan sprint');
    await page.keyboard.press('Enter');
    await expect(rows(page)).toHaveText(['Standup', 'Write report', 'Plan sprint', 'Done thing']);
    await expect(field(page)).toHaveValue('');
    await expect(field(page)).toBeFocused();
    await expect(page.getByTestId('quick-add-status')).toHaveText('Added "Plan sprint"');
    // the item editor doesn't open for a quick-added task
    await expect(page.locator('.inline-editor')).toHaveCount(0);

    await page.keyboard.type('Email Sam');
    await page.keyboard.press('Enter');
    await expect(rows(page)).toHaveText(['Standup', 'Write report', 'Plan sprint', 'Email Sam', 'Done thing']);

    await expect.poll(() => savedTexts(mockApi), { timeout: 6000 })
      .toEqual(['Standup', 'Write report', 'Plan sprint', 'Email Sam', 'Done thing']);
    const created = saved(mockApi, 'Plan sprint');
    expect(created).toMatchObject({
      itemId: expect.stringMatching(UUID),
      createdAt: expect.stringMatching(ISO),
      source: 'manual',
      scheduledDate: TODAY,
      taskTimeEstimate: 30,
      // it starts where the task before it ends
      scheduledStartTime: '11:00am',
      scheduledEndTime: '11:30am',
      complete: false,
    });
    expect(saved(mockApi, 'Email Sam').scheduledStartTime).toBe('11:30am');
  });

  test('an empty field adds nothing; the button focuses the field; Escape clears it', async ({ page, mockApi }) => {
    await openDay(page);
    await page.getByRole('button', { name: 'Add Task' }).click();
    await expect(field(page)).toBeFocused();
    await page.keyboard.type('   ');
    await page.keyboard.press('Enter');
    await expect(rows(page)).toHaveCount(3);

    await field(page).fill('Not this one');
    await page.keyboard.press('Escape');
    await expect(field(page)).toHaveValue('');
    await expect(field(page)).not.toBeFocused();
    await expect(rows(page)).toHaveCount(3);
    await page.clock.runFor(2000);
    expect(savedTexts(mockApi)).toEqual(['Standup', 'Write report', 'Done thing']);
  });

  test('N focuses the field from the page, but not while typing in a task', async ({ page, isMobile }) => {
    test.skip(isMobile, 'a keyboard shortcut');
    await openDay(page);
    await expect(page.locator('.quick-add-kbd')).toBeVisible();
    await page.evaluate(() => document.activeElement && document.activeElement.blur());
    await page.keyboard.press('n');
    await expect(field(page)).toBeFocused();
    await expect(field(page)).toHaveValue(''); // the key itself isn't typed
    await expect(page.locator('.quick-add-kbd')).toBeHidden();

    // typing an "n" in a task's text stays in the task
    await rows(page).filter({ hasText: 'Standup' }).click();
    await page.keyboard.press('End');
    await page.keyboard.type('n');
    await expect(rows(page).first()).toHaveText('Standupn');
    await expect(field(page)).not.toBeFocused();
  });

  test('times and durations show as chips and are saved; "Keep as text" saves it as typed', async ({ page, mockApi }) => {
    await openDay(page);
    await field(page).fill('Gym 6pm 45m');
    await expect(page.getByTestId('quick-add-chip')).toHaveText(['6:00pm', '45 min']);
    await page.keyboard.press('Enter');
    await expect(rows(page)).toHaveText(['Standup', 'Write report', 'Gym', 'Done thing']);
    await expect(page.getByTestId('quick-add-chip')).toHaveCount(0);
    await expect.poll(() => saved(mockApi, 'Gym'), { timeout: 6000 }).toMatchObject({
      scheduledTime: '6:00pm', scheduledStartTime: '6:00pm', scheduledEndTime: '6:45pm', endingTime: '6:45pm', taskTimeEstimate: 45,
    });

    await field(page).fill('Meeting 2-3pm');
    await expect(page.getByTestId('quick-add-chip')).toHaveText(['2:00pm–3:00pm']);
    await page.getByTestId('quick-add-plain').click();
    await expect(page.getByTestId('quick-add-chip')).toHaveCount(0);
    await expect(field(page)).toBeFocused();
    await page.keyboard.press('Enter');
    await expect.poll(() => saved(mockApi, 'Meeting 2-3pm'), { timeout: 6000 }).toMatchObject({
      scheduledStartTime: '6:45pm', taskTimeEstimate: 45, // the defaults: after the task before it, as long as it
    });
  });

  test('phone: the quick-add field fits and meets the tap-target floor', async ({ page }) => {
    test.skip(!test.info().project.name.includes('mobile'), 'mobile only');
    await openDay(page);
    await field(page).fill('Gym 6pm 45m');
    await page.clock.resume();
    for (const el of [field(page), page.getByRole('button', { name: 'Add Task' })]) {
      const box = await el.boundingBox();
      expect(box.height).toBeGreaterThanOrEqual(40);
    }
    expect(await field(page).evaluate((el) => getComputedStyle(el).fontSize)).toBe('16px');
    await expectFitsMobile(page, { name: 'quick-add' });
  });
});

test('an empty day: the first task replaces the blank row, which shows a hint', async ({ page, mockApi, login }) => {
  await login();
  await openDay(page); // no data for the day: the list starts with one blank row
  await expect(rows(page)).toHaveCount(1);
  expect(await rows(page).first().evaluate((el) => getComputedStyle(el, '::before').content)).toBe('"New task"');

  await field(page).fill('First thing');
  await page.keyboard.press('Enter');
  await expect(rows(page)).toHaveText(['First thing']);
  await expect.poll(() => savedTexts(mockApi), { timeout: 6000 }).toEqual(['First thing']);
});
