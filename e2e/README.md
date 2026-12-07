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
