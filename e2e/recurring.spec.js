// T-006: recurring tasks configured on the settings page.
const { test, expect } = require('./support/fixtures');

const RULES_PAGE = 'recurring-tasks';
const RULES_DATE = '2000-01-01';
const TODAY = '2026-12-09'; // a Wednesday

const rule = (over) => ({
  id: over.id || `rule-${over.text}`, text: 'Task', listTitle: 'Daily List', color: '#8e24aa',
  startTime: '7:00am', durationMinutes: 30, startDate: '2026-12-01', endDate: null,
  type: 'daily', days: 0, intervalDays: 1, dayOfMonth: 1, active: true, ...over,
});

/** Store rules in the fake backend the way the app stores them. */
function seedRules(mockApi, rules, ledger = {}) {
  mockApi.setLists(RULES_DATE, [{ title: '__recurring_rules__', visible: false, color: '#000000', items: rules, ledger }], RULES_PAGE);
}

const dayItems = (mockApi, date) => (mockApi.getLists(date) || []).flatMap((l) => l.items || []);
const savedRules = (mockApi) => (mockApi.getLists(RULES_DATE, RULES_PAGE) || [])[0]?.items || [];

/** Open the dashboard day view at `date` (today is fixed to TODAY). */
async function openDay(page, date) {
  await page.addInitScript(() => localStorage.setItem('dashboard:calendarView', 'day'));
  // Start at TODAY but let time run: lodash's debounce (used to save list edits) never
  // fires under setFixedTime, because it measures elapsed time with Date.now().
  if (!page.__clockInstalled) {
    await page.clock.install({ time: new Date(`${TODAY}T06:00:00`) });
    page.__clockInstalled = true;
  }
  await page.goto('/');
  await expect(page.locator('.page-container')).toBeVisible();
  if (date !== TODAY) {
    await page.evaluate((d) => {
      document.querySelector('.page-container').parentElement.__vueParentComponent.proxy.currentDate = d;
    }, date);
  }
}

async function expectTaskOnDay(page, mockApi, date, text, present = true) {
  if (present) {
    await expect.poll(() => dayItems(mockApi, date).filter((i) => i.textString === text).length, { timeout: 6000 }).toBe(1);
  } else {
    await page.waitForTimeout(2200); // longer than the debounced save
    expect(dayItems(mockApi, date).filter((i) => i.textString === text)).toHaveLength(0);
  }
}

test.describe('settings page', () => {
  test.beforeEach(async ({ page, login }) => {
    await login();
    await page.clock.setFixedTime(new Date(`${TODAY}T06:00:00`)); // a Wednesday
  });

  test('create, edit, pause and delete a recurring task (saved per user)', async ({ page, mockApi }) => {
    await page.goto('/Settings');
    await page.getByTestId('rt-new').click();
    await page.getByTestId('rt-text').fill('Morning workout');
    await page.getByTestId('rt-time').fill('07:30');
    await page.getByTestId('rt-type').selectOption('weekly');
    // the default weekday is today's (Wed); add Friday
    await page.getByTestId('rt-days').locator('.day-circle').nth(4).click();
    await page.getByTestId('rt-save').click();

    const row = page.locator('[data-testid="rt-rule"][data-rule-text="Morning workout"]');
    await expect(row).toBeVisible();
    await expect(row.getByTestId('rt-rule-desc')).toContainText('Every Wed, Fri at 7:30am');
    await expect.poll(() => savedRules(mockApi).map((r) => r.text)).toEqual(['Morning workout']);
    expect(savedRules(mockApi)[0]).toMatchObject({ type: 'weekly', days: 4 | 16, startTime: '7:30am', startDate: TODAY, listTitle: 'Daily List', active: true });

    await row.getByTestId('rt-edit').click();
    await page.getByTestId('rt-text').fill('Evening workout');
    await page.getByTestId('rt-type').selectOption('interval');
    await page.getByTestId('rt-interval').fill('3');
    await page.getByTestId('rt-save').click();
    const edited = page.locator('[data-testid="rt-rule"][data-rule-text="Evening workout"]');
    await expect(edited.getByTestId('rt-rule-desc')).toContainText('Every 3 days at 7:30am');
    await expect.poll(() => savedRules(mockApi)[0]?.text).toBe('Evening workout');

    await edited.getByTestId('rt-toggle').click();
    await expect(edited).toContainText('paused');
    await expect.poll(() => savedRules(mockApi)[0]?.active).toBe(false);

    await edited.getByTestId('rt-delete').click();
    await expect(page.getByTestId('rt-rule')).toHaveCount(0);
    await expect.poll(() => savedRules(mockApi).length).toBe(0);
  });

  test('each rule type can be created; invalid input is explained', async ({ page, mockApi }) => {
    await page.goto('/Settings');
    const create = async (text, type, extra) => {
      await page.getByTestId('rt-new').click();
      await page.getByTestId('rt-text').fill(text);
      await page.getByTestId('rt-type').selectOption(type);
      if (extra) await extra();
      await page.getByTestId('rt-save').click();
      await expect(page.locator(`[data-testid="rt-rule"][data-rule-text="${text}"]`)).toBeVisible();
    };
    await create('Daily one', 'daily');
    await create('Weekly one', 'weekly');
    await create('Interval one', 'interval', () => page.getByTestId('rt-interval').fill('2'));
    await create('Monthly one', 'monthly', () => page.getByTestId('rt-day-of-month').fill('15'));
    await expect.poll(() => savedRules(mockApi).map((r) => r.type)).toEqual(['daily', 'weekly', 'interval', 'monthly']);

    await page.getByTestId('rt-new').click();
    await page.getByTestId('rt-type').selectOption('weekly');
    await page.getByTestId('rt-days').locator('.day-circle.selected').click(); // unselect the default day
    await page.getByTestId('rt-save').click();
    await expect(page.getByTestId('rt-errors')).toContainText('Task text is required.');
    await expect(page.getByTestId('rt-errors')).toContainText('Choose at least one weekday.');
  });
});

