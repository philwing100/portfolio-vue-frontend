// T-031: the car audio test page (public/car-test/, T-021) on a phone. It is used in the car at
// arm's length, so it has to fit the screen (no sideways scroll) and every control has to be easy
// to hit. Layout checks use the shared expectFitsMobile (T-025); the size and behaviour checks
// below run on both projects, so desktop keeps working too. The session flow itself is covered by
// T-022's e2e/car-test.spec.js; here we only check that the on-screen controls still work.
const { test, expect } = require('@playwright/test');
const { expectFitsMobile } = require('./support/mobile-layout');

const PAGE = '/car-test/index.html';
const BIG = 48; // Start / Stop / Previous / Next / Mark start (ticket: at least 48 px tall)
const MIN = 40; // every other tap target (expectFitsMobile's floor)

const box = async (locator) => locator.boundingBox();

test.describe('layout', () => {
  test.use({ serviceWorkers: 'block' }); // the offline cache has its own test below

  test('fits a Pixel 7 screen: no sideways scroll, big enough tap targets and text', async ({ page }) => {
    test.skip(test.info().project.name !== 'mobile', 'phone sizes only');
    await page.goto(PAGE);
    await expect(page.locator('#phase')).toHaveText('Idle');
    await expectFitsMobile(page, { name: 'car-test' });
  });

  for (const [name, viewport] of [['small Android', { width: 360, height: 740 }], ['iPhone SE', { width: 320, height: 568 }]]) {
    test.describe(name, () => {
      test.use({ viewport });
      test(`fits a ${viewport.width} px screen`, async ({ page }) => {
        test.skip(test.info().project.name !== 'mobile', 'phone sizes only');
        await page.goto(PAGE);
        await expect(page.locator('#phase')).toHaveText('Idle');
        await expectFitsMobile(page, { name: `car-test-${viewport.width}` });
      });
    });
  }

  test('session and test-plan buttons are at least 48 px tall; checkbox rows are the hit area', async ({ page }) => {
    await page.goto(PAGE);
    const buttons = ['#btn-start', '#btn-stop', '#btn-prev', '#btn-next'].map((s) => page.locator(s));
    const marks = page.locator('[data-mark]');
    expect(await marks.count()).toBe(16);
    for (const b of [...buttons, ...(await marks.all())]) {
      const r = await box(b);
      expect(r.height, await b.evaluate((el) => el.id || el.dataset.mark)).toBeGreaterThanOrEqual(BIG);
      expect(r.width).toBeGreaterThanOrEqual(BIG);
    }
    for (const id of ['set-wakelock', 'set-retry']) {
      const row = page.locator(`label:has(#${id})`);
      const r = await box(row);
      expect(r.height, id).toBeGreaterThanOrEqual(MIN);
      expect(r.width).toBeGreaterThan(200); // the whole row, not just the box
    }
    for (const s of ['#set-strategy', '#set-bed', '#set-side', '#set-wait', '#bench-dtype', '#bench-device']) {
      expect((await box(page.locator(s))).height, s).toBeGreaterThanOrEqual(MIN);
    }
  });

  test('settings: label above control on a phone, beside it on desktop; selects stay inside the screen', async ({ page }) => {
    await page.goto(PAGE);
    const mobile = test.info().project.name === 'mobile';
    const width = page.viewportSize().width;
    for (const id of ['set-strategy', 'set-bed', 'set-side', 'set-wait', 'bench-dtype', 'bench-device']) {
      const label = page.locator(`label:has(#${id})`);
      const control = page.locator(`#${id}`);
      const [l, c] = [await box(label), await box(control)];
      expect(c.x + c.width, id).toBeLessThanOrEqual(width);
      expect(c.x + c.width, id).toBeLessThanOrEqual(l.x + l.width + 0.5);
      const textTop = await label.evaluate((el) => {
        const r = document.createRange();
        r.selectNodeContents(el.firstChild);
        return r.getBoundingClientRect().top;
      });
      if (mobile) {
        expect(c.y, `${id} below its label`).toBeGreaterThan(textTop + 8);
        expect(c.width, `${id} full width`).toBeGreaterThan(l.width - 2);
      } else {
        expect(c.y, `${id} beside its label`).toBeLessThan(textTop + 8);
      }
    }
  });
});

