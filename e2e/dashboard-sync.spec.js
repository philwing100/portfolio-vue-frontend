// Opening a day that isn't cached on this device must not overwrite the day's saved lists
// with the empty default list the UI creates while the backend data is still loading.
const { test, expect } = require('./support/fixtures');

const DAY = '2026-12-09';
const realLists = [{
  title: 'Work', color: '#e53935', visible: true,
  items: [{ textString: 'Standup', scheduledDate: DAY, scheduledTime: '9:00am', scheduledStartTime: '9:00am', scheduledEndTime: '9:30am', taskTimeEstimate: 30, complete: false }],
}];

test('a fresh device keeps the day\'s saved lists (no overwrite with the default list)', async ({ page, mockApi, login }) => {
  mockApi.setLists(DAY, realLists);
  mockApi.latencyMs = 300; // backend answers after the UI has created its default list
  await login();
  await page.clock.setFixedTime(new Date(`${DAY}T08:00:00`));
  await page.goto('/');

  await expect(page.getByText('Standup').first()).toBeVisible();
  await page.waitForTimeout(2500); // longer than the 1.5s debounced backend save

  const saves = mockApi.requests.filter((r) => r.body?.action === 'createList');
  for (const save of saves) {
    const data = JSON.parse(save.body.data);
    expect(JSON.stringify(data.lists)).toContain('Standup');
  }
  expect(JSON.stringify(mockApi.getLists(DAY))).toContain('Standup');
});

test('a brand-new empty day still saves the default list once the backend says it is empty', async ({ page, mockApi, login }) => {
  await login();
  await page.clock.setFixedTime(new Date(`${DAY}T08:00:00`));
  await page.goto('/');
  await expect.poll(() => mockApi.requests.filter((r) => r.body?.action === 'createList').length, { timeout: 5000 })
    .toBeGreaterThan(0);
  expect(mockApi.getLists(DAY)).toBeTruthy();
});

test('edits made after loading are still saved to the backend', async ({ page, mockApi, login, isMobile }) => {
  test.skip(isMobile, 'list editing UI covered on desktop');
  mockApi.setLists(DAY, realLists);
  await login();
  await page.clock.setFixedTime(new Date(`${DAY}T08:00:00`));
  await page.goto('/');
  await expect(page.getByText('Standup').first()).toBeVisible();

  // complete the item through the app's own state
  await page.evaluate(() => {
    const vm = document.querySelector('.page-container').parentElement.__vueParentComponent.proxy;
    vm.dailyLists = vm.dailyLists.map((l) => ({ ...l, items: l.items.map((i) => ({ ...i, complete: true })) }));
  });
  await expect.poll(() => JSON.stringify(mockApi.getLists(DAY)), { timeout: 5000 }).toContain('"complete":true');
});