test.describe('dashboard instances', () => {
  test.beforeEach(async ({ login }) => { await login(); });

  test('a daily task appears in its list at its time and is saved with a link to its rule', async ({ page, mockApi }) => {
    seedRules(mockApi, [rule({ text: 'Stretch', startTime: '7:00am', durationMinutes: 15 })]);
    await openDay(page, TODAY);
    await expect(page.locator('.ListItem li').filter({ hasText: 'Stretch' })).toBeVisible();
    await expectTaskOnDay(page, mockApi, TODAY, 'Stretch');
    const inst = dayItems(mockApi, TODAY).find((i) => i.textString === 'Stretch');
    expect(inst).toMatchObject({
      scheduledDate: TODAY, scheduledStartTime: '7:00am', scheduledEndTime: '7:15am',
      recurringTaskId: 'rule-Stretch', recurringDate: TODAY, complete: false,
    });
  });

  test('weekly rules only match the chosen weekdays', async ({ page, mockApi }) => {
    seedRules(mockApi, [rule({ text: 'Gym', type: 'weekly', days: 1 | 4 })]); // Mon + Wed
    await openDay(page, TODAY); // Wed
    await expectTaskOnDay(page, mockApi, TODAY, 'Gym');
    await openDay(page, '2026-12-10'); // Thu
    await expectTaskOnDay(page, mockApi, '2026-12-10', 'Gym', false);
    await openDay(page, '2026-12-14'); // Mon
    await expectTaskOnDay(page, mockApi, '2026-12-14', 'Gym');
  });

  test('every-N-days rules count from the start date', async ({ page, mockApi }) => {
    seedRules(mockApi, [rule({ text: 'Water plants', type: 'interval', intervalDays: 3, startDate: TODAY })]);
    await openDay(page, TODAY);
    await expectTaskOnDay(page, mockApi, TODAY, 'Water plants');
    await openDay(page, '2026-12-10');
    await expectTaskOnDay(page, mockApi, '2026-12-10', 'Water plants', false);
    await openDay(page, '2026-12-12');
    await expectTaskOnDay(page, mockApi, '2026-12-12', 'Water plants');
  });

  test('monthly rules use the day of month, falling back to the last day in short months', async ({ page, mockApi }) => {
    seedRules(mockApi, [rule({ text: 'Pay rent', type: 'monthly', dayOfMonth: 31 })]);
    await openDay(page, '2026-12-30');
    await expectTaskOnDay(page, mockApi, '2026-12-30', 'Pay rent', false);
    await openDay(page, '2026-12-31');
    await expectTaskOnDay(page, mockApi, '2026-12-31', 'Pay rent');
    await openDay(page, '2027-02-28'); // February has no 31st
    await expectTaskOnDay(page, mockApi, '2027-02-28', 'Pay rent');
  });

  test('end dates and paused rules are respected; past days are not back-filled', async ({ page, mockApi }) => {
    seedRules(mockApi, [
      rule({ text: 'Ended', endDate: '2026-12-08' }),
      rule({ text: 'Paused', active: false }),
      rule({ text: 'Ongoing' }),
    ]);
    await openDay(page, TODAY);
    await expectTaskOnDay(page, mockApi, TODAY, 'Ongoing');
    expect(dayItems(mockApi, TODAY).map((i) => i.textString)).not.toContain('Ended');
    expect(dayItems(mockApi, TODAY).map((i) => i.textString)).not.toContain('Paused');

    await openDay(page, '2026-12-08'); // yesterday
    await expectTaskOnDay(page, mockApi, '2026-12-08', 'Ongoing', false);
  });

  test('reloading or opening the day again does not create duplicates', async ({ page, mockApi }) => {
    seedRules(mockApi, [rule({ text: 'Journal' })]);
    await openDay(page, TODAY);
    await expectTaskOnDay(page, mockApi, TODAY, 'Journal');
    await page.reload();
    await expect(page.locator('.ListItem li').filter({ hasText: 'Journal' })).toHaveCount(1);
    await page.waitForTimeout(2200);
    expect(dayItems(mockApi, TODAY).filter((i) => i.textString === 'Journal')).toHaveLength(1);
    // the ledger records the instance, so another device that hasn't cached the day won't add it again
    const ledger = mockApi.getLists(RULES_DATE, RULES_PAGE)[0].ledger;
    expect(ledger['rule-Journal']).toContain(TODAY);
  });

  test('deleting one instance does not bring it back, and other days still get theirs', async ({ page, mockApi }) => {
    seedRules(mockApi, [rule({ text: 'Meditate' })]);
    await openDay(page, TODAY);
    await expectTaskOnDay(page, mockApi, TODAY, 'Meditate');

    await page.evaluate(() => {
      const vm = document.querySelector('.page-container').parentElement.__vueParentComponent.proxy;
      vm.dailyLists = vm.dailyLists.map((l) => ({ ...l, items: l.items.filter((i) => i.textString !== 'Meditate') }));
    });
    await expect.poll(() => dayItems(mockApi, TODAY).filter((i) => i.textString === 'Meditate').length, { timeout: 5000 }).toBe(0);

    await page.reload();
    await expectTaskOnDay(page, mockApi, TODAY, 'Meditate', false);
    await openDay(page, '2026-12-10');
    await expectTaskOnDay(page, mockApi, '2026-12-10', 'Meditate');
  });

  test('completing one instance only affects that day', async ({ page, mockApi }) => {
    seedRules(mockApi, [rule({ text: 'Read' })]);
    await openDay(page, TODAY);
    const row = page.locator('.ListItem li').filter({ hasText: 'Read' });
    await row.locator('.item-container > *').first().click();
    await expect.poll(() => dayItems(mockApi, TODAY).find((i) => i.textString === 'Read')?.complete, { timeout: 5000 }).toBe(true);
    await openDay(page, '2026-12-10');
    await expectTaskOnDay(page, mockApi, '2026-12-10', 'Read');
    expect(dayItems(mockApi, '2026-12-10').find((i) => i.textString === 'Read').complete).toBe(false);
  });
});

