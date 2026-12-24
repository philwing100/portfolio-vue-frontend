// Shared mobile layout check (T-025). Every mobile ticket (T-025 to T-032) uses it.
//
//   const { expectFitsMobile } = require('./support/mobile-layout');
//   test.skip(({ isMobile }) => !isMobile, 'mobile only');
//   await expectFitsMobile(page, { name: 'settings', allow: ['.kanban-columns'] });
//
// Fails with a list of offending elements when, on the current page:
//   - the page is wider than the screen (it scrolls sideways), or a visible, non-fixed element's
//     edge is past the left or right of the screen (including content cut off by an
//     `overflow: hidden` parent). `allow` selectors may do this (things meant to scroll sideways
//     inside their own container, e.g. the Board columns).
//   - content ends more than 2 px below the screen and nothing can scroll to it (html/body are
//     `overflow: hidden` and no ancestor scrolls), e.g. a `100vh` page under the 52 px top bar.
//     `allow` exempts these too.
//   - a visible button, link, input, select, textarea or [role=button|link|tab|checkbox|switch|
//     menuitem] is smaller than 40 x 40 px. A label counts toward its input's size. Links inside a
//     sentence (display: inline, parent has other text) are exempt, as in WCAG 2.5.8.
//     `allowSmallTargets` selectors are exempt too.
//   - visible text is smaller than 12 px (`allowSmallText` selectors are exempt).
// It also saves a full-page screenshot to test-results/mobile/<name>.png (and attaches it to the
// test report) before checking, so a failing run still has the picture.
//
// Outside the `mobile` Playwright project it does nothing and returns { skipped: true }, so a spec
// that runs on both projects can call it unconditionally.
//
// All selector options match the element itself or any ancestor (Element.closest).
const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');

const DEFAULTS = {
  allow: [],
  allowSmallTargets: [],
  allowSmallText: [],
  minTarget: 40,
  minFontSize: 12,
  screenshot: true,
  fullPage: true,
};

/** File-name-safe slug, e.g. '/projects/does-not-exist' -> 'projects-does-not-exist'. */
function slug(s) {
  return String(s).replace(/^\/+|\/+$/g, '').replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'home';
}

/**
 * Runs the checks in the page and returns the problems found (no assertion, no screenshot).
 * Each problem: { kind: 'page-width' | 'overflow' | 'cut-off' | 'tap-target' | 'text', element, detail }.
 * Works in any project; useful for debugging and for the helper's own self-test.
 */
