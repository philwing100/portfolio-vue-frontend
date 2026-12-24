// Settings → theme colours (T-038): Save applies the colours to :root and stores them in
// localStorage('siteColors'); App.vue applies them again on start; Revert drops unsaved changes.
// The pickers are vue-color ChromePickers: set a colour through their R/G/B fields.
const { test, expect } = require('./support/fixtures');

const picker = (page, which) => page.locator(`.colorpicker.${which}`);

async function setRgb(page, which, [r, g, b]) {
  const p = picker(page, which);
  await p.getByRole('textbox', { name: 'Red', exact: true }).fill(String(r));
  await p.getByRole('textbox', { name: 'Green', exact: true }).fill(String(g));
  await p.getByRole('textbox', { name: 'Blue', exact: true }).fill(String(b));
}

/** Any CSS colour (name, hex, rgb()) as the browser resolves it, e.g. 'rgb(255, 0, 0)'. */
const resolve = (page, color) => page.evaluate((c) => {
  const el = document.createElement('div');
  el.style.color = c;
  document.body.appendChild(el);
  const out = getComputedStyle(el).color;
  el.remove();
  return out;
}, color);

const rootVar = (page, name) => page.evaluate((n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim(), name);
const previewVar = (page, name) => page.locator('.settings-root').evaluate((el, n) => getComputedStyle(el).getPropertyValue(n).trim(), name);
const stored = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('siteColors') || 'null'));

const RED = 'rgb(255, 0, 0)';
const BLUE = 'rgb(0, 0, 255)';
const BLACK = 'rgb(0, 0, 0)';

async function openSettings(page) {
  await page.goto('/settings');
  await expect(page.getByRole('button', { name: 'Save' })).toBeVisible();
  await expect(picker(page, 'primary').getByRole('textbox', { name: 'Red', exact: true })).toBeVisible();
}

test.beforeEach(async ({ page, mockApi }) => {
  await openSettings(page);
});

test('Save puts the primary colour on :root and in siteColors; a reload keeps it', async ({ page }) => {
  expect(await resolve(page, await rootVar(page, '--primaryColor'))).toBe(BLACK);
  const secondary = await rootVar(page, '--secondaryColor');
  const accent = await rootVar(page, '--accentColor');

  await setRgb(page, 'primary', [255, 0, 0]);
  // previewed on the settings page only, until saved
  await expect.poll(async () => resolve(page, await previewVar(page, '--primaryColor'))).toBe(RED);
  expect(await resolve(page, await rootVar(page, '--primaryColor'))).toBe(BLACK);
  expect(await stored(page)).toBeNull();

  await page.getByRole('button', { name: 'Save' }).click();
  await expect.poll(async () => resolve(page, await rootVar(page, '--primaryColor'))).toBe(RED);
  const saved = await stored(page);
  expect(await resolve(page, saved.primary)).toBe(RED);
  expect(await resolve(page, saved.secondary)).toBe(await resolve(page, secondary));
  expect(await resolve(page, saved.accent)).toBe(await resolve(page, accent));

  await page.reload();
  await expect(page.getByRole('button', { name: 'Save' })).toBeVisible();
  expect(await resolve(page, await rootVar(page, '--primaryColor'))).toBe(RED);
  await expect(picker(page, 'primary').getByRole('textbox', { name: 'Red', exact: true })).toHaveValue('255');

  // another page: App.vue applies the stored colours on start
  await page.goto('/Stats');
  await expect(page.locator('.calendar-cell').first()).toBeVisible();
  expect(await resolve(page, await rootVar(page, '--primaryColor'))).toBe(RED);
  expect(await resolve(page, await page.locator('body').evaluate((el) => getComputedStyle(el).getPropertyValue('--primaryColor').trim()))).toBe(RED);
});

test('Revert drops unsaved changes and stores nothing', async ({ page }) => {
  await setRgb(page, 'primary', [0, 0, 255]);
  await setRgb(page, 'accents', [255, 0, 0]);
  await expect.poll(async () => resolve(page, await previewVar(page, '--primaryColor'))).toBe(BLUE);

  await page.getByRole('button', { name: 'Revert' }).click();
  await expect.poll(async () => resolve(page, await previewVar(page, '--primaryColor'))).toBe(BLACK);
  await expect(picker(page, 'primary').getByRole('textbox', { name: 'Blue', exact: true })).toHaveValue('0');
  expect(await resolve(page, await previewVar(page, '--accentColor'))).toBe(await resolve(page, await rootVar(page, '--accentColor')));
  expect(await stored(page)).toBeNull();
  expect(await resolve(page, await rootVar(page, '--primaryColor'))).toBe(BLACK);
});

test('after Save, Revert returns to the saved colours, not the ones before', async ({ page }) => {
  await setRgb(page, 'primary', [255, 0, 0]);
  await page.getByRole('button', { name: 'Save' }).click();
  await expect.poll(async () => resolve(page, await rootVar(page, '--primaryColor'))).toBe(RED);

  await setRgb(page, 'primary', [0, 0, 255]); // unsaved
  await expect.poll(async () => resolve(page, await previewVar(page, '--primaryColor'))).toBe(BLUE);
  await page.getByRole('button', { name: 'Revert' }).click();

  await expect.poll(async () => resolve(page, await previewVar(page, '--primaryColor'))).toBe(RED);
  await expect(picker(page, 'primary').getByRole('textbox', { name: 'Red', exact: true })).toHaveValue('255');
  expect(await resolve(page, await rootVar(page, '--primaryColor'))).toBe(RED);
  expect(await resolve(page, (await stored(page)).primary)).toBe(RED);
});

test('colours saved earlier are applied on start and loaded into the pickers', async ({ page }) => {
  await page.evaluate(() => localStorage.setItem('siteColors', JSON.stringify({ primary: '#0000ff', secondary: '#00ff00', accent: '#ffffff' })));
  await openSettings(page);
  expect(await resolve(page, await rootVar(page, '--primaryColor'))).toBe(BLUE);
  expect(await resolve(page, await rootVar(page, '--secondaryColor'))).toBe('rgb(0, 255, 0)');
  await expect(picker(page, 'primary').getByRole('textbox', { name: 'Blue', exact: true })).toHaveValue('255');
  await expect(picker(page, 'secondary').getByRole('textbox', { name: 'Green', exact: true })).toHaveValue('255');
});
