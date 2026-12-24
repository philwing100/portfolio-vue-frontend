# UI tests (Playwright)

```
npm run check                        # lint (0 errors) + build + all tests: run before committing
npm run test:e2e                     # all tests, desktop + mobile projects
npx playwright test --project=mobile # one viewport
npx playwright test e2e/sidebar.spec.js --headed
```

- Runs in the installed **Microsoft Edge** (`channel: 'msedge'`), so no browser download is needed.
- Reuses the dev server on :8080 if it's running, otherwise starts `npm run serve`.
- The backend is **faked per test** by `e2e/support/mock-api.js` (intercepts `http://localhost:3000/api/**`),
  so tests don't need the real API and never write to the database.
- Feature-specific fake endpoints live in their own support files and are added with `mockApi.on(...)`,
  e.g. `e2e/support/mock-gcal-export.js` (`installExportMock(mockApi, { enabled })`, T-010).
- Fixtures (`e2e/support/fixtures.js`): `mockApi` (seed lists, accept tokens, inspect calls),
  `login(opts)` (store a token before the app boots), `makeToken({ iat, exp })`, `ymd(date)`.

Backend API tests live in the backend repo (`npm test` there).

Google Calendar import (T-009): `e2e/support/mock-gcal-import.js` exports a `test` with a `gcal` fixture
(fake `/google-calendar/import/*` endpoints: set `gcal.events`, `stale`, `lastError`, `latencyMs`,
`failStatus`, `syncResult`; inspect `gcal.eventCalls` / `gcal.syncCalls`) plus `timedEvent` / `allDayEvent`
builders. It also answers `https://calendar.google.com/**` locally so clicking an event never leaves the machine.
Tests that move time use `page.clock.install({ time })` + `runFor`, not `setFixedTime` (lodash debounce
never fires under a frozen `Date.now`).

Offline study (T-019): `e2e/support/mock-review-queue.js` — `makeSet(title, [[term, definition], ...])`,
`installDeckBackend(mockApi, { sets })` (fake `/flashcards/folders/*`, `/sets/:id`, `POST /flashcards/reviews`
with idempotent ids, legacy `POST /cards/:id/review`; `backend.mode = 'no-batch' | 'migration-missing'`,
`backend.loseResponses = n`, `backend.deleteCard(id)`; inspect `backend.reviews` / `batchCalls` / `legacyCalls`),
`blockApi(page)` (backend unreachable, returns `unblock`), `goOffline` / `goOnline` (browser offline mode + the
`online`/`offline` events; it also blocks the API, because Playwright's offline mode doesn't stop `page.route`
answers), `storedQueue(page)`. Specs: `e2e/offline-study.spec.js` (UI) and `e2e/review-queue-unit.spec.js`
(Node-only unit tests of `src/studyOffline/reviewQueue.js`, desktop project only).

Streaks (T-036): `e2e/habits.spec.js`. The fake `/streaks` is stateful and returns snake_case rows like the real
backend: seed with `mockApi.setStreaks(rows)`, pin its date with `mockApi.streaksToday`, fail one action with
`mockApi.streakFailures.<action> = 500`, inspect parsed request data with `mockApi.streakCalls(action)`.
Use `page.clock.install({ time })` there, not `setFixedTime`: with a frozen `Date.now` Vue 3 drops a click that bubbles
from a child's own click handler to a parent handler (the add tile around `AddButton`).

Data restore (T-042): `e2e/data-restore.spec.js` (both projects) picks files with `setInputFiles` on
`data-restore-file`; `mock-api.js` answers `POST /import` (`?dryRun=1` plans, otherwise applies to the seeded lists and
habits; `mockApi.importFailure = 500` fails the apply). `e2e/backup-unit.spec.js` (Node only) tests `src/backupFormat.js`.

Data backup (T-035): `e2e/data-export.spec.js`. `mock-api.js` answers `GET /export` with the seeded lists
and the fake's habits (T-036 `mockApi.setStreaks`) by default (`mockApi.exportBody()`); override with `mockApi.on('GET', '/export', ...)`. Read a download with
`page.waitForEvent('download')` + `download.path()`.