test('logged out, rules kept on this device still create tasks and nothing breaks', async ({ page, mockApi }) => {
  await page.addInitScript((r) => {
    localStorage.setItem('recurring-tasks', JSON.stringify({ rules: [r], ledger: {}, updatedAt: '2026-12-01T00:00:00.000Z' }));
  }, rule({ text: 'Offline habit' }));
  await openDay(page, TODAY);
  await expect(page.locator('.ListItem li').filter({ hasText: 'Offline habit' })).toBeVisible();
  expect(mockApi.requests.filter((r) => r.path === '/lists')).toHaveLength(0);
});

test('the item editor "repeat" menu creates a real rule instead of a dead flag', async ({ page, mockApi, login, isMobile }) => {
  test.skip(isMobile, 'editor flow checked on desktop');
  await login();
  mockApi.setLists(TODAY, [{ title: 'Daily List', color: '#2196f3', visible: true, items: [{
    textString: 'Call mom', scheduledDate: TODAY, scheduledTime: '6:00pm', scheduledStartTime: '6:00pm',
    scheduledEndTime: '6:30pm', taskTimeEstimate: 30, complete: false,
  }] }]);
  await openDay(page, TODAY);
  await page.locator('.ListItem li').filter({ hasText: 'Call mom' }).locator('.item-text').click();
  await page.getByTestId('repeat-button').click();
  await page.getByText('Repeat weekly (this weekday)').click();
  await expect(page.getByTestId('repeat-button')).toContainText('repeats weekly');

  await expect.poll(() => savedRules(mockApi).length, { timeout: 5000 }).toBe(1);
  expect(savedRules(mockApi)[0]).toMatchObject({
    text: 'Call mom', type: 'weekly', days: 4, startTime: '6:00pm', durationMinutes: 30, startDate: TODAY, listTitle: 'Daily List',
  });
  // this item is today's instance: no duplicate today, and next Wednesday gets one
  await page.reload();
  await page.waitForTimeout(2200);
  expect(dayItems(mockApi, TODAY).filter((i) => i.textString === 'Call mom')).toHaveLength(1);
  await openDay(page, '2026-12-16');
  await expectTaskOnDay(page, mockApi, '2026-12-16', 'Call mom');
});
