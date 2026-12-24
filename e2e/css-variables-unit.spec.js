// T-047: Node-only scan of src/. Every var(--name) without a fallback must name a custom property that
// something defines: a `--name:` declaration (globals.css tokens, a component's own), an inline style
// key (`:style="{ '--name': … }"`) or setProperty('--name', …) (Settings.vue / main.js theme colours).
// An undefined one silently gives no value: var(--primary) left the habit weekday circles without a
// background and the switch knob invisible (T-030).
const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');

test.skip(({ isMobile }) => isMobile, 'Node-only unit test runs once');

const SRC = path.join(__dirname, '..', 'src');

function files(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const p = path.join(dir, d.name);
    if (d.isDirectory()) return files(p);
    return /\.(vue|css|js)$/.test(d.name) ? [p] : [];
  });
}

/** CSS and HTML comments out, so a note like "was var(--primary)" doesn't count. Lines are kept. */
const stripComments = (text) => text
  .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
  .replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, ' '));

const NAME = '--[A-Za-z0-9_-]+';
const DEFINES = [
  new RegExp(`(?:^|[\\s;{(])(${NAME})\\s*:`, 'g'),               // --name: value
  new RegExp(`['"\`](${NAME})['"\`]\\s*:`, 'g'),                   // { '--name': value }
  new RegExp(`setProperty\\(\\s*['"\`](${NAME})['"\`]`, 'g'),      // style.setProperty('--name', …)
];
const USES = new RegExp(`var\\(\\s*(${NAME})\\s*([,)])`, 'g');     // var(--name) / var(--name, fallback)

/** { defined: Set, uses: [{ name, where }] } for the given { file: text } map. */
function scan(sources) {
  const defined = new Set();
  const uses = [];
  for (const [file, raw] of Object.entries(sources)) {
    const text = stripComments(raw);
    DEFINES.forEach((re) => { for (const m of text.matchAll(re)) defined.add(m[1]); });
    text.split('\n').forEach((line, i) => {
      for (const m of line.matchAll(USES)) {
        if (m[2] === ')') uses.push({ name: m[1], where: `${file}:${i + 1}` });
      }
    });
  }
  return { defined, uses };
}

const undefinedUses = ({ defined, uses }) => uses.filter((u) => !defined.has(u.name)).map((u) => `${u.where}: var(${u.name})`);

test('every var(--name) without a fallback is defined somewhere in src/', () => {
  const sources = Object.fromEntries(files(SRC).map((f) => [path.relative(SRC, f), fs.readFileSync(f, 'utf8')]));
  const result = scan(sources);
  expect(result.uses.length, 'the scan finds the var() uses').toBeGreaterThan(50);
  for (const token of ['--primaryColor', '--accentColor', '--secondaryColor', '--color-danger', '--tap-target-min']) {
    expect(result.defined.has(token), `${token} is found as defined`).toBe(true);
  }
  expect(undefinedUses(result)).toEqual([]);
});

test('the scan catches an undefined one and accepts the ways of defining one', () => {
  const result = scan({
    'a.vue': [
      '<template><div :style="{ \'--rating-color\': r.color }"></div></template>',
      '<style>.x { color: var(--rating-color); background: var(--primary); border-color: var(--gone, red); }',
      '/* var(--in-a-comment) */ .y { --local: 1px; margin: var(--local); }</style>',
      '<!-- var(--html-comment) -->',
    ].join('\n'),
    'b.js': "document.documentElement.style.setProperty('--primaryColor', c); el.style.color = 'var(--primaryColor)';",
  });
  expect(undefinedUses(result)).toEqual(['a.vue:2: var(--primary)']);
});