Page scrolling (T-040): `e2e/page-scroll.spec.js` opens every route (logged in and out where it matters) with long
data from `e2e/support/long-pages.js` (`seedDevice(page)`: 24 decks, a 40-card deck, 12 habits, a 30-task day;
`fakeLongStudyApi(mockApi)` for logged-in decks) and checks the end of each page can be scrolled fully into view.
Add a row to its `ROUTES` table for every new page.

Task creation (T-050/T-051/T-052): `e2e/quick-add.spec.js` (both projects: the day list's quick-add field,
Enter/Escape/N, chips, the blank-row placeholder, phone fit), `e2e/quick-add-parse-unit.spec.js` (Node only:
`src/quickAddParse.js`), `e2e/calendar-create.spec.js` (desktop: click-to-create time/keys/validation; mobile:
the card fits the screen).

Dashboard Day view on a phone (T-046): `e2e/mobile-day-view.spec.js` (mobile only) runs `expectFitsMobile` on the
lists, with a task's editor open and with the list menu open; long names wrap between words; a tick by touch is saved.
It uses `page.clock.install`, not `setFixedTime`: the list save is a lodash debounce, which never fires on a frozen clock.

Daily list on small phones (T-049): `e2e/mobile-daily-list.spec.js` runs `expectFitsMobile` on the Day view at
320, 375 and 430 px wide (`test.use({ viewport })` inside the mobile project) with a long list name, a long URL
task, badges and a past day's "Move to today" bar; with the task editor, its time dropdown, the repeat menu (also
behind a short "repeat?" button), the list menu, the date picker, the day's calendar and the delete toast open. It
also fails if anything in the list scrolls sideways inside its own box. One desktop test checks the list keeps its
25rem width beside the calendar.

Streaks on a phone (T-030): `e2e/mobile-streaks.spec.js` (mobile only) runs `expectFitsMobile` empty, with five
habits (one with a long name and a 365-day goal) and in the habit modal (also at half height, as with the
keyboard open); then adds a habit and ticks it.

Settings on a phone (T-028): `e2e/mobile-settings.spec.js` runs `expectFitsMobile` logged out and logged in (Google
connected, a recurring rule, the new-rule form open), checks the colour pickers stack and the background reaches the
bottom, saves a colour and opens the car audio test.

UI consistency (T-037): `e2e/ui-consistency.spec.js` (both projects) checks that every `BaseButton` of one
variant and size has the same computed look across pages, and the dialog rules for each modal
(`expectDialogRules`: role=dialog + name, focus in, Tab trapped, Escape closes and returns focus, backdrop closes
unless `persistent`). `e2e/no-hardcoded-colors-unit.spec.js` (Node only) fails on the old colour literals in `src/`. `e2e/css-variables-unit.spec.js`
(Node only, T-047) fails on a `var(--name)` with no fallback that nothing in `src/` defines.

Undo for deletes (T-034): `e2e/undo-delete.spec.js` (UI, both projects) and `e2e/toast-unit.spec.js` (Node-only
unit tests of `src/toast.js` with a fake clock, desktop project only). Toasts are `getByTestId('toast')` inside
`toast-host`; let one expire with `page.clock.runFor(...)` (default 6 s; hovering or focusing it pauses the timer).

Board filters (T-059): `e2e/board-filters.spec.js`. Node-only unit tests of `src/boardFilters.js` (desktop project), the
filters on the board and backlog (both projects; `searchFor` opens the phone search button first; hidden backlog rows
stay in the DOM, so count them with `:visible`), `expectFitsMobile` + axe on the phone bar.

Pomodoro (T-038): `e2e/pomodoro.spec.js`, desktop only (the dashboard hides the timer on phones). It uses
`page.clock.install` + `pauseAt` + `runFor`, so time moves only when the test says (an unpaused installed clock
also follows real time, which drifted by seconds on a busy machine); readings after a reload are checked to
within a few seconds (`expectAbout`).

