// T-041: icons render (bundled Font Awesome SVGs, no stylesheet/CDN), every button has a name,
// and the About Me project cards work from the keyboard.
const fs = require('fs');
const path = require('path');
const { test, expect } = require('./support/fixtures');

const TODAY = '2026-12-09';
const item = (text, extra = {}) => ({
  textString: text, scheduledDate: TODAY, scheduledTime: '9:00am', scheduledStartTime: '9:00am',
  scheduledEndTime: '9:30am', taskTimeEstimate: 30, complete: false, ...extra,
});
const PROJECTS = [
  ['gpu-kmeans', 'GPU Accelerated K-Means Optimization'],
  ['linux-shell', 'Linux Shell'],
  ['parallel-prefix-scan', 'Parallel Prefix Scan and Barriers'],
  ['two-phase-commit', 'Two-Phase Commit Simulator'],
];

/** Visible buttons on the page that have no accessible name (descriptions for the failure message). */
async function unnamedButtons(page) {
  const out = [];
  for (const button of await page.getByRole('button').all()) {
    if (!(await button.isVisible())) continue;
    const name = await button.evaluate((el) => {
      // the accessible-name sources axe/browsers use for a button
      const labelled = (el.getAttribute('aria-labelledby') || '').split(/\s+/).filter(Boolean)
        .map((id) => document.getElementById(id)?.textContent || '').join(' ');
      return (el.getAttribute('aria-label') || labelled || el.innerText || el.getAttribute('title') || '').trim();
    });
    if (!name) out.push(await button.evaluate((el) => el.outerHTML.slice(0, 160)));
  }
  return out;
}

/** The element's first svg has a real size (the icon is drawn). */
async function expectVisibleSvg(locator) {
  const svg = locator.locator('svg').first();
  await expect(svg).toBeVisible();
  const box = await svg.boundingBox();
  expect(box.width).toBeGreaterThan(0);
  expect(box.height).toBeGreaterThan(0);
}

async function openDashboard(page) {
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('__e2e_view')) {
      localStorage.setItem('dashboard:calendarView', 'day');
      sessionStorage.setItem('__e2e_view', '1');
    }
  });
  await page.clock.install({ time: new Date(`${TODAY}T08:00:00`) });
  await page.goto('/');
}

test('no <i class="fa…"> icon font markup is left in src/ (icons come from src/icons.js)', async ({ isMobile }) => {
  test.skip(isMobile, 'file check, once is enough');
  const offenders = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(vue|js|html)$/.test(entry.name)) {
        fs.readFileSync(full, 'utf8').split('\n').forEach((line, i) => {
          if (/<i\s[^>]*class="[^"]*\bfa(-solid|-regular|-brands)?\b/.test(line)) offenders.push(`${full}:${i + 1}`);
          if (/font-awesome\/[\d.]+.*\.css|cdnjs\.cloudflare\.com\/ajax\/libs\/font-awesome/.test(line)) offenders.push(`${full}:${i + 1} (CDN)`);
        });
      }
    }
  };
  walk(path.join(__dirname, '..', 'src'));
  walk(path.join(__dirname, '..', 'public'));
  expect(offenders).toEqual([]);
});

test.describe('logged in', () => {
  test.beforeEach(async ({ login }) => { await login(); });

  test('dashboard with the item editor open: every button is named; Delete task shows its icon', async ({ page, mockApi }) => {
    mockApi.setLists(TODAY, [{ title: 'Daily List', color: '#2196f3', visible: true, items: [
      item('Write report', { description: 'notes' }),
    ] }]);
    await openDashboard(page);
    const row = page.locator('.ListItem li').filter({ hasText: 'Write report' });
    await row.locator('.item-text').click();

    const del = page.getByRole('button', { name: 'Delete task' });
    await expect(del).toBeVisible();
    await expect(del).toHaveAttribute('title', 'Delete task');
    await expectVisibleSvg(del);
    await expectVisibleSvg(page.getByTestId('repeat-button'));
    await expectVisibleSvg(row.getByTestId('item-has-description'));
    await expectVisibleSvg(page.getByTestId('list-dropdown'));
    await expect(row.getByRole('checkbox', { name: 'Done: Write report' })).toHaveAttribute('aria-checked', 'false');

    expect(await unnamedButtons(page)).toEqual([]);

    // the list menu's icons too
    await page.getByTestId('list-dropdown').click();
    await expectVisibleSvg(page.locator('.new-list-item'));
    expect(await unnamedButtons(page)).toEqual([]);
  });

  test('the delete button deletes the task', async ({ page, mockApi }) => {
    mockApi.setLists(TODAY, [{ title: 'Daily List', color: '#2196f3', visible: true, items: [item('Write report'), item('Gym')] }]);
    await openDashboard(page);
    await page.locator('.ListItem li').filter({ hasText: 'Write report' }).locator('.item-text').click();
    await page.getByRole('button', { name: 'Delete task' }).click();
    await expect(page.locator('.ListItem li').filter({ hasText: 'Write report' })).toHaveCount(0);
    await expect(page.locator('.ListItem li').filter({ hasText: 'Gym' })).toHaveCount(1);
  });

  test('study: every button is named, the settings gear is drawn', async ({ page }) => {
    await page.goto('/study');
    const gear = page.getByRole('button', { name: 'Study settings' });
    await expect(gear).toBeVisible();
    await expectVisibleSvg(gear);
    await page.waitForLoadState('networkidle');
    expect(await unnamedButtons(page)).toEqual([]);
  });
});

