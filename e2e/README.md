# UI tests (Playwright)

```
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

Streaks (T-036): `e2e/habits.spec.js`. The fake `/streaks` is stateful and returns snake_case rows like the real
backend: seed with `mockApi.setStreaks(rows)`, pin its date with `mockApi.streaksToday`, fail one action with
`mockApi.streakFailures.<action> = 500`, inspect parsed request data with `mockApi.streakCalls(action)`.
Use `page.clock.install({ time })` there, not `setFixedTime`: with a frozen `Date.now` Vue 3 drops a click that bubbles
from a child's own click handler to a parent handler (the add tile around `AddButton`).