test.describe('controls still work', () => {
  test.use({ serviceWorkers: 'block' });

  test('tapping a checkbox row (its text) toggles it; selects and the number field change', async ({ page }) => {
    await page.goto(PAGE);
    const tap = (loc) => (test.info().project.use.hasTouch ? loc.tap() : loc.click());
    for (const id of ['set-wakelock', 'set-retry']) {
      const cb = page.locator(`#${id}`);
      await expect(cb).not.toBeChecked();
      await tap(page.locator(`label:has(#${id})`).getByText(/wake lock|retry play/));
      await expect(cb).toBeChecked();
      await tap(page.locator(`label:has(#${id})`).getByText(/wake lock|retry play/));
      await expect(cb).not.toBeChecked();
    }
    await page.locator('#set-strategy').selectOption('timeline');
    await expect(page.locator('#set-strategy')).toHaveValue('timeline');
    await page.locator('#set-bed').selectOption('-65');
    await expect(page.locator('#set-bed')).toHaveValue('-65');
    await page.locator('#set-wait').fill('20');
    await expect(page.locator('#set-wait')).toHaveValue('20');
  });

  test('Start and Stop by tap: the session starts, Stop is enabled, then back to Idle', async ({ page }) => {
    await page.goto(PAGE);
    const tap = (loc) => (test.info().project.use.hasTouch ? loc.tap() : loc.click());
    await expect(page.locator('#btn-stop')).toBeDisabled();
    await tap(page.locator('#btn-start'));
    await expect(page.locator('#btn-start')).toBeDisabled();
    await expect(page.locator('#btn-stop')).toBeEnabled();
    await expect(page.locator('#phase')).not.toHaveText('Idle');
    await tap(page.locator('#btn-stop'));
    await expect(page.locator('#phase')).toHaveText('Idle');
    await expect(page.locator('#btn-start')).toBeEnabled();
    await expect(page.locator('#btn-stop')).toBeDisabled();
  });

  test('Mark start by tap: logs a marker and shows "Marked"', async ({ page }) => {
    await page.goto(PAGE);
    const tap = (loc) => (test.info().project.use.hasTouch ? loc.tap() : loc.click());
    const mark = page.locator('[data-mark="5. Maps voice prompt"]');
    await mark.scrollIntoViewIfNeeded();
    await tap(mark);
    await expect(mark).toHaveText('Marked ✓');
    const markers = await page.evaluate(() => JSON.parse(localStorage.getItem('carproto:log') || '[]').filter((e) => e.type === 'marker'));
    expect(markers.map((m) => m.text)).toEqual(['5. Maps voice prompt']);
    await expect(page.locator('#log')).toContainText('5. Maps voice prompt');
  });
});

test('service worker: caches into car-test-v2, drops the old v1 cache, and the page reports offline ready', async ({ page }) => {
  test.setTimeout(90_000);
  // A phone that ran the v1 page still has its cache.
  await page.goto('/car-test/audio/manifest.json');
  await page.evaluate(async () => {
    const old = await caches.open('car-test-v1');
    await old.put('/car-test/index.html', new Response('old page'));
  });

  await page.goto(PAGE);
  await expect(page.locator('#env')).toContainText('Offline ready:', { timeout: 30_000 }); // installed
  await page.reload(); // now served by the service worker
  await expect(page.locator('#env')).toContainText('Offline ready: yes', { timeout: 30_000 });
  const keys = await page.evaluate(() => caches.keys());
  expect(keys).toContain('car-test-v2');
  expect(keys).not.toContain('car-test-v1');
  const cached = await page.evaluate(async () => (await (await caches.open('car-test-v2')).keys()).map((r) => new URL(r.url).pathname));
  for (const file of ['index.html', 'app.js', 'audio/manifest.json']) expect(cached).toContain(`/car-test/${file}`);
});
