// T-037: Node-only scan of src/. The danger / success / error colours live in the design tokens
// (src/views/cssViews/globals.css) and the default item colour in src/theme.js; nothing else may
// hard-code the old literals. Use var(--color-danger) etc. in CSS and DEFAULT_ITEM_COLOR in JS.
const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');

test.skip(({ isMobile }) => isMobile, 'Node-only unit test runs once');

const SRC = path.join(__dirname, '..', 'src');
const ALLOWED = new Set([
  path.join(SRC, 'views', 'cssViews', 'globals.css'),
  path.join(SRC, 'theme.js'),
]);
const BANNED = ['#e53935', '#dc3545', '#ff4d4f', '#c62828', '#2e7d32', '#43a047', '#ff8a80', "'#2196f3'"];

function files(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const p = path.join(dir, d.name);
    if (d.isDirectory()) return files(p);
    return /\.(vue|css|js)$/.test(d.name) ? [p] : [];
  });
}

test('no hard-coded status or default-item colours outside the tokens and theme.js', () => {
  const hits = [];
  for (const file of files(SRC)) {
    if (ALLOWED.has(file)) continue;
    fs.readFileSync(file, 'utf8').split(/\r?\n/).forEach((line, i) => {
      for (const lit of BANNED) {
        // hex status colours in any case; the default item colour as the quoted JS literal
        const found = lit.startsWith("'") ? line.includes(lit) : line.toLowerCase().includes(lit);
        if (found) hits.push(`${path.relative(SRC, file)}:${i + 1}: ${lit}`);
      }
    });
  }
  expect(hits).toEqual([]);
});

test('the tokens and DEFAULT_ITEM_COLOR exist', () => {
  const css = fs.readFileSync(path.join(SRC, 'views', 'cssViews', 'globals.css'), 'utf8');
  for (const token of ['--color-danger', '--color-danger-hover', '--color-success', '--color-error-text', '--color-focus',
    '--radius-sm', '--radius-md', '--radius-lg', '--space-1', '--space-5', '--font-size-sm', '--font-size-md', '--font-size-lg']) {
    expect(css, token).toContain(`${token}:`);
  }
  expect(fs.readFileSync(path.join(SRC, 'theme.js'), 'utf8')).toContain("export const DEFAULT_ITEM_COLOR = '#2196f3'");
});

test('Button.vue is gone and the old one-off button classes are not used', () => {
  expect(fs.existsSync(path.join(SRC, 'components', 'GeneralComponents', 'Button.vue'))).toBe(false);
  const hits = [];
  for (const file of files(SRC)) {
    const text = fs.readFileSync(file, 'utf8');
    if (/GeneralComponents\/Button(\.vue)?['"]/.test(text)) hits.push(`${path.relative(SRC, file)}: imports Button.vue`);
    for (const cls of ['modal-btn', 'rt-button', 'gcal-button', 'backlog-btn']) {
      if (new RegExp(`\\b${cls}\\b`).test(text)) hits.push(`${path.relative(SRC, file)}: .${cls}`);
    }
  }
  expect(hits).toEqual([]);
});
