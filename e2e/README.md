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

Offline study (T-019): `e2e/support/mock-review-queue.js` — `makeSet(title, [[term, definition], ...])`,
`installDeckBackend(mockApi, { sets })` (fake `/flashcards/folders/*`, `/sets/:id`, `POST /flashcards/reviews`
with idempotent ids, legacy `POST /cards/:id/review`; `backend.mode = 'no-batch' | 'migration-missing'`,
`backend.loseResponses = n`, `backend.deleteCard(id)`; inspect `backend.reviews` / `batchCalls` / `legacyCalls`),
`blockApi(page)` (backend unreachable, returns `unblock`), `goOffline` / `goOnline` (browser offline mode + the
`online`/`offline` events; it also blocks the API, because Playwright's offline mode doesn't stop `page.route`
answers), `storedQueue(page)`. Specs: `e2e/offline-study.spec.js` (UI) and `e2e/review-queue-unit.spec.js`
(Node-only unit tests of `src/studyOffline/reviewQueue.js`, desktop project only).