Settings theme colours (T-038): `e2e/settings-theme.spec.js`. The colour pickers are `vue-color` ChromePickers;
set a colour through their R/G/B fields (`setRgb`) and compare colours resolved by the browser (`resolve`), since
the picker may store a name (`red`) or a hex value.

Board ranking (T-058): `e2e/board-ranking.spec.js`. Node-only unit tests of `src/boardRank.js` (desktop project), then
the board and backlog on both projects: Alt+↑/↓ reorders (both), mouse drags (desktop only; `dragAbove` glides over the
cards in between, since Sortable needs several dragovers), the saved ranks/order, and reloads.

Stats (T-027, T-038): `e2e/stats.spec.js` on both projects (fixed clock): filled squares = weeks lived, "weeks
remaining", the decade gap (`calendar-row-gap`), a clicked week's dates, and picking a birth date
(`lifecalendar-birth-date`, kept after a reload).

Flashcards and car study (T-022):
- `e2e/flashcards.spec.js` — deck editor, study session (flip, keys 1–4 / Space / Escape, summary), deck /
  ANKI All / folder study, folders, logged-out local decks. Fake backend: `mockApi.flashcards`
  (`e2e/support/mock-flashcards.js`: `addSet({ title, cards: [{ term, definition, due?, later? }], folderId })`,
  `addFolder({ title, parentFolderId })`; answers in the backend's shapes). `test.fixme` tests document open bugs.
- `e2e/flashcard-scheduling-unit.spec.js` — Node-only table tests of `src/anki.js` (SM-2, `buildSession`) and
  `src/api/flashcards.js`. `e2e/support/node-src.js` `loadSrc('anki.js')` resolves the `@/` alias and swaps
  `@/axios` for `e2e/support/axios-stub.js` (records calls); `e2e/support/fixed-clock.js` `atTime(iso, fn)`
  fixes `new Date()` / `Date.now()`.
- `e2e/car-test.spec.js` — the car test page (`public/car-test/`): `e2e/support/fake-media.js`
  (`page.addInitScript(installFakeMedia)`) fakes every `<audio>` (`__media.finish/interrupt/systemPlay/current`)
  and records Media Session handlers in `__mediaActions` (call `nexttrack`, `previoustrack`, `play`, `pause`
  like the car); the answer wait runs on `page.clock`. One test checks the service worker and offline use.
- `e2e/car-audio-prepare-unit.spec.js` — `prepareCarAudio` error paths (409 stale, failures, network, cancel).

## Mobile layout check (T-025)

The `mobile` project (Pixel 7, 412 x 915) proves things *work* on a phone; `expectFitsMobile`
(`e2e/support/mobile-layout.js`) proves the page *fits*. Use it in every mobile spec:

```js
const { test } = require('./support/fixtures');
const { expectFitsMobile } = require('./support/mobile-layout');

test.describe('mobile', () => {
  test.skip(({ isMobile }) => !isMobile, 'mobile only');

  test('settings fits a phone', async ({ page, mockApi }) => {
    await page.goto('/settings');
    await expect(page.getByRole('button', { name: 'Save' })).toBeVisible(); // wait for the page first
    await expectFitsMobile(page, {
      name: 'settings',                   // screenshot: test-results/mobile/settings.png
      allow: ['.kanban-columns'],         // may scroll sideways inside its own container
      allowSmallTargets: ['.footer-links'],
      allowSmallText: ['.legal'],
    });
  });
});
```

It fails with a list of offending elements (kind, a short selector path and text, the measurement) when:

| Check | Rule | Exemptions |
|---|---|---|
| `page-width` | `document.documentElement.scrollWidth` is wider than the screen | none |
| `overflow` | a visible, non-`position: fixed` element's right (or left) edge is past the screen, including content cut off by an `overflow: hidden` parent. Only the outermost offender is listed. Content that is entirely off-canvas (fully clipped, e.g. a hidden carousel slide) is ignored | `allow` |
| `cut-off` | content ends more than 2 px below the screen and can't be scrolled to: no ancestor is a scroll container, and either the window can't scroll (html/body `overflow: hidden`) or an `overflow: hidden` box clips it at the screen's edge (e.g. a fixed-height page, `.app-content--fixed`). Pages scroll in `.app-content` (CLAUDE.md, Layout; T-040). Only the outermost offender is listed | `allow` |
| `tap-target` | a visible `a[href]`, `button`, `input`, `select`, `textarea`, `summary` or `[role=button/link/tab/checkbox/switch/menuitem]` is smaller than **40 x 40 px** (an input's `<label>` counts toward its size; a target nested in another target is judged by the outer one) | `allowSmallTargets`; links inside a sentence (`display: inline` with other text in the parent, as in WCAG 2.5.8) are exempt automatically |
| `text` | visible text is smaller than **12 px** (1 px visually-hidden text is ignored) | `allowSmallText` |

- Selector options match the element itself or any ancestor (`Element.closest`), so `allow: ['.board']`
  covers everything in the board. Thresholds can be changed with `minTarget` / `minFontSize`.
- "Visible" means a box bigger than 1 x 1 px, not `display: none` / `visibility: hidden` /
  `opacity: 0`, and not clipped away by an `overflow: hidden` parent. Content in a scroll container
  (`overflow: auto`) counts, even below the fold.
- The screen width is the layout viewport (`documentElement.clientWidth`): on an emulated phone
  `innerWidth` grows to the content width, which would hide overflow.
- A full-page screenshot is saved to `test-results/mobile/<name>.png` (default name: the URL path,
  e.g. `projects-does-not-exist`) and attached to the test report, *before* checking, so failures
  have a picture too. Pass `name` when one page is checked in several states (`login-logged-in`).
  `screenshot: false` skips it, `fullPage: false` takes the viewport only.
- Outside the `mobile` project it returns `{ skipped: true }` without checking, so it is safe in a
  spec that runs on both projects. Still put `test.skip(({ isMobile }) => !isMobile)` on mobile-only
  tests so desktop runs don't report them as passing.
- `checkFitsMobile(page, opts)` returns the problem list without asserting or taking a screenshot
  (works in any project): handy while fixing a page (`console.log(await checkFitsMobile(page))`).
- Wait for the page to finish rendering before calling it (it waits for fonts and two animation
  frames, not for data).
- Self-test: `e2e/mobile-layout.spec.js` (hand-written pages, including a deliberately too-wide one).

## Accessibility check (T-041)

`expectNoA11yViolations(page, { include, exclude, disableRules, name })` (`e2e/support/a11y.js`) runs
axe-core (`@axe-core/playwright`) with the WCAG 2.0/2.1 A + AA and best-practice rules and fails on
**serious** or **critical** violations, listing each rule, help URL and offending selectors. Every
page's full result (any impact) is attached to the report as `<name>.json`; `A11Y_REPORT=1` also
prints it.

```js
const { expectNoA11yViolations, USER_COLOURS } = require('./support/a11y');
await expectNoA11yViolations(page, { name: 'board', exclude: USER_COLOURS });
```

- No rule is switched off app-wide. Known issues that need a design decision are documented in
  `support/a11y.js` with the ticket that fixes them, and specs opt out only for the elements
  involved: `USER_COLOURS` (text in a user-picked list colour), `THIRD_PARTY` (vue-color's picker),
  and the task row's grey `:hover` background (specs move the mouse away first).
- Only the default theme is checked (contrast with user-picked theme colours can't be guaranteed).
- Specs: `e2e/a11y.spec.js` (every page, desktop + mobile), `e2e/icons.spec.js` (icons render, every
  button is named, no `<i class="fa">` in `src/`, keyboard: project cards, About Me sections, list
  dropdown, task checkbox, Study tab order and deck menu).
