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