test('study (logged out, local decks): every button is named, deck menus are named', async ({ page }) => {
  await page.goto('/study');
  await expect(page.getByRole('button', { name: 'New Set' })).toBeVisible();
  expect(await unnamedButtons(page)).toEqual([]);
  const menus = page.getByRole('button', { name: /^Actions for / });
  expect(await menus.count()).toBeGreaterThan(0);
});

test('About Me: the email link shows an envelope icon', async ({ page }) => {
  await page.goto('/about-me');
  const email = page.locator('[data-section="0"]').getByRole('link', { name: /@gmail\.com/ });
  await expect(email).toBeVisible();
  await expectVisibleSvg(email);
  await expect(email.locator('svg')).toHaveAttribute('aria-hidden', 'true');
});

test.describe('keyboard', () => {
  test('About Me projects: Tab reaches each card (focus ring visible), Enter opens it', async ({ page, isMobile }) => {
    test.skip(isMobile, 'keyboard: desktop');
    await page.goto('/about-me?section=projects');
    const cards = page.locator('.project-card');
    await expect(cards).toHaveCount(PROJECTS.length);

    // Tab from the start of the page until every card has had focus, in order
    const reached = [];
    for (let n = 0; n < 40 && reached.length < PROJECTS.length; n += 1) {
      await page.keyboard.press('Tab');
      const focused = await page.evaluate(() => {
        const el = document.activeElement;
        if (!el || !el.classList.contains('project-card')) return null;
        const cs = getComputedStyle(el);
        return {
          href: el.getAttribute('href'),
          name: el.querySelector('.project-title')?.textContent.trim(),
          ring: (cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0) || cs.boxShadow !== 'none',
        };
      });
      if (focused && !reached.some((r) => r.href === focused.href)) reached.push(focused);
    }
    expect(reached.map((r) => r.href)).toEqual(PROJECTS.map(([slug]) => `/projects/${slug}`));
    expect(reached.map((r) => r.name)).toEqual(PROJECTS.map(([, title]) => title));
    expect(reached.every((r) => r.ring), 'focus ring on every card').toBe(true);

    // announced by its title: the link's accessible name starts with the project title
    await expect(page.getByRole('link', { name: /^Linux Shell/ })).toHaveAttribute('href', '/projects/linux-shell');

    // the last card has focus now: Enter opens it
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/projects\/two-phase-commit$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Two-Phase Commit Simulator');
  });

  test('About Me: the section buttons work with Enter and Space', async ({ page, isMobile }) => {
    test.skip(isMobile, 'the section buttons are hidden on phones');
    await page.goto('/about-me');
    const projects = page.getByRole('button', { name: 'Go to Featured Projects' });
    await projects.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('.project-card')).toHaveCount(PROJECTS.length);
    await expect(projects).toHaveAttribute('aria-current', 'true');

    const experience = page.getByRole('button', { name: 'Go to Experience' });
    await experience.focus();
    await page.keyboard.press(' ');
    await expect(page.locator('.job-entry')).toHaveCount(2);
  });

  test('dashboard: list dropdown and the task checkbox work from the keyboard', async ({ page, mockApi, login, isMobile }) => {
    test.skip(isMobile, 'keyboard: desktop');
    await login();
    mockApi.setLists(TODAY, [{ title: 'Daily List', color: '#2196f3', visible: true, items: [item('Write report')] }]);
    await openDashboard(page);

    const dropdown = page.getByTestId('list-dropdown');
    await dropdown.focus();
    await expect(dropdown).toHaveAttribute('role', 'button');
    await page.keyboard.press('Enter');
    await expect(page.locator('.list-dropdown-menu')).toBeVisible();
    await dropdown.focus();
    await page.keyboard.press(' ');
    await expect(page.locator('.list-dropdown-menu')).toHaveCount(0);

    // Enter on the checkbox completes the task once (it used to toggle twice: click + keyup)
    const check = page.getByRole('checkbox', { name: 'Done: Write report' });
    await check.focus();
    await page.keyboard.press('Enter');
    await expect(check).toHaveAttribute('aria-checked', 'true');
    await page.waitForTimeout(300);
    await expect(check).toHaveAttribute('aria-checked', 'true');
  });

  test('study: Tab order reaches the header controls, add tiles and deck menus; Enter opens a deck menu', async ({ page, isMobile }) => {
    test.skip(isMobile, 'keyboard: desktop');
    await page.goto('/study');
    await expect(page.getByRole('button', { name: 'New Set' })).toBeVisible();

    const seen = [];
    for (let n = 0; n < 60; n += 1) {
      await page.keyboard.press('Tab');
      const label = await page.evaluate(() => {
        const el = document.activeElement;
        return el ? (el.getAttribute('aria-label') || el.innerText || el.tagName).trim() : '';
      });
      if (seen.includes(label) && label === seen[0]) break; // wrapped round
      seen.push(label);
    }
    const idx = (re) => seen.findIndex((s) => re.test(s));
    expect(idx(/^Study settings$/)).toBeGreaterThan(-1);
    expect(idx(/New Folder/)).toBeGreaterThan(idx(/^Study settings$/));
    expect(idx(/New Set/)).toBeGreaterThan(idx(/New Folder/));
    expect(idx(/^Actions for /)).toBeGreaterThan(-1);

    const menu = page.getByRole('button', { name: /^Actions for / }).first();
    await menu.focus();
    await page.keyboard.press('Enter');
    await expect(menu).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('.context-menu').first()).toBeVisible();
    await page.keyboard.press('Tab'); // into the menu
    await page.keyboard.press('Escape');
    await expect(page.locator('.context-menu')).toHaveCount(0);
  });
});
