// Automated accessibility check (T-041), built on axe-core.
//
//   const { expectNoA11yViolations } = require('./support/a11y');
//   await expectNoA11yViolations(page);                                  // whole page
//   await expectNoA11yViolations(page, { include: '.inline-editor' });   // one part
//   await expectNoA11yViolations(page, { exclude: USER_COLOURS, disableRules: ['some-rule'] });
//
// It fails on violations with `serious` or `critical` impact and prints each one's rule, impact,
// help URL and the selectors of the offending elements. Minor/moderate violations don't fail; all
// violations (any impact) are attached to the test report as `<name>.json`.
//
// Rule set: WCAG 2.0/2.1 A + AA (`wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`) plus axe's
// `best-practice` tag, with every rule on. Nothing is switched off app-wide (DISABLED_RULES is
// empty). Things that need a design decision are listed below with the ticket that should fix
// them; a spec opts out only for the elements involved, and says why next to the call.
//
// Debugging: A11Y_REPORT=1 prints every page's violations (any impact) to the console.
const { test, expect } = require('@playwright/test');
const { default: AxeBuilder } = require('@axe-core/playwright');

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'];
const FAILING_IMPACTS = ['serious', 'critical'];

// Rules switched off on every page: rule id -> reason (+ ticket). Keep it empty if you can.
const DISABLED_RULES = {};

// Known issues that need a design decision (not hidden: each spec that meets one says so):
//
// - USER_COLOURS: text drawn in a colour the user picked (a list's colour on board cards). Its
//   contrast can't be guaranteed; only the default theme is checked (T-041 notes). Excluded from
//   the check by selector. Design fix (e.g. a colour dot + neutral text): T-037.
// - KNOWN_HOVER: the task row's :hover background (`li:hover { background: grey }` in
//   ListElement.css) gives white text 3.9:1 and the ↻N badge 3:1. Specs move the mouse away
//   before checking. Picking a new hover colour belongs to T-037 (design tokens).
// - THIRD_PARTY: vue-color's ChromePicker (Settings) sets aria-valuemax="1" with percentage
//   values and aria-label on a role="presentation" div (aria-valid-attr-value,
//   aria-prohibited-attr). We can't change its markup; each picker is wrapped in a labelled
//   group instead. Excluded by selector; replacing the picker is a design decision (T-037).
const USER_COLOURS = ['.kanban-list'];
const THIRD_PARTY = ['.vc-chrome-picker'];

/**
 * Run axe on the page and fail on serious/critical violations.
 * @param {import('@playwright/test').Page} page
 * @param {object} [opts]
 * @param {string|string[]} [opts.include] only check these selectors
 * @param {string|string[]} [opts.exclude] skip these selectors (say why in the spec)
 * @param {string[]} [opts.disableRules] extra rule ids to skip on this page (say why in the spec)
 * @param {string} [opts.name] label for the report attachment
 * @returns {Promise<object[]>} all violations (any impact), for extra assertions
 */
async function expectNoA11yViolations(page, opts = {}) {
  const { include, exclude, disableRules = [], name = 'axe' } = opts;
  let builder = new AxeBuilder({ page }).withTags(TAGS);
  const disabled = [...Object.keys(DISABLED_RULES), ...disableRules];
  if (disabled.length) builder = builder.disableRules(disabled);
  for (const sel of [].concat(include || [])) builder = builder.include(sel);
  for (const sel of [].concat(exclude || [])) builder = builder.exclude(sel);

  const results = await builder.analyze();
  const all = results.violations.map(summarize);
  await test.info().attach(`${name}.json`, { body: JSON.stringify(all, null, 2), contentType: 'application/json' });
  if (process.env.A11Y_REPORT) console.log(`A11Y ${name} ${JSON.stringify(all)}`);

  const failing = results.violations.filter((v) => FAILING_IMPACTS.includes(v.impact));
  // count, not deep equality: the message already lists everything readably
  expect(failing.length, formatViolations(failing, page.url())).toBe(0);
  return results.violations;
}

function summarize(v) {
  return {
    id: v.id,
    impact: v.impact,
    help: v.help,
    helpUrl: v.helpUrl,
    targets: v.nodes.map((n) => n.target.join(' ')),
    summary: v.nodes[0] && v.nodes[0].failureSummary,
  };
}

function formatViolations(violations, url) {
  if (!violations.length) return 'no serious/critical accessibility violations';
  const lines = [`${violations.length} serious/critical accessibility violation(s) on ${url}:`];
  for (const v of violations) {
    lines.push(`\n[${v.impact}] ${v.id}: ${v.help}\n  ${v.helpUrl}`);
    for (const n of v.nodes.slice(0, 10)) {
      lines.push(`  - ${n.target.join(' ')}`);
      if (n.failureSummary) lines.push(`      ${n.failureSummary.replace(/\n/g, '\n      ')}`);
    }
    if (v.nodes.length > 10) lines.push(`  … and ${v.nodes.length - 10} more`);
  }
  return lines.join('\n');
}

module.exports = { expectNoA11yViolations, USER_COLOURS, THIRD_PARTY, DISABLED_RULES, TAGS };
