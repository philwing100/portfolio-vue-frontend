// Self-test for the shared mobile layout check (e2e/support/mobile-layout.js, T-025).
// Uses hand-written pages (page.setContent), so it doesn't depend on the app.
const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { expectFitsMobile, checkFitsMobile } = require('./support/mobile-layout');

const doc = (body, css = '') => `<!doctype html><html><head>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>body { margin: 0; font: 16px sans-serif; } button { min-width: 44px; min-height: 44px; } ${css}</style>
</head><body>${body}</body></html>`;

const kinds = (problems) => problems.map((p) => p.kind);

test.describe('mobile', () => {
  test.skip(({ isMobile }) => !isMobile, 'mobile only');

  test('a page that fits passes and saves a screenshot', async ({ page }) => {
    await page.setContent(doc('<main><h1>Hello</h1><p>Short text.</p><button>OK</button></main>'));
    await expect(expectFitsMobile(page, { name: 'self-test-ok' })).resolves.toEqual({ problems: [] });
    const file = path.join(test.info().project.outputDir, 'mobile', 'self-test-ok.png');
    expect(fs.existsSync(file)).toBe(true);
  });

  test('fails on a deliberately too-wide element', async ({ page }) => {
    await page.setContent(doc('<div id="wide" style="width: 600px">too wide</div>'));
    const problems = await checkFitsMobile(page);
    expect(kinds(problems)).toEqual(['page-width', 'overflow']);
    expect(problems[1].element).toContain('div#wide');
    await expect(expectFitsMobile(page, { name: 'self-test-wide' })).rejects.toThrow(/page is 600px wide[\s\S]*div#wide/);
  });

  test('reports only the outermost offender', async ({ page }) => {
    await page.setContent(doc('<section id="row" style="display:flex;width:700px"><p>a</p><p style="width:500px">b</p></section>',
      'html { overflow-x: hidden }'));
    const problems = (await checkFitsMobile(page)).filter((p) => p.kind === 'overflow');
    expect(problems).toHaveLength(1);
    expect(problems[0].element).toContain('section#row');
  });

  test('content cut off by an overflow:hidden parent fails; off-canvas content does not', async ({ page }) => {
    await page.setContent(doc(`
      <div style="overflow:hidden"><div id="cut" style="width:530px">colour pickers</div></div>
      <div style="overflow:hidden;position:relative;height:40px"><div id="offcanvas" style="position:absolute;left:500px;width:200px">slide 2</div></div>`));
    const problems = await checkFitsMobile(page);
    expect(problems.map((p) => p.element).join('\n')).toContain('div#cut');
    expect(problems.map((p) => p.element).join('\n')).not.toContain('offcanvas');
  });

  test('allow lets a container scroll sideways inside itself; fixed elements are ignored', async ({ page }) => {
    await page.setContent(doc(`
      <div class="columns" style="overflow-x:auto"><div style="display:flex;width:900px"><p style="width:300px">To do</p></div></div>
      <div style="position:fixed;top:0;left:0;width:500px;height:10px"></div>`));
    expect(kinds(await checkFitsMobile(page))).toEqual(['overflow']);
    expect(await checkFitsMobile(page, { allow: ['.columns'] })).toEqual([]);
  });

  test('content below the screen that nothing can scroll to fails; a scroll container is fine', async ({ page }) => {
    const lock = 'html, body { height: 100%; overflow: hidden }';
    await page.setContent(doc('<article id="long" style="height:2000px">long page</article>', lock));
    const problems = await checkFitsMobile(page);
    expect(problems).toEqual([expect.objectContaining({ kind: 'cut-off', element: expect.stringContaining('article#long') })]);
    expect(await checkFitsMobile(page, { allow: ['#long'] })).toEqual([]);

    // the same page inside a screen-high scroll container is reachable
    await page.setContent(doc('<main style="height:100%;overflow-y:auto"><article style="height:2000px">long page</article></main>', lock));
    expect(await checkFitsMobile(page)).toEqual([]);

    // a scroll container that is itself taller than the screen loses its bottom (100vh + a top bar)
    await page.setContent(doc('<main id="tall" style="height:100vh;padding-top:52px;overflow-y:auto"><p>content</p></main>', lock));
    expect(kinds(await checkFitsMobile(page))).toEqual(['cut-off']);

    // when the window itself can scroll, a long page is fine
    await page.setContent(doc('<article style="height:2000px">long page</article>'));
    expect(await checkFitsMobile(page)).toEqual([]);

    // ...unless a screen-high overflow:hidden box clips it: the window has nothing to scroll to (T-040)
    await page.setContent(doc('<main style="height:100vh;overflow:hidden"><article id="clipped" style="height:2000px">long page</article></main>'));
    expect(await checkFitsMobile(page)).toEqual([expect.objectContaining({ kind: 'cut-off', element: expect.stringContaining('article#clipped') })]);
    // a clipping box taller than the screen shows past it, so the window scrolls to it
    await page.setContent(doc('<main style="height:150vh;overflow:hidden"><article style="height:2000px">long page</article></main>'));
    expect(await checkFitsMobile(page)).toEqual([]);
  });

  test('small tap targets fail; labels, inline text links and allowSmallTargets are fine', async ({ page }) => {
    await page.setContent(doc(`
      <button id="tiny" style="min-width:0;min-height:0;width:24px;height:24px">x</button>
      <a id="icon" href="#" style="display:inline-block;width:30px;height:30px">i</a>
      <label style="display:flex;align-items:center;height:44px;width:200px"><input type="checkbox" id="cb"> Remember me</label>
      <p>Read the <a id="inline" href="#">privacy policy</a> first.</p>
      <footer><a class="legal" href="#" style="display:inline-block">Legal</a></footer>`));
    const problems = (await checkFitsMobile(page)).filter((p) => p.kind === 'tap-target').map((p) => p.element);
    expect(problems).toHaveLength(3);
    expect(problems.join('\n')).toMatch(/button#tiny[\s\S]*a#icon[\s\S]*a\.legal/);

    const allowed = await checkFitsMobile(page, { allowSmallTargets: ['#tiny', '#icon', 'footer'] });
    expect(allowed).toEqual([]);
  });

  test('text under 12px fails unless allowed; visually-hidden text is ignored', async ({ page }) => {
    await page.setContent(doc(`
      <p>Normal</p><small id="fine" style="font-size:10px">fine print</small>
      <span style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);font-size:8px">screen reader</span>`));
    const problems = await checkFitsMobile(page);
    expect(problems).toEqual([expect.objectContaining({ kind: 'text', detail: 'font-size 10px (minimum 12px)' })]);
    expect(await checkFitsMobile(page, { allowSmallText: ['#fine'] })).toEqual([]);

    // aria-hidden hides text from screen readers, not from eyes (vue-color's 11px field labels)
    await page.setContent(doc('<label aria-hidden="true" style="font-size:11px">r</label>'));
    expect(kinds(await checkFitsMobile(page))).toEqual(['text']);
  });
});

test('does nothing outside the mobile project', async ({ page, isMobile }) => {
  test.skip(isMobile, 'desktop only');
  await page.setContent(doc('<div style="width:3000px">too wide even for desktop</div>'));
  await expect(expectFitsMobile(page)).resolves.toEqual({ skipped: true });
});
