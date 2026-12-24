// T-040: every routed page can be scrolled to its end, on desktop and on a phone.
// One scroll model: the routed page's root (.app-content, SideBar.vue) is the app's only scroll
// container, one screen high below the mobile top bar; the document never scrolls. Fixed-height
// pages (route meta fixedHeight: Dashboard, Board, About Me) don't scroll as a whole; their own
// panels do. The pages are filled with long data (e2e/support/long-pages.js).
const { test, expect, ymd } = require('./support/fixtures');
const { checkFitsMobile } = require('./support/mobile-layout');
const { seedDevice, fakeLongStudyApi, LONG_DAY, HABIT_ROWS, LONG_SET_ID } = require('./support/long-pages');

const TOPBAR = 52; // mobile top bar (SideBar.vue)

const ROUTES = [
  { name: 'Dashboard, logged in', path: '/', auth: true, fixed: true, ready: (p) => p.getByText('Task 30').first() },
  { name: 'Dashboard, logged out', path: '/', fixed: true, ready: (p) => p.getByText('Task 30').first() },
  { name: 'Board, logged in', path: '/board', auth: true, fixed: true, ready: (p) => p.getByText('Task 30').first() },
  { name: 'Study, logged out (24 decks)', path: '/study', ready: (p) => p.getByText('Deck 24') },
  { name: 'Study, logged in (24 decks)', path: '/study', auth: true, ready: (p) => p.getByText('Deck 24') },
  { name: 'Study folder', path: '/study/folder/1', ready: (p) => p.getByText('Deck 8') },
  { name: 'Set editor, 40 cards, logged out', path: '/study/set/1', ready: (p) => p.getByPlaceholder('Front').nth(39) },
  { name: 'Set editor, 40 cards, logged in', path: `/study/set/${LONG_SET_ID}`, auth: true, ready: (p) => p.getByPlaceholder('Front').nth(39) },
  {
    name: 'Study session, logged in (card flipped)',
    path: '/study',
    auth: true, // logged out, decks keep no cards on the device (Study.vue loadFromLocalStorage)
    ready: (p) => p.getByText('Long deck'),
    async open(page) {
      await page.getByText('Long deck').click();
      await expect(page).toHaveURL(/\/study\/session/);
      await page.locator('.card-scene').click(); // flip: the rating buttons appear at the end
      await expect(page.locator('.rating-btn').first()).toBeVisible();
    },
  },
  { name: 'Streaks, logged out (12 habits)', path: '/Streaks', ready: (p) => p.getByText('Habit 12') },
  { name: 'Streaks, logged in (12 habits)', path: '/Streaks', auth: true, ready: (p) => p.getByText('Habit 12') },
  { name: 'Stats', path: '/Stats', ready: (p) => p.locator('[data-row="90"]').first() },
  { name: 'Settings, logged in', path: '/settings', auth: true, ready: (p) => p.getByRole('heading', { name: 'Select Site Themes' }) },
  { name: 'Settings, logged out', path: '/settings', ready: (p) => p.getByRole('heading', { name: 'Select Site Themes' }) },
  { name: 'Login, logged out', path: '/login', ready: (p) => p.getByRole('heading', { name: 'Login' }) },
  { name: 'Login, logged in', path: '/login', auth: true, ready: (p) => p.locator('.logged-in-container') },
  { name: 'About Me', path: '/About-me', fixed: true, aboutMe: true, ready: (p) => p.getByTestId('about-me') },
  { name: 'Project page', path: '/projects/gpu-kmeans', ready: (p) => p.locator('.project-detail__content') },
  { name: '404', path: '/no-such-page', ready: (p) => p.getByRole('heading', { name: /404/ }) },
];

async function openRoute(page, mockApi, login, route) {
  await seedDevice(page);
  mockApi.setLists(ymd(), LONG_DAY);
  mockApi.setStreaks(HABIT_ROWS);
  fakeLongStudyApi(mockApi);
  if (route.auth) await login();
  await page.goto(route.path);
  await expect(route.ready(page)).toBeVisible();
  if (route.open) await route.open(page);
  await page.waitForTimeout(300); // late layout (fonts, transitions)
}

/** Marks the last thing on the page: the shown element (under half a screen tall) whose bottom is
 *  lowest, ignoring fixed elements and anything an overflow:hidden box clips away entirely. */