async function checkFitsMobile(page, options = {}) {
  const opts = { ...DEFAULTS, ...options };
  await page.evaluate(() => document.fonts && document.fonts.ready);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  return page.evaluate((o) => {
    // the layout viewport (innerWidth grows to the content width on an emulated phone)
    const vw = document.documentElement.clientWidth;
    const EPS = 0.5; // sub-pixel rounding
    const problems = [];

    const matchesAny = (el, sels) => sels.some((s) => el.closest(s));

    function describe(el) {
      const parts = [];
      let node = el;
      for (let i = 0; node && node.nodeType === 1 && i < 3; i += 1, node = node.parentElement) {
        let p = node.tagName.toLowerCase();
        if (node.id) p += `#${node.id}`;
        const testid = node.getAttribute('data-testid');
        if (testid) p += `[data-testid="${testid}"]`;
        const cls = [...node.classList].slice(0, 2);
        if (cls.length) p += `.${cls.join('.')}`;
        parts.unshift(p);
        if (node.id || testid) break;
      }
      const text = (el.getAttribute('aria-label') || el.textContent || el.value || '').trim().replace(/\s+/g, ' ');
      return parts.join(' > ') + (text ? ` "${text.slice(0, 40)}"` : '');
    }

    // The part of the element's box the user can see: intersected with every ancestor that clips
    // (overflow hidden/clip). Scroll containers (auto/scroll) do not count: their content can be
    // scrolled into view.
    function visibleRect(el, r, { ignoreBody = false } = {}) {
      let left = r.left;
      let right = r.right;
      let top = r.top;
      let bottom = r.bottom;
      for (let a = el.parentElement; a && a !== document.documentElement; a = a.parentElement) {
        if (ignoreBody && a === document.body) break;
        const cs = getComputedStyle(a);
        const ar = a.getBoundingClientRect();
        if (cs.overflowX === 'hidden' || cs.overflowX === 'clip') {
          left = Math.max(left, ar.left);
          right = Math.min(right, ar.right);
        }
        if (cs.overflowY === 'hidden' || cs.overflowY === 'clip') {
          top = Math.max(top, ar.top);
          bottom = Math.min(bottom, ar.bottom);
        }
        if (right - left <= 0 || bottom - top <= 0) return null;
      }
      // the window clips horizontally (the page itself must not scroll sideways)
      left = Math.max(left, 0);
      right = Math.min(right, vw);
      if (right - left <= 0) return null;
      return { left, right, top, bottom };
    }

    function isShown(el) {
      if (el.checkVisibility && !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return false;
      const r = el.getBoundingClientRect();
      return r.width > 1 && r.height > 1; // 1 px boxes are visually-hidden (screen reader) text
    }

    // 1. Page wider than the screen.
    const sw = document.documentElement.scrollWidth;
    if (sw > vw + EPS) {
      problems.push({ kind: 'page-width', element: 'html', detail: `page is ${sw}px wide on a ${vw}px screen (scrolls sideways)` });
    }

    // 2. Elements past the left/right edge (report the outermost offender only).
    const reported = [];
    for (const el of document.body.querySelectorAll('*')) {
      if (reported.some((p) => p.contains(el))) continue;
      if (['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'OPTION'].includes(el.tagName)) continue;
      if (!isShown(el)) continue;
      if (getComputedStyle(el).position === 'fixed') continue;
      if (matchesAny(el, o.allow)) continue;
      const r = el.getBoundingClientRect();
      if (r.right <= vw + EPS && r.left >= -EPS) continue;
      if (!visibleRect(el, r)) continue; // entirely off-canvas or clipped away: not on screen
      reported.push(el);
      const side = r.right > vw + EPS ? `right edge at ${Math.round(r.right)}px` : `left edge at ${Math.round(r.left)}px`;
      problems.push({ kind: 'overflow', element: describe(el), detail: `${side} on a ${vw}px screen (width ${Math.round(r.width)}px)` });
    }

    // 2b. Content past the bottom of the screen that nothing can scroll to: no ancestor is a scroll
    // container, and either the window can't scroll (html/body overflow hidden) or an overflow:hidden
    // ancestor clips it at the screen's edge, so the window has nothing to scroll to either (e.g. a
    // screen-high fixed page, T-040).
    const vh = document.documentElement.clientHeight;
    const htmlOverflowY = getComputedStyle(document.documentElement).overflowY;
    const rootOverflowY = htmlOverflowY === 'visible' ? getComputedStyle(document.body).overflowY : htmlOverflowY;
    const windowLocked = rootOverflowY === 'hidden' || rootOverflowY === 'clip';
    {
      const scrolls = (a) => ['auto', 'scroll'].includes(getComputedStyle(a).overflowY);
      const below = [];
      for (const el of document.body.querySelectorAll('*')) {
        if (below.some((p) => p.contains(el))) continue;
        if (['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'OPTION'].includes(el.tagName)) continue;
        if (!isShown(el) || getComputedStyle(el).position === 'fixed' || matchesAny(el, o.allow)) continue;
        const r = el.getBoundingClientRect();
        if (r.bottom <= vh + 2) continue; // a shaved border or rounding is not "cut off"
        let a = el.parentElement;
        while (a && a !== document.body && !scrolls(a)) a = a.parentElement;
        if (a && a !== document.body) continue; // inside a scroll container: reachable
        const seen = visibleRect(el, r, { ignoreBody: true });
        if (!seen) continue; // clipped away on purpose (collapsed etc.)
        if (!windowLocked && seen.bottom > vh + 2) continue; // shows past the screen: the window scrolls to it
        below.push(el);
        problems.push({ kind: 'cut-off', element: describe(el), detail: `bottom edge at ${Math.round(r.bottom)}px on a ${vh}px screen, and the page can't scroll` });
      }
    }

    // 3. Tap targets.
    const TARGETS = 'a[href], button, input:not([type="hidden"]), select, textarea, summary, '
      + '[role="button"], [role="link"], [role="tab"], [role="checkbox"], [role="switch"], [role="menuitem"]';
    const isInlineTextLink = (el) => {
      if (el.tagName !== 'A' || getComputedStyle(el).display !== 'inline' || !el.parentElement) return false;
      const own = [...el.parentElement.childNodes].filter((n) => n !== el && n.nodeType === 3).map((n) => n.textContent).join('');
      return own.trim().length > 0;
    };
    for (const el of document.body.querySelectorAll(TARGETS)) {
      if (!isShown(el) || el.disabled) continue;
      if (matchesAny(el, o.allowSmallTargets) || isInlineTextLink(el)) continue;
      // a target inside another counted target (e.g. icon button in a link) is judged by the outer one
      const outer = el.parentElement && el.parentElement.closest(TARGETS);
      if (outer && isShown(outer)) continue;
      const r = el.getBoundingClientRect();
      if (!visibleRect(el, r)) continue;
      let w = r.width;
      let h = r.height;
      for (const label of el.labels || []) {
        const lr = label.getBoundingClientRect();
        w = Math.max(w, lr.width);
        h = Math.max(h, lr.height);
      }
      if (w + EPS < o.minTarget || h + EPS < o.minTarget) {
        problems.push({ kind: 'tap-target', element: describe(el), detail: `${Math.round(w)} x ${Math.round(h)}px (minimum ${o.minTarget} x ${o.minTarget})` });
      }
    }

    // 4. Text size (one entry per element).
    const seen = new Set();
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
      acceptNode: (n) => (n.textContent.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT),
    });
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const el = n.parentElement;
      if (!el || seen.has(el)) continue;
      if (['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'OPTION'].includes(el.tagName)) continue;
      if (!isShown(el) || matchesAny(el, o.allowSmallText)) continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      const r = range.getBoundingClientRect();
      if (r.width <= 1 || r.height <= 1 || !visibleRect(el, r)) continue;
      const size = parseFloat(getComputedStyle(el).fontSize);
      if (size + 0.01 < o.minFontSize) {
        seen.add(el);
        problems.push({ kind: 'text', element: describe(el), detail: `font-size ${size}px (minimum ${o.minFontSize}px)` });
      }
    }

    return problems;
  }, { allow: opts.allow, allowSmallTargets: opts.allowSmallTargets, allowSmallText: opts.allowSmallText, minTarget: opts.minTarget, minFontSize: opts.minFontSize });
}

/**
 * Asserts the current page fits a phone screen. Options:
 *   name               screenshot name -> test-results/mobile/<name>.png (default: the URL path)
 *   allow              selectors allowed past the screen edge (scroll sideways in their own container)
 *   allowSmallTargets  selectors exempt from the 40 x 40 px tap target check
 *   allowSmallText     selectors exempt from the 12 px text check
 *   minTarget, minFontSize  override the thresholds (40, 12)
 *   screenshot         false to skip the screenshot; fullPage false for a viewport-only screenshot
 * Returns { skipped: true } outside the `mobile` project, else { problems: [] }.
 */
async function expectFitsMobile(page, options = {}) {
  const info = test.info();
  if (info.project.name !== 'mobile') return { skipped: true };
  const opts = { ...DEFAULTS, ...options };
  const name = slug(opts.name || new URL(page.url()).pathname);

  if (opts.screenshot) {
    const dir = path.join(info.project.outputDir || path.join(process.cwd(), 'test-results'), 'mobile');
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `${name}.png`);
    await page.screenshot({ path: file, fullPage: opts.fullPage });
    await info.attach(`mobile-${name}`, { path: file, contentType: 'image/png' });
  }

  const problems = await checkFitsMobile(page, opts);
  const list = problems.map((p) => `  [${p.kind}] ${p.element}: ${p.detail}`).join('\n');
  expect(problems, `"${name}" does not fit a ${page.viewportSize().width}px phone screen:\n${list}\n`).toEqual([]);
  return { problems };
}

module.exports = { expectFitsMobile, checkFitsMobile };
