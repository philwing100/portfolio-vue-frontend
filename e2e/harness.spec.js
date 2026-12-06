// Smoke tests proving the UI harness works: app boots, mock API answers, login state is honored.
const { test, expect } = require('./support/fixtures');

test('app boots logged out without a token', async ({ page, mockApi }) => {
  await page.goto('/login');
  await expect(page.getByText('Sign in with Google')).toBeVisible();
  expect(mockApi.calls('/auth/check-auth')).toHaveLength(0);
});

test('a stored valid token logs the user in', async ({ page, mockApi, login }) => {
  await login();
  await page.goto('/login');
  await expect(page.getByText('Welcome, test@example.com')).toBeVisible();
  expect(mockApi.calls('/auth/check-auth').length).toBeGreaterThan(0);
});
