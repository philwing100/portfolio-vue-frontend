// T-004: stay logged in with a 4-day token that is refreshed silently.
const { test, expect, makeToken } = require('./support/fixtures');

const DAY = 24 * 3600;
const now = () => Math.floor(Date.now() / 1000);

/** Store `token` in localStorage before the app boots (once per test). */
async function storeToken(page, token) {
  await page.addInitScript((t) => {
    if (!sessionStorage.getItem('__e2e_token_set')) {
      localStorage.setItem('token', t);
      sessionStorage.setItem('__e2e_token_set', '1');
    }
  }, token);
}

const storedToken = (page) => page.evaluate(() => localStorage.getItem('token'));

test('a token older than a day is refreshed on app start', async ({ page, mockApi }) => {
  const old = mockApi.allow(makeToken({ iat: now() - DAY - 60, label: 'old' }));
  mockApi.refreshResult = makeToken({ label: 'new' });
  await storeToken(page, old);

  await page.goto('/login');
  await expect(page.getByText('Welcome, test@example.com')).toBeVisible();
  expect(mockApi.calls('/auth/refresh')).toHaveLength(1);
  // the refresh request identifies the session with the current token (works without cookies)
  expect(mockApi.calls('/auth/refresh')[0].headers.authorization).toBe(old);
  expect(await storedToken(page)).toBe(mockApi.refreshResult);
});

test('a token younger than a day is not refreshed', async ({ page, mockApi, login }) => {
  await login({ iat: now() - 3600 });
  await page.goto('/login');
  await expect(page.getByText('Welcome, test@example.com')).toBeVisible();
  expect(mockApi.calls('/auth/refresh')).toHaveLength(0);
});

test('a request rejected with 401 is refreshed and retried transparently', async ({ page, mockApi }) => {
  const expired = makeToken({ iat: now() - 3600, label: 'expired-on-server' }); // not accepted by the API
  const fresh = makeToken({ label: 'fresh' });
  mockApi.refreshResult = fresh;
  await storeToken(page, expired);

  await page.goto('/login');
  await expect(page.getByText('Welcome, test@example.com')).toBeVisible();
  const checks = mockApi.calls('/auth/check-auth');
  expect(checks.map((c) => c.headers.authorization)).toEqual([expired, fresh]);
  expect(mockApi.calls('/auth/refresh')).toHaveLength(1);
  expect(await storedToken(page)).toBe(fresh);
});

test('parallel 401s share a single refresh call', async ({ page, mockApi, login }) => {
  await login();
  await page.goto('/login');
  await expect(page.getByText('Welcome, test@example.com')).toBeVisible();

  // Server-side the current token stops being accepted; refresh is slow so the calls overlap.
  mockApi.validTokens.clear();
  const fresh = makeToken({ label: 'fresh-after-parallel' });
  mockApi.on('POST', '/auth/refresh', async (route) => {
    await new Promise((r) => setTimeout(r, 400));
    mockApi.allow(fresh);
    await route.fulfill({ status: 200, contentType: 'application/json', headers: mockApi.cors(), body: JSON.stringify({ token: fresh }) });
  });

  await page.evaluate(async () => {
    const store = document.querySelector('#app').__vue_app__.config.globalProperties.$store;
    await Promise.all([store.dispatch('checkAuth'), store.dispatch('checkAuth'), store.dispatch('checkAuth')]);
  });

  expect(mockApi.calls('/auth/refresh')).toHaveLength(1);
  expect(await storedToken(page)).toBe(fresh);
  await expect(page.getByText('Welcome, test@example.com')).toBeVisible();
});

test('a network error during the auth check does not log the user out', async ({ page, mockApi, login }) => {
  const token = await login();
  mockApi.failNetworkFor.add('/auth/check-auth');

  await page.goto('/login');
  await expect(page.getByText('Welcome, test@example.com')).toBeVisible();
  expect(await storedToken(page)).toBe(token);
});

test('when the session is gone (refresh fails) the user is logged out', async ({ page, mockApi }) => {
  await storeToken(page, makeToken({ label: 'revoked' })); // not accepted, and refreshResult is null
  await page.goto('/login');
  await expect(page.getByText('Sign in with Google')).toBeVisible();
  expect(mockApi.calls('/auth/refresh')).toHaveLength(1);
  expect(await storedToken(page)).toBeNull();
});

test('the token is refreshed when the tab becomes visible after a day', async ({ page, mockApi, login }) => {
  await login();
  await page.goto('/login');
  await expect(page.getByText('Welcome, test@example.com')).toBeVisible();
  expect(mockApi.calls('/auth/refresh')).toHaveLength(0);

  // Pretend a day has passed, then bring the tab back.
  const aged = mockApi.allow(makeToken({ iat: now() - DAY - 5, label: 'aged' }));
  mockApi.refreshResult = makeToken({ label: 'after-visible' });
  await page.evaluate((t) => {
    const store = document.querySelector('#app').__vue_app__.config.globalProperties.$store;
    store.commit('SET_TOKEN', t);
    document.dispatchEvent(new Event('visibilitychange'));
  }, aged);

  await expect.poll(() => mockApi.calls('/auth/refresh').length).toBe(1);
  await expect.poll(() => storedToken(page)).toBe(mockApi.refreshResult);
});
