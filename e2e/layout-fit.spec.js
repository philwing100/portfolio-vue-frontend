// The mobile top bar (T-005) must not push fixed-height pages past the bottom of the screen.
const { test, expect } = require('./support/fixtures');

const pages = [
  { path: '/', selector: '.page-container', auth: true },
  { path: '/About-me', selector: '.app-content', auth: false },
  // /Stats already overflowed before the sidebar change (min-height + max-height 100vh plus padding); not covered here.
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
