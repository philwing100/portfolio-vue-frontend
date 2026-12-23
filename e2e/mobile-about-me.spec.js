// T-029: the public About Me page and the four project pages on a phone, plus desktop guards
// (About Me keeps its full-page wheel navigation; long project pages can be scrolled to the end).
const { test, expect } = require('./support/fixtures');
const { expectFitsMobile } = require('./support/mobile-layout');

const SECTIONS = [
  { name: 'intro', heading: "Hi I'm Phillip" },
  { name: 'skills', heading: 'Skills' },
  { name: 'projects', heading: 'Featured Projects' },
  { name: 'experience', heading: 'Experience' },
];
const PROJECTS = ['gpu-kmeans', 'linux-shell', 'parallel-prefix-scan', 'two-phase-commit'];
// The skills icon marquee scrolls sideways inside its own (clipped) strip on purpose.
const ABOUT_ALLOW = ['#scroll-container'];

const container = (page) => page.getByTestId('about-me');
const section = (page, i) => page.locator(`[data-section="${i}"]`);

/** Section i's top, relative to the top of the scrolling About Me column. */
const offsetFromTop = (page, i) =>
  page.evaluate((idx) => {
    const c = document.querySelector('[data-testid="about-me"]');
    const s = document.querySelector(`[data-section="${idx}"]`);
    return Math.round(s.getBoundingClientRect().top - c.getBoundingClientRect().top);
  }, i);

/** A touch swipe: the finger moves up the screen by `distance` px (real touch events, so the
 *  browser scrolls and snaps exactly as on a phone). */
async function swipeUp(page, distance = 450) {
  const cdp = await page.context().newCDPSession(page);
  const { width, height } = page.viewportSize();
  const x = Math.round(width / 2);
  const startY = Math.round(height * 0.8);
  const steps = 10;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: startY }] });
  for (let k = 1; k <= steps; k += 1) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: Math.round(startY - (distance * k) / steps) }] });
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
  await waitForScrollToSettle(page);
}

/** Waits until momentum scrolling and snapping have finished (nothing moves for 200 ms). */
async function waitForScrollToSettle(page) {
  await page.evaluate(() => new Promise((resolve) => {
    const scroller = document.querySelector('[data-testid="about-me"], .project-detail-page');
    let last = -1;
    let still = 0;
    const tick = () => {
      const now = scroller ? scroller.scrollTop : window.scrollY;
      still = now === last ? still + 1 : 0;
      last = now;
      if (still >= 4) resolve();
      else setTimeout(tick, 50);
    };
    setTimeout(tick, 100); // touch input is delivered asynchronously: give the scroll time to start
  }));
}

/** Swipes until section i reaches the top of the column (sections snap to their top). */
async function swipeToSection(page, i) {
  for (let n = 0; n < 12 && (await offsetFromTop(page, i)) > 2; n += 1) {
    await swipeUp(page);
  }
  await expect.poll(() => offsetFromTop(page, i)).toBeLessThanOrEqual(2);
}

/** Every visible text block in the element keeps >= 16 px from both screen edges. */
async function expectSidePadding(locator) {
  const offenders = await locator.evaluate((root) => {
    const vw = document.documentElement.clientWidth;
    const out = [];
    for (const el of root.querySelectorAll('h1, h2, h3, p, li')) {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      if (r.left < 15.5 || r.right > vw - 15.5) out.push(`${el.tagName} "${el.textContent.trim().slice(0, 30)}" ${Math.round(r.left)}..${Math.round(r.right)}`);
    }
    return out;
  });
  expect(offenders, 'text closer than 16px to the screen edge').toEqual([]);
}