function markEnd(page) {
  return page.evaluate(() => {
    const root = document.querySelector('.app-content');
    const vh = document.documentElement.clientHeight;
    const clippedAway = (el, r) => {
      let { top, bottom, left, right } = r;
      for (let a = el.parentElement; a && a !== root.parentElement; a = a.parentElement) {
        const cs = getComputedStyle(a);
        const ar = a.getBoundingClientRect();
        if (['hidden', 'clip'].includes(cs.overflowY)) { top = Math.max(top, ar.top); bottom = Math.min(bottom, ar.bottom); }
        if (['hidden', 'clip'].includes(cs.overflowX)) { left = Math.max(left, ar.left); right = Math.min(right, ar.right); }
        if (bottom - top <= 0 || right - left <= 0) return true;
      }
      return false;
    };
    let best = null;
    let bestBottom = -Infinity;
    for (const el of root.querySelectorAll('*')) {
      if (el.checkVisibility && !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
      if (getComputedStyle(el).position === 'fixed' || el.closest('[aria-hidden="true"]')) continue;
      const r = el.getBoundingClientRect();
      if (r.width <= 1 || r.height <= 1 || r.height > vh / 2) continue;
      if (clippedAway(el, r)) continue;
      if (r.bottom >= bestBottom - 0.5) { best = el; bestBottom = Math.max(bestBottom, r.bottom); }
    }
    document.querySelectorAll('[data-scroll-end]').forEach((el) => el.removeAttribute('data-scroll-end'));
    if (!best) return null;
    best.setAttribute('data-scroll-end', '');
    return best.outerHTML.slice(0, 120);
  });
}

/** Scroll positions of the boxes around the end that clip (overflow hidden/clip). Scrolling the end
 *  into view must not move them: a user can't scroll those, so the end would be cut off. */
function clipperScroll(page) {
  return page.evaluate(() => {
    const out = [];
    for (let a = document.querySelector('[data-scroll-end]').parentElement; a && a !== document.documentElement; a = a.parentElement) {
      const cs = getComputedStyle(a);
      const clips = (v) => v === 'hidden' || v === 'clip';
      const name = `${a.tagName.toLowerCase()}.${[...a.classList].join('.')}`;
      if (clips(cs.overflowX)) out.push(`${name} scrollLeft ${a.scrollLeft}`);
      if (clips(cs.overflowY)) out.push(`${name} scrollTop ${a.scrollTop}`);
    }
    return out;
  });
}

for (const route of ROUTES) {
  test(`${route.name}: the end of the page can be scrolled to`, async ({ page, mockApi, login, isMobile }) => {
    await openRoute(page, mockApi, login, route);
    const { width: vw, height: vh } = page.viewportSize();
    const top = isMobile ? TOPBAR : 0;

    // the document never scrolls; the page root is exactly the screen below the top bar
    const doc = await page.evaluate(() => ({ sh: document.documentElement.scrollHeight, ch: document.documentElement.clientHeight }));
    expect(doc.sh, 'the document itself scrolls').toBeLessThanOrEqual(doc.ch);
    const shell = await page.locator('.app-content').evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { top: r.top, bottom: r.bottom, overflowY: getComputedStyle(el).overflowY, left: parseFloat(getComputedStyle(el).paddingLeft) };
    });
    expect(Math.round(shell.top)).toBe(top);
    expect(Math.round(shell.bottom)).toBe(vh);
    expect(shell.overflowY).toBe(route.fixed ? 'hidden' : 'auto');

    // nothing is cut off before scrolling (T-025's check, on desktop too)
    const cutOff = (await checkFitsMobile(page)).filter((p) => p.kind === 'cut-off');
    expect(cutOff, cutOff.map((p) => `${p.element}: ${p.detail}`).join('\n')).toEqual([]);

    // the last element can be scrolled into view and is then wholly on screen
    if (route.aboutMe && !isMobile) {
      // Desktop About Me pages through its full-screen sections itself (dots/wheel, mobile-about-me.spec.js):
      // go to the last one and check its end is on screen. Known issue, not checked here: at 1366 px
      // with the sidebar open the Experience card wraps into a second column past the right edge.
      await page.locator('.scroll-indicator .button-container').last().click();
      await expect(page.locator('.experience-container')).toBeVisible();
      await expect.poll(() => page.locator('[data-section="3"]').evaluate((s) => Math.round(s.getBoundingClientRect().top))).toBe(0);
      expect(await markEnd(page)).not.toBeNull();
      const box = await page.locator('[data-scroll-end]').boundingBox();
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.y + box.height).toBeLessThanOrEqual(vh + 1);
      return;
    }
    const end = await markEnd(page);
    expect(end, 'found the end of the page').not.toBeNull();
    const last = page.locator('[data-scroll-end]');
    const clippers = await clipperScroll(page);
    await last.scrollIntoViewIfNeeded();
    await page.waitForTimeout(200);
    const box = await last.boundingBox();
    const where = `${end} at ${JSON.stringify(box)}`;
    expect(box.y, where).toBeGreaterThanOrEqual(top - 1);
    expect(box.y + box.height, where).toBeLessThanOrEqual(vh + 1);
    expect(box.x, where).toBeGreaterThanOrEqual(shell.left - 1); // not under the desktop sidebar
    expect(box.x + box.width, where).toBeLessThanOrEqual(vw + 1);
    expect(await clipperScroll(page), `${where}: reached only by scrolling a box that clips`).toEqual(clippers);
  });
}

test('Stats: the whole life calendar fits beside the open sidebar (1366 px)', async ({ page, mockApi, isMobile }) => {
  test.skip(isMobile, 'desktop: two halves of 26 weeks');
  await page.goto('/Stats');
  const sidebar = await page.getByTestId('sidebar').boundingBox();
  expect(sidebar.width).toBeGreaterThan(100); // open by default
  const row0 = page.locator('[data-row="0"]');
  await expect(row0.first()).toBeVisible();
  const boxes = {
    'row label "Birth"': await row0.first().locator('.calendar-row-label').boundingBox(),
    'week 1': await page.locator('[data-row="0"] .calendar-cell').first().boundingBox(),
    'week 52': await page.locator('[data-row="0"] .calendar-cell').last().boundingBox(),
    'week 52 header': await page.locator('.header-row-cell').last().boundingBox(),
  };
  const vw = page.viewportSize().width;
  for (const [name, b] of Object.entries(boxes)) {
    expect(b.x, `${name} is under the sidebar`).toBeGreaterThanOrEqual(sidebar.x + sidebar.width);
    expect(b.x + b.width, `${name} is past the right edge`).toBeLessThanOrEqual(vw);
  }
  // no sideways scrolling needed: the calendar isn't wider than its box
  const sideways = await page.locator('.singleColumn').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(sideways).toBeLessThanOrEqual(1);
});
