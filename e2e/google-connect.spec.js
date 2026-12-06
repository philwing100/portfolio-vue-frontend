// Shared foundation for T-009/T-010: connecting Google Calendar from Settings.
const { test, expect } = require('./support/fixtures');

test('logged out: settings asks to log in and makes no Google calls', async ({ page, mockApi }) => {
  await page.goto('/settings');
  await expect(page.getByTestId('gcal-login-needed')).toBeVisible();
  expect(mockApi.requests.filter((r) => r.path.startsWith('/google-calendar'))).toHaveLength(0);
});

test.describe('logged in', () => {
  test.beforeEach(async ({ login }) => { await login(); });

  test('connect -> consent round trip -> connected; disconnect', async ({ page, mockApi }) => {
    await page.goto('/settings');
    await page.getByTestId('gcal-connect').click();
    await expect(page).toHaveURL(/\/settings$/); // ?google=connected is consumed
    await expect(page.getByTestId('gcal-notice')).toHaveText('Google Calendar connected.');
    await expect(page.getByTestId('gcal-connected')).toHaveText('Connected as test@example.com');
    await expect(page.getByTestId('gcal-import-settings')).toBeAttached();
    await expect(page.getByTestId('gcal-export-settings')).toBeAttached();
    expect(mockApi.calls('/google-calendar/connect', 'POST')).toHaveLength(1);

    await page.getByTestId('gcal-disconnect').click();
    await expect(page.getByTestId('gcal-connect')).toBeVisible();
    expect(mockApi.calls('/google-calendar/disconnect', 'POST')).toHaveLength(1);
  });

  test('a failed connect is explained', async ({ page }) => {
    await page.goto('/settings?google=error&reason=wrong_account');
    await expect(page.getByTestId('gcal-notice')).toHaveText('Please connect the same Google account you log in with.');
    await expect(page).toHaveURL(/\/settings$/);
    await expect(page.getByTestId('gcal-connect')).toBeVisible();
  });

  test('revoked access offers reconnect', async ({ page, mockApi }) => {
    mockApi.connectGoogle({ status: 'revoked' });
    await page.goto('/settings');
    await expect(page.getByTestId('gcal-revoked')).toBeVisible();
    await page.getByTestId('gcal-connect').click();
    await expect(page.getByTestId('gcal-connected')).toBeVisible();
  });

  test('status check failure shows a retry', async ({ page, mockApi }) => {
    mockApi.failNetworkFor.add('/google-calendar/status');
    await page.goto('/settings');
    await expect(page.getByTestId('gcal-load-error')).toBeVisible();
    mockApi.failNetworkFor.delete('/google-calendar/status');
    await page.getByText('Try again').click();
    await expect(page.getByTestId('gcal-connect')).toBeVisible();
  });
});