test.describe('mobile', () => {
  test.skip(({ isMobile }) => !isMobile, 'mobile only');

  test('About Me: swipe through every section; each fits the phone', async ({ page, mockApi }) => {
    await page.goto('/about-me');
    await expect(section(page, 0).getByRole('heading', { name: SECTIONS[0].heading })).toBeVisible();
    // The page dots would cover the text; on a phone swiping replaces them.
    await expect(page.locator('.scroll-indicator')).toBeHidden();

    for (let i = 0; i < SECTIONS.length; i += 1) {
      if (i > 0) await swipeToSection(page, i);
      const s = section(page, i);
      await expect(s.getByRole('heading', { name: SECTIONS[i].heading, exact: true }).first()).toBeInViewport();
      await expectSidePadding(s);
      await expectFitsMobile(page, { name: `about-me-${SECTIONS[i].name}`, allow: ABOUT_ALLOW, fullPage: false });
    }

    // Every section's content is there on a phone (on desktop only the active one is rendered).
    await expect(section(page, 0).locator('.profile-container')).toBeVisible();
    await expect(section(page, 0).getByRole('link', { name: 'GitHub' })).toBeVisible();
    await expect(section(page, 1).locator('#scroll-container')).toBeVisible();
    await expect(section(page, 2).locator('.project-card')).toHaveCount(4);
    await expect(section(page, 3).locator('.job-entry')).toHaveCount(2);

    // The end of the last section (the contact links) can be reached by swiping.
    const linkedIn = section(page, 3).getByRole('link', { name: 'LinkedIn' });
    for (let n = 0; n < 8 && !(await isInViewport(linkedIn)); n += 1) await swipeUp(page);
    await expect(linkedIn).toBeInViewport({ ratio: 1 });
  });

  test('one swipe moves exactly one section (no skipping, no stopping halfway)', async ({ page, mockApi }) => {
    await page.goto('/about-me');
    await expect(section(page, 0)).toBeVisible();
    await page.waitForTimeout(300);
    await swipeUp(page);
    // snapped to the skills section: neither stuck halfway nor flung past it
    await expect.poll(() => offsetFromTop(page, 1)).toBe(0);
    await swipeUp(page);
    await expect.poll(() => offsetFromTop(page, 2)).toBe(0);
  });

  test('open a project from About Me and come back to the projects', async ({ page, mockApi }) => {
    await page.goto('/about-me');
    await swipeToSection(page, 2);
    const card = section(page, 2).locator('.project-card').first();
    await card.scrollIntoViewIfNeeded();
    await card.tap();

    await expect(page).toHaveURL(/\/projects\/gpu-kmeans$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('GPU Accelerated K-Means Optimization');
    await expectFitsMobile(page, { name: 'project-from-about-me', fullPage: false });

    await page.getByRole('button', { name: /Back/ }).tap();
    await expect(page).toHaveURL(/\/about-me\?section=projects$/i);
    await expect(section(page, 2).getByRole('heading', { name: 'Featured Projects' })).toBeInViewport();
    await expect.poll(() => offsetFromTop(page, 2)).toBeLessThanOrEqual(2);
  });

  for (const slug of PROJECTS) {
    test(`project page /projects/${slug} fits, and its end is reachable by swiping`, async ({ page, mockApi }) => {
      await page.goto(`/projects/${slug}`);
      const content = page.locator('.project-detail__content');
      await expect(content).toBeVisible();
      await expectSidePadding(page.locator('.project-detail'));
      await expectFitsMobile(page, { name: `project-${slug}`, fullPage: false });

      // the screenshot scales down to the content box
      const [img, box] = await Promise.all([page.locator('.hero-image').boundingBox(), content.boundingBox()]);
      expect(img.width).toBeLessThanOrEqual(box.width);

      const last = page.locator('.project-detail .paragraph').last();
      for (let n = 0; n < 10 && !(await isInViewport(last)); n += 1) await swipeUp(page);
      await expect(last).toBeInViewport({ ratio: 1 });
    });
  }
});

test.describe('desktop', () => {
  test.skip(({ isMobile }) => isMobile, 'desktop only');

  test('About Me keeps its full-page sections, page dots and wheel navigation', async ({ page, mockApi }) => {
    await page.goto('/about-me');
    await expect(section(page, 0).getByRole('heading', { name: SECTIONS[0].heading })).toBeVisible();
    await expect(page.locator('.scroll-indicator .button-container')).toHaveCount(4);
    await expect(page.locator('.scroll-indicator')).toBeVisible();

    const heights = await page.evaluate(() => {
      const c = document.querySelector('[data-testid="about-me"]');
      return { container: c.clientHeight, sections: [...c.querySelectorAll('[data-section]')].map((s) => s.offsetHeight) };
    });
    expect(heights.sections).toEqual([heights.container, heights.container, heights.container, heights.container]);
    // only the active section renders its content
    await expect(page.locator('.projects-container')).toHaveCount(0);

    await page.mouse.move(700, 400);
    await page.mouse.wheel(0, 200);
    await expect(section(page, 1).locator('#scroll-container')).toBeVisible();
    await expect.poll(() => offsetFromTop(page, 1)).toBe(0);
    await expect(page.locator('.profile-container')).toHaveCount(0);
  });

  test('a long project page scrolls to its end with the mouse wheel', async ({ page, mockApi }) => {
    await page.goto('/projects/gpu-kmeans');
    const last = page.locator('.project-detail .paragraph').last();
    await expect(page.locator('.project-detail__content')).toBeVisible();
    await expect(last).not.toBeInViewport({ ratio: 1 }); // below the fold at 1366 x 850
    await page.mouse.move(700, 500);
    for (let n = 0; n < 10 && !(await isInViewport(last)); n += 1) {
      await page.mouse.wheel(0, 400);
      await page.waitForTimeout(100);
    }
    await expect(last).toBeInViewport({ ratio: 1 });
  });
});

async function isInViewport(locator) {
  try {
    await expect(locator).toBeInViewport({ ratio: 1, timeout: 300 });
    return true;
  } catch {
    return false;
  }
}
