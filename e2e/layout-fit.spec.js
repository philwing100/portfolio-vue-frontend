// The mobile top bar (T-005) must not push fixed-height pages, or a page's scroll container
// (.app-content, T-040), past the bottom of the screen. Every route: e2e/page-scroll.spec.js.
const { test, expect } = require('./support/fixtures');

const pages = [
  { path: '/', selector: '.page-container', auth: true },
  { path: '/About-me', selector: '.app-content', auth: false },
  { path: '/Stats', selector: '.app-content', auth: false }, // the page's scroll container
];

for (const p of pages) {
  test(`${p.path} fits in the viewport (nothing cut off at the bottom)`, async ({ page, mockApi, login }) => {
    if (p.auth) await login();
    await page.goto(p.path);
    const el = page.locator(p.selector).first();
    await expect(el).toBeVisible();
    await page.waitForTimeout(400);
    const viewport = page.viewportSize();
    const box = await el.boundingBox();
    expect(Math.round(box.y + box.height)).toBeLessThanOrEqual(viewport.height + 1);
  });
}
